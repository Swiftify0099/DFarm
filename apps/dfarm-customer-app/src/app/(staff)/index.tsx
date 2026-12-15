import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayBadge,
  ClayButton,
  ClayHeader,
} from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { useUnifiedAuth } from '../../features/auth/unified/useUnifiedAuth';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { LanguageSelectorBar } from '../../components/LanguageSelectorBar';
import { ContextSwitchModal } from '../../components/ContextSwitchModal';

export default function StaffHomeScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { availableContexts, logout } = useUnifiedAuth({ enableContextsQuery: Boolean(session?.token) });
  const { t } = useCustomerTranslation();
  const [switchModalOpen, setSwitchModalOpen] = useState(false);

  const permissions = session?.permissions || [];
  const selectableCount = availableContexts?.selectableContexts?.length ?? 1;

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/unified-login' as any);
  };

  return (
    <SafeAreaView style={styles.container}>
      <ClayHeader
        title={t('staffDashboardTitle')}
        subtitle={session?.dairyName || t('appBrandName')}
        rightElement={
          <ClayBadge label={session?.mobileDeviceSlot || 'PRIMARY'} variant="orange" />
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayCard variant="raised" style={styles.identityCard}>
          <View style={styles.badgeRow}>
            <ClayBadge label={t('staffContextBadge')} variant="orange" />
            <ClayBadge label={String(session?.role || 'STAFF')} variant="success" />
          </View>

          <Text style={styles.staffName}>{session?.fullName || 'DDFarm Staff Member'}</Text>
          <Text style={styles.metaText}>
            {session?.dairyName || 'Cooperative Dairy'}
            {session?.dairyCode ? ` (${session.dairyCode})` : ''}
          </Text>
          <Text style={styles.metaText}>
            {t('staffScopeLabel')}:{' '}
            {session?.centerName || 'Authorized Dairy Center Scope'}
          </Text>

          {selectableCount > 1 && (
            <ClayButton
              title={t('switchContextAction')}
              variant="secondary"
              size="md"
              onPress={() => setSwitchModalOpen(true)}
              style={{ marginTop: 8 }}
            />
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.sectionTitle}>{t('accountSecurityTitle')}</Text>
            <ClayBadge label={session?.mobileDeviceSlot || 'PRIMARY'} variant="cow" />
          </View>
          <Text style={styles.metaText}>{t('accountSecuritySubtitle')}</Text>
          <ClayButton
            title="Manage Registered Devices"
            variant="outline"
            size="md"
            onPress={() => router.push('/(staff)/security' as any)}
          />
          <ClayButton
            title="Open Support Helpdesk Inbox"
            variant="secondary"
            size="md"
            onPress={() => router.push('/(staff)/support' as any)}
          />
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('staffPermissionsHeading')}</Text>
          <View style={styles.permWrap}>
            {permissions.slice(0, 12).map((perm) => (
              <View key={perm} style={styles.permChip}>
                <Text style={styles.permText}>{perm}</Text>
              </View>
            ))}
            {permissions.length === 0 && (
              <Text style={styles.metaText}>Role permissions synchronized from server authority.</Text>
            )}
          </View>
        </ClayCard>

        <ClayCard variant="raised" style={styles.card}>
          <Text style={styles.sectionTitle}>{t('languageLabel')}</Text>
          <LanguageSelectorBar compact />
          <ClayButton
            title={t('logoutBtnLabel')}
            variant="danger"
            size="md"
            onPress={handleLogout}
            style={{ marginTop: 10 }}
          />
        </ClayCard>
      </ScrollView>

      <ContextSwitchModal
        visible={switchModalOpen}
        onClose={() => setSwitchModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.primaryCream },
  content: { padding: 16, gap: 14, paddingBottom: 36 },
  identityCard: { gap: 8 },
  card: { gap: 10 },
  badgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  staffName: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.primaryText, marginTop: 4 },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.primaryText },
  metaText: { ...DFARM_TYPOGRAPHY.bodyMd, color: DFARM_COLORS.secondaryText, lineHeight: 19 },
  permWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  permChip: {
    backgroundColor: DFARM_COLORS.surfaceInset,
    borderWidth: 1,
    borderColor: DFARM_COLORS.border,
    borderRadius: DFARM_RADIUS.xs,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  permText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.primaryText, fontWeight: '600' },
});
