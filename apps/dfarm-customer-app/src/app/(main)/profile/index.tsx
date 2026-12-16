import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  DFARM_RADIUS,
  ClayCard,
  ClayBadge,
  ClayButton,
  ClayHeader,
  ClayModal,
  ClayInput,
} from '../../../design-system';
import { useProfile } from '../../../features/profile/useProfile';
import { useAuth } from '../../../features/auth/useAuth';
import { useCustomerTranslation } from '../../../features/i18n/useCustomerLanguage';
import {
  customerOperationsService,
  type CustomerSupportTicket,
} from '../../../services/operations.service';
import { BiometricSuccessBadge } from '../../../assets/vectors/BiometricAssets';
import { DairyCenterIcon } from '../../../assets/vectors/LocationAssets';
import { useUnifiedAuth } from '../../../features/auth/unified/useUnifiedAuth';
import { useMobileDevices } from '../../../features/devices/useMobileDevices';
import { ContextSwitchModal } from '../../../components/ContextSwitchModal';

export default function ProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile } = useProfile();
  const { logout, session, memberships } = useAuth();
  const { availableContexts } = useUnifiedAuth({ enableContextsQuery: Boolean(session?.token) });
  const { activeDevices, unreadAlertsCount } = useMobileDevices(Boolean(session?.token));
  const { locale, setLocale, t } = useCustomerTranslation();
  const [contextModalOpen, setContextModalOpen] = useState(false);

  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<CustomerSupportTicket | null>(null);
  const [category, setCategory] = useState<'COLLECTION_HARDWARE' | 'BILLING_PAYMENTS' | 'ADVANCES_LEDGER' | 'ACCOUNT_ACCESS' | 'GENERAL'>('BILLING_PAYMENTS');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [replyText, setReplyText] = useState('');
  const [ticketError, setTicketError] = useState<string | null>(null);

  const ticketsQuery = useQuery({
    queryKey: ['customer-support-tickets', session?.dairyId],
    queryFn: () => customerOperationsService.listSupportTickets(),
    enabled: Boolean(session?.token),
  });

  const kbQuery = useQuery({
    queryKey: ['customer-support-kb', session?.dairyId],
    queryFn: () => customerOperationsService.listKbArticles(),
    enabled: Boolean(session?.token) && faqModalOpen,
  });

  const ticketDetailQuery = useQuery({
    queryKey: ['customer-support-ticket', selectedTicket?.id],
    queryFn: () => customerOperationsService.getSupportTicketDetail(selectedTicket!.id),
    enabled: Boolean(selectedTicket?.id),
  });

  const createTicketMutation = useMutation({
    mutationFn: async () => {
      if (!subject.trim() || subject.trim().length < 3) {
        throw new Error('Please enter a subject (minimum 3 characters).');
      }
      if (!description.trim() || description.trim().length < 5) {
        throw new Error('Please enter a detailed description (minimum 5 characters).');
      }
      return customerOperationsService.createSupportTicket({
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
      });
    },
    onSuccess: async () => {
      setTicketModalOpen(false);
      setSubject('');
      setDescription('');
      setTicketError(null);
      await queryClient.invalidateQueries({ queryKey: ['customer-support-tickets'] });
    },
    onError: (err: any) => {
      setTicketError(err?.message || 'Failed to submit support ticket.');
    },
  });

  const replyMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTicket || !replyText.trim()) return;
      return customerOperationsService.replySupportTicket(selectedTicket.id, replyText.trim());
    },
    onSuccess: async () => {
      setReplyText('');
      await queryClient.invalidateQueries({ queryKey: ['customer-support-ticket', selectedTicket?.id] });
    },
  });

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  const initialLetter = profile?.fullName ? profile.fullName.trim().charAt(0).toUpperCase() : 'P';
  const tickets = ticketsQuery.data || [];

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('profileTitle')}
        subtitle={t('profileSubtitle')}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Farmer Identity Card */}
        <ClayCard variant="raised" style={styles.profileCard}>
          <View style={styles.avatarRow}>
            <View style={styles.avatarCircle}>
              <View pointerEvents="none" style={styles.specular} />
              <Text style={styles.avatarText}>{initialLetter}</Text>
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.farmerName}>
                {profile?.fullName || 'DFarm Registered Producer'}
              </Text>
              {profile?.mobileNumber && (
                <Text style={styles.farmerPhone}>{profile.mobileNumber}</Text>
              )}
              <ClayBadge label="Verified Producer" variant="success" />
            </View>
          </View>

          <View style={styles.metaBox}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Customer ID</Text>
              <Text style={styles.metaValueMono} numberOfLines={1}>
                {profile?.id || 'Active'}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Affiliated Dairy</Text>
              <Text style={styles.metaValue}>
                {profile?.dairyName || 'Cooperative Milk Center'}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Village</Text>
              <Text style={styles.metaValue}>{profile?.village || '—'}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Supply Animals</Text>
              <Text style={styles.metaValue}>
                {profile?.milkSupplyType === 'COW'
                  ? 'Cow (गाय)'
                  : profile?.milkSupplyType === 'BUFFALO'
                  ? 'Buffalo (म्हैस)'
                  : 'Cow & Buffalo (दोन्ही)'}
              </Text>
            </View>
          </View>
        </ClayCard>

        {/* Multi-Dairy Memberships Card */}
        <ClayCard variant="raised" style={styles.settingsCard}>
          <View style={styles.bioHeader}>
            <View style={styles.bioTitleRow}>
              <DairyCenterIcon size={24} />
              <Text style={styles.sectionTitle}>Dairy Memberships / डेअरी खाती</Text>
            </View>
            <ClayBadge
              label={`${memberships?.length || 1} Registered`}
              variant="forest"
            />
          </View>
          <Text style={styles.bioDescription}>
            Active: {profile?.dairyName || session?.dairyName || 'Cooperative Milk Center'}. Each dairy has an isolated passbook, ledger, and approval lifecycle.
          </Text>
          <View style={styles.bioActionRow}>
            <ClayButton
              title="Switch Dairy / डेअरी बदला"
              onPress={() => router.push('/(auth)/select-dairy')}
              variant="secondary"
              size="md"
              style={styles.bioBtn}
            />
            <ClayButton
              title="+ Add New Dairy"
              onPress={() => router.push('/(onboarding)/dairy-discovery')}
              variant="outline"
              size="md"
              style={styles.bioBtn}
            />
          </View>
        </ClayCard>

        {/* Biometrics & Diagnostics Management */}
        <ClayCard variant="highlight" style={styles.bioCard}>
          <View style={styles.bioHeader}>
            <View style={styles.bioTitleRow}>
              <BiometricSuccessBadge size={28} />
              <Text style={styles.sectionTitle}>Face Biometrics</Text>
            </View>
            <ClayBadge
              label={profile?.biometricStatus?.version || 'YuNet + SFace INT8'}
              variant="sage"
            />
          </View>

          <Text style={styles.bioDescription}>
            Your facial biometric template is enrolled and encrypted using OpenCV YuNet (Face
            Detection) and SFace INT8 (128-D Feature Extraction) for contactless collection.
          </Text>

          <View style={styles.bioActionRow}>
            <ClayButton
              title="Test Face Sensor"
              onPress={() => router.push('/(main)/profile/diagnostics')}
              variant="secondary"
              size="md"
              style={styles.bioBtn}
            />

            <ClayButton
              title="Update Biometrics"
              onPress={() => router.push('/(main)/profile/update-face')}
              variant="outline"
              size="md"
              style={styles.bioBtn}
            />
          </View>
        </ClayCard>

        {/* Bank Beneficiary Details Card */}
        <ClayCard variant="raised" style={styles.settingsCard}>
          <View style={styles.bioHeader}>
            <Text style={styles.sectionTitle}>Bank Beneficiary / बँक खाते</Text>
            <ClayBadge
              label={
                profile?.bankDetails?.accountNumber || profile?.bankDetails?.accountNumberMask
                  ? 'Details Submitted'
                  : 'Action Required'
              }
              variant={
                profile?.bankDetails?.accountNumber || profile?.bankDetails?.accountNumberMask
                  ? 'success'
                  : 'brass'
              }
            />
          </View>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>Bank Name</Text>
            <Text style={styles.settingValue}>
              {profile?.bankDetails?.bankName || 'Not Registered'}
            </Text>
          </View>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>Account Number</Text>
            <Text style={styles.settingValueMono}>
              {profile?.bankDetails?.accountNumberMask ||
                (profile?.bankDetails?.accountNumber
                  ? (String(profile.bankDetails.accountNumber).startsWith('XXXX')
                      ? profile.bankDetails.accountNumber
                      : `XXXX-XXXX-${String(profile.bankDetails.accountNumber).slice(-4)}`)
                  : 'Not Provided')}
            </Text>
          </View>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>IFSC Code</Text>
            <Text style={styles.settingValueMono}>
              {profile?.bankDetails?.ifscCode || 'Not Provided'}
            </Text>
          </View>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>Account Holder</Text>
            <Text style={styles.settingValue}>
              {profile?.bankDetails?.accountHolderName || profile?.fullName || 'Not Provided'}
            </Text>
          </View>

          <Text style={styles.bankNote}>
            🔒 Payout disbursements are deposited directly to this registered bank account via double-entry subledger reconciliation.
          </Text>
        </ClayCard>

        {/* Dairy Helpdesk & Support */}
        <ClayCard variant="raised" style={styles.settingsCard}>
          <View style={styles.bioHeader}>
            <Text style={styles.sectionTitle}>{t('supportHeading')}</Text>
            <ClayBadge label={`${tickets.length} Tickets`} variant="brass" />
          </View>
          <Text style={styles.bioDescription}>
            Raise billing, collection, advance, or KYC helpdesk tickets directly with your affiliated dairy office.
          </Text>
          <View style={styles.bioActionRow}>
            <ClayButton
              title={t('createTicket')}
              onPress={() => {
                setTicketError(null);
                setTicketModalOpen(true);
              }}
              size="md"
              style={styles.bioBtn}
            />
            <ClayButton
              title={t('viewFaq')}
              onPress={() => setFaqModalOpen(true)}
              variant="outline"
              size="md"
              style={styles.bioBtn}
            />
          </View>
          <ClayButton
            title="Open Full Help & Support Desk"
            onPress={() => router.push('/(main)/support' as any)}
            variant="secondary"
            size="md"
            style={{ marginTop: 8 }}
          />
          {tickets.slice(0, 3).map((tkt) => (
            <Pressable
              key={tkt.id}
              onPress={() => setSelectedTicket(tkt)}
              style={styles.ticketRow}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.ticketTitle} numberOfLines={1}>
                  #{tkt.ticketNumber} · {tkt.subject}
                </Text>
                <Text style={styles.farmerPhone}>{tkt.category}</Text>
              </View>
              <ClayBadge
                label={tkt.status}
                variant={tkt.status === 'RESOLVED' || tkt.status === 'CLOSED' ? 'success' : 'pending'}
              />
            </Pressable>
          ))}
        </ClayCard>

        {/* Account & Personal Device Security Card */}
        <ClayCard variant="raised" style={styles.settingsCard}>
          <View style={styles.bioHeader}>
            <Text style={styles.sectionTitle}>{t('accountSecurityTitle')}</Text>
            <ClayBadge
              label={
                unreadAlertsCount > 0
                  ? `${unreadAlertsCount} Alert`
                  : `${activeDevices.length || 1}/2 Devices`
              }
              variant={unreadAlertsCount > 0 ? 'warning' : 'success'}
            />
          </View>
          <Text style={styles.bioDescription}>{t('accountSecuritySubtitle')}</Text>
          <View style={styles.bioActionRow}>
            <ClayButton
              title={t('accountSecurityTitle')}
              onPress={() => router.push('/(main)/security/devices' as any)}
              variant="outline"
              size="md"
              style={styles.bioBtn}
            />
            {(availableContexts?.selectableContexts?.length ?? 0) > 1 && (
              <ClayButton
                title={t('switchContextAction')}
                onPress={() => setContextModalOpen(true)}
                variant="secondary"
                size="md"
                style={styles.bioBtn}
              />
            )}
          </View>
        </ClayCard>

        {/* System Settings & Logout */}
        <ClayCard variant="raised" style={styles.settingsCard}>
          <Text style={styles.sectionTitle}>Application Settings</Text>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>{t('languageLabel')}</Text>
            <View style={styles.langToggleRow}>
              <Pressable
                onPress={() => setLocale('en')}
                style={[styles.langBtn, locale === 'en' && styles.langBtnActive]}
              >
                <Text style={[styles.langBtnText, locale === 'en' && styles.langBtnTextActive]}>
                  English
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setLocale('mr')}
                style={[styles.langBtn, locale === 'mr' && styles.langBtnActive]}
              >
                <Text style={[styles.langBtnText, locale === 'mr' && styles.langBtnTextActive]}>
                  मराठी
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setLocale('kn')}
                style={[styles.langBtn, locale === 'kn' && styles.langBtnActive]}
              >
                <Text style={[styles.langBtnText, locale === 'kn' && styles.langBtnTextActive]}>
                  ಕನ್ನಡ
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>Platform Build</Text>
            <Text style={styles.settingValue}>DDFarm v1.0.0</Text>
          </View>

          <View style={styles.settingItem}>
            <Text style={styles.settingLabel}>Biometric Architecture</Text>
            <Text style={styles.settingValue}>OpenCV YuNet + SFace INT8 (ARM64)</Text>
          </View>

          <ClayButton
            title="Secure Logout / लॉगआउट"
            onPress={handleLogout}
            variant="danger"
            style={styles.logoutBtn}
          />
        </ClayCard>
      </ScrollView>

      {/* Create Support Ticket Modal */}
      <ClayModal
        visible={ticketModalOpen}
        onClose={() => setTicketModalOpen(false)}
        title={t('createTicket')}
        subtitle="Routed directly to your affiliated dairy helpdesk queue"
      >
        <View style={{ gap: 12 }}>
          <View style={styles.chipWrap}>
            {(['BILLING_PAYMENTS', 'COLLECTION_HARDWARE', 'ADVANCES_LEDGER', 'ACCOUNT_ACCESS', 'GENERAL'] as const).map((c) => (
              <Pressable
                key={c}
                onPress={() => setCategory(c)}
                style={[styles.chipBtn, category === c && styles.chipBtnActive]}
              >
                <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.chipWrap}>
            {(['LOW', 'MEDIUM', 'HIGH'] as const).map((p) => (
              <Pressable
                key={p}
                onPress={() => setPriority(p)}
                style={[styles.chipBtn, priority === p && styles.chipBtnActive]}
              >
                <Text style={[styles.chipText, priority === p && styles.chipTextActive]}>{p}</Text>
              </Pressable>
            ))}
          </View>
          <ClayInput
            label="Subject"
            placeholder="Short issue summary"
            value={subject}
            onChangeText={setSubject}
          />
          <ClayInput
            label="Description"
            placeholder="Describe date, shift, or bill number"
            value={description}
            onChangeText={setDescription}
            multiline
          />
          {ticketError && <Text style={styles.ticketError}>{ticketError}</Text>}
          <ClayButton
            title={createTicketMutation.isPending ? 'Submitting...' : 'Submit Ticket'}
            loading={createTicketMutation.isPending}
            onPress={() => createTicketMutation.mutate()}
          />
        </View>
      </ClayModal>

      {/* KB / FAQ Modal */}
      <ClayModal
        visible={faqModalOpen}
        onClose={() => setFaqModalOpen(false)}
        title={t('viewFaq')}
        subtitle="Answers published by your dairy"
      >
        <View style={{ gap: 10 }}>
          {(kbQuery.data || []).length === 0 ? (
            <Text style={styles.bioDescription}>
              No FAQ articles published yet. Please raise a support ticket if you need help.
            </Text>
          ) : (
            (kbQuery.data || []).map((art) => (
              <ClayCard key={art.id} variant="inset" style={{ padding: 12 }}>
                <Text style={styles.ticketTitle}>{art.title}</Text>
                <Text style={styles.bioDescription}>{art.content}</Text>
              </ClayCard>
            ))
          )}
        </View>
      </ClayModal>

      {/* Ticket Thread Modal */}
      <ClayModal
        visible={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        title={selectedTicket ? `#${selectedTicket.ticketNumber}` : 'Ticket'}
        subtitle={selectedTicket?.subject}
      >
        <View style={{ gap: 10 }}>
          <Text style={styles.bioDescription}>{selectedTicket?.description}</Text>
          {(ticketDetailQuery.data?.messages || []).map((m) => (
            <ClayCard key={m.id} variant="inset" style={{ padding: 10 }}>
              <Text style={styles.settingValue}>{m.senderName || 'Dairy Support'}</Text>
              <Text style={styles.settingLabel}>{m.message}</Text>
            </ClayCard>
          ))}
          <ClayInput
            label="Reply"
            placeholder="Add follow-up message..."
            value={replyText}
            onChangeText={setReplyText}
          />
          <ClayButton
            title={replyMutation.isPending ? 'Sending...' : 'Send Reply'}
            loading={replyMutation.isPending}
            onPress={() => replyMutation.mutate()}
          />
        </View>
      </ClayModal>

      <ContextSwitchModal
        visible={contextModalOpen}
        onClose={() => setContextModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 28,
    gap: 16,
  },
  profileCard: {
    padding: 18,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    gap: 14,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: DFARM_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  avatarText: {
    ...DFARM_TYPOGRAPHY.h1,
    color: '#FFFFFF',
    fontWeight: '800',
  },
  specular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  profileInfo: {
    flex: 1,
    gap: 3,
  },
  farmerName: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.primaryText,
  },
  farmerPhone: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    marginBottom: 2,
  },
  metaBox: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderColor: DFARM_COLORS.border,
    padding: 12,
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metaLabel: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
  },
  metaValue: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  metaValueMono: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
    maxWidth: '60%',
  },
  bioCard: {
    padding: 18,
  },
  bioHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  bioTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.primaryText,
    flexShrink: 1,
  },
  bioDescription: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    lineHeight: 18,
    marginBottom: 14,
  },
  bioActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  bioBtn: {
    flex: 1,
  },
  settingsCard: {
    padding: 18,
  },
  settingItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.border,
  },
  settingLabel: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.primaryText,
  },
  settingValue: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '600',
    color: DFARM_COLORS.secondaryText,
  },
  settingValueMono: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  bankNote: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.secondaryText,
    marginTop: 12,
    fontStyle: 'italic',
    lineHeight: 18,
  },
  logoutBtn: {
    marginTop: 20,
  },
  langToggleRow: {
    flexDirection: 'row',
    gap: 6,
  },
  langBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
  },
  langBtnActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  langBtnText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.secondaryText,
  },
  langBtnTextActive: {
    color: '#FFFFFF',
  },
  ticketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.border,
    gap: 8,
  },
  ticketTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.primaryText,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
  },
  chipBtnActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  chipText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontSize: 11,
    fontWeight: '700',
    color: DFARM_COLORS.muted,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  ticketError: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.error,
    fontWeight: '600',
  },
});
