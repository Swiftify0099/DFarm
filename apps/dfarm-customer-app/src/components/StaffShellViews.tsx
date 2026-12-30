import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import {
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  ClayBadge,
  ClayButton,
  ClayCard,
} from '../design-system';
import {
  AdvancesTileIcon,
  AnalyticsBarIcon,
  BillingPaymentsTileIcon,
  BonusIncentivesTileIcon,
  FarmersTileIcon,
  HelpCenterTileIcon,
  LedgerTileIcon,
  MilkCollectionTileIcon,
  ReportsTileIcon,
  RetailDispatchTileIcon,
  SecurityShieldSolidIcon,
  SettingsTileIcon,
  StockInventoryTileIcon,
  SupportTileIcon,
} from '../assets/vectors/DashboardIcons';
import type { OwnerCommandTileKey, StaffModuleId } from '../features/auth/unified/permissions';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';

export function renderStaffModuleIcon(moduleId: StaffModuleId, size = 26): React.ReactNode {
  switch (moduleId) {
    case 'milk-collection':
      return <MilkCollectionTileIcon size={size} />;
    case 'farmers':
      return <FarmersTileIcon size={size} />;
    case 'biometrics-rfid':
      return <SecurityShieldSolidIcon size={size} color={DFARM_COLORS.forest} />;
    case 'billing-payments':
      return <BillingPaymentsTileIcon size={size} />;
    case 'advances':
      return <AdvancesTileIcon size={size} />;
    case 'ledger':
      return <LedgerTileIcon size={size} />;
    case 'bonus-incentives':
      return <BonusIncentivesTileIcon size={size} />;
    case 'stock-inventory':
      return <StockInventoryTileIcon size={size} />;
    case 'dairy-store':
      return <StockInventoryTileIcon size={size} />;
    case 'retail-dispatch':
      return <RetailDispatchTileIcon size={size} />;
    case 'rate-charts':
      return <AnalyticsBarIcon size={size} color="#8A6B32" />;
    case 'reports':
      return <ReportsTileIcon size={size} />;
    case 'support':
      return <SupportTileIcon size={size} />;
    case 'settings':
    default:
      return <SettingsTileIcon size={size} />;
  }
}

export function renderOwnerCommandTileIcon(tileKey: OwnerCommandTileKey, size = 28): React.ReactNode {
  if (tileKey === 'help-center') {
    return <HelpCenterTileIcon size={size} />;
  }
  return renderStaffModuleIcon(tileKey, size);
}

export interface StaffAccessDeniedViewProps {
  missingContext?: string;
  onBackHome: () => void;
}

export const StaffAccessDeniedView: React.FC<StaffAccessDeniedViewProps> = ({
  missingContext,
  onBackHome,
}) => {
  const { t } = useCustomerTranslation();

  return (
    <View style={styles.wrap}>
      <ClayCard variant="raised" style={styles.card}>
        <View style={styles.iconCircle}>
          <SecurityShieldSolidIcon size={28} color={DFARM_COLORS.error} />
        </View>
        <ClayBadge label={t('shellAccessDeniedTitle')} variant="error" />
        <Text style={styles.title}>{t('shellAccessDeniedTitle')}</Text>
        <Text style={styles.desc}>{t('shellAccessDeniedDesc')}</Text>
        {missingContext ? (
          <View style={styles.contextBox}>
            <Text style={styles.contextText}>{missingContext}</Text>
          </View>
        ) : null}
        <ClayButton
          title={t('shellBackHomeBtn')}
          onPress={onBackHome}
          variant="primary"
          size="md"
          style={styles.btn}
        />
      </ClayCard>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    backgroundColor: DFARM_COLORS.ivory,
  },
  card: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 10,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: DFARM_COLORS.errorBg,
    borderWidth: 1,
    borderColor: DFARM_COLORS.errorBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    ...DFARM_TYPOGRAPHY.h2,
    color: DFARM_COLORS.ink,
    textAlign: 'center',
    marginTop: 4,
  },
  desc: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    textAlign: 'center',
    lineHeight: 20,
  },
  contextBox: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  contextText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    fontWeight: '600',
  },
  btn: {
    marginTop: 6,
    width: '100%',
  },
});
