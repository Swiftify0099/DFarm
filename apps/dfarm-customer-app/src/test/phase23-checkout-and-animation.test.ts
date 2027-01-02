jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: '35', select: (obj: any) => obj?.android ?? obj?.default },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('../services/api-client', () => ({
  API_BASE_URL: 'https://example.test/api/v1',
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

import fs from 'node:fs';
import path from 'node:path';
import { apiClient } from '../services/api-client';
import { buyerApi, type BuyerCheckoutRecord } from '../features/buyer/buyerApi';
import { formatPaymentStatusLabel } from '../features/buyer/buyerFormat';
import { BUYER_PERMISSION_KEYS } from '../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  buildCheckoutFingerprint,
  buildCheckoutScopeKey,
  buildReconciliationUnavailableError,
  classifyCheckoutError,
  evaluatePendingAttemptForCart,
  isConfirmedOrderForCelebration,
  isFailedPaymentCheckout,
  isPendingPaymentCheckout,
  isReconciliationRouteUnavailableError,
  isValidPersistedCheckout,
  reconcilePendingCheckout,
  shouldKeepReconciliationLockAfterError,
  usePendingCheckoutStore,
} from '../features/buyer/checkoutFlow';
import { useBuyerCartStore } from '../features/buyer/buyerCartStore';

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;
const appRoot = path.resolve(__dirname, '../..');

function readRel(rel: string): string {
  return fs.readFileSync(path.join(appRoot, rel), 'utf8');
}

function makeCheckout(overrides?: {
  paymentMethod?: 'COD' | 'ONLINE';
  paymentStatus?: string;
  checkoutStatus?: string;
  orderStatus?: string;
  checkoutRef?: string;
}): BuyerCheckoutRecord {
  const pm = overrides?.paymentMethod || 'COD';
  const ps = overrides?.paymentStatus || (pm === 'COD' ? 'COD_PENDING' : 'PAID');
  const cs = overrides?.checkoutStatus || 'PLACED';
  const os = overrides?.orderStatus || 'PLACED';
  return {
    checkout: {
      id: '11111111-1111-4111-8111-111111111111',
      checkoutRef: overrides?.checkoutRef || 'CHK-ABC123-XYZ',
      paymentMethod: pm,
      paymentStatus: ps,
      checkoutStatus: cs,
      address: { pinCode: '416001', formattedAddress: '12A Shahupuri, Kolhapur - 416001' },
      grandSubtotal: 120,
      grandDeliveryCharge: 15,
      grandTaxAmount: 0,
      grandTotal: 135,
      createdAt: '2027-01-01T07:00:00.000Z',
    },
    sellerOrders: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        orderNumber: 'DRY-ABC123-001',
        checkoutId: '11111111-1111-4111-8111-111111111111',
        buyerMembershipId: '33333333-3333-4333-8333-333333333333',
        sellerType: 'DAIRY',
        organizationId: '44444444-4444-4444-8444-444444444444',
        sellerName: 'Test Dairy',
        orderStatus: os,
        paymentMethod: pm,
        paymentStatus: ps,
        deliverySlotCode: 'MORNING',
        deliverySlotLabel: 'Morning 6–8 AM',
        deliveryAddress: null,
        buyerName: 'Test Buyer',
        buyerPhone: '+919876543210',
        subtotalAmount: 120,
        deliveryCharge: 15,
        taxAmount: 0,
        totalAmount: 135,
        codAmountDue: pm === 'COD' ? 135 : 0,
        codCollectedAt: null,
        deliveryAssigneeName: null,
        rejectionReason: null,
        cancellationReason: null,
        deliveredAt: null,
        subscriptionId: null,
        createdAt: '2027-01-01T07:00:00.000Z',
        updatedAt: '2027-01-01T07:00:00.000Z',
        items: [
          {
            id: '55555555-5555-4555-8555-555555555555',
            sourceType: 'DAIRY_STORE',
            productId: '66666666-6666-4666-8666-666666666666',
            sku: 'PAN-200',
            productName: 'Fresh Paneer',
            unit: 'PACK',
            packSize: '200 g',
            quantity: 1,
            unitPrice: 120,
            lineTotal: 120,
          },
        ],
        timeline: [],
        refunds: [],
      },
    ],
  };
}

describe('Phase 23: Customer App Checkout Flow, Idempotency Recovery & Confetti Safety', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePendingCheckoutStore.setState({ pendingByScope: {}, celebratedRefs: {} });
    useBuyerCartStore.setState({ scopeKey: 'test', items: [], recentlyViewed: [], lastRefreshedAt: null });
  });

  it('guards /(buyer)/order-success strictly for MILK_BUYER', () => {
    const buyer = {
      token: 'tok-buyer',
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };
    expect(evaluateRouteAccess(buyer, '/(buyer)/order-success').allowed).toBe(true);
    expect(
      evaluateRouteAccess(
        { token: 't', actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER', status: 'APPROVED', permissions: ['collections:read'] },
        '/(buyer)/order-success'
      ).allowed
    ).toBe(false);
    expect(
      evaluateRouteAccess(
        { token: 't', actorType: 'STAFF', role: 'DAIRY_ADMIN', status: 'ACTIVE', permissions: ['dairy_orders:manage'] },
        '/(buyer)/order-success'
      ).allowed
    ).toBe(false);
  });

  it('calls exact checkout detail and idempotency reconciliation endpoints', async () => {
    mockedClient.get.mockResolvedValue({ data: { data: makeCheckout() } });
    await buyerApi.getCheckoutDetail('chk-uuid-1');
    expect(mockedClient.get).toHaveBeenCalledWith('/buyer/checkouts/chk-uuid-1');

    await buyerApi.getCheckoutByIdempotencyKey('chk-idemp-99');
    expect(mockedClient.get).toHaveBeenCalledWith('/buyer/checkouts/by-idempotency/chk-idemp-99');
  });

  it('validates persisted checkout and gates confetti strictly on confirmed orders', () => {
    // Rejects malformed / empty responses
    expect(isValidPersistedCheckout(null)).toBe(false);
    expect(isValidPersistedCheckout({ checkout: { id: 'bad', checkoutRef: '' }, sellerOrders: [] } as any)).toBe(false);

    // COD placed + COD_PENDING -> VALID & CELEBRATE (not falsely marked PAID)
    const codOk = makeCheckout({ paymentMethod: 'COD', paymentStatus: 'COD_PENDING', checkoutStatus: 'PLACED', orderStatus: 'PLACED' });
    expect(isValidPersistedCheckout(codOk)).toBe(true);
    expect(isConfirmedOrderForCelebration(codOk)).toBe(true);
    expect(isPendingPaymentCheckout(codOk)).toBe(false);

    // ONLINE verified PAID + PLACED -> VALID & CELEBRATE
    const onlinePaid = makeCheckout({ paymentMethod: 'ONLINE', paymentStatus: 'PAID', checkoutStatus: 'PLACED', orderStatus: 'PLACED' });
    expect(isConfirmedOrderForCelebration(onlinePaid)).toBe(true);

    // ONLINE PENDING_PAYMENT -> NO CONFETTI
    const onlinePending = makeCheckout({ paymentMethod: 'ONLINE', paymentStatus: 'PENDING', checkoutStatus: 'PENDING_PAYMENT', orderStatus: 'PENDING_PAYMENT' });
    expect(isPendingPaymentCheckout(onlinePending)).toBe(true);
    expect(isConfirmedOrderForCelebration(onlinePending)).toBe(false);

    // Payment FAILED -> NO CONFETTI
    const onlineFailed = makeCheckout({ paymentMethod: 'ONLINE', paymentStatus: 'FAILED', checkoutStatus: 'PAYMENT_FAILED', orderStatus: 'PENDING_PAYMENT' });
    expect(isFailedPaymentCheckout(onlineFailed)).toBe(true);
    expect(isConfirmedOrderForCelebration(onlineFailed)).toBe(false);

    // Cancelled order -> NO CONFETTI
    const cancelled = makeCheckout({ paymentMethod: 'COD', paymentStatus: 'COD_PENDING', checkoutStatus: 'CANCELLED', orderStatus: 'CANCELLED' });
    expect(isConfirmedOrderForCelebration(cancelled)).toBe(false);

    // Honest payment labels
    expect(formatPaymentStatusLabel('COD_PENDING')).toBe('COD Pending');
    expect(formatPaymentStatusLabel('COD_COLLECTED')).toBe('COD Collected');
    expect(formatPaymentStatusLabel('PENDING')).toBe('Payment Pending');
    expect(formatPaymentStatusLabel('PAID')).toBe('Paid');
    expect(formatPaymentStatusLabel('FAILED')).toBe('Payment Failed');
  });

  it('classifies checkout errors accurately and requires reconciliation on timeout, network drop & 5xx', () => {
    const timeout = classifyCheckoutError({ code: 'REQUEST_TIMEOUT', message: 'timeout of 45000ms exceeded' });
    expect(timeout.needsReconciliation).toBe(true);
    expect(timeout.canRetrySafely).toBe(false);
    expect(timeout.message).not.toMatch(/registration/i);

    const net = classifyCheckoutError({ code: 'FACE_API_UNREACHABLE', isNetworkError: true });
    expect(net.needsReconciliation).toBe(true);

    const srv = classifyCheckoutError({
      statusCode: 500,
      message: 'SELECT * FROM buyer_checkouts at node_modules/pg/index.js:123',
    });
    expect(srv.needsReconciliation).toBe(true);
    expect(srv.message).not.toMatch(/SELECT \* FROM|node_modules/i);

    const drift = classifyCheckoutError({ backendCode: 'PRICE_CHANGED_RECONFIRM_REQUIRED', statusCode: 409 });
    expect(drift.shouldRefetchQuote).toBe(true);

    const oos = classifyCheckoutError({ backendCode: 'INSUFFICIENT_STOCK', statusCode: 409, message: 'Insufficient stock for Paneer.' });
    expect(oos.shouldRefetchQuote).toBe(true);

    const unauth = classifyCheckoutError({ statusCode: 401, backendCode: 'UNAUTHORIZED' });
    expect(unauth.requiresReauth).toBe(true);

    const dairyMismatch = classifyCheckoutError({ statusCode: 403, backendCode: 'CROSS_DAIRY_FORBIDDEN', message: 'Cross-dairy Buyer access is forbidden.' });
    expect(dairyMismatch.canRetrySafely).toBe(false);

    const payUnavail = classifyCheckoutError({ statusCode: 503, backendCode: 'PAYMENT_PROVIDER_NOT_CONFIGURED', message: 'Online payment gateway is not configured.' });
    expect(payUnavail.needsReconciliation).toBe(false);
    expect(payUnavail.shouldRefetchQuote).toBe(true);

    const validation = classifyCheckoutError({
      statusCode: 400,
      backendCode: 'VALIDATION_ERROR',
      response: {
        data: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: [{ field: 'items.0.quantity', message: 'Number must be greater than 0' }],
          },
        },
      },
    });
    expect(validation.message).toContain('items.0.quantity');
    expect(validation.message).toContain('greater than 0');
  });

  it('reconciles lost responses via idempotency key and enforces one-shot confetti celebration state', async () => {
    const persisted = makeCheckout({ checkoutRef: 'CHK-ONESHOT-999' });
    const found = await reconcilePendingCheckout({
      idempotencyKey: 'chk-lost-resp-1',
      getByIdempotencyKey: async () => persisted,
    });
    expect(found.found).toBe(true);
    if (found.found) {
      expect(found.record.checkout.checkoutRef).toBe('CHK-ONESHOT-999');
    }

    const missing = await reconcilePendingCheckout({
      idempotencyKey: 'chk-never-sent-1',
      getByIdempotencyKey: async () => null,
    });
    expect(missing.found).toBe(false);
    if (!missing.found) {
      expect(missing.routeUnavailable).toBeUndefined();
    }

    // Older backend without GET /buyer/checkouts/by-idempotency/:key returns 404 NOT_FOUND
    const routeMissingErr = {
      statusCode: 404,
      backendCode: 'NOT_FOUND',
      message: 'Route GET /api/v1/buyer/checkouts/by-idempotency/CHK-abc-123 was not found on this server',
    };
    expect(isReconciliationRouteUnavailableError(routeMissingErr)).toBe(true);
    expect(
      isReconciliationRouteUnavailableError({
        statusCode: 404,
        backendCode: 'CHECKOUT_NOT_FOUND',
        message: 'Checkout not found.',
      })
    ).toBe(false);
    expect(
      isReconciliationRouteUnavailableError({
        statusCode: 500,
        backendCode: 'SERVER_INTERNAL_ERROR',
        message: 'Internal error',
      })
    ).toBe(false);

    const unavailable = await reconcilePendingCheckout({
      idempotencyKey: 'CHK-abc-123',
      getByIdempotencyKey: async () => {
        throw routeMissingErr;
      },
    });
    expect(unavailable).toEqual({ found: false, routeUnavailable: true });

    // Non-404 errors must still propagate so callers do not treat failures as "no order found"
    await expect(
      reconcilePendingCheckout({
        idempotencyKey: 'CHK-abc-123',
        getByIdempotencyKey: async () => {
          throw { statusCode: 500, message: 'Server error' };
        },
      })
    ).rejects.toMatchObject({ statusCode: 500 });

    const store = usePendingCheckoutStore.getState();
    const scope = buildCheckoutScopeKey('dairy-1', 'buyer-1');
    store.setPendingAttempt({
      scopeKey: scope,
      idempotencyKey: 'chk-keep-across-remount',
      fingerprint: buildCheckoutFingerprint({
        addressId: 'addr-1',
        items: [{ ownershipType: 'DAIRY_STORE', productId: 'p1', quantity: 2 }],
        selectedSlots: { DAIRY: 'MORNING' },
      }),
      submittedAt: '2027-01-01T07:00:00.000Z',
      state: 'UNCERTAIN',
    });
    expect(store.loadScope(scope)?.idempotencyKey).toBe('chk-keep-across-remount');

    // Fingerprint is deterministic regardless of key ordering
    const fpA = buildCheckoutFingerprint({
      addressId: 'a1',
      items: [
        { ownershipType: 'DFARM_STORE', productId: 'g1', quantity: 1 },
        { ownershipType: 'DAIRY_MILK', productId: 'm1', quantity: 2 },
      ],
      selectedSlots: { DFARM_STORE: 'STANDARD', DAIRY: 'MORNING' },
    });
    const fpB = buildCheckoutFingerprint({
      addressId: 'a1',
      items: [
        { ownershipType: 'DAIRY_MILK', productId: 'm1', quantity: 2 },
        { ownershipType: 'DFARM_STORE', productId: 'g1', quantity: 1 },
      ],
      selectedSlots: { DAIRY: 'MORNING', DFARM_STORE: 'STANDARD' },
    });
    expect(fpA).toBe(fpB);

    // One-shot celebration gate
    expect(store.hasCelebrated('CHK-ONESHOT-999')).toBe(false);
    store.markCelebrated('CHK-ONESHOT-999');
    expect(store.hasCelebrated('CHK-ONESHOT-999')).toBe(true);
  });

  it('enforces UI safety invariants across checkout, cart, order-success, orders & confetti components', () => {
    const checkoutSrc = readRel('src/app/(buyer)/checkout.tsx');
    expect(checkoutSrc).toContain('isSubmittingRef.current');
    expect(checkoutSrc).toContain('isValidPersistedCheckout(created)');
    expect(checkoutSrc).toContain('reconcilePendingCheckout');
    expect(checkoutSrc).toContain('reconciliationUnavailable');
    expect(checkoutSrc).toContain('View My Orders');
    expect(checkoutSrc).toContain('Retry With Same Key');
    expect(checkoutSrc).toContain('/(buyer)/order-success');
    expect(checkoutSrc).toContain('Delivery address required');
    // Cart must only clear inside completePersistedCheckout (never inside onError)
    const onErrorIdx = checkoutSrc.indexOf('onError:');
    const afterOnError = checkoutSrc.slice(onErrorIdx, onErrorIdx + 400);
    expect(afterOnError).not.toContain('clearCart()');

    const confettiSrc = readRel('src/components/buyer/OrderSuccessConfetti.tsx');
    expect(confettiSrc).toContain('AccessibilityInfo.isReduceMotionEnabled');
    expect(confettiSrc).toContain('reduceMotionChanged');
    expect(confettiSrc).toContain('pointerEvents="none"');
    expect(confettiSrc).toContain('animatedRef.current === checkoutRef');
    expect(confettiSrc).toContain('DDFARM_PALETTE.forest');
    expect(confettiSrc).toContain('DDFARM_PALETTE.evergreen');
    expect(confettiSrc).toContain('DDFARM_PALETTE.brass');

    const successSrc = readRel('src/app/(buyer)/order-success.tsx');
    expect(successSrc).toContain('isConfirmedOrderForCelebration');
    expect(successSrc).toContain('shouldPlayConfetti');
    expect(successSrc).toContain('Order Placed Successfully');
    expect(successSrc).toContain('View My Orders');
    expect(successSrc).toContain('Continue Shopping');

    const ordersSrc = readRel('src/app/(buyer)/orders.tsx');
    expect(ordersSrc).toContain('awaiting payment');
    expect(ordersSrc).toContain('payment failed');
    expect(ordersSrc).toContain('formatPaymentStatusLabel');

    const tabBarSrc = readRel('src/components/buyer/BuyerTabBar.tsx');
    expect(tabBarSrc).toContain("'order-success'");

    const layoutSrc = readRel('src/app/(buyer)/_layout.tsx');
    expect(layoutSrc).toContain('name="order-success"');

    const apiClientSrc = readRel('src/services/api-client.ts');
    expect(apiClientSrc).not.toContain('Please check your registration status before retrying.');
  });

  it('Phase 23.4: prevents stale idempotency key reuse across different carts, avoids 401/schema reconciliation traps, and classifies SCHEMA_MIGRATION_REQUIRED cleanly', () => {
    const schemaErr = classifyCheckoutError({
      statusCode: 503,
      backendCode: 'SCHEMA_MIGRATION_REQUIRED',
      message: 'Service is temporarily unavailable while a database update is pending.',
    });
    expect(schemaErr.code).toBe('SCHEMA_MIGRATION_REQUIRED');
    expect(schemaErr.needsReconciliation).toBe(false);
    expect(schemaErr.canRetrySafely).toBe(false);
    expect(schemaErr.message).toContain('cart is saved');

    // Reconciliation error lock logic
    expect(shouldKeepReconciliationLockAfterError(schemaErr)).toBe(false);
    expect(shouldKeepReconciliationLockAfterError(classifyCheckoutError({ statusCode: 401, backendCode: 'UNAUTHORIZED' }))).toBe(false);
    expect(shouldKeepReconciliationLockAfterError(classifyCheckoutError({ statusCode: 403, backendCode: 'CROSS_DAIRY_FORBIDDEN' }))).toBe(false);
    expect(shouldKeepReconciliationLockAfterError(classifyCheckoutError({ statusCode: 500, backendCode: 'INTERNAL_SERVER_ERROR' }))).toBe(true);
    expect(shouldKeepReconciliationLockAfterError(classifyCheckoutError({ code: 'REQUEST_TIMEOUT' }))).toBe(true);

    // Fingerprint evaluation for pending attempts
    const fpCartA = buildCheckoutFingerprint({
      addressId: 'addr-1',
      items: [{ ownershipType: 'DAIRY_STORE', productId: 'prod-a', quantity: 1 }],
      selectedSlots: { DAIRY: 'MORNING' },
    });
    const fpCartB = buildCheckoutFingerprint({
      addressId: 'addr-1',
      items: [{ ownershipType: 'DFARM_STORE', productId: 'prod-b', quantity: 2 }],
      selectedSlots: { DFARM_STORE: 'STANDARD' },
    });

    const uncertainCartA = {
      scopeKey: 'dairy-1:buyer-1',
      idempotencyKey: 'CHK-OLD-KEY-A',
      fingerprint: fpCartA,
      submittedAt: '2027-01-01T08:00:00.000Z',
      state: 'UNCERTAIN' as const,
    };

    expect(evaluatePendingAttemptForCart(null, fpCartB)).toEqual({ kind: 'NONE' });
    expect(evaluatePendingAttemptForCart(uncertainCartA, fpCartA).kind).toBe('MATCHES_CURRENT');
    expect(evaluatePendingAttemptForCart(uncertainCartA, fpCartB).kind).toBe('STALE_OTHER_CART');

    const checkoutSrc = readRel('src/app/(buyer)/checkout.tsx');
    expect(checkoutSrc).toContain('evaluatePendingAttemptForCart');
    expect(checkoutSrc).toContain('shouldKeepReconciliationLockAfterError');
    expect(checkoutSrc).toContain('stalePendingAttempt');
    expect(checkoutSrc).toContain('Check Previous Order');
    expect(checkoutSrc).toContain('Sign In Again');

    // Checking a stale attempt from a DIFFERENT cart must NOT call clearCart()
    const staleFnIdx = checkoutSrc.indexOf('const handleCheckStaleAttempt');
    const staleFnBody = checkoutSrc.slice(staleFnIdx, checkoutSrc.indexOf('useEffect(() => {', staleFnIdx));
    expect(staleFnBody).not.toContain('clearCart()');
  });

  it('Phase 23.5: surfaces addressesQuery errors separately, never masks failed address fetch as missing address, and gates quote/place on loaded matching address', () => {
    const checkoutSrc = readRel('src/app/(buyer)/checkout.tsx');
    expect(checkoutSrc).toContain('addressesQuery.isError && addressesError');
    expect(checkoutSrc).toContain('Retry Addresses');
    expect(checkoutSrc).toContain('Access Denied');
    expect(checkoutSrc).toContain('Unable to load delivery addresses');
    expect(checkoutSrc).toContain('addressesQuery.isSuccess &&');
    expect(checkoutSrc).toContain('!addressesQuery.isError &&');
    expect(checkoutSrc).toContain('!addressesQuery.isFetching &&');
    expect(checkoutSrc).toContain('quote.addressId === activeAddress.id');
    // Error branch must appear strictly BEFORE the !activeAddress empty-address card
    const errIdx = checkoutSrc.indexOf('addressesQuery.isError && addressesError');
    const emptyIdx = checkoutSrc.indexOf(': !activeAddress ?');
    expect(errIdx).toBeGreaterThan(-1);
    expect(emptyIdx).toBeGreaterThan(errIdx);

    // Addresses screen must also surface addressesQuery errors instead of "No saved addresses yet"
    const addressesSrc = readRel('src/app/(buyer)/addresses.tsx');
    expect(addressesSrc).toContain('addressesQuery.isError && addressesError');
    expect(addressesSrc).toContain('Unable to load saved addresses');
    const addrErrIdx = addressesSrc.indexOf('addressesQuery.isError && addressesError');
    const addrEmptyIdx = addressesSrc.indexOf(': addresses.length === 0 ?');
    expect(addrErrIdx).toBeGreaterThan(-1);
    expect(addrEmptyIdx).toBeGreaterThan(addrErrIdx);
  });

  it('prevents blind double-POST retry after 500 + 404 reconciliation unavailable and preserves requestId', () => {
    const srvErr = classifyCheckoutError({
      statusCode: 500,
      backendCode: 'INTERNAL_SERVER_ERROR',
      correlationId: 'cust-mydyd795-es7sonb4',
      message: 'SELECT * FROM buyer_checkouts',
    });
    expect(srvErr.statusCode).toBe(500);
    expect(srvErr.requestId).toBe('cust-mydyd795-es7sonb4');
    expect(srvErr.needsReconciliation).toBe(true);
    expect(srvErr.canRetrySafely).toBe(false);
    expect(srvErr.message).not.toMatch(/SELECT \* FROM/i);

    const unavail = buildReconciliationUnavailableError({
      statusCode: srvErr.statusCode,
      requestId: srvErr.requestId,
      code: srvErr.code,
    });
    expect(unavail.reconciliationUnavailable).toBe(true);
    expect(unavail.canRetrySafely).toBe(false);
    expect(unavail.statusCode).toBe(500);
    expect(unavail.requestId).toBe('cust-mydyd795-es7sonb4');
    expect(unavail.message).toContain('HTTP 500');
    expect(unavail.message).not.toMatch(/safely retry/i);

    const checkoutSrc = readRel('src/app/(buyer)/checkout.tsx');
    expect(checkoutSrc).toContain('isReconcilingRef.current');
    expect(checkoutSrc).toContain('checkedOrdersForUnavailable');
    expect(checkoutSrc).toContain('buildReconciliationUnavailableError');
    expect(checkoutSrc).toContain('onSettled:');
    expect(checkoutSrc).toContain('actionError.requestId');
  });
});
