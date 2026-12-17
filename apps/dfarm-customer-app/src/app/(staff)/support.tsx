import React, { useState } from 'react';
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
import { useAuth } from '../../features/auth/useAuth';
import {
  canAccessStaffModule,
  canReadSupportAnalytics,
} from '../../features/auth/unified/permissions';
import { resolveStaffDataScope } from '../../features/auth/unified/dataScope';
import { canAccessRouteGroup } from '../../features/auth/unified/routeGuard';
import { StaffAccessDeniedView } from '../../components/StaffShellViews';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import {
  customerOperationsService,
  type CustomerSupportTicket,
} from '../../services/operations.service';

export default function StaffSupportInboxScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const dataScope = resolveStaffDataScope(session);
  const hasSupportPermission =
    canAccessRouteGroup(session, '(staff)') &&
    dataScope.isValid &&
    canAccessStaffModule(session?.permissions, 'support');
  const canQuerySupportAnalytics =
    hasSupportPermission &&
    dataScope.isOrganizationWide &&
    canReadSupportAnalytics(session?.permissions);
  const [quickFilter, setQuickFilter] = useState<'ALL' | 'MINE' | 'UNASSIGNED' | 'ESCALATED'>('ALL');
  const [selected, setSelected] = useState<CustomerSupportTicket | null>(null);
  const [replyText, setReplyText] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const ticketsQuery = useQuery({
    queryKey: ['staff-support-inbox', session?.dairyId, quickFilter],
    queryFn: () =>
      customerOperationsService.listSupportTickets({
        assignedToMe: quickFilter === 'MINE',
        unassigned: quickFilter === 'UNASSIGNED',
        escalated: quickFilter === 'ESCALATED',
      }),
    enabled: Boolean(session?.token) && hasSupportPermission,
  });

  const analyticsQuery = useQuery({
    queryKey: ['staff-support-analytics', session?.dairyId],
    queryFn: () => customerOperationsService.getSupportAnalytics(),
    enabled: Boolean(session?.token) && canQuerySupportAnalytics,
  });

  const detailQuery = useQuery({
    queryKey: ['staff-support-detail', selected?.id],
    queryFn: () => customerOperationsService.getSupportTicketDetail(selected!.id),
    enabled: Boolean(selected?.id) && hasSupportPermission,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['staff-support-inbox'] });
    await queryClient.invalidateQueries({ queryKey: ['staff-support-analytics'] });
    await queryClient.invalidateQueries({ queryKey: ['staff-support-detail'] });
  };

  const replyMutation = useMutation({
    mutationFn: () =>
      customerOperationsService.replySupportTicket(selected!.id, replyText.trim(), {
        isInternalNote: isInternal,
        visibilityScope: isInternal ? 'INTERNAL_DAIRY' : 'PUBLIC',
      }),
    onSuccess: async () => {
      setReplyText('');
      setActionError(null);
      await refresh();
    },
    onError: (err: any) => setActionError(err?.message || 'Failed to send reply.'),
  });

  const workflowMutation = useMutation({
    mutationFn: (patch: Parameters<typeof customerOperationsService.updateSupportWorkflow>[1]) =>
      customerOperationsService.updateSupportWorkflow(selected!.id, patch),
    onSuccess: async (tkt) => {
      setActionMsg('');
      setActionError(null);
      setSelected(tkt);
      await refresh();
    },
    onError: (err: any) => setActionError(err?.message || 'Workflow action failed.'),
  });

  const tickets = ticketsQuery.data || [];
  const analytics = analyticsQuery.data || {};
  const active = detailQuery.data?.ticket || selected;

  if (!hasSupportPermission) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StaffAccessDeniedView
          missingContext="helpdesk:read · helpdesk:create · helpdesk:manage"
          onBackHome={() => router.replace('/(staff)' as any)}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader
        title={t('staffSupportTitle')}
        subtitle={session?.centerName || session?.dairyName || t('modSupportTitle')}
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayHeader
          title={t('staffSupportTitle')}
          subtitle={session?.centerName || session?.dairyName || t('supportStaffQueueSubFallback')}
          surface="paper"
          onBack={() => router.replace('/(staff)' as any)}
          rightElement={
            <ClayBadge
              label={t('supportStaffOpenPill', { count: analytics.openCount ?? tickets.length })}
              variant="forest"
            />
          }
        />

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('staffSupportSlaTitle')}</Text>
          {canQuerySupportAnalytics ? (
            <Text style={styles.metaText}>
              {t('supportStaffSlaLine', {
                open: analytics.openCount ?? 0,
                waiting: analytics.waitingForCustomerCount ?? 0,
                escalated: analytics.escalatedCount ?? 0,
                breached: analytics.slaBreachedCount ?? 0,
              })}
            </Text>
          ) : (
            <Text style={styles.metaText}>{t('staffSupportNoAnalyticsPerm')}</Text>
          )}
        </ClayCard>

        <View style={styles.chipRow}>
          {(['ALL', 'MINE', 'UNASSIGNED', 'ESCALATED'] as const).map((tab) => {
            const tabLabel =
              tab === 'ALL'
                ? t('commonAll')
                : tab === 'MINE'
                ? t('supportFilterMine')
                : tab === 'UNASSIGNED'
                ? t('supportFilterUnassigned')
                : t('supportFilterEscalated');
            return (
              <Pressable
                key={tab}
                onPress={() => setQuickFilter(tab)}
                accessibilityRole="button"
                accessibilityLabel={tabLabel}
                style={[styles.chip, quickFilter === tab && styles.chipActive]}
              >
                <Text style={[styles.chipText, quickFilter === tab && styles.chipTextActive]}>
                  {tabLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tickets.length === 0 ? (
          <ClayCard variant="inset" style={{ padding: 16 }}>
            <Text style={styles.metaText}>{t('staffSupportEmptyQueue')}</Text>
          </ClayCard>
        ) : (
          tickets.map((tkt) => (
            <Pressable key={tkt.id} onPress={() => { setSelected(tkt); setActionError(null); }}>
              <ClayCard variant="raised" style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.ticketCode}>#{tkt.ticketNumber}</Text>
                  <ClayBadge label={tkt.status} variant={tkt.status === 'RESOLVED' || tkt.status === 'CLOSED' ? 'success' : 'warning'} />
                </View>
                <Text style={styles.ticketSubject}>{tkt.subject}</Text>
                <Text style={styles.metaSmall}>
                  {tkt.requesterName || t('supportStaffRequesterFallback')} • {tkt.category} • {tkt.priority} • {t('supportStaffAssigneeLabel')}{' '}
                  {tkt.assignedToName || t('supportStaffUnassigned')}
                </Text>
              </ClayCard>
            </Pressable>
          ))
        )}
      </ScrollView>

      <ClayModal
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={active ? `#${active.ticketNumber}` : ''}
        subtitle={active?.subject}
      >
        {active && (
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <ClayBadge label={active.status} variant={active.status === 'RESOLVED' || active.status === 'CLOSED' ? 'success' : 'pending'} />
              <Text style={styles.metaSmall}>
                {t('supportStaffSlaFlagLine', { val: active.slaBreachedFlag ? 'YES' : 'NO' })}
              </Text>
            </View>
            <Text style={styles.metaText}>{active.description}</Text>

            <View style={styles.chipRow}>
              <ClayButton
                title={t('supportAssignToMeBtn')}
                size="sm"
                variant="outline"
                onPress={() =>
                  workflowMutation.mutate({
                    assignedToUserId: session?.customerId || session?.personId,
                    assignedToName: session?.fullName,
                  })
                }
              />
              {!['WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED', 'REJECTED'].includes(active.status) && (
                <ClayButton
                  title={t('supportWaitCustomerBtn')}
                  size="sm"
                  variant="outline"
                  onPress={() => workflowMutation.mutate({ status: 'WAITING_FOR_CUSTOMER' })}
                />
              )}
              {!['RESOLVED', 'CLOSED', 'REJECTED'].includes(active.status) && (
                <ClayButton
                  title={t('supportResolveBtn')}
                  size="sm"
                  onPress={() =>
                    workflowMutation.mutate({
                      status: 'RESOLVED',
                      resolutionSummary: actionMsg.trim() || 'Resolved via staff mobile inbox',
                    })
                  }
                />
              )}
            </View>

            <ClayInput
              label={t('supportStaffEscNoteLabel')}
              placeholder={t('supportStaffEscNotePlaceholder')}
              value={actionMsg}
              onChangeText={setActionMsg}
            />
            {!['RESOLVED', 'CLOSED', 'REJECTED'].includes(active.status) && (
              <ClayButton
                title={t('supportEscalateBtn')}
                size="sm"
                variant="secondary"
                onPress={() =>
                  workflowMutation.mutate({
                    escalate: true,
                    escalationTarget: 'INTERNAL',
                    escalationReason: actionMsg.trim() || 'Escalated for dairy manager review',
                  })
                }
              />
            )}

            {(detailQuery.data?.messages || []).map((m) => (
              <ClayCard key={m.id} variant="inset" style={{ padding: 10 }}>
                <Text style={styles.ticketCode}>
                  {m.authorName || m.senderName} {m.isInternalNote ? `• ${t('supportInternalNoteLabel')}` : ''}
                </Text>
                <Text style={styles.metaText}>{m.message}</Text>
              </ClayCard>
            ))}

            {!['CLOSED', 'REJECTED'].includes(active.status) && (
              <>
                <Pressable onPress={() => setIsInternal((v) => !v)} style={[styles.chip, isInternal && styles.chipActive]}>
                  <Text style={[styles.chipText, isInternal && styles.chipTextActive]}>
                    {isInternal ? t('supportStaffModeInternal') : t('supportStaffModePublic')}
                  </Text>
                </Pressable>
                <ClayInput
                  label={t('supportTabMessages')}
                  placeholder={t('supportReplyPlaceholder')}
                  value={replyText}
                  onChangeText={setReplyText}
                />
                <ClayButton
                  title={
                    replyMutation.isPending
                      ? t('supportSendingBtn')
                      : isInternal
                      ? t('supportStaffSaveInternalBtn')
                      : t('supportStaffSendPublicBtn')
                  }
                  loading={replyMutation.isPending}
                  onPress={() => {
                    if (replyText.trim()) replyMutation.mutate();
                  }}
                />
              </>
            )}
            {actionError && <Text style={styles.errorText}>{actionError}</Text>}
          </View>
        )}
      </ClayModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { padding: 14, gap: 6, backgroundColor: DFARM_COLORS.paper },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  metaText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.muted, lineHeight: 19 },
  metaSmall: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted },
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  ticketCode: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
  ticketSubject: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  errorText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.error, fontWeight: '700' },
});
