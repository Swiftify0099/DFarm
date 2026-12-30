import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../design-system';
import { SecurityShieldSolidIcon } from '../assets/vectors/DashboardIcons';
import { useBusinessOnlineStatus } from './BusinessOperationFeedback';
import { renderStaffModuleIcon } from './StaffShellViews';
import {
  canAdjustMilkCollection,
  canApproveAdvances,
  canApproveBonus,
  canApproveCustomers,
  canApproveRateChart,
  canCancelBills,
  canCloseShiftSession,
  canCreateRateChart,
  canEditRateChart,
  canDisburseAdvances,
  canGenerateBills,
  canManageBonus,
  canManageBulkDispatch,
  canManageCashBankBook,
  canManageFeedInventory,
  canManagePayments,
  canManageRetailSales,
  canManageRfidCards,
  canOpenShiftSession,
  canPostBonus,
  canPostManualLedgerAdjustment,
  canPublishRateChart,
  canRecordMilkIntake,
  canRecordRetailPayment,
  canRecoverAdvances,
  canRejectCustomers,
  canReopenShiftSession,
  canRequestAdvance,
  canSellFeed,
  canSettleBulkDispatch,
  canSubmitRateChart,
  canUpdateCustomers,
  getRoleDisplayTranslationKey,
  getStaffModuleSpec,
  type StaffModuleId,
} from '../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import { useStaffModuleData } from '../features/dashboard/useStaffModuleData';
import { useCustomerTranslation } from '../features/i18n/useCustomerLanguage';
import { AdvancesModuleView } from './modules/AdvancesModuleView';
import { BillingPaymentsModuleView } from './modules/BillingPaymentsModuleView';
import {
  BiometricsRfidModuleView,
  SettingsModuleView,
} from './modules/BiometricsRfidSettingsModuleViews';
import { BonusModuleView } from './modules/BonusModuleView';
import { FarmersModuleView } from './modules/FarmersModuleView';
import { LedgerModuleView } from './modules/LedgerModuleView';
import { MilkCollectionModuleView } from './modules/MilkCollectionModuleView';
import { RateChartsModuleView } from './modules/RateChartsModuleView';
import { RetailDispatchModuleView } from './modules/RetailDispatchModuleView';
import { StockInventoryModuleView } from './modules/StockInventoryModuleView';

const MODULE_DESCRIPTIONS: Record<
  Exclude<StaffModuleId, 'reports' | 'support' | 'dairy-store'>,
  { en: string; mr: string; kn: string }
> = {
  'milk-collection': {
    en: 'Shift status, recent center entries and analyzer workspace overview.',
    mr: 'सक्रिय पाळी स्थिती, अलीकडील नोंदी व संकलन कार्यक्षेत्र आढावा.',
    kn: 'ಸಕ್ರಿಯ ಪಾಳಿ ಸ್ಥಿತಿ, ಇತ್ತೀಚಿನ ನಮೂದುಗಳು ಮತ್ತು ಸಂಗ್ರಹ ಕಾರ್ಯಕ್ಷೇತ್ರ.',
  },
  farmers: {
    en: 'Registered farmer directory, masked contact verification and approval status.',
    mr: 'नोंदणीकृत शेतकरी यादी, सुरक्षित संपर्क व मंजुरी स्थिती.',
    kn: 'ನೋಂದಾಯಿತ ರೈತರ ಪಟ್ಟಿ, ಸುರಕ್ಷಿತ ಫೋನ್ ಮತ್ತು ಅನುಮೋದನೆ ಸ್ಥಿತಿ.',
  },
  'billing-payments': {
    en: 'Cycle bills, pending approval queues and settled payout batch summary.',
    mr: 'बिल हंगाम, मंजुरी प्रलंबित रांग व पूर्ण देयक गट आढावा.',
    kn: 'ಬಿಲ್ ಅವಧಿಗಳು, ಬಾಕಿ ಅನುಮೋದನೆ ಮತ್ತು ಪಾವತಿ ಬ್ಯಾಚ್ ಸಾರಾಂಶ.',
  },
  advances: {
    en: 'Farmer advances disbursed, recoveries and outstanding receivables summary.',
    mr: 'वितरित उचल, वसूल रक्कम व एकूण बाकी सारांश.',
    kn: 'ವಿತರಿಸಿದ ಮುಂಗಡಗಳು, ವಸೂಲಿ ಮತ್ತು ಬಾಕಿ ಸಾರಾಂಶ.',
  },
  ledger: {
    en: 'Cash book, bank book, farmer khata lookup and dairy financial balance position.',
    mr: 'रोख व बँक खाते पुस्तक आणि शेतकरी खतावणी व निव्वळ शिल्लक स्थिती.',
    kn: 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಪುಸ್ತಕ, ರೈತ ಖಾತೆ ಪರಿಶೀಲನೆ ಹಾಗೂ ನಿವ್ವಳ ಬಾಕಿ ಸ್ಥಿತಿ.',
  },
  'bonus-incentives': {
    en: 'Annual bonus periods, allocated pools and ledger credit readiness.',
    mr: 'वार्षिक बोनस हंगाम, निधी तरतूद व खात्यात जमा स्थिती.',
    kn: 'ವಾರ್ಷಿಕ ಬೋನಸ್ ಅವಧಿಗಳು, ಹಂಚಿಕೆ ಮತ್ತು ಖಾತೆ ಜಮಾ ಸ್ಥಿತಿ.',
  },
  'stock-inventory': {
    en: 'Feed & store SKUs with native unit preservation and stock alert tracking.',
    mr: 'पशुखाद्य व साठा यादी (मूळ एककानुसार) आणि कमी साठा इशारे.',
    kn: 'ಮೇವು ಮತ್ತು ದಾಸ್ತಾನು ಪಟ್ಟಿ (ಮೂಲ ಘಟಕದೊಂದಿಗೆ) ಮತ್ತು ಕಡಿಮೆ ದಾಸ್ತಾನು ಎಚ್ಚರಿಕೆ.',
  },
  'retail-dispatch': {
    en: 'Retail counter milk sales and bulk tanker dispatch settlement summaries.',
    mr: 'किरकोळ दूध विक्री व मोठी टँकर प्रेषण उलाढाल सारांश.',
    kn: 'ಚಿಲ್ಲರೆ ಹಾಲು ಮಾರಾಟ ಮತ್ತು ಬಲ್ಕ್ ಟ್ಯಾಂಕರ್ ರವಾನೆ ಸಾರಾಂಶ.',
  },
  'rate-charts': {
    en: 'Cow & Buffalo fat/SNF pricing rate charts, live rate calculator & approvals.',
    mr: 'गाय व म्हैस दूध फॅट/एसएनएफ दरपत्रक, दर कॅल्क्युलेटर व मंजुरी.',
    kn: 'ಹಸು ಮತ್ತು ಎಮ್ಮೆ ಹಾಲಿನ ಫ್ಯಾಟ್/ಎಸ್‌ಎನ್‌ಎಫ್ ದರ ಪಟ್ಟಿಗಳು ಮತ್ತು ದರ ಕ್ಯಾಲ್ಕುಲೇಟರ್.',
  },
  'biometrics-rfid': {
    en: 'Biometric readiness, RFID card lookup/assignment & farmer identity workflows.',
    mr: 'बायोमेट्रिक सज्जता, RFID कार्ड वाटप व शेतकरी ओळख कार्यपद्धती.',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಸಿದ್ಧತೆ, RFID ಕಾರ್ಡ್ ಹಂಚಿಕೆ ಮತ್ತು ರೈತ ಗುರುತು ವಿಭಾಗ.',
  },
  settings: {
    en: 'Dairy center context, language switch, server permissions & device security.',
    mr: 'डेअरी व केंद्र माहिती, भाषा निवड, अधिकार व उपकरण सुरक्षा.',
    kn: 'ಡೈರಿ ಮತ್ತು ಕೇಂದ್ರದ ಮಾಹಿತಿ, ಭಾಷೆ ಆಯ್ಕೆ, ಅನುಮತಿಗಳು ಮತ್ತು ಸಾಧನ ಭದ್ರತೆ.',
  },
};

function hasInteractiveModuleWriteAccess(
  moduleId: Exclude<StaffModuleId, 'reports' | 'support' | 'dairy-store'>,
  perms?: readonly string[],
  isOrgWide = false
): boolean {
  if (
    !isOrgWide &&
    (moduleId === 'billing-payments' ||
      moduleId === 'advances' ||
      moduleId === 'ledger' ||
      moduleId === 'bonus-incentives' ||
      moduleId === 'retail-dispatch')
  ) {
    return false;
  }
  switch (moduleId) {
    case 'milk-collection':
      return (
        canOpenShiftSession(perms) ||
        canCloseShiftSession(perms) ||
        canReopenShiftSession(perms) ||
        canRecordMilkIntake(perms) ||
        canAdjustMilkCollection(perms)
      );
    case 'farmers':
      return (
        canApproveCustomers(perms) ||
        canRejectCustomers(perms) ||
        canUpdateCustomers(perms)
      );
    case 'billing-payments':
      return canGenerateBills(perms) || canCancelBills(perms) || canManagePayments(perms);
    case 'advances':
      return (
        canRequestAdvance(perms) ||
        canApproveAdvances(perms) ||
        canDisburseAdvances(perms) ||
        canRecoverAdvances(perms)
      );
    case 'ledger':
      return canManageCashBankBook(perms) || canPostManualLedgerAdjustment(perms);
    case 'bonus-incentives':
      return canManageBonus(perms) || canApproveBonus(perms) || canPostBonus(perms);
    case 'stock-inventory':
      return canManageFeedInventory(perms) || canSellFeed(perms);
    case 'retail-dispatch':
      return (
        canManageRetailSales(perms) ||
        canRecordRetailPayment(perms) ||
        canManageBulkDispatch(perms) ||
        canSettleBulkDispatch(perms)
      );
    case 'rate-charts':
      return (
        canCreateRateChart(perms) ||
        canEditRateChart(perms) ||
        canSubmitRateChart(perms) ||
        canApproveRateChart(perms) ||
        canPublishRateChart(perms)
      );
    case 'biometrics-rfid':
      return canManageRfidCards(perms);
    case 'settings':
      return false;
  }
}

export const ModuleScopeRestrictedCard: React.FC<{
  title: string;
  description: string;
  badgeText: string;
}> = ({ title, description, badgeText }) => (
  <ClayCard variant="inset" style={styles.restrictedCard}>
    <View style={styles.rowBetween}>
      <View style={styles.rowIconWrap}>
        <SecurityShieldSolidIcon size={18} color={DFARM_COLORS.brassInk} />
        <Text style={styles.restrictedTitle}>{title}</Text>
      </View>
      <ClayBadge label={badgeText} variant="brass" />
    </View>
    <Text style={styles.restrictedDesc}>{description}</Text>
  </ClayCard>
);

export const ModuleLoadingCard: React.FC<{ label: string }> = ({ label }) => (
  <ClayCard variant="raised" style={styles.centerStateCard}>
    <ActivityIndicator size="small" color={DFARM_COLORS.forest} />
    <Text style={styles.mutedBody}>{label}</Text>
  </ClayCard>
);

export const ModuleErrorCard: React.FC<{
  title: string;
  detail?: string | null;
  retryLabel: string;
  onRetry: () => void;
}> = ({ title, detail, retryLabel, onRetry }) => (
  <ClayCard variant="inset" style={styles.errorCard}>
    <Text style={styles.errorTitle}>{title}</Text>
    {detail ? <Text style={styles.errorDetail}>{detail}</Text> : null}
    <ClayButton title={retryLabel} onPress={onRetry} variant="outline" size="sm" />
  </ClayCard>
);

export const ModuleReadOnlyFooter: React.FC<{ note: string }> = ({ note }) => {
  return (
    <View style={styles.readOnlyFooter}>
      <Text style={styles.readOnlyFooterText}>{note}</Text>
    </View>
  );
};

export interface StaffModuleShellViewProps {
  moduleId: Exclude<StaffModuleId, 'reports' | 'support' | 'dairy-store'>;
}

export const StaffModuleShellView: React.FC<StaffModuleShellViewProps> = ({ moduleId }) => {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { locale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const [farmerSearch, setFarmerSearch] = useState('');

  const {
    session,
    gates,
    activeSessionQuery,
    transactionsQuery,
    customerDirectoryQuery,
    pendingCustomersQuery,
    billsQuery,
    paymentBatchesQuery,
    advancesReportQuery,
    advancesListQuery,
    cashBankBookQuery,
    bonusPeriodsQuery,
    bonusSummaryQuery,
    feedProductsQuery,
    feedFinancialQuery,
    retailSummaryQuery,
    bulkDispatchSummaryQuery,
    rateChartsQuery,
    faceReadinessQuery,
  } = useStaffModuleData(moduleId, { farmerSearch });

  const spec = getStaffModuleSpec(moduleId);
  const titleText = spec ? t(spec.titleKey) : moduleId;
  const descObj = MODULE_DESCRIPTIONS[moduleId];
  const descText = descObj ? descObj[locale] || descObj.en : spec ? t(spec.subtitleKey) : '';
  const permissions = session?.permissions || [];
  const roleLabel = t(getRoleDisplayTranslationKey(session?.role));

  const isWide = width >= 620;
  const maxContainerWidth = 960;
  const dairyTitle = session?.dairyName || 'DFarm Cooperative';
  const scopeSubtitle = session?.centerName
    ? `${dairyTitle} · ${session.centerName}`
    : dairyTitle;

  const isInteractiveActive =
    !isOffline &&
    gates.dataScope.isValid &&
    hasInteractiveModuleWriteAccess(moduleId, permissions, gates.dataScope.isOrganizationWide);

  const navigateGuarded = (route: string) => {
    const decision = evaluateRouteAccess(session, route);
    if (decision.allowed) {
      router.push(route as any);
    }
  };

  const loadingNode = <ModuleLoadingCard label={t('modShellLoadingData')} />;
  const errorNode = (onRetry: () => void) => (
    <ModuleErrorCard
      title={t('modShellErrorTitle')}
      retryLabel={t('modShellRetryBtn')}
      onRetry={onRetry}
    />
  );
  const scopeRestrictedNode = (
    <ModuleScopeRestrictedCard
      title={t('modShellScopeRestrictedTitle')}
      description={t('modShellScopeRestrictedDesc')}
      badgeText={t('roleHomeCenterScopeRestricted')}
    />
  );

  const renderModuleContent = () => {
    switch (moduleId) {
      case 'milk-collection':
        return (
          <MilkCollectionModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            scopeSubtitle={scopeSubtitle}
            activeSessionQuery={activeSessionQuery}
            transactionsQuery={transactionsQuery}
            navigateGuarded={navigateGuarded}
            LoadingView={loadingNode}
            ErrorView={errorNode}
          />
        );
      case 'farmers':
        return (
          <FarmersModuleView
            session={session}
            gates={gates}
            scopeSubtitle={scopeSubtitle}
            farmerSearch={farmerSearch}
            onChangeFarmerSearch={setFarmerSearch}
            directoryQuery={customerDirectoryQuery}
            pendingQuery={pendingCustomersQuery}
            navigateGuarded={navigateGuarded}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedPendingView={
              <ModuleScopeRestrictedCard
                title={t('modFarmersPendingSectionTitle')}
                description={t('roleHomePendingQueueCenterRestrictedDesc')}
                badgeText={t('roleHomeCenterScopeRestricted')}
              />
            }
            PermRestrictedPendingView={
              <ModuleScopeRestrictedCard
                title={t('modFarmersPendingSectionTitle')}
                description={t('modShellPermissionRestrictedDesc')}
                badgeText={t('modShellPermissionRestrictedDesc')}
              />
            }
          />
        );
      case 'billing-payments':
        return (
          <BillingPaymentsModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            paymentBatchesQuery={paymentBatchesQuery}
            billsQuery={billsQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedView={scopeRestrictedNode}
          />
        );
      case 'advances':
        return (
          <AdvancesModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            advancesReportQuery={advancesReportQuery}
            advancesListQuery={advancesListQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedView={scopeRestrictedNode}
          />
        );
      case 'ledger':
        return (
          <LedgerModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            cashBankBookQuery={cashBankBookQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedView={scopeRestrictedNode}
          />
        );
      case 'bonus-incentives':
        return (
          <BonusModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            bonusSummaryQuery={bonusSummaryQuery}
            bonusPeriodsQuery={bonusPeriodsQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedView={scopeRestrictedNode}
          />
        );
      case 'stock-inventory':
        return (
          <StockInventoryModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            feedProductsQuery={feedProductsQuery}
            feedFinancialQuery={feedFinancialQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedView={scopeRestrictedNode}
          />
        );
      case 'retail-dispatch':
        return (
          <RetailDispatchModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            retailSummaryQuery={retailSummaryQuery}
            bulkDispatchSummaryQuery={bulkDispatchSummaryQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
            ScopeRestrictedView={scopeRestrictedNode}
          />
        );
      case 'rate-charts':
        return (
          <RateChartsModuleView
            session={session}
            gates={gates}
            rateChartsQuery={rateChartsQuery}
            LoadingView={loadingNode}
            ErrorView={errorNode}
          />
        );
      case 'biometrics-rfid':
        return (
          <BiometricsRfidModuleView
            session={session}
            gates={gates}
            faceReadinessQuery={faceReadinessQuery}
            navigateGuarded={navigateGuarded}
          />
        );
      case 'settings':
      default:
        return (
          <SettingsModuleView
            session={session}
            gates={gates}
            isWide={isWide}
            dairyTitle={dairyTitle}
            roleLabel={roleLabel}
            scopeSubtitle={scopeSubtitle}
            activeSessionQuery={activeSessionQuery}
            navigateGuarded={navigateGuarded}
          />
        );
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isWide && styles.scrollContentWide]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.container, { maxWidth: maxContainerWidth }]}>
          <View style={styles.breadcrumbBar}>
            <Pressable
              onPress={() => navigateGuarded('/(staff)')}
              accessibilityRole="button"
              accessibilityLabel={t('shellBackHomeBtn')}
              style={styles.backPill}
            >
              <Text style={styles.backPillText}>← {t('shellBackHomeBtn')}</Text>
            </Pressable>
            <ClayBadge
              label={
                gates.dataScope.isOrganizationWide
                  ? t('modShellScopeOrgWide')
                  : t('modShellScopeCenterBound')
              }
              variant={gates.dataScope.isOrganizationWide ? 'forest' : 'sage'}
            />
          </View>

          <ClayCard variant="raised" style={styles.heroBannerCard}>
            <View style={styles.rowBetween}>
              <View style={styles.heroLeftRow}>
                <View style={styles.heroIconTile}>{renderStaffModuleIcon(moduleId, 28)}</View>
                <View style={styles.heroTextCol}>
                  <Text style={styles.heroTitle}>{titleText}</Text>
                  <Text style={styles.heroDesc}>{descText}</Text>
                </View>
              </View>
              <ClayBadge
                label={
                  isInteractiveActive ? t('modShellPhase6ActiveBadge') : t('modShellReadOnlyBadge')
                }
                variant={isInteractiveActive ? 'forest' : 'brass'}
              />
            </View>
          </ClayCard>

          {!gates.dataScope.isValid ? (
            <ModuleScopeRestrictedCard
              title={t('roleHomeMissingCenterTitle')}
              description={t('roleHomeMissingCenterDesc')}
              badgeText={t('roleHomeCenterScopeRestricted')}
            />
          ) : null}

          {renderModuleContent()}

          <ModuleReadOnlyFooter
            note={isInteractiveActive ? t('modShellOnlineMemoryNote') : t('modShellReadOnlyNote')}
          />
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: DFARM_COLORS.ivory,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 32,
  },
  scrollContentWide: {
    paddingHorizontal: 24,
  },
  container: {
    width: '100%',
    alignSelf: 'center',
    gap: 12,
  },
  breadcrumbBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  backPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 36,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    justifyContent: 'center',
  },
  backPillText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    fontWeight: '700',
    color: DFARM_COLORS.forest,
  },
  heroBannerCard: {
    padding: 14,
    borderRadius: DFARM_RADIUS.lg,
    backgroundColor: DFARM_COLORS.paper,
    borderColor: DFARM_COLORS.line,
  },
  heroLeftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  heroIconTile: {
    width: 48,
    height: 48,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTextCol: {
    flex: 1,
    gap: 2,
  },
  heroTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    color: DFARM_COLORS.ink,
    fontWeight: '800',
  },
  heroDesc: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
    lineHeight: 17,
  },
  mutedBody: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  rowIconWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  restrictedCard: {
    padding: 14,
    gap: 8,
    backgroundColor: DFARM_COLORS.brassPale,
    borderColor: DFARM_COLORS.brass,
    borderWidth: 1,
  },
  restrictedTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.brassInk,
    flexShrink: 1,
  },
  restrictedDesc: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    lineHeight: 18,
  },
  centerStateCard: {
    padding: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  errorCard: {
    padding: 14,
    gap: 10,
    backgroundColor: DFARM_COLORS.errorBg,
    borderColor: DFARM_COLORS.errorBorder,
    borderWidth: 1,
  },
  errorTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.error,
  },
  errorDetail: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.ink,
    lineHeight: 16,
  },
  readOnlyFooter: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
  },
  readOnlyFooterText: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.forest,
    textAlign: 'center',
    lineHeight: 16,
  },
});
