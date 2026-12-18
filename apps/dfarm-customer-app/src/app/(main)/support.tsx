import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayBadge,
  ClayButton,
  ClayHeader,
  ClayModal,
  ClayInput,
} from '../../design-system';
import { OfflineSensitiveNoticeBanner } from '../../components/BusinessOperationFeedback';
import { useAuth } from '../../features/auth/useAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  customerOperationsService,
  type CustomerSupportTicket,
} from '../../services/operations.service';

const CATEGORIES = [
  'BILLING_PAYMENTS',
  'ADVANCES_LEDGER',
  'BONUS_INCENTIVES',
  'QUALITY_TESTING',
  'COLLECTION_HARDWARE',
  'GENERAL',
] as const;

const SUBCATEGORIES: Record<string, string[]> = {
  BILLING_PAYMENTS: ['RATE_CALCULATION', 'BILL_DEDUCTION', 'BANK_PAYOUT_DELAY'],
  ADVANCES_LEDGER: ['ADVANCE_REQUEST', 'RECOVERY_SCHEDULE'],
  BONUS_INCENTIVES: ['ELIGIBILITY_CRITERIA', 'PAYOUT_MISSING'],
  QUALITY_TESTING: ['FAT_READING', 'SNF_READING', 'SAMPLE_DISPUTE'],
  COLLECTION_HARDWARE: ['WEIGH_SCALE', 'ANALYZER_CALIBRATION'],
  GENERAL: ['OTHER_SUPPORT'],
};

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  if (typeof globalThis.btoa === 'function') {
    return globalThis.btoa(bin);
  }
  return '';
}

function getTicketBadgeVariant(status: string): 'success' | 'warning' | 'error' | 'pending' {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'success';
  if (status === 'REJECTED' || status === 'ESCALATED') return 'error';
  if (status === 'WAITING_FOR_CUSTOMER') return 'warning';
  return 'pending';
}

export default function FarmerSupportScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { locale, t } = useCustomerTranslation();

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'IN_PROGRESS' | 'WAITING_FOR_CUSTOMER' | 'RESOLVED' | 'CLOSED'>('ALL');
  const [selectedTicket, setSelectedTicket] = useState<CustomerSupportTicket | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<'MESSAGES' | 'HISTORY'>('MESSAGES');

  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('BILLING_PAYMENTS');
  const [subcategory, setSubcategory] = useState('RATE_CALCULATION');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [replyText, setReplyText] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [kbSearch, setKbSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ticketsQuery = useQuery({
    queryKey: ['farmer-support-tickets', session?.dairyId, statusFilter],
    queryFn: () => customerOperationsService.listSupportTickets({ status: statusFilter }),
    enabled: Boolean(session?.token),
  });

  const kbQuery = useQuery({
    queryKey: ['farmer-support-kb', session?.dairyId, kbSearch],
    queryFn: () => customerOperationsService.listKbArticles(undefined, kbSearch.trim() || undefined),
    enabled: Boolean(session?.token) && kbOpen,
  });

  const detailQuery = useQuery({
    queryKey: ['farmer-support-ticket', selectedTicket?.id],
    queryFn: () => customerOperationsService.getSupportTicketDetail(selectedTicket!.id),
    enabled: Boolean(selectedTicket?.id),
  });

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['farmer-support-tickets'] });
    await queryClient.invalidateQueries({ queryKey: ['farmer-support-ticket'] });
    await queryClient.invalidateQueries({ queryKey: ['customer-support-tickets'] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (subject.trim().length < 3) throw new Error('Subject must be at least 3 characters.');
      if (description.trim().length < 5) throw new Error('Description must be at least 5 characters.');
      const tkt = await customerOperationsService.createSupportTicket({
        category,
        subcategory,
        priority,
        subject: subject.trim(),
        description: description.trim(),
        attachmentNames: evidenceNote.trim() ? ['farmer-receipt-note.txt'] : [],
      });
      if (evidenceNote.trim()) {
        const b64 = encodeUtf8Base64(evidenceNote.trim());
        if (b64) {
          await customerOperationsService.uploadSupportAttachment(tkt.id, {
            filename: 'farmer-receipt-note.txt',
            mimeType: 'text/plain',
            contentBase64: b64,
            isInternalOnly: false,
          });
        }
      }
      return tkt;
    },
    onSuccess: async (tkt) => {
      setCreateOpen(false);
      setSubject('');
      setDescription('');
      setEvidenceNote('');
      setErrorMsg(null);
      await refreshAll();
      setSelectedTicket(tkt);
    },
    onError: (err: any) => setErrorMsg(err?.message || 'Unable to submit support ticket.'),
  });

  const replyMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTicket || !replyText.trim()) return;
      return customerOperationsService.replySupportTicket(selectedTicket.id, replyText.trim());
    },
    onSuccess: async () => {
      setReplyText('');
      await refreshAll();
    },
    onError: (err: any) => setErrorMsg(err?.message || 'Unable to send reply.'),
  });

  const closeMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTicket) return;
      return customerOperationsService.closeSupportTicket(selectedTicket.id, 'Farmer confirmed resolution');
    },
    onSuccess: async () => {
      await refreshAll();
    },
    onError: (err: any) => setErrorMsg(err?.message || 'Unable to close ticket.'),
  });

  const reopenMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTicket) return;
      if (reopenReason.trim().length < 3) throw new Error('Reopen reason (min 3 characters) is required.');
      return customerOperationsService.reopenSupportTicket(selectedTicket.id, reopenReason.trim());
    },
    onSuccess: async () => {
      setReopenOpen(false);
      setReopenReason('');
      setErrorMsg(null);
      await refreshAll();
    },
    onError: (err: any) => setErrorMsg(err?.message || 'Unable to reopen ticket.'),
  });

  const tickets = ticketsQuery.data || [];
  const activeTicket = detailQuery.data?.ticket || selectedTicket;
  const openCount = useMemo(
    () => tickets.filter((tk) => !['RESOLVED', 'CLOSED', 'REJECTED'].includes(tk.status)).length,
    [tickets]
  );

  const resolveSupportStatusLabel = (st: string): string => {
    switch (st) {
      case 'ALL':
        return t('commonAll');
      case 'OPEN':
        return t('supportStatusOpen');
      case 'IN_PROGRESS':
        return t('supportStatusInProgress');
      case 'WAITING_FOR_CUSTOMER':
        return t('supportStatusWaitingCust');
      case 'ESCALATED':
        return t('supportStatusEscalated');
      case 'RESOLVED':
        return t('supportStatusResolved');
      case 'CLOSED':
        return t('supportStatusClosed');
      default:
        return st.replace(/_/g, ' ');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('supportHeading')}
        subtitle={session?.dairyName || t('supportSubtitleDesk')}
        onBack={() => router.back()}
        rightElement={<ClayBadge label={t('supportActiveTicketsBadge', { count: openCount })} variant="brass" />}
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <OfflineSensitiveNoticeBanner />
        <ClayCard variant="raised" style={styles.heroCard}>
          <Text style={styles.sectionTitle}>{t('supportHeroCenterTitle')}</Text>
          <Text style={styles.metaText}>
            {t('supportHeroCenterDesc')}
          </Text>
          <View style={styles.btnRow}>
            <ClayButton
              title={t('createTicket')}
              onPress={() => {
                setErrorMsg(null);
                setCreateOpen(true);
              }}
              size="md"
              style={{ flex: 1 }}
            />
            <ClayButton
              title={t('viewFaq')}
              variant="outline"
              onPress={() => setKbOpen(true)}
              size="md"
              style={{ flex: 1 }}
            />
          </View>
        </ClayCard>

        <View style={styles.chipRow}>
          {(['ALL', 'OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'] as const).map((st) => (
            <Pressable
              key={st}
              onPress={() => setStatusFilter(st)}
              style={[styles.chip, statusFilter === st && styles.chipActive]}
            >
              <Text style={[styles.chipText, statusFilter === st && styles.chipTextActive]}>
                {resolveSupportStatusLabel(st)}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>
          {t('supportMyTicketsHeading', { count: tickets.length })}
        </Text>
        {tickets.length === 0 ? (
          <ClayCard variant="inset" style={{ padding: 16 }}>
            <Text style={styles.metaText}>{t('supportNoTicketsFilter')}</Text>
          </ClayCard>
        ) : (
          tickets.map((tkt) => (
            <Pressable
              key={tkt.id}
              onPress={() => {
                setSelectedTicket(tkt);
                setDetailTab('MESSAGES');
                setErrorMsg(null);
              }}
            >
              <ClayCard variant="raised" style={styles.ticketCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.ticketCode}>#{tkt.ticketNumber}</Text>
                  <ClayBadge
                    label={resolveSupportStatusLabel(tkt.status)}
                    variant={getTicketBadgeVariant(tkt.status)}
                  />
                </View>
                <Text style={styles.ticketSubject}>{tkt.subject}</Text>
                <Text style={styles.metaSmall}>
                  {tkt.category}
                  {tkt.subcategory ? ` / ${tkt.subcategory}` : ''} • {t('supportPriorityPrefix')} {tkt.priority}
                  {tkt.slaPausedAt ? ` • ${t('supportSlaPausedTag')}` : ''}
                </Text>
              </ClayCard>
            </Pressable>
          ))
        )}
      </ScrollView>

      {/* Create Ticket Modal */}
      <ClayModal
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('createTicket')}
        subtitle={t('supportCreateSubtitle')}
      >
        <View style={{ gap: 10 }}>
          <View style={styles.chipRow}>
            {CATEGORIES.map((c) => (
              <Pressable
                key={c}
                onPress={() => {
                  setCategory(c);
                  setSubcategory((SUBCATEGORIES[c] || ['OTHER'])[0]!);
                }}
                style={[styles.chip, category === c && styles.chipActive]}
              >
                <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.chipRow}>
            {(SUBCATEGORIES[category] || []).map((sc) => (
              <Pressable
                key={sc}
                onPress={() => setSubcategory(sc)}
                style={[styles.chip, subcategory === sc && styles.chipActive]}
              >
                <Text style={[styles.chipText, subcategory === sc && styles.chipTextActive]}>{sc}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.chipRow}>
            {(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const).map((p) => (
              <Pressable
                key={p}
                onPress={() => setPriority(p)}
                style={[styles.chip, priority === p && styles.chipActive]}
              >
                <Text style={[styles.chipText, priority === p && styles.chipTextActive]}>{p}</Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label={t('supportCreateSubjectLabel')}
            placeholder={t('supportSubjectPlaceholder')}
            value={subject}
            onChangeText={setSubject}
          />
          <ClayInput
            label={t('supportCreateDescLabel')}
            placeholder={t('supportDescPlaceholder')}
            value={description}
            onChangeText={setDescription}
            multiline
          />
          <ClayInput
            label={t('supportEvidenceNoteLabel')}
            placeholder={t('supportEvidenceNotePlaceholder')}
            value={evidenceNote}
            onChangeText={setEvidenceNote}
          />
          {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
          <ClayButton
            title={createMutation.isPending ? t('commonSubmitting') : t('supportCreateSubmitBtn')}
            loading={createMutation.isPending}
            onPress={() => createMutation.mutate()}
          />
        </View>
      </ClayModal>

      {/* KB & FAQ Modal */}
      <ClayModal
        visible={kbOpen}
        onClose={() => setKbOpen(false)}
        title={t('viewFaq')}
        subtitle={t('supportKbModalSub')}
      >
        <View style={{ gap: 10 }}>
          <ClayInput
            placeholder={t('supportKbSearchPlaceholder')}
            value={kbSearch}
            onChangeText={setKbSearch}
          />
          {(kbQuery.data || []).map((art) => (
            <ClayCard key={art.id} variant="inset" style={{ padding: 12 }}>
              <Text style={styles.ticketSubject}>
                {locale === 'mr' ? art.titleMr || art.title : art.title}
              </Text>
              <Text style={styles.metaText}>
                {locale === 'mr' ? art.bodyMr || art.content : art.content}
              </Text>
            </ClayCard>
          ))}
        </View>
      </ClayModal>

      {/* Ticket Detail, Conversation, Reopen/Close & History Modal */}
      <ClayModal
        visible={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        title={activeTicket ? `#${activeTicket.ticketNumber}` : ''}
        subtitle={activeTicket?.subject}
      >
        {activeTicket && (
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <ClayBadge
                label={resolveSupportStatusLabel(activeTicket.status)}
                variant={getTicketBadgeVariant(activeTicket.status)}
              />
              <Text style={styles.metaSmall}>
                {t('supportPriorityPrefix')} {activeTicket.priority}
              </Text>
            </View>
            <Text style={styles.metaText}>{activeTicket.description}</Text>

            {(detailQuery.data?.attachments || []).length > 0 && (
              <ClayCard variant="inset" style={{ padding: 10 }}>
                <Text style={styles.ticketCode}>
                  {t('supportAttachmentsTitle', { count: detailQuery.data?.attachments.length || 0 })}
                </Text>
                {(detailQuery.data?.attachments || []).map((att) => (
                  <Text key={att.id} style={styles.metaSmall}>
                    • {att.originalFilename} ({att.validationState})
                  </Text>
                ))}
              </ClayCard>
            )}

            <View style={styles.btnRow}>
              <ClayButton
                title={t('supportTabMessages')}
                variant={detailTab === 'MESSAGES' ? 'primary' : 'outline'}
                size="sm"
                onPress={() => setDetailTab('MESSAGES')}
                style={{ flex: 1 }}
              />
              <ClayButton
                title={t('supportTabHistory')}
                variant={detailTab === 'HISTORY' ? 'primary' : 'outline'}
                size="sm"
                onPress={() => setDetailTab('HISTORY')}
                style={{ flex: 1 }}
              />
            </View>

            {detailTab === 'MESSAGES' ? (
              <View style={{ gap: 8 }}>
                {(detailQuery.data?.messages || []).map((m) => (
                  <ClayCard key={m.id} variant="inset" style={{ padding: 10 }}>
                    <Text style={styles.ticketCode}>
                      {m.senderName || m.authorName || t('supportSubtitleDesk')}
                    </Text>
                    <Text style={styles.metaText}>{m.message}</Text>
                  </ClayCard>
                ))}
                {!['CLOSED', 'REJECTED'].includes(activeTicket.status) && (
                  <>
                    <ClayInput
                      label={t('supportPublicReplyLabel')}
                      placeholder={t('supportReplyPlaceholder')}
                      value={replyText}
                      onChangeText={setReplyText}
                    />
                    <ClayButton
                      title={replyMutation.isPending ? t('supportSendingBtn') : t('supportSendReplyBtn')}
                      loading={replyMutation.isPending}
                      onPress={() => replyMutation.mutate()}
                    />
                  </>
                )}
              </View>
            ) : (
              <View style={{ gap: 6 }}>
                {(detailQuery.data?.history || []).map((h) => (
                  <ClayCard key={h.id} variant="inset" style={{ padding: 8 }}>
                    <Text style={styles.ticketCode}>
                      {h.eventType} {h.toStatus ? `-> ${h.toStatus}` : ''}
                    </Text>
                    <Text style={styles.metaSmall}>
                      {h.actorName} ({h.actorRole}) {h.reason ? `• ${h.reason}` : ''}
                    </Text>
                  </ClayCard>
                ))}
              </View>
            )}

            {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

            <View style={styles.btnRow}>
              {['RESOLVED', 'OPEN', 'WAITING_FOR_CUSTOMER'].includes(activeTicket.status) && (
                <ClayButton
                  title={t('supportCloseConfirmBtn')}
                  variant="secondary"
                  size="sm"
                  loading={closeMutation.isPending}
                  onPress={() => closeMutation.mutate()}
                  style={{ flex: 1 }}
                />
              )}
              {['RESOLVED', 'CLOSED'].includes(activeTicket.status) && (
                <ClayButton
                  title={t('supportReopenBtn')}
                  variant="outline"
                  size="sm"
                  onPress={() => {
                    setErrorMsg(null);
                    setReopenOpen(true);
                  }}
                  style={{ flex: 1 }}
                />
              )}
            </View>
          </View>
        )}
      </ClayModal>

      {/* Reopen Reason Modal */}
      <ClayModal
        visible={reopenOpen}
        onClose={() => setReopenOpen(false)}
        title={t('supportReopenModalTitle')}
        subtitle={t('supportReopenModalSub')}
      >
        <View style={{ gap: 10 }}>
          <ClayInput
            label={t('supportReopenReasonLabel')}
            placeholder={t('supportReopenReasonPlaceholder')}
            value={reopenReason}
            onChangeText={setReopenReason}
          />
          {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
          <ClayButton
            title={reopenMutation.isPending ? t('supportReopeningBtn') : t('supportConfirmReopenBtn')}
            loading={reopenMutation.isPending}
            onPress={() => reopenMutation.mutate()}
          />
        </View>
      </ClayModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  heroCard: { padding: 16, gap: 10 },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  metaText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.muted, lineHeight: 19 },
  metaSmall: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    minHeight: 34,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.forest },
  chipText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.muted },
  chipTextActive: { color: '#FFFFFF' },
  ticketCard: { padding: 14, gap: 4 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  ticketCode: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
  ticketSubject: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  errorText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.error, fontWeight: '700' },
});
