import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DFARM_COLORS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
} from '../../design-system';
import {
  MilkCollectionTileIcon,
  QrScanIcon,
  RetailDispatchTileIcon,
  SecurityShieldSolidIcon,
} from '../../assets/vectors/DashboardIcons';
import {
  OfflineSensitiveNoticeBanner,
  useBusinessOnlineStatus,
} from '../../components/BusinessOperationFeedback';
import { ConnectedStaffShellHeader } from '../../components/UnifiedStaffShellHeader';
import { StaffAccessDeniedView } from '../../components/StaffShellViews';
import { useAuth } from '../../features/auth/useAuth';
import {
  SCAN_ACTION_TAB_PERMISSIONS,
  canAccessStaffTab,
  hasEffectivePermission,
} from '../../features/auth/unified/permissions';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { dairyBusinessService } from '../../services/dairy-business.service';

export default function StaffScanActionScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const [rfidUid, setRfidUid] = useState('');
  const [rfidLookupMsg, setRfidLookupMsg] = useState<string | null>(null);
  const [rfidBusy, setRfidBusy] = useState(false);

  const permissions = session?.permissions;
  const isAuthorized = canAccessStaffTab(permissions, 'scan');

  if (!isAuthorized) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StaffAccessDeniedView
          missingContext={SCAN_ACTION_TAB_PERMISSIONS.slice(0, 4).join(' · ')}
          onBackHome={() => router.replace('/(staff)' as any)}
        />
      </SafeAreaView>
    );
  }

  const canIntake = hasEffectivePermission(permissions, ['collections:intake', 'collections:create_milk_intake']);
  const canSessions = hasEffectivePermission(permissions, ['sessions:manage', 'sessions:open']);
  const canMilkDebitSale = hasEffectivePermission(permissions, [
    'sales:milk_debit',
    'collections:record_dairy_sale',
  ]);
  const canIdentify = hasEffectivePermission(permissions, [
    'customers:identify_face',
    'customers:identify_rfid',
    'customers:identify_manual',
    'biometrics:manage',
    'rfid:manage',
  ]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ConnectedStaffShellHeader />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ClayCard variant="forest" style={styles.heroCard}>
          <View style={styles.heroRow}>
            <View style={styles.heroIconWrap}>
              <QrScanIcon size={28} color="#FFFFFF" />
            </View>
            <ClayBadge label={t('modShellPhase6ActiveBadge')} variant="brass" />
          </View>
          <Text style={styles.heroTitle}>{t('scanTitle')}</Text>
          <Text style={styles.heroSub}>{t('scanSubtitle')}</Text>
        </ClayCard>

        <OfflineSensitiveNoticeBanner />

        {canIntake && (
          <ClayCard variant="raised" style={styles.actionCard}>
            <View style={styles.actionHeader}>
              <MilkCollectionTileIcon size={26} />
              <Text style={styles.actionTitle}>{t('scanIntakeActionTitle')}</Text>
            </View>
            <Text style={styles.actionDesc}>{t('shellTemporaryNotice')}</Text>
            <ClayButton
              title={t('modMilkCollectionTitle')}
              variant="secondary"
              size="md"
              onPress={() => router.push('/(staff)/module/milk-collection' as any)}
            />
          </ClayCard>
        )}

        {canSessions && (
          <ClayCard variant="raised" style={styles.actionCard}>
            <View style={styles.actionHeader}>
              <MilkCollectionTileIcon size={26} />
              <Text style={styles.actionTitle}>{t('scanSessionActionTitle')}</Text>
            </View>
            <Text style={styles.actionDesc}>{t('modMilkCollectionDesc')}</Text>
            <ClayButton
              title={t('scanSessionActionTitle')}
              variant="outline"
              size="md"
              onPress={() => router.push('/(staff)/module/milk-collection' as any)}
            />
          </ClayCard>
        )}

        {canMilkDebitSale && (
          <ClayCard variant="raised" style={styles.actionCard}>
            <View style={styles.actionHeader}>
              <RetailDispatchTileIcon size={26} />
              <Text style={styles.actionTitle}>{t('modDispatchTitle')}</Text>
            </View>
            <Text style={styles.actionDesc}>{t('modDispatchDesc')}</Text>
            <ClayButton
              title={t('modDispatchTitle')}
              variant="secondary"
              size="md"
              onPress={() => router.push('/(staff)/module/retail-dispatch' as any)}
            />
          </ClayCard>
        )}

        {canIdentify && (
          <ClayCard variant="raised" style={styles.actionCard}>
            <View style={styles.actionHeader}>
              <SecurityShieldSolidIcon size={26} color={DFARM_COLORS.forest} />
              <Text style={styles.actionTitle}>{t('scanIdentifyActionTitle')}</Text>
            </View>
            <Text style={styles.actionDesc}>{t('modBiometricsRfidDesc')}</Text>
            <ClayInput
              label={t('opsMilkRfidUidLabel')}
              value={rfidUid}
              onChangeText={setRfidUid}
              placeholder="RFID-00412"
            />
            {rfidLookupMsg ? (
              <Text style={styles.actionDesc}>{rfidLookupMsg}</Text>
            ) : null}
            <ClayButton
              title={rfidBusy ? t('opsProcessingLabel') : t('opsMilkLookupRfidBtn')}
              variant="secondary"
              size="sm"
              disabled={isOffline || rfidBusy || rfidUid.trim().length < 2}
              onPress={async () => {
                setRfidBusy(true);
                try {
                  const res = await dairyBusinessService.lookupRfidCard(rfidUid.trim());
                  const name = res?.fullName || res?.customerName || 'Registered Farmer';
                  const code = res?.farmerCode || res?.customerCode || '';
                  setRfidLookupMsg(`${name}${code ? ` (${code})` : ''}`);
                } catch (err: any) {
                  setRfidLookupMsg(
                    err?.response?.data?.message || err?.message || t('modShellErrorTitle')
                  );
                } finally {
                  setRfidBusy(false);
                }
              }}
            />
            <ClayButton
              title={t('modBiometricsRfidTitle')}
              variant="outline"
              size="md"
              onPress={() => router.push('/(staff)/module/biometrics-rfid' as any)}
            />
          </ClayCard>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  heroCard: {
    gap: 8,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    ...DFARM_TYPOGRAPHY.h2,
    color: '#FFFFFF',
    marginTop: 4,
  },
  heroSub: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: '#DCE8DF',
    lineHeight: 19,
  },
  actionCard: {
    gap: 10,
  },
  actionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
    flex: 1,
  },
  actionDesc: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
});
