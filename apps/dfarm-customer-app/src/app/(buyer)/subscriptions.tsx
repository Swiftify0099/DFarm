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
    queryKey: ['buyerHomeCatalog', session?.dairyId],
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
      const chosen = productOptions.find((p) => `${p.ownershipType}:${p.id}` === selectedProductKey) || productOptions[0];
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
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <Text style={styles.title}>Subscriptions</Text>
        <Pressable onPress={() => setCreateOpen(true)} style={styles.addBtn}>
          <Text style={styles.addBtnText}>+ New</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <ClayCard variant="inset" style={styles.noticeBox}>
          <Text style={styles.tiny}>
            Scheduled subscriptions generate real seller orders on due dates when the seller enables subscriptions and serves your PIN code. Payment is COD per delivery because recurring online mandates are not configured.
          </Text>
        </ClayCard>

        {feedback && (
          <ClayCard variant="inset" style={styles.feedbackCard}>
            <Text style={styles.bodySm}>{feedback}</Text>
            <Pressable onPress={() => setFeedback(null)}>
              <Text style={styles.link}>Dismiss</Text>
            </Pressable>
          </ClayCard>
        )}

        {subsQuery.isLoading ? (
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
        ) : subscriptions.length === 0 ? (
          <ClayCard variant="raised" style={styles.emptyCard}>
            <Text style={styles.emoji}>📅</Text>
            <ClayBadge label="No Active Plans" variant="brass" />
            <Text style={styles.heading}>No subscriptions yet</Text>
            <Text style={styles.muted}>
              Set up Daily, Alternate Days, or Weekly milk and product deliveries with pause, resume, and skip-date controls.
            </Text>
            <ClayButton title="Create Subscription" variant="primary" size="md" onPress={() => setCreateOpen(true)} />
          </ClayCard>
        ) : (
          subscriptions.map((sub) => (
            <ClayCard key={sub.id} variant="raised" style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.bodyBold}>{sub.productName}</Text>
                  <Text style={styles.tiny}>
                    {sub.subscriptionRef} · {sub.sellerName}
                  </Text>
                </View>
                <ClayBadge
                  label={sub.status}
                  variant={sub.status === 'ACTIVE' ? 'forest' : sub.status === 'PAUSED' ? 'brass' : 'error'}
                />
              </View>
              <Text style={styles.bodySm}>
                {sub.quantity} {sub.unit} · {sub.frequency.replace(/_/g, ' ')} · Next run: {sub.nextRunDate}
              </Text>
              <Text style={styles.tiny}>Payment: {sub.paymentMethod} per delivery</Text>
              {sub.skippedDates.length > 0 && (
                <Text style={styles.tiny}>Skipped dates: {sub.skippedDates.join(', ')}</Text>
              )}

              {sub.executions.length > 0 && (
                <View style={styles.execBox}>
                  <Text style={styles.tinyBold}>Recent Runs</Text>
                  {sub.executions.slice(0, 5).map((e) => (
                    <Text key={e.id} style={styles.tiny}>
                      {e.scheduledDate}: {e.executionStatus}
                      {e.failureReason ? ` (${e.failureReason})` : ''}
                    </Text>
                  ))}
                </View>
              )}

              {sub.status !== 'CANCELLED' && (
                <View style={styles.actionsRow}>
                  {sub.status === 'ACTIVE' ? (
                    <ClayButton
                      title="Pause"
                      variant="secondary"
                      size="sm"
                      onPress={() => statusMutation.mutate({ id: sub.id, action: 'pause' })}
                    />
                  ) : (
                    <ClayButton
                      title="Resume"
                      variant="primary"
                      size="sm"
                      onPress={() => statusMutation.mutate({ id: sub.id, action: 'resume' })}
                    />
                  )}
                  <ClayButton
                    title="Skip Date"
                    variant="secondary"
                    size="sm"
                    onPress={() => {
                      setSkipTarget(sub);
                      setSkipDate(sub.nextRunDate || defaultStartDate());
                    }}
                  />
                  <ClayButton
                    title="Cancel"
                    variant="danger"
                    size="sm"
                    onPress={() => statusMutation.mutate({ id: sub.id, action: 'cancel' })}
                  />
                </View>
              )}
            </ClayCard>
          ))
        )}
      </ScrollView>

      {/* Create Subscription Modal */}
      <Modal visible={createOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ClayCard variant="raised" style={styles.modalCard}>
            <Text style={styles.heading}>New Subscription</Text>
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 10 }}>
              <Text style={styles.label}>Select Product</Text>
              {productOptions.length === 0 ? (
                <Text style={styles.muted}>Loading available products…</Text>
              ) : (
                <View style={styles.chipWrap}>
                  {productOptions.slice(0, 12).map((p) => {
                    const key = `${p.ownershipType}:${p.id}`;
                    const selected = (selectedProductKey || `${productOptions[0]?.ownershipType}:${productOptions[0]?.id}`) === key;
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
                <ClayButton title="Add Delivery Address" variant="secondary" size="sm" onPress={() => { setCreateOpen(false); router.push('/(buyer)/addresses' as any); }} />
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
              <ClayButton title="Cancel" variant="secondary" size="sm" onPress={() => setCreateOpen(false)} />
              <ClayButton
                title={createMutation.isPending ? 'Saving…' : 'Start Plan (COD)'}
                variant="primary"
                size="sm"
                disabled={createMutation.isPending || !activeAddressId || productOptions.length === 0}
                onPress={() => createMutation.mutate()}
              />
            </View>
          </ClayCard>
        </View>
      </Modal>

      {/* Skip Date Modal */}
      <Modal visible={Boolean(skipTarget)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <ClayCard variant="raised" style={styles.modalCard}>
            <Text style={styles.heading}>Skip Delivery Date</Text>
            <Text style={styles.muted}>Enter date to skip (YYYY-MM-DD):</Text>
            <TextInput style={styles.input} value={skipDate} onChangeText={setSkipDate} placeholder="YYYY-MM-DD" />
            <View style={styles.actionsRow}>
              <ClayButton title="Cancel" variant="secondary" size="sm" onPress={() => setSkipTarget(null)} />
              <ClayButton
                title="Confirm Skip"
                variant="primary"
                size="sm"
                disabled={skipMutation.isPending}
                onPress={() => skipTarget && skipMutation.mutate({ id: skipTarget.id, date: skipDate.trim() })}
              />
            </View>
          </ClayCard>
        </View>
      </Modal>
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
  addBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.forest,
  },
  addBtnText: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.ivory },
  title: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.forest },
  content: { padding: 14, paddingBottom: 110, gap: 12 },
  noticeBox: { padding: 12 },
  feedbackCard: { padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  emptyCard: { padding: 22, alignItems: 'center', gap: 10 },
  card: { padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  emoji: { fontSize: 40 },
  heading: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  label: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
  bodyBold: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  bodySm: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.ink },
  tiny: { fontSize: 11, color: DFARM_COLORS.muted, lineHeight: 16 },
  tinyBold: { fontSize: 11, fontWeight: '800', color: DFARM_COLORS.forest },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, textAlign: 'center', lineHeight: 18 },
  link: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.evergreen },
  execBox: {
    padding: 8,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    gap: 2,
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 18 },
  modalCard: { padding: 16, gap: 12 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  chipSelected: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.forest },
  chipText: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  chipTextSelected: { color: DFARM_COLORS.ivory },
  input: {
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.md,
    padding: 10,
    backgroundColor: '#FFFFFF',
    color: DFARM_COLORS.ink,
  },
});
