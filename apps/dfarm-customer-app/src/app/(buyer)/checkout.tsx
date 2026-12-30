import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import {
  buyerApi,
  type BuyerCheckoutSellerQuote,
  type BuyerPaymentMethod,
} from '../../features/buyer/buyerApi';
import { useBuyerCartStore } from '../../features/buyer/buyerCartStore';

function buildIdempotencyKey(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `chk-${Date.now()}-${rand}`;
}

function getApiErrorMessage(err: any, fallback: string): string {
  return (
    err?.response?.data?.error?.message ||
    err?.response?.data?.message ||
    err?.message ||
    fallback
  );
}

export default function BuyerCheckoutScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const items = useBuyerCartStore((s) => s.items);
  const removeItem = useBuyerCartStore((s) => s.removeItem);
  const clearCart = useBuyerCartStore((s) => s.clearCart);

  const [selectedSlots, setSelectedSlots] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<BuyerPaymentMethod | null>(null);
  const [priceConfirmed, setPriceConfirmed] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => buildIdempotencyKey());

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token),
  });

  const activeAddress =
    addressesQuery.data?.find((a) => a.isDefault) || addressesQuery.data?.[0] || null;

  const quoteItems = useMemo(
    () =>
      items.map((item) => ({
        ownershipType: item.ownershipType,
        productId: item.productId,
        quantity: item.quantity,
        expectedUnitPrice: item.unitPrice,
      })),
    [items]
  );

  // Reset idempotency key and price confirmation whenever checkout inputs change.
  const inputFingerprint = JSON.stringify({
    addressId: activeAddress?.id || null,
    quoteItems,
    selectedSlots,
  });

  useEffect(() => {
    setIdempotencyKey(buildIdempotencyKey());
    setPriceConfirmed(false);
    setActionError(null);
  }, [inputFingerprint]);

  const quoteQuery = useQuery({
    queryKey: ['buyerCheckoutQuote', session?.dairyId, inputFingerprint],
    queryFn: () =>
      buyerApi.getCheckoutQuote({
        addressId: activeAddress!.id,
        items: quoteItems,
        selectedSlots: Object.keys(selectedSlots).length > 0 ? selectedSlots : undefined,
      }),
    enabled: Boolean(session?.token && activeAddress?.id && quoteItems.length > 0),
    retry: false,
  });

  const quote = quoteQuery.data || null;

  // Auto-select the first actually available server-reported payment method.
  useEffect(() => {
    if (!quote) return;
    const options = quote.availablePaymentMethods || [];
    const currentValid =
      paymentMethod && options.some((o) => o.method === paymentMethod && o.available);
    if (!currentValid) {
      const firstAvail = options.find((o) => o.available)?.method || null;
      setPaymentMethod(firstAvail);
    }
  }, [quote, paymentMethod]);

  const placeMutation = useMutation({
    mutationFn: () => {
      if (!activeAddress) throw new Error('Select a delivery address first.');
      if (!paymentMethod) throw new Error('No supported payment method is selected.');
      return buyerApi.placeCheckout({
        idempotencyKey,
        addressId: activeAddress.id,
        items: quoteItems,
        paymentMethod,
        selectedSlots: Object.keys(selectedSlots).length > 0 ? selectedSlots : undefined,
        confirmPriceChanges: Boolean(quote?.hasPriceChanges && priceConfirmed),
      });
    },
    onSuccess: (created) => {
      setActionError(null);
      clearCart();
      qc.invalidateQueries({ queryKey: ['buyerCheckouts'] });
      qc.invalidateQueries({ queryKey: ['buyerNotifications'] });
      qc.invalidateQueries({ queryKey: ['buyerHomeCatalog'] });
      setIdempotencyKey(buildIdempotencyKey());
      router.replace({
        pathname: '/(buyer)/orders' as any,
        params: { checkoutRef: created.checkout.checkoutRef },
      });
    },
    onError: (err: any) => {
      setActionError(getApiErrorMessage(err, 'Unable to place order. Please review your cart and try again.'));
      if (err?.response?.data?.error?.code === 'PRICE_CHANGED_RECONFIRM_REQUIRED') {
        quoteQuery.refetch();
      }
    },
  });

  const removeUndeliverableSellerItems = (group: BuyerCheckoutSellerQuote) => {
    const productKeys = new Set(
      group.items.map((x) => `${String(x.sourceType).toUpperCase()}:${String(x.productId).toLowerCase()}`)
    );
    for (const cartItem of items) {
      if (productKeys.has(cartItem.key)) {
        removeItem(cartItem.key);
      }
    }
  };

  const canPlace = Boolean(
    activeAddress &&
      quote &&
      quote.canProceed &&
      paymentMethod &&
      quote.availablePaymentMethods.some((m) => m.method === paymentMethod && m.available) &&
      (!quote.hasPriceChanges || priceConfirmed) &&
      !placeMutation.isPending &&
      !quoteQuery.isFetching
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Cart</Text>
        </Pressable>
        <Text style={styles.title}>Checkout</Text>
        <Pressable onPress={() => quoteQuery.refetch()} style={styles.backBtn}>
          <Text style={styles.backText}>Refresh</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Delivery Address */}
        <ClayCard variant="raised" style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>Delivery Address</Text>
            <Pressable onPress={() => router.push('/(buyer)/addresses' as any)}>
              <Text style={styles.link}>{activeAddress ? 'Change' : 'Add'}</Text>
            </Pressable>
          </View>
          {activeAddress ? (
            <>
              <ClayBadge label={`${activeAddress.label} · ${activeAddress.pinCode}`} variant="forest" />
              <Text style={styles.bodyBold}>{activeAddress.formattedAddress}</Text>
            </>
          ) : (
            <Text style={styles.muted}>Add or select a delivery address to check seller delivery coverage.</Text>
          )}
        </ClayCard>

        {items.length === 0 ? (
          <ClayCard variant="raised" style={styles.card}>
            <Text style={styles.bodyBold}>Your cart is empty</Text>
            <ClayButton
              title="Browse Products"
              variant="primary"
              size="md"
              onPress={() => router.replace('/(buyer)/explore' as any)}
            />
          </ClayCard>
        ) : quoteQuery.isLoading ? (
          <ClayCard variant="raised" style={styles.card}>
            <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
            <Text style={styles.muted}>Calculating authoritative quote and verifying PIN delivery coverage…</Text>
          </ClayCard>
        ) : quoteQuery.isError ? (
          <ClayCard variant="inset" style={styles.errorCard}>
            <ClayBadge label="Quote Error" variant="error" />
            <Text style={styles.errorText}>
              {getApiErrorMessage(quoteQuery.error, 'Could not fetch checkout quote from the server.')}
            </Text>
            <ClayButton title="Retry Quote" variant="secondary" size="sm" onPress={() => quoteQuery.refetch()} />
          </ClayCard>
        ) : quote ? (
          <>
            {/* Blocking Reasons */}
            {!quote.canProceed && quote.blockingReasons.length > 0 && (
              <ClayCard variant="inset" style={styles.errorCard}>
                <ClayBadge label="Action Required" variant="error" />
                {quote.blockingReasons.map((reason, idx) => (
                  <Text key={idx} style={styles.errorText}>
                    • {reason}
                  </Text>
                ))}
              </ClayCard>
            )}

            {/* Seller Groups */}
            {quote.sellerGroups.map((group) => {
              const activeSlot = selectedSlots[group.sellerType] || group.selectedSlotCode;
              return (
                <ClayCard key={`${group.sellerType}:${group.sellerId}`} variant="raised" style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionTitle}>{group.sellerName}</Text>
                      <Text style={styles.tiny}>
                        {group.sellerType === 'DFARM_STORE'
                          ? 'Separate order fulfilled by DFarm Central Store'
                          : 'Separate order fulfilled by your Dairy'}
                      </Text>
                    </View>
                    <ClayBadge
                      label={group.isDeliverable ? 'PIN Covered' : 'Not Serviceable'}
                      variant={group.isDeliverable ? 'forest' : 'error'}
                    />
                  </View>

                  {!group.isDeliverable && (
                    <View style={styles.undeliverableBox}>
                      <Text style={styles.errorText}>
                        {group.undeliverableReason || `Delivery unavailable to PIN ${quote.addressPinCode}.`}
                      </Text>
                      <ClayButton
                        title={`Remove ${group.sellerName} Items`}
                        variant="secondary"
                        size="sm"
                        onPress={() => removeUndeliverableSellerItems(group)}
                      />
                    </View>
                  )}

                  {group.items.map((item) => (
                    <View key={`${item.sourceType}:${item.productId}`} style={styles.itemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemText}>
                          {item.quantity} × {item.name} ({item.packSize || item.unit})
                        </Text>
                        {item.priceChanged && item.expectedUnitPrice !== null && (
                          <Text style={styles.warnText}>
                            Price changed: ₹{item.expectedUnitPrice.toFixed(2)} → ₹{item.unitPrice.toFixed(2)}
                          </Text>
                        )}
                        {item.issue && <Text style={styles.errorText}>{item.issue}</Text>}
                      </View>
                      <Text style={styles.itemPrice}>₹{item.lineTotal.toFixed(2)}</Text>
                    </View>
                  ))}

                  {/* Per-Seller Delivery Slots */}
                  {group.availableSlots.length > 0 && (
                    <View style={{ gap: 6 }}>
                      <Text style={styles.label}>Delivery Slot</Text>
                      <View style={styles.slotRow}>
                        {group.availableSlots.map((slot) => {
                          const selected = activeSlot === slot.code;
                          return (
                            <Pressable
                              key={slot.code}
                              onPress={() =>
                                setSelectedSlots((prev) => ({ ...prev, [group.sellerType]: slot.code }))
                              }
                              style={[styles.slotChip, selected && styles.slotChipSelected]}
                            >
                              <Text style={[styles.slotChipText, selected && styles.slotChipTextSelected]}>
                                {slot.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  <View style={styles.rowBetween}>
                    <Text style={styles.muted}>Seller Subtotal</Text>
                    <Text style={styles.bodyBold}>₹{group.subtotal.toFixed(2)}</Text>
                  </View>
                  {group.deliveryCharge > 0 && (
                    <View style={styles.rowBetween}>
                      <Text style={styles.muted}>Delivery Charge</Text>
                      <Text style={styles.bodyBold}>₹{group.deliveryCharge.toFixed(2)}</Text>
                    </View>
                  )}
                  {group.taxAmount > 0 && (
                    <View style={styles.rowBetween}>
                      <Text style={styles.muted}>Tax</Text>
                      <Text style={styles.bodyBold}>₹{group.taxAmount.toFixed(2)}</Text>
                    </View>
                  )}
                  <View style={styles.rowBetween}>
                    <Text style={styles.bodyBold}>Seller Order Total</Text>
                    <Text style={styles.bodyBold}>₹{group.totalAmount.toFixed(2)}</Text>
                  </View>
                </ClayCard>
              );
            })}

            {/* Price-Change Reconfirmation */}
            {quote.hasPriceChanges && (
              <ClayCard variant="inset" style={styles.warnBox}>
                <Text style={styles.warnTitle}>Price Updated</Text>
                <Text style={styles.muted}>
                  One or more items have an updated server price. Please confirm to continue with the refreshed total.
                </Text>
                <Pressable
                  onPress={() => setPriceConfirmed((v) => !v)}
                  style={styles.confirmRow}
                >
                  <View style={[styles.checkbox, priceConfirmed && styles.checkboxChecked]}>
                    {priceConfirmed && <Text style={styles.checkMark}>✓</Text>}
                  </View>
                  <Text style={styles.bodyBold}>I accept the updated authoritative prices</Text>
                </Pressable>
              </ClayCard>
            )}

            {/* Payment Methods */}
            <ClayCard variant="raised" style={styles.card}>
              <Text style={styles.sectionTitle}>Payment Method</Text>
              {quote.availablePaymentMethods.map((opt) => {
                const selected = paymentMethod === opt.method && opt.available;
                return (
                  <Pressable
                    key={opt.method}
                    disabled={!opt.available}
                    onPress={() => opt.available && setPaymentMethod(opt.method)}
                    style={[
                      styles.payOption,
                      selected && styles.payOptionSelected,
                      !opt.available && styles.payOptionDisabled,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.bodyBold, !opt.available && { color: DFARM_COLORS.muted }]}>
                        {opt.method === 'COD' ? 'Cash on Delivery (COD)' : 'Online Payment'}
                      </Text>
                      {!opt.available && opt.reason && (
                        <Text style={styles.tiny}>{opt.reason}</Text>
                      )}
                      {opt.available && opt.method === 'COD' && (
                        <Text style={styles.tiny}>Pay each seller directly on delivery confirmation.</Text>
                      )}
                    </View>
                    <ClayBadge
                      label={opt.available ? (selected ? 'Selected' : 'Available') : 'Unavailable'}
                      variant={opt.available ? (selected ? 'forest' : 'sage') : 'brass'}
                    />
                  </Pressable>
                );
              })}
            </ClayCard>

            {/* Authoritative Summary */}
            <ClayCard variant="raised" style={styles.card}>
              <Text style={styles.sectionTitle}>Authoritative Order Summary</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.muted}>Items Subtotal</Text>
                <Text style={styles.bodyBold}>₹{quote.grandSubtotal.toFixed(2)}</Text>
              </View>
              {quote.grandDeliveryCharge > 0 && (
                <View style={styles.rowBetween}>
                  <Text style={styles.muted}>Configured Delivery Charges</Text>
                  <Text style={styles.bodyBold}>₹{quote.grandDeliveryCharge.toFixed(2)}</Text>
                </View>
              )}
              {quote.grandTaxAmount > 0 && (
                <View style={styles.rowBetween}>
                  <Text style={styles.muted}>Configured Taxes</Text>
                  <Text style={styles.bodyBold}>₹{quote.grandTaxAmount.toFixed(2)}</Text>
                </View>
              )}
              <View style={styles.rowBetween}>
                <Text style={styles.bodyBold}>Grand Total ({quote.sellerGroups.length} seller order(s))</Text>
                <Text style={styles.total}>₹{quote.grandTotal.toFixed(2)}</Text>
              </View>

              {actionError && <Text style={styles.errorText}>{actionError}</Text>}

              <ClayButton
                title={
                  placeMutation.isPending
                    ? 'Placing Order…'
                    : paymentMethod
                      ? `Place Order · ₹${quote.grandTotal.toFixed(2)} (${paymentMethod})`
                      : 'Select Eligible Payment Method'
                }
                variant="primary"
                size="lg"
                disabled={!canPlace}
                onPress={() => placeMutation.mutate()}
              />
              <Text style={styles.tiny}>
                One checkout automatically creates separate seller orders for Dairy and DFarm Central Store. Stock is reserved atomically on the server.
              </Text>
            </ClayCard>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  backText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.forest },
  title: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.forest },
  content: { padding: 14, paddingBottom: 110, gap: 12 },
  card: { padding: 14, gap: 8 },
  errorCard: { padding: 14, gap: 8, backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  warnBox: { padding: 14, gap: 8, backgroundColor: DFARM_COLORS.brassPale, borderColor: DFARM_COLORS.brassBorder },
  warnTitle: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '800', color: DFARM_COLORS.brassInk },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  label: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest },
  link: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.evergreen },
  bodyBold: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, lineHeight: 18 },
  tiny: { fontSize: 11, color: DFARM_COLORS.muted, lineHeight: 16 },
  errorText: { fontSize: 12, fontWeight: '600', color: '#B91C1C', lineHeight: 17 },
  warnText: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.brassInk },
  undeliverableBox: {
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 8,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.rowDivider,
  },
  itemText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.ink },
  itemPrice: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest },
  slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  slotChipSelected: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  slotChipText: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  slotChipTextSelected: { color: DFARM_COLORS.ivory },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxChecked: { backgroundColor: DFARM_COLORS.forest },
  checkMark: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  payOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  payOptionSelected: {
    borderColor: DFARM_COLORS.forest,
    backgroundColor: '#ECFDF5',
  },
  payOptionDisabled: { opacity: 0.7 },
  total: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.forest },
});
