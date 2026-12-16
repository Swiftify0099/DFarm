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
import { canAccessStaffModule } from '../../features/auth/unified/permissions';
import { StaffAccessDeniedView } from '../../components/StaffShellViews';
import {
  customerOperationsService,
  type CustomerSupportTicket,
} from '../../services/operations.service';

export default function StaffSupportInboxScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const hasSupportPermission = canAccessStaffModule(session?.permissions, 'support');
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
    enabled: Boolean(session?.token) && hasSupportPermission,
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
      <ClayHeader
        title="Staff Support Inbox"
        subtitle={session?.centerName || session?.dairyName || 'Center Support Queue'}
        surface="paper"
        onBack={() => router.replace('/(staff)' as any)}
        rightElement={<ClayBadge label={`${analytics.openCount ?? tickets.length} Open`} variant="forest" />}
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>Service &amp; SLA Snapshot</Text>
          <Text style={styles.metaText}>
            Open: {analytics.openCount ?? 0} • Waiting Customer: {analytics.waitingForCustomerCount ?? 0} • Escalated:{' '}
            {analytics.escalatedCount ?? 0} • SLA Breached: {analytics.slaBreachedCount ?? 0}
          </Text>
        </ClayCard>

        <View style={styles.chipRow}>
          {(['ALL', 'MINE', 'UNASSIGNED', 'ESCALATED'] as const).map((tab) => (
            <Pressable
              key={tab}
              onPress={() => setQuickFilter(tab)}
              style={[styles.chip, quickFilter === tab && styles.chipActive]}
            >
              <Text style={[styles.chipText, quickFilter === tab && styles.chipTextActive]}>{tab}</Text>
            </Pressable>
          ))}
        </View>

        {tickets.length === 0 ? (
          <ClayCard variant="inset" style={{ padding: 16 }}>
            <Text style={styles.metaText}>No tickets in your authorized queue.</Text>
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
                  {tkt.requesterName || 'Requester'} • {tkt.category} • {tkt.priority} • Assignee:{' '}
                  {tkt.assignedToName || 'Unassigned'}
                </Text>
              </ClayCard>
            </Pressable>
          ))
        )}
      </ScrollView>

      <ClayModal
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={active ? `#${active.ticketNumber}` : 'Ticket'}
        subtitle={active?.subject}
      >
        {active && (
          <View style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <ClayBadge label={active.status} variant={active.status === 'RESOLVED' || active.status === 'CLOSED' ? 'success' : 'pending'} />
              <Text style={styles.metaSmall}>SLA Breached: {active.slaBreachedFlag ? 'YES' : 'NO'}</Text>
            </View>
            <Text style={styles.metaText}>{active.description}</Text>

            <View style={styles.chipRow}>
              <ClayButton
                title="Assign to Me"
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
                  title="Wait Customer"
                  size="sm"
                  variant="outline"
                  onPress={() => workflowMutation.mutate({ status: 'WAITING_FOR_CUSTOMER' })}
                />
              )}
              {!['RESOLVED', 'CLOSED', 'REJECTED'].includes(active.status) && (
                <ClayButton
                  title="Resolve"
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
              label="Escalation / Resolution Note"
              placeholder="Optional note when escalating or resolving..."
              value={actionMsg}
              onChangeText={setActionMsg}
            />
            {!['RESOLVED', 'CLOSED', 'REJECTED'].includes(active.status) && (
              <ClayButton
                title="Escalate Internal"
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
                  {m.authorName || m.senderName} {m.isInternalNote ? '• INTERNAL NOTE' : ''}
                </Text>
                <Text style={styles.metaText}>{m.message}</Text>
              </ClayCard>
            ))}

            {!['CLOSED', 'REJECTED'].includes(active.status) && (
              <>
                <Pressable onPress={() => setIsInternal((v) => !v)} style={[styles.chip, isInternal && styles.chipActive]}>
                  <Text style={[styles.chipText, isInternal && styles.chipTextActive]}>
                    {isInternal ? 'Mode: Internal Staff Note (Hidden from Farmer)' : 'Mode: Public Reply (Tap to switch to Internal)'}
                  </Text>
                </Pressable>
                <ClayInput label="Message" placeholder="Write response..." value={replyText} onChangeText={setReplyText} />
                <ClayButton
                  title={replyMutation.isPending ? 'Posting...' : isInternal ? 'Save Internal Note' : 'Send Public Reply'}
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
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { padding: 14, gap: 6 },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.primaryText },
  metaText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.secondaryText, lineHeight: 19 },
  metaSmall: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.secondaryText },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
    backgroundColor: DFARM_COLORS.paper,
  },
  chipActive: { backgroundColor: DFARM_COLORS.primaryOrange, borderColor: DFARM_COLORS.primaryOrange },
  chipText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.secondaryText },
  chipTextActive: { color: '#FFFFFF' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  ticketCode: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.primaryOrange },
  ticketSubject: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.primaryText },
  errorText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.error, fontWeight: '700' },
});
