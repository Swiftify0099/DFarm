import { create } from 'zustand';
import type { BuyerCheckoutRecord, BuyerStoreOwnershipType } from './buyerApi';

export interface PendingCheckoutAttempt {
  scopeKey: string;
  idempotencyKey: string;
  fingerprint: string;
  submittedAt: string;
  state: 'IN_FLIGHT' | 'UNCERTAIN' | 'CONFIRMED' | 'PENDING_PAYMENT';
  checkoutId?: string;
  checkoutRef?: string;
}

export interface ClassifiedCheckoutError {
  code: string;
  title: string;
  message: string;
  canRetrySafely: boolean;
  needsReconciliation: boolean;
  reconciliationUnavailable?: boolean;
  shouldRefetchQuote: boolean;
  requiresReauth: boolean;
  statusCode?: number;
  requestId?: string;
}

const PENDING_STORAGE_PREFIX = 'dfarm_buyer_pending_checkout_v1:';
const CELEBRATED_STORAGE_PREFIX = 'dfarm_buyer_celebrated_refs_v1:';

function safeReadStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {}
  return null;
}

function safeWriteStorage(key: string, value: string | null): void {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  } catch {}
}

export function buildCheckoutScopeKey(
  dairyId: string | null | undefined,
  buyerId: string | null | undefined
): string {
  return `${dairyId || 'none'}:${buyerId || 'anon'}`;
}

export function buildCheckoutFingerprint(params: {
  addressId: string | null;
  items: readonly {
    ownershipType: BuyerStoreOwnershipType;
    productId: string;
    quantity: number;
    expectedUnitPrice?: number;
  }[];
  selectedSlots: Record<string, string>;
}): string {
  const sortedItems = [...params.items]
    .map((item) => ({
      o: String(item.ownershipType).toUpperCase(),
      p: String(item.productId).toLowerCase(),
      q: Number(item.quantity),
      u: item.expectedUnitPrice !== undefined ? Number(item.expectedUnitPrice) : null,
    }))
    .sort((a, b) => `${a.o}:${a.p}`.localeCompare(`${b.o}:${b.p}`));

  const sortedSlots = Object.keys(params.selectedSlots || {})
    .sort()
    .map((k) => [k.toUpperCase(), String(params.selectedSlots[k] || '').toUpperCase()]);

  return JSON.stringify({
    a: params.addressId || null,
    i: sortedItems,
    s: sortedSlots,
  });
}

export type PendingAttemptEvaluation =
  | { kind: 'NONE' }
  | { kind: 'MATCHES_CURRENT'; attempt: PendingCheckoutAttempt }
  | { kind: 'STALE_OTHER_CART'; attempt: PendingCheckoutAttempt };

/**
 * Evaluates a persisted pending checkout attempt against the currently displayed cart fingerprint.
 * - Matches current cart: reuse idempotencyKey and reconcile if UNCERTAIN before retrying.
 * - Different cart: NEVER reuse the old idempotencyKey and NEVER auto-clear the new cart;
 *   surface the stale attempt separately so the buyer can inspect it safely.
 */
export function evaluatePendingAttemptForCart(
  pending: PendingCheckoutAttempt | null | undefined,
  currentFingerprint: string
): PendingAttemptEvaluation {
  if (!pending || (pending.state !== 'UNCERTAIN' && pending.state !== 'IN_FLIGHT')) {
    return { kind: 'NONE' };
  }
  if (pending.fingerprint === currentFingerprint) {
    return { kind: 'MATCHES_CURRENT', attempt: pending };
  }
  return { kind: 'STALE_OTHER_CART', attempt: pending };
}

/**
 * Determines whether a reconciliation fetch failure should keep forcing retry-reconciliation
 * vs surface an actionable terminal recovery action (re-auth, schema update, forbidden scope).
 */
export function shouldKeepReconciliationLockAfterError(classified: ClassifiedCheckoutError): boolean {
  if (classified.requiresReauth) return false;
  if (
    classified.code === 'SCHEMA_MIGRATION_REQUIRED' ||
    classified.code === 'CROSS_DAIRY_FORBIDDEN' ||
    classified.code === 'FORGED_OWNER_REJECTED' ||
    classified.code === 'BUYER_INACTIVE' ||
    classified.code === 'BUYER_CONTEXT_REQUIRED'
  ) {
    return false;
  }
  return true;
}

/**
 * Verifies the API response represents a real persisted backend checkout
 * (never trusts empty, undefined, or synthetic responses before clearing the cart).
 */
export function isValidPersistedCheckout(
  record: BuyerCheckoutRecord | null | undefined
): record is BuyerCheckoutRecord {
  if (!record || !record.checkout) return false;
  const { id, checkoutRef } = record.checkout;
  if (typeof id !== 'string' || id.trim().length < 8) return false;
  if (typeof checkoutRef !== 'string' || checkoutRef.trim().length < 4) return false;
  if (!Array.isArray(record.sellerOrders) || record.sellerOrders.length === 0) return false;
  return record.sellerOrders.every(
    (ord) =>
      typeof ord?.id === 'string' &&
      ord.id.trim().length >= 8 &&
      typeof ord?.orderNumber === 'string' &&
      ord.orderNumber.trim().length >= 4
  );
}

/**
 * Determines whether a persisted checkout is genuinely confirmed and eligible for
 * the order-completed celebration animation.
 *
 * Rules:
 * - COD orders: confirmed when checkoutStatus is PLACED/COMPLETED, paymentStatus is
 *   COD_PENDING or COD_COLLECTED (never falsely PAID), and seller orders are not cancelled/rejected/pending payment.
 * - ONLINE orders: confirmed ONLY when backend paymentStatus is PAID and checkoutStatus
 *   is PLACED/COMPLETED. PENDING_PAYMENT or PAYMENT_FAILED NEVER triggers confetti.
 */
export function isConfirmedOrderForCelebration(
  record: BuyerCheckoutRecord | null | undefined
): boolean {
  if (!isValidPersistedCheckout(record)) return false;

  const checkoutStatus = String(record.checkout.checkoutStatus || '').toUpperCase();
  const paymentMethod = String(record.checkout.paymentMethod || '').toUpperCase();
  const paymentStatus = String(record.checkout.paymentStatus || '').toUpperCase();

  if (checkoutStatus !== 'PLACED' && checkoutStatus !== 'COMPLETED') {
    return false;
  }

  const allOrdersActiveOrDone = record.sellerOrders.every((ord) => {
    const os = String(ord.orderStatus || '').toUpperCase();
    return os !== 'PENDING_PAYMENT' && os !== 'CANCELLED' && os !== 'REJECTED' && os !== 'FAILED';
  });
  if (!allOrdersActiveOrDone) return false;

  if (paymentMethod === 'COD') {
    return paymentStatus === 'COD_PENDING' || paymentStatus === 'COD_COLLECTED';
  }

  if (paymentMethod === 'ONLINE') {
    return paymentStatus === 'PAID';
  }

  return false;
}

export function isPendingPaymentCheckout(
  record: BuyerCheckoutRecord | null | undefined
): boolean {
  if (!isValidPersistedCheckout(record)) return false;
  const cs = String(record.checkout.checkoutStatus || '').toUpperCase();
  const ps = String(record.checkout.paymentStatus || '').toUpperCase();
  return cs === 'PENDING_PAYMENT' || ps === 'PENDING';
}

export function isFailedPaymentCheckout(
  record: BuyerCheckoutRecord | null | undefined
): boolean {
  if (!isValidPersistedCheckout(record)) return false;
  const cs = String(record.checkout.checkoutStatus || '').toUpperCase();
  const ps = String(record.checkout.paymentStatus || '').toUpperCase();
  return cs === 'PAYMENT_FAILED' || ps === 'FAILED';
}

function extractValidationDetails(data: any): string | null {
  const details = data?.error?.details ?? data?.details;
  if (!Array.isArray(details) || details.length === 0) return null;
  const formatted = details
    .map((d: any) => {
      if (typeof d === 'string') return d.trim();
      const msg = typeof d?.message === 'string' ? d.message.trim() : '';
      const field = typeof d?.field === 'string' ? d.field.trim() : '';
      if (!msg) return '';
      return field ? `${field}: ${msg}` : msg;
    })
    .filter(Boolean)
    .slice(0, 3);
  return formatted.length > 0 ? formatted.join(' · ') : null;
}

function sanitizeSafeMessage(raw: string | null | undefined, fallback: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  // Never expose raw stack traces or internal SQL dumps in user-facing alerts
  if (/\bat\s+\w+\s*\(|\bSELECT\b|\bINSERT INTO\b|\bUPDATE\b.+\bSET\b|node_modules/i.test(s)) {
    return fallback;
  }
  return s;
}

function extractRequestId(err: any): string | undefined {
  const candidate =
    err?.correlationId ||
    err?.response?.data?.meta?.requestId ||
    err?.response?.headers?.['x-request-id'] ||
    err?.response?.headers?.['X-Request-Id'];
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (trimmed.length > 0 && trimmed.length <= 128) return trimmed;
  }
  return undefined;
}

/**
 * Classifies any checkout/API failure into actionable, safe user guidance and
 * specifies whether reconciliation must run before allowing a new order attempt.
 */
export function classifyCheckoutError(err: any): ClassifiedCheckoutError {
  const status = Number(err?.statusCode ?? err?.response?.status ?? 0) || undefined;
  const requestId = extractRequestId(err);
  const code = String(
    err?.backendCode ||
      err?.response?.data?.error?.code ||
      err?.response?.data?.code ||
      err?.code ||
      ''
  ).toUpperCase();
  const respData = err?.response?.data;
  const rawMessage =
    respData?.error?.message ||
    respData?.message ||
    err?.message ||
    '';

  const withMeta = (base: ClassifiedCheckoutError): ClassifiedCheckoutError => ({
    ...base,
    ...(status ? { statusCode: status } : {}),
    ...(requestId ? { requestId } : {}),
  });

  if (code === 'REQUEST_TIMEOUT' || code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(rawMessage)) {
    return withMeta({
      code: 'REQUEST_TIMEOUT',
      title: 'Order status unclear',
      message:
        'The request timed out before confirmation arrived. Tap "Check Order Status" before retrying so you do not create a duplicate order.',
      canRetrySafely: false,
      needsReconciliation: true,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  if (
    code === 'FACE_API_UNREACHABLE' ||
    code === 'ERR_NETWORK' ||
    err?.failureCategory === 'NETWORK' ||
    (!status && err?.isNetworkError)
  ) {
    return withMeta({
      code: 'NETWORK_UNAVAILABLE',
      title: 'Connection interrupted',
      message:
        'Unable to reach DFarm right now. If you already tapped Place Order, check your order status before retrying.',
      canRetrySafely: false,
      needsReconciliation: true,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  if (code === 'PRICE_CHANGED_RECONFIRM_REQUIRED') {
    return withMeta({
      code,
      title: 'Prices updated',
      message:
        'One or more product prices changed on the server. Review the refreshed total and confirm to continue.',
      canRetrySafely: true,
      needsReconciliation: false,
      shouldRefetchQuote: true,
      requiresReauth: false,
    });
  }

  if (code === 'INSUFFICIENT_STOCK') {
    return withMeta({
      code,
      title: 'Stock unavailable',
      message: sanitizeSafeMessage(
        rawMessage,
        'One or more items in your cart are out of stock. Refresh your cart and try again.'
      ),
      canRetrySafely: true,
      needsReconciliation: false,
      shouldRefetchQuote: true,
      requiresReauth: false,
    });
  }

  if (code === 'SCHEMA_MIGRATION_REQUIRED') {
    return withMeta({
      code,
      title: 'Store update in progress',
      message:
        'Store checkout is temporarily unavailable while a system update completes. No order was placed and your cart is saved.',
      canRetrySafely: false,
      needsReconciliation: false,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  if (code === 'PAYMENT_PROVIDER_NOT_CONFIGURED' || code === 'PAYMENT_METHOD_UNAVAILABLE') {
    return withMeta({
      code,
      title: 'Payment method unavailable',
      message: sanitizeSafeMessage(
        rawMessage,
        'Selected payment method is currently unavailable. Choose another available option.'
      ),
      canRetrySafely: true,
      needsReconciliation: false,
      shouldRefetchQuote: true,
      requiresReauth: false,
    });
  }

  if (code === 'UNAUTHORIZED' || code === 'TOKEN_REVOKED' || status === 401) {
    return withMeta({
      code: code || 'UNAUTHORIZED',
      title: 'Session expired',
      message: 'Please sign in again to place your order.',
      canRetrySafely: false,
      needsReconciliation: false,
      shouldRefetchQuote: false,
      requiresReauth: true,
    });
  }

  if (
    code === 'CROSS_DAIRY_FORBIDDEN' ||
    code === 'FORGED_OWNER_REJECTED' ||
    code === 'BUYER_INACTIVE' ||
    code === 'BUYER_CONTEXT_REQUIRED' ||
    status === 403
  ) {
    return withMeta({
      code: code || 'FORBIDDEN',
      title: 'Account verification required',
      message: sanitizeSafeMessage(
        rawMessage,
        'Your active Milk Buyer account cannot place this order for the selected dairy.'
      ),
      canRetrySafely: false,
      needsReconciliation: false,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  if (code === 'ADDRESS_NOT_FOUND' || code === 'INVALID_ADDRESS_ID') {
    return withMeta({
      code,
      title: 'Delivery address required',
      message: 'Please select a valid delivery address before placing your order.',
      canRetrySafely: true,
      needsReconciliation: false,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  if (code === 'CHECKOUT_NOT_ELIGIBLE' || code === 'EMPTY_CART' || code === 'INVALID_QUANTITY') {
    return withMeta({
      code,
      title: 'Unable to place order',
      message: sanitizeSafeMessage(
        rawMessage,
        'Please review the items and delivery coverage in your cart.'
      ),
      canRetrySafely: true,
      needsReconciliation: false,
      shouldRefetchQuote: true,
      requiresReauth: false,
    });
  }

  if (code === 'VALIDATION_ERROR') {
    const details = extractValidationDetails(respData);
    return withMeta({
      code,
      title: 'Invalid checkout details',
      message: details
        ? `Please review your order details: ${details}`
        : sanitizeSafeMessage(rawMessage, 'Please review your cart items and address details.'),
      canRetrySafely: true,
      needsReconciliation: false,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  if (status && status >= 500) {
    return withMeta({
      code: code || `HTTP_${status}`,
      title: 'Server error',
      message:
        'DFarm encountered a temporary server error. We will check whether your order was created before retrying.',
      canRetrySafely: false,
      needsReconciliation: true,
      shouldRefetchQuote: false,
      requiresReauth: false,
    });
  }

  return withMeta({
    code: code || 'CHECKOUT_ERROR',
    title: 'Checkout failed',
    message: sanitizeSafeMessage(
      rawMessage,
      'Unable to place order. Please review your cart and try again.'
    ),
    canRetrySafely: true,
    needsReconciliation: false,
    shouldRefetchQuote: false,
    requiresReauth: false,
  });
}

/**
 * Builds an accurate error state when GET /buyer/checkouts/by-idempotency/:key
 * returns 404 (older backend deployment), preserving any preceding checkout error
 * status and requestId so users do not blindly retry into a failing server.
 */
export function buildReconciliationUnavailableError(previousFailure?: {
  statusCode?: number;
  requestId?: string;
  code?: string;
} | null): ClassifiedCheckoutError {
  const prevStatus = previousFailure?.statusCode;
  const isPrevServerErr = typeof prevStatus === 'number' && prevStatus >= 500;
  return {
    code: 'RECONCILIATION_ROUTE_UNAVAILABLE',
    title: 'Order status check unavailable',
    message: isPrevServerErr
      ? `Order placement returned a server error (HTTP ${prevStatus}), and automatic status verification is unavailable on this server build. Open My Orders first to check whether your order was created before retrying.`
      : 'Automatic order status verification is unavailable on this server right now. Open My Orders first to verify whether your order was placed before retrying with the same order key.',
    canRetrySafely: false,
    needsReconciliation: true,
    reconciliationUnavailable: true,
    shouldRefetchQuote: false,
    requiresReauth: false,
    ...(prevStatus ? { statusCode: prevStatus } : {}),
    ...(previousFailure?.requestId ? { requestId: previousFailure.requestId } : {}),
  };
}

/**
 * Detects a missing backend route (HTTP 404 NOT_FOUND from the server's not-found handler,
 * e.g. when the app runs against an older backend deployment without GET /by-idempotency/:key).
 * Distinguishes route absence from legitimate domain/auth/server errors.
 */
export function isReconciliationRouteUnavailableError(err: any): boolean {
  const status = Number(err?.statusCode ?? err?.response?.status ?? 0);
  if (status !== 404) return false;
  const code = String(
    err?.backendCode ||
      err?.response?.data?.error?.code ||
      err?.response?.data?.code ||
      err?.code ||
      ''
  ).toUpperCase();
  const rawMessage = String(
    err?.response?.data?.error?.message ||
      err?.response?.data?.message ||
      err?.message ||
      ''
  );
  if (code === 'NOT_FOUND' || code === 'FACE_ROUTE_NOT_FOUND') {
    return true;
  }
  return /^Route\s+GET\s+.*by-idempotency/i.test(rawMessage);
}

/**
 * Reconciles an uncertain checkout attempt by looking up the exact idempotencyKey
 * on the backend before allowing any new order submission.
 */
export async function reconcilePendingCheckout(params: {
  idempotencyKey: string;
  getByIdempotencyKey: (key: string) => Promise<BuyerCheckoutRecord | null>;
}): Promise<
  | { found: true; record: BuyerCheckoutRecord }
  | { found: false; routeUnavailable?: true }
> {
  const cleanKey = String(params.idempotencyKey || '').trim();
  if (cleanKey.length < 4) return { found: false };
  try {
    const record = await params.getByIdempotencyKey(cleanKey);
    if (isValidPersistedCheckout(record)) {
      return { found: true, record };
    }
    return { found: false };
  } catch (err: any) {
    if (isReconciliationRouteUnavailableError(err)) {
      return { found: false, routeUnavailable: true };
    }
    throw err;
  }
}

interface PendingCheckoutStoreState {
  pendingByScope: Record<string, PendingCheckoutAttempt>;
  celebratedRefs: Record<string, boolean>;
  loadScope: (scopeKey: string) => PendingCheckoutAttempt | null;
  setPendingAttempt: (attempt: PendingCheckoutAttempt) => void;
  markAttemptState: (
    scopeKey: string,
    state: PendingCheckoutAttempt['state'],
    patch?: { checkoutId?: string; checkoutRef?: string }
  ) => void;
  clearPendingAttempt: (scopeKey: string) => void;
  hasCelebrated: (checkoutRef: string) => boolean;
  markCelebrated: (checkoutRef: string) => void;
}

export const usePendingCheckoutStore = create<PendingCheckoutStoreState>((set, get) => ({
  pendingByScope: {},
  celebratedRefs: {},

  loadScope: (scopeKey) => {
    const inMem = get().pendingByScope[scopeKey];
    if (inMem) return inMem;
    const raw = safeReadStorage(`${PENDING_STORAGE_PREFIX}${scopeKey}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as PendingCheckoutAttempt;
      if (parsed && parsed.idempotencyKey && parsed.fingerprint) {
        set((s) => ({
          pendingByScope: { ...s.pendingByScope, [scopeKey]: parsed },
        }));
        return parsed;
      }
    } catch {}
    return null;
  },

  setPendingAttempt: (attempt) => {
    set((s) => ({
      pendingByScope: { ...s.pendingByScope, [attempt.scopeKey]: attempt },
    }));
    safeWriteStorage(`${PENDING_STORAGE_PREFIX}${attempt.scopeKey}`, JSON.stringify(attempt));
  },

  markAttemptState: (scopeKey, state, patch) => {
    const current = get().pendingByScope[scopeKey] || get().loadScope(scopeKey);
    if (!current) return;
    const updated: PendingCheckoutAttempt = {
      ...current,
      state,
      ...(patch?.checkoutId ? { checkoutId: patch.checkoutId } : {}),
      ...(patch?.checkoutRef ? { checkoutRef: patch.checkoutRef } : {}),
    };
    set((s) => ({
      pendingByScope: { ...s.pendingByScope, [scopeKey]: updated },
    }));
    safeWriteStorage(`${PENDING_STORAGE_PREFIX}${scopeKey}`, JSON.stringify(updated));
  },

  clearPendingAttempt: (scopeKey) => {
    set((s) => {
      const next = { ...s.pendingByScope };
      delete next[scopeKey];
      return { pendingByScope: next };
    });
    safeWriteStorage(`${PENDING_STORAGE_PREFIX}${scopeKey}`, null);
  },

  hasCelebrated: (checkoutRef) => {
    const cleanRef = String(checkoutRef || '').trim();
    if (!cleanRef) return true;
    if (get().celebratedRefs[cleanRef]) return true;
    const raw = safeReadStorage(CELEBRATED_STORAGE_PREFIX);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as Record<string, boolean>;
      if (parsed && parsed[cleanRef]) {
        set((s) => ({
          celebratedRefs: { ...s.celebratedRefs, [cleanRef]: true },
        }));
        return true;
      }
    } catch {}
    return false;
  },

  markCelebrated: (checkoutRef) => {
    const cleanRef = String(checkoutRef || '').trim();
    if (!cleanRef) return;
    const next = { ...get().celebratedRefs, [cleanRef]: true };
    // Keep last 50 refs bounded
    const keys = Object.keys(next);
    if (keys.length > 50) {
      for (const old of keys.slice(0, keys.length - 50)) {
        delete next[old];
      }
    }
    set({ celebratedRefs: next });
    safeWriteStorage(CELEBRATED_STORAGE_PREFIX, JSON.stringify(next));
  },
}));
