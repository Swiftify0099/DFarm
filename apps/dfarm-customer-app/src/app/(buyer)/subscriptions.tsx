import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BuyerCalendarIcon } from '../../components/buyer/BuyerIcons';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import { BUYER_COLORS, BUYER_RADIUS, BUYER_SHADOWS } from '../../components/buyer/buyerTheme';
import { useAuth } from '../../features/auth/useAuth';
import {
  buyerApi,
  type BuyerCatalogItem,
  type BuyerSubscriptionFrequency,
  type BuyerSubscriptionRecord,
} from '../../features/buyer/buyerApi';

function defaultStartDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function getErr(err: any, fallback: string): string {
  return err?.response?.data?.error?.message || err?.message || fallback;
}

export default function BuyerSubscriptionsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedProductKey, setSelectedProductKey] = useState<string>('');
  const [quantity, setQuantity] = useState('1');
  const [frequency, setFrequency] = useState<BuyerSubscriptionFrequency>('DAILY');
  const [startDate, setStartDate] = useState(defaultStartDate());
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [skipTarget, setSkipTarget] = useState<BuyerSubscriptionRecord | null>(null);
  const [skipDate, setSkipDate] = useState(defaultStartDate());
  const [feedback, setFeedback] = useState<string | null>(null);

  const subsQuery = useQuery({
    queryKey: ['buyerSubscriptions', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listSubscriptions(),
    enabled: Boolean(session?.token),
  });

  const catalogQuery = useQuery({
    queryKey: ['buyerCatalogHome', session?.dairyId],
    queryFn: () => buyerApi.getHomeCatalog(),
    enabled: Boolean(session?.token && createOpen),
  });

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token && createOpen),
  });

  const productOptions = useMemo<BuyerCatalogItem[]>(() => {
    const h = catalogQuery.data;
    if (!h) return [];
    return [
      ...h.dairyMilk,
      ...(h.dairyStore?.enabled ? h.dairyStore.products : []),
      ...(h.centralStore?.products || []),
    ].filter((p) => p.isAvailable);
  }, [catalogQuery.data]);

  const addresses = addressesQuery.data || [];
  const activeAddressId =
    selectedAddressId || addresses.find((a) => a.isDefault)?.id || addresses[0]?.id || '';

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['buyerSubscriptions'] });
    qc.invalidateQueries({ queryKey: ['buyerNotifications'] });
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const chosen =
        productOptions.find((p) => `${p.ownershipType}:${p.id}` === selectedProductKey) ||
        productOptions[0];
      if (!chosen) throw new Error('Select an available product first.');
      if (!activeAddressId) throw new Error('Add a delivery address first.');
      return buyerApi.createSubscription({
        sourceType: chosen.ownershipType,
        productId: chosen.id,
        quantity: Number(quantity || 1),
        frequency,
        addressId: activeAddressId,
        startDate: startDate.trim(),
      });
    },
    onSuccess: (created) => {
      setCreateOpen(false);
      setFeedback(`Subscription ${created.subscriptionRef} created (COD per delivery).`);
      refresh();
    },
    onError: (err: any) => setFeedback(getErr(err, 'Failed to create subscription.')),
  });

  const statusMutation = useMutation({
    mutationFn: (v: { id: string; action: 'pause' | 'resume' | 'cancel' }) => {
      if (v.action === 'pause') return buyerApi.pauseSubscription(v.id);
      if (v.action === 'resume') return buyerApi.resumeSubscription(v.id);
      return buyerApi.cancelSubscription(v.id);
    },
    onSuccess: (u) => {
      setFeedback(`Subscription ${u.subscriptionRef} is now ${u.status}.`);
      refresh();
    },
    onError: (err: any) => setFeedback(getErr(err, 'Subscription update failed.')),
  });

  const skipMutation = useMutation({
    mutationFn: (v: { id: string; date: string }) => buyerApi.skipSubscriptionDate(v.id, v.date),
    onSuccess: (u) => {
      setSkipTarget(null);
      setFeedback(`Skipped ${skipDate} on ${u.subscriptionRef}.`);
      refresh();
    },
    onError: (err: any) => setFeedback(getErr(err, 'Failed to skip date.')),
  });

  const subscriptions = subsQuery.data || [];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <BuyerScreenHeader
        title="My Subscriptions"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)/profile' as any))}
        borderBottom
        rightElement={
          <Pressable onPress={() => setCreateOpen(true)} style={styles.addBtn}>
            <Text style={styles.addBtnText}>+ New</Text>
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>
            Scheduled subscriptions create real seller orders on due dates when the seller enables subscriptions and serves your PIN code. Payment is COD per delivery because recurring online mandates are not configured.
          </Text>
        </View>

        {feedback ? (
          <View style={styles.feedbackCard}>
            <Text style={styles.bodySm}>{feedback}</Text>
            <Pressable onPress={() => setFeedback(null)}>
              <Text style={styles.link}>Dismiss</Text>
            </Pressable>
          </View>
        ) : null}

        {subsQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
          </View>
        ) : subscriptions.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <BuyerCalendarIcon size={28} color={BUYER_COLORS.forest} />
            </View>
            <Text style={styles.heading}>No active subscriptions</Text>
            <Text style={styles.muted}>
              Set up Daily, Alternate Days, or Weekly milk and product deliveries with pause, resume, and skip-date controls.
            </Text>
            <Pressable onPress={() => setCreateOpen(true)} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Create Subscription</Text>
            </Pressable>
          </View>
        ) : (
          subscriptions.map((sub) => (
            <View key={sub.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.bodyBold}>{sub.productName}</Text>
                  <Text style={styles.tiny}>
                    {sub.subscriptionRef} • {sub.sellerName}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    sub.status === 'ACTIVE'
                      ? styles.statusActive
                      : sub.status === 'PAUSED'
                        ? styles.statusPaused
                        : styles.statusCancelled,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      sub.status === 'ACTIVE'
                        ? { color: BUYER_COLORS.sagePillText }
                        : sub.status === 'PAUSED'
                          ? { color: BUYER_COLORS.amberText }
                          : { color: BUYER_COLORS.errorText },
                    ]}
                  >
                    {sub.status}
                  </Text>
                </View>
              </View>
              <Text style={styles.bodySm}>
                {sub.quantity} {sub.unit} • {sub.frequency.replace(/_/g, ' ')} • Next: {sub.nextRunDate}
              </Text>
              <Text style={styles.tiny}>Payment: {sub.paymentMethod} per delivery</Text>
              {sub.skippedDates.length > 0 ? (
                <Text style={styles.tiny}>Skipped dates: {sub.skippedDates.join(', ')}</Text>
              ) : null}

              {sub.executions.length > 0 ? (
                <View style={styles.execBox}>
                  <Text style={styles.tinyBold}>Recent Runs</Text>
                  {sub.executions.slice(0, 5).map((e) => (
                    <Text key={e.id} style={styles.tiny}>
                      {e.scheduledDate}: {e.executionStatus}
                      {e.failureReason ? ` (${e.failureReason})` : ''}
                    </Text>
                  ))}
                </View>
              ) : null}

              {sub.status !== 'CANCELLED' ? (
                <View style={styles.actionsRow}>
                  {sub.status === 'ACTIVE' ? (
                    <Pressable
                      onPress={() => statusMutation.mutate({ id: sub.id, action: 'pause' })}
                      style={styles.secondaryPill}
                    >
                      <Text style={styles.secondaryPillText}>Pause</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => statusMutation.mutate({ id: sub.id, action: 'resume' })}
                      style={styles.smallPrimaryPill}
                    >
                      <Text style={styles.smallPrimaryPillText}>Resume</Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => {
                      setSkipTarget(sub);
                      setSkipDate(sub.nextRunDate || defaultStartDate());
                    }}
                    style={styles.secondaryPill}
                  >
                    <Text style={styles.secondaryPillText}>Skip Date</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => statusMutation.mutate({ id: sub.id, action: 'cancel' })}
                    style={styles.dangerPill}
                  >
                    <Text style={styles.dangerPillText}>Cancel</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>

      <Modal
        visible={createOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.heading}>New Subscription</Text>
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 10 }}>
              <Text style={styles.label}>Select Product</Text>
              {productOptions.length === 0 ? (
                <Text style={styles.muted}>Loading available products…</Text>
              ) : (
                <View style={styles.chipWrap}>
                  {productOptions.slice(0, 12).map((p) => {
                    const key = `${p.ownershipType}:${p.id}`;
                    const selected =
                      (selectedProductKey ||
                        `${productOptions[0]?.ownershipType}:${productOptions[0]?.id}`) === key;
                    return (
                      <Pressable
                        key={key}
                        onPress={() => setSelectedProductKey(key)}
                        style={[styles.chip, selected && styles.chipSelected]}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          {p.name} ({p.sellerTypeLabel})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <Text style={styles.label}>Frequency</Text>
              <View style={styles.chipWrap}>
                {(['DAILY', 'ALTERNATE_DAYS', 'WEEKLY'] as const).map((f) => (
                  <Pressable
                    key={f}
                    onPress={() => setFrequency(f)}
                    style={[styles.chip, frequency === f && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, frequency === f && styles.chipTextSelected]}>
                      {f.replace(/_/g, ' ')}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.label}>Quantity</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={quantity}
                onChangeText={setQuantity}
              />

              <Text style={styles.label}>Start Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={startDate}
                onChangeText={setStartDate}
                placeholder="2026-12-31"
              />

              <Text style={styles.label}>Delivery Address</Text>
              {addresses.length === 0 ? (
                <Pressable
                  onPress={() => {
                    setCreateOpen(false);
                    router.push('/(buyer)/addresses' as any);
                  }}
                  style={styles.secondaryPill}
                >
                  <Text style={styles.secondaryPillText}>Add Delivery Address</Text>
                </Pressable>
              ) : (
                <View style={styles.chipWrap}>
                  {addresses.map((a) => {
                    const sel = activeAddressId === a.id;
                    return (
                      <Pressable
                        key={a.id}
                        onPress={() => setSelectedAddressId(a.id)}
                        style={[styles.chip, sel && styles.chipSelected]}
                      >
                        <Text style={[styles.chipText, sel && styles.chipTextSelected]}>
                          {a.label} ({a.pinCode})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ScrollView>

            <View style={styles.actionsRow}>
              <Pressable onPress={() => setCreateOpen(false)} style={styles.secondaryPill}>
                <Text style={styles.secondaryPillText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={createMutation.isPending || !activeAddressId || productOptions.length === 0}
                onPress={() => createMutation.mutate()}
                style={[
                  styles.smallPrimaryPill,
                  (createMutation.isPending || !activeAddressId || productOptions.length === 0) &&
                    styles.disabledBtn,
                ]}
              >
                <Text style={styles.smallPrimaryPillText}>
                  {createMutation.isPending ? 'Saving…' : 'Start Plan (COD)'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(skipTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setSkipTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.heading}>Skip Delivery Date</Text>
            <Text style={styles.muted}>Enter date to skip (YYYY-MM-DD):</Text>
            <TextInput
              style={styles.input}
              value={skipDate}
              onChangeText={setSkipDate}
              placeholder="YYYY-MM-DD"
            />
            <View style={styles.actionsRow}>
              <Pressable onPress={() => setSkipTarget(null)} style={styles.secondaryPill}>
                <Text style={styles.secondaryPillText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={skipMutation.isPending}
                onPress={() =>
                  skipTarget && skipMutation.mutate({ id: skipTarget.id, date: skipDate.trim() })
                }
                style={styles.smallPrimaryPill}
              >
                <Text style={styles.smallPrimaryPillText}>Confirm Skip</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BUYER_COLORS.ivory },
  addBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.forest,
  },
  addBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  content: { padding: 16, paddingBottom: 36, gap: 12 },
  center: { paddingVertical: 60, alignItems: 'center' },
  noticeBox: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.amberBorder,
    borderRadius: BUYER_RADIUS.md,
    padding: 12,
  },
  noticeText: { fontSize: 11.5, color: BUYER_COLORS.amberText, lineHeight: 16 },
  feedbackCard: {
    backgroundColor: BUYER_COLORS.sageSoftBg,
    borderRadius: BUYER_RADIUS.md,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  emptyCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 26,
    alignItems: 'center',
    gap: 10,
    ...BUYER_SHADOWS.card,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: BUYER_COLORS.sageSoftBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    marginTop: 6,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.forest,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  card: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 8,
    ...BUYER_SHADOWS.card,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BUYER_RADIUS.pill },
  statusActive: { backgroundColor: BUYER_COLORS.sagePillBg },
  statusPaused: { backgroundColor: BUYER_COLORS.amberBg },
  statusCancelled: { backgroundColor: BUYER_COLORS.errorBg },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  heading: { fontSize: 16, fontWeight: '700', color: BUYER_COLORS.ink },
  label: { fontSize: 12, fontWeight: '700', color: BUYER_COLORS.forest },
  bodyBold: { fontSize: 14.5, fontWeight: '700', color: BUYER_COLORS.ink },
  bodySm: { fontSize: 12.5, color: BUYER_COLORS.ink, flexShrink: 1 },
  tiny: { fontSize: 11, color: BUYER_COLORS.muted, lineHeight: 16 },
  tinyBold: { fontSize: 11, fontWeight: '700', color: BUYER_COLORS.forest },
  muted: { fontSize: 12.5, color: BUYER_COLORS.muted, textAlign: 'center', lineHeight: 18 },
  link: { fontSize: 12, fontWeight: '700', color: BUYER_COLORS.forest },
  execBox: {
    padding: 10,
    borderRadius: BUYER_RADIUS.sm,
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderWidth: 1,
    borderColor: BUYER_COLORS.lineSoft,
    gap: 2,
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', marginTop: 2 },
  secondaryPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
  },
  secondaryPillText: { fontSize: 12, fontWeight: '700', color: BUYER_COLORS.ink },
  smallPrimaryPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.forest,
  },
  smallPrimaryPillText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  dangerPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.errorBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
  },
  dangerPillText: { fontSize: 12, fontWeight: '700', color: BUYER_COLORS.errorText },
  disabledBtn: { opacity: 0.45 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 29, 0.48)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    padding: 18,
    gap: 12,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
  },
  chipSelected: { backgroundColor: BUYER_COLORS.forest, borderColor: BUYER_COLORS.forest },
  chipText: { fontSize: 11.5, fontWeight: '600', color: BUYER_COLORS.ink },
  chipTextSelected: { color: '#FFFFFF' },
  input: {
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    borderRadius: BUYER_RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: BUYER_COLORS.ivorySoft,
    color: BUYER_COLORS.ink,
    fontSize: 13.5,
  },
});
