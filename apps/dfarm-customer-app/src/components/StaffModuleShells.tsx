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
  ClayInput,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
  KpiCard,
} from '../design-system';
import {
  FarmersGroupKpiIcon,
  MilkCanKpiIcon,
  RupeeKpiIcon,
  SecurityShieldSolidIcon,
} from '../assets/vectors/DashboardIcons';
import { ConnectedStaffShellHeader } from './UnifiedStaffShellHeader';
import { renderStaffModuleIcon } from './StaffShellViews';
import {
  canAccessStaffModule,
  canAccessStaffTab,
  getRoleDisplayTranslationKey,
  getStaffModuleSpec,
  type StaffModuleId,
} from '../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  formatIndianInteger,
  formatInrCurrency,
  formatMilkQuantity,
} from '../features/dashboard/useStaffDashboard';
import {
  formatTransactionRowQuantity,
  useStaffModuleData,
} from '../features/dashboard/useStaffModuleData';
import {
  formatLocalizedCurrency,
  formatLocalizedPercent,
} from '../features/i18n/formatters';
import {
  useCustomerTranslation,
  type CustomerLocale,
} from '../features/i18n/useCustomerLanguage';

const MODULE_DESCRIPTIONS: Record<
  Exclude<StaffModuleId, 'reports' | 'support'>,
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
    en: 'Read-only cash book, bank book and dairy financial balance position.',
    mr: 'रोख व बँक खाते पुस्तक आणि निव्वळ शिल्लक स्थिती.',
    kn: 'ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಪುಸ್ತಕ ಹಾಗೂ ನಿವ್ವಳ ಬಾಕಿ ಸ್ಥಿತಿ.',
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
    en: 'Approved Cow & Buffalo fat/SNF pricing configurations in your scope.',
    mr: 'गाय व म्हैस दूध फॅट/एसएनएफ लागू दरपत्रक संरचना.',
    kn: 'ಹಸು ಮತ್ತು ಎಮ್ಮೆ ಹಾಲಿನ ಫ್ಯಾಟ್/ಎಸ್‌ಎನ್‌ಎಫ್ ದರ ಪಟ್ಟಿಗಳು.',
  },
  'biometrics-rfid': {
    en: 'On-device biometric readiness and RFID / face identity workflow links.',
    mr: 'बायोमेट्रिक चेहरा ओळख सज्जता व RFID कार्ड कार्यपद्धती मार्ग.',
    kn: 'ಬಯೋಮೆಟ್ರಿಕ್ ಮುಖ ಗುರುತಿಸುವಿಕೆ ಸಿದ್ಧತೆ ಮತ್ತು RFID ವಿಭಾಗ ಮಾರ್ಗಗಳು.',
  },
  settings: {
    en: 'Dairy center context, language switch, server permissions & device security.',
    mr: 'डेअरी व केंद्र माहिती, भाषा निवड, अधिकार व उपकरण सुरक्षा.',
    kn: 'ಡೈರಿ ಮತ್ತು ಕೇಂದ್ರದ ಮಾಹಿತಿ, ಭಾಷೆ ಆಯ್ಕೆ, ಅನುಮತಿಗಳು ಮತ್ತು ಸಾಧನ ಭದ್ರತೆ.',
  },
};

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
  retryLabel: string;
  onRetry: () => void;
}> = ({ title, retryLabel, onRetry }) => (
  <ClayCard variant="inset" style={styles.errorCard}>
    <Text style={styles.errorTitle}>{title}</Text>
    <ClayButton title={retryLabel} onPress={onRetry} variant="outline" size="sm" />
  </ClayCard>
);

export const ModuleReadOnlyFooter: React.FC<{ note: string }> = ({ note }) => {
  const { t } = useCustomerTranslation();
  return (
    <View style={styles.readOnlyFooter}>
      <Text style={styles.readOnlyFooterText}>
        {t('shellUpcomingGateBadge')} · {note}
      </Text>
    </View>
  );
};

export interface StaffModuleShellViewProps {
  moduleId: Exclude<StaffModuleId, 'reports' | 'support'>;
}

export const StaffModuleShellView: React.FC<StaffModuleShellViewProps> = ({ moduleId }) => {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { locale, setLocale, t } = useCustomerTranslation();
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

  const navigateGuarded = (route: string) => {
    const decision = evaluateRouteAccess(session, route);
    if (decision.allowed) {
      router.push(route as any);
    }
  };

  const renderMilkCollectionBody = () => {
    const activeData = activeSessionQuery.data;
    const txns = transactionsQuery.data || [];
    const canOpenScan = canAccessStaffTab(permissions, 'scan');
    const shiftStatusLabel = activeData?.isCollectionOpen
      ? t('roleHomeSupervisorStatusOpen')
      : t('roleHomeSupervisorStatusClosed');

    const activeQtyText = !activeData?.activeSession
      ? '—'
      : !activeData.activeSession.isQuantityAggregateSafe ||
        activeData.activeSession.totalQuantity === null
      ? t('dashboardKpiMixedUnitsValue')
      : `${formatMilkQuantity(activeData.activeSession.totalQuantity)} ${
          activeData.activeSession.quantityUnitSuffix || ''
        }`.trim();

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modMilkActiveShiftHeading')}</Text>
            <ClayBadge
              label={shiftStatusLabel}
              variant={activeData?.isCollectionOpen ? 'success' : 'neutral'}
            />
          </View>
          {!gates.canQueryActiveSession ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : activeSessionQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : activeSessionQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => activeSessionQuery.refetch()}
            />
          ) : (
            <>
              <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
                <View style={styles.kpiFlex}>
                  <KpiCard
                    label={t('roleHomeSupervisorKpiShiftStatus')}
                    value={activeData?.activeSession?.sessionCode || shiftStatusLabel}
                    subtitle={activeData?.activeSession?.shift || scopeSubtitle}
                    tone="forest"
                    layout={isWide ? 'row' : 'compact'}
                    icon={<MilkCanKpiIcon size={22} />}
                  />
                </View>
                <View style={styles.kpiFlex}>
                  <KpiCard
                    label={t('dashboardKpiMilkLabel')}
                    value={activeQtyText}
                    subtitle={
                      activeData?.activeSession
                        ? `${formatIndianInteger(activeData.activeSession.transactionCount)} ${t(
                            'dashboardKpiEntriesSuffix'
                          )} · ${formatInrCurrency(activeData.activeSessionAmount)}`
                        : undefined
                    }
                    tone="green"
                    layout={isWide ? 'row' : 'compact'}
                    icon={<RupeeKpiIcon size={22} />}
                  />
                </View>
              </View>

              {canOpenScan ? (
                <ClayButton
                  title={t('modMilkOpenScanWorkspace')}
                  onPress={() => navigateGuarded('/(staff)/scan')}
                  variant="primary"
                  size="md"
                />
              ) : null}
            </>
          )}
        </ClayCard>

        <ClayCard variant="inset" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modMilkHardwareStatusTitle')}</Text>
            <ClayBadge label={t('modShellReadOnlyBadge')} variant="brass" />
          </View>
          <Text style={styles.mutedBody}>{t('modMilkHardwareUnavailable')}</Text>
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modMilkRecentEntriesTitle')}</Text>
            <ClayBadge label={t('modShellScopeCenterBound')} variant="sage" />
          </View>
          <Text style={styles.hintBody}>{t('modMilkUnitGuardNote')}</Text>
          {!gates.canQueryRecentTransactions ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : transactionsQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : transactionsQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => transactionsQuery.refetch()}
            />
          ) : txns.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modMilkNoRecentEntries')}</Text>
          ) : (
            txns.map((item) => (
              <View key={item.id} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>
                    {item.customerName} ({item.farmerCode})
                  </Text>
                  <Text style={styles.rowMeta}>
                    {item.milkCategory} · {item.shiftType}
                    {item.fat !== null ? ` · FAT ${formatLocalizedPercent(item.fat, locale)}` : ''}
                    {item.snf !== null ? ` · SNF ${formatLocalizedPercent(item.snf, locale)}` : ''}
                  </Text>
                </View>
                <Text style={styles.rowAmount}>{formatTransactionRowQuantity(item)}</Text>
              </View>
            ))
          )}
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderFarmersBody = () => {
    const directory = customerDirectoryQuery.data || [];
    const pendingData = pendingCustomersQuery.data;

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modFarmersDirectoryTitle')}</Text>
            <ClayBadge label={`${directory.length}`} variant="forest" />
          </View>
          <ClayInput
            value={farmerSearch}
            onChangeText={setFarmerSearch}
            placeholder={t('modFarmersSearchPlaceholder')}
            accessibilityLabel={t('modFarmersSearchPlaceholder')}
          />

          {!gates.canQueryCustomerDirectory ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : customerDirectoryQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : customerDirectoryQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => customerDirectoryQuery.refetch()}
            />
          ) : directory.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modFarmersEmptyDirectory')}</Text>
          ) : (
            directory.map((farmer) => (
              <View key={farmer.id} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>
                    {farmer.fullName} ({farmer.farmerCode})
                  </Text>
                  <Text style={styles.rowMeta}>
                    {farmer.maskedPhone
                      ? `${t('modFarmersMaskedPhoneLabel')}: ${farmer.maskedPhone}`
                      : scopeSubtitle}
                    {farmer.centerName ? ` · ${farmer.centerName}` : ''}
                  </Text>
                </View>
                <ClayBadge
                  label={farmer.status}
                  variant={farmer.status === 'APPROVED' ? 'success' : 'pending'}
                />
              </View>
            ))
          )}
        </ClayCard>

        {!gates.dataScope.isOrganizationWide ? (
          <ModuleScopeRestrictedCard
            title={t('modFarmersPendingSectionTitle')}
            description={t('roleHomePendingQueueCenterRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
        ) : !gates.canQueryPendingCustomers ? (
          <ModuleScopeRestrictedCard
            title={t('modFarmersPendingSectionTitle')}
            description={t('modShellPermissionRestrictedDesc')}
            badgeText={t('modShellReadOnlyBadge')}
          />
        ) : (
          <ClayCard variant="raised" style={styles.sectionCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>{t('modFarmersPendingSectionTitle')}</Text>
              <ClayBadge label={`${pendingData?.count ?? 0}`} variant="brass" />
            </View>
            {pendingCustomersQuery.isLoading ? (
              <ModuleLoadingCard label={t('modShellLoadingData')} />
            ) : pendingCustomersQuery.isError ? (
              <ModuleErrorCard
                title={t('modShellErrorTitle')}
                retryLabel={t('modShellRetryBtn')}
                onRetry={() => pendingCustomersQuery.refetch()}
              />
            ) : !pendingData || pendingData.items.length === 0 ? (
              <Text style={styles.mutedBody}>{t('roleHomeRegQueueEmpty')}</Text>
            ) : (
              pendingData.items.map((item) => (
                <View key={item.id} style={styles.listRow}>
                  <View style={styles.listRowMain}>
                    <Text style={styles.rowTitle}>{item.fullName}</Text>
                    <Text style={styles.rowMeta}>
                      {item.farmerCode || 'PENDING'}
                      {item.phoneMasked ? ` · ${item.phoneMasked}` : ''}
                      {item.centerName ? ` · ${item.centerName}` : ''}
                    </Text>
                  </View>
                  <ClayBadge label={item.status} variant="pending" />
                </View>
              ))
            )}
          </ClayCard>
        )}

        {canAccessStaffModule(permissions, 'biometrics-rfid') ? (
          <ClayButton
            title={t('modFarmersOpenBiometrics')}
            onPress={() => navigateGuarded('/(staff)/module/biometrics-rfid')}
            variant="outline"
            size="md"
          />
        ) : null}

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderBillingPaymentsBody = () => {
    if (!gates.dataScope.isOrganizationWide) {
      return (
        <>
          <ModuleScopeRestrictedCard
            title={t('modShellScopeRestrictedTitle')}
            description={t('modShellScopeRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
          <ModuleReadOnlyFooter note={t('modBillingReadOnlyWriteNotice')} />
        </>
      );
    }

    const batchesData = paymentBatchesQuery.data;
    const bills = billsQuery.data || [];

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modBillingBatchesTitle')}</Text>
            <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
          </View>
          {!gates.canQueryPaymentBatches ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : paymentBatchesQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : paymentBatchesQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => paymentBatchesQuery.refetch()}
            />
          ) : (
            <>
              <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
                <View style={styles.kpiFlex}>
                  <KpiCard
                    label={t('modBillingPendingApprovalLabel')}
                    value={formatIndianInteger(batchesData?.overview.pendingCount ?? 0)}
                    subtitle={formatInrCurrency(batchesData?.overview.pendingTotalAmount ?? 0)}
                    tone="brass"
                    layout={isWide ? 'row' : 'compact'}
                    icon={<RupeeKpiIcon size={22} />}
                  />
                </View>
                <View style={styles.kpiFlex}>
                  <KpiCard
                    label={t('modBillingSettledSubmittedLabel')}
                    value={formatIndianInteger(batchesData?.overview.completedCount ?? 0)}
                    subtitle={`${t('roleHomeTotalCountLabel')}: ${
                      batchesData?.overview.totalBatches ?? 0
                    }`}
                    tone="green"
                    layout={isWide ? 'row' : 'compact'}
                    icon={<FarmersGroupKpiIcon size={22} />}
                  />
                </View>
              </View>

              {(batchesData?.items || []).slice(0, 6).map((batch) => (
                <View key={batch.id} style={styles.listRow}>
                  <View style={styles.listRowMain}>
                    <Text style={styles.rowTitle}>{batch.batchNumber}</Text>
                    <Text style={styles.rowMeta}>{batch.payoutCount} {t('staffModPayoutsSuffix')}</Text>
                  </View>
                  <View style={styles.rowRightCol}>
                    <Text style={styles.rowAmount}>{formatInrCurrency(batch.totalAmount)}</Text>
                    <ClayBadge
                      label={batch.status}
                      variant={
                        batch.status.includes('SETTLED') || batch.status.includes('PAID')
                          ? 'success'
                          : batch.status.includes('SUBMITTED')
                          ? 'info'
                          : 'pending'
                      }
                    />
                  </View>
                </View>
              ))}
            </>
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modBillingBillsGenerated')}</Text>
            <ClayBadge label={`${bills.length}`} variant="sage" />
          </View>
          {!gates.canQueryBills ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : billsQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : billsQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => billsQuery.refetch()}
            />
          ) : bills.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modBillingEmptyBills')}</Text>
          ) : (
            bills.slice(0, 8).map((bill) => (
              <View key={bill.id} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>
                    #{bill.billNumber} · {bill.customerName || bill.customerCode || t('staffModFarmerFallback')}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {bill.cycleName} · {bill.billStatus}
                  </Text>
                </View>
                <View style={styles.rowRightCol}>
                  <Text style={styles.rowAmount}>{formatInrCurrency(bill.netPayableAmount)}</Text>
                  <ClayBadge
                    label={bill.paymentStatus}
                    variant={bill.paymentStatus === 'PAID' ? 'success' : 'warning'}
                  />
                </View>
              </View>
            ))
          )}
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modBillingReadOnlyWriteNotice')} />
      </>
    );
  };

  const renderAdvancesBody = () => {
    if (!gates.dataScope.isOrganizationWide) {
      return (
        <>
          <ModuleScopeRestrictedCard
            title={t('modShellScopeRestrictedTitle')}
            description={t('modShellScopeRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
          <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
        </>
      );
    }

    const summary = advancesReportQuery.data;
    const records = advancesListQuery.data || [];

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modAdvancesSummaryTitle')}</Text>
            <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
          </View>
          {!gates.canQueryAdvancesReport ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : advancesReportQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : advancesReportQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => advancesReportQuery.refetch()}
            />
          ) : (
            <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modAdvancesDisbursedLabel')}
                  value={formatInrCurrency(summary?.totalDisbursedPrincipal ?? 0)}
                  subtitle={`${t('roleHomeActiveCountLabel')}: ${summary?.activeCount ?? 0}`}
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modAdvancesRecoveredLabel')}
                  value={formatInrCurrency(summary?.totalRecovered ?? 0)}
                  subtitle={`${t('roleHomeAccountantAdvancesLabel')}: ${formatInrCurrency(
                    summary?.totalActiveOutstanding ?? 0
                  )}`}
                  tone="brass"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
            </View>
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modAdvancesActiveLoansTitle')}</Text>
          {!gates.canQueryAdvancesList ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : advancesListQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : advancesListQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => advancesListQuery.refetch()}
            />
          ) : records.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modAdvancesEmptyList')}</Text>
          ) : (
            records.slice(0, 8).map((adv) => (
              <View key={adv.id} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>
                    {adv.customerName}
                    {adv.farmerCode ? ` (${adv.farmerCode})` : ''}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {t('modAdvancesDisbursedLabel')}: {formatInrCurrency(adv.amount)}
                  </Text>
                </View>
                <View style={styles.rowRightCol}>
                  <Text style={styles.rowAmount}>{formatInrCurrency(adv.remainingAmount)}</Text>
                  <ClayBadge
                    label={adv.status}
                    variant={adv.status === 'RECOVERED' ? 'success' : 'pending'}
                  />
                </View>
              </View>
            ))
          )}
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderLedgerBody = () => {
    if (!gates.dataScope.isOrganizationWide) {
      return (
        <>
          <ModuleScopeRestrictedCard
            title={t('modShellScopeRestrictedTitle')}
            description={t('modShellScopeRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
          <ModuleReadOnlyFooter note={t('modLedgerCreditDebitNote')} />
        </>
      );
    }

    const cb = cashBankBookQuery.data;
    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modLedgerCashBookTitle')}</Text>
            <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
          </View>
          {!gates.canQueryCashBankBook ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : cashBankBookQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : cashBankBookQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => cashBankBookQuery.refetch()}
            />
          ) : (
            <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modLedgerCashBalanceLabel')}
                  value={formatInrCurrency(cb?.netCashBalance ?? 0)}
                  subtitle={`+${formatInrCurrency(cb?.totalCashIn ?? 0)} / -${formatInrCurrency(
                    cb?.totalCashOut ?? 0
                  )}`}
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modLedgerBankBalanceLabel')}
                  value={formatInrCurrency(cb?.netBankBalance ?? 0)}
                  subtitle={`+${formatInrCurrency(cb?.totalBankIn ?? 0)} / -${formatInrCurrency(
                    cb?.totalBankOut ?? 0
                  )}`}
                  tone="green"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
            </View>
          )}
        </ClayCard>
        <ModuleReadOnlyFooter note={t('modLedgerCreditDebitNote')} />
      </>
    );
  };

  const renderBonusBody = () => {
    if (!gates.dataScope.isOrganizationWide) {
      return (
        <>
          <ModuleScopeRestrictedCard
            title={t('modShellScopeRestrictedTitle')}
            description={t('modShellScopeRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
          <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
        </>
      );
    }

    const summary = bonusSummaryQuery.data;
    const periods = bonusPeriodsQuery.data || [];

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modBonusOverviewTitle')}</Text>
            <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
          </View>
          {!gates.canQueryBonusSummary ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : bonusSummaryQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : bonusSummaryQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => bonusSummaryQuery.refetch()}
            />
          ) : (
            <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modBonusTotalAllocatedLabel')}
                  value={formatInrCurrency(summary?.totalAllocatedAmount ?? 0)}
                  subtitle={`${t('modBonusPeriodsCountLabel')}: ${
                    summary?.totalPeriodsCount ?? periods.length
                  }`}
                  tone="brass"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modBonusCreditedLabel')}
                  value={formatInrCurrency(summary?.postedAmount ?? 0)}
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
            </View>
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modBonusPeriodsListTitle')}</Text>
          {bonusPeriodsQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : periods.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modBonusEmptyPeriods')}</Text>
          ) : (
            periods.slice(0, 8).map((p) => (
              <View key={p.id} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>{p.name}</Text>
                  <Text style={styles.rowMeta}>{p.financialYear}</Text>
                </View>
                <View style={styles.rowRightCol}>
                  <Text style={styles.rowAmount}>{formatInrCurrency(p.totalAllocatedAmount)}</Text>
                  <ClayBadge label={p.status} variant={p.status === 'CLOSED' ? 'success' : 'brass'} />
                </View>
              </View>
            ))
          )}
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderStockInventoryBody = () => {
    const feedData = feedProductsQuery.data;
    const finData = feedFinancialQuery.data;

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modStockOverviewTitle')}</Text>
            <ClayBadge
              label={`${t('modStockTotalSkusLabel')}: ${feedData?.totalProducts ?? 0}`}
              variant="forest"
            />
          </View>
          <Text style={styles.hintBody}>{t('modStockUnitGuardNote')}</Text>

          {!gates.canQueryFeedProducts ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : feedProductsQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : feedProductsQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => feedProductsQuery.refetch()}
            />
          ) : !feedData || feedData.items.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modStockEmptySkus')}</Text>
          ) : (
            feedData.items.map((sku) => (
              <View key={sku.id} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>
                    {sku.name}
                    {sku.code ? ` (${sku.code})` : ''}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {sku.categoryName || t('staffModFeedItemFallback')} · {t('roleHomeInventoryMinLabel')}:{' '}
                    {sku.minimumStockLevel} {sku.baseUnit}
                  </Text>
                </View>
                <View style={styles.rowRightCol}>
                  <Text style={styles.rowAmount}>
                    {sku.currentStock} {sku.baseUnit}
                  </Text>
                  {sku.isLowStock ? (
                    <ClayBadge label={t('roleHomeInventoryKpiLowStock')} variant="warning" />
                  ) : (
                    <ClayBadge label={t('modStockCurrentQtyLabel')} variant="success" />
                  )}
                </View>
              </View>
            ))
          )}
        </ClayCard>

        {!gates.dataScope.isOrganizationWide ? (
          <ModuleScopeRestrictedCard
            title={t('roleHomeInventoryKpiValue')}
            description={t('modShellScopeRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
        ) : gates.canQueryFeedFinancialSummary ? (
          <ClayCard variant="raised" style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>{t('roleHomeInventoryKpiValue')}</Text>
            {feedFinancialQuery.isLoading ? (
              <ModuleLoadingCard label={t('modShellLoadingData')} />
            ) : (
              <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
                <View style={styles.kpiFlex}>
                  <KpiCard
                    label={t('roleHomeInventoryKpiValue')}
                    value={formatInrCurrency(finData?.totalInventoryValueAtCost ?? 0)}
                    tone="forest"
                    layout={isWide ? 'row' : 'compact'}
                    icon={<RupeeKpiIcon size={22} />}
                  />
                </View>
                <View style={styles.kpiFlex}>
                  <KpiCard
                    label={t('roleHomeInventorySupplierPayable')}
                    value={formatInrCurrency(finData?.supplierPayableOutstanding ?? 0)}
                    subtitle={`${t('roleHomeInventoryCustomerDue')}: ${formatInrCurrency(
                      finData?.customerFeedOutstandingNet ?? 0
                    )}`}
                    tone="brass"
                    layout={isWide ? 'row' : 'compact'}
                    icon={<RupeeKpiIcon size={22} />}
                  />
                </View>
              </View>
            )}
          </ClayCard>
        ) : null}

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderRetailDispatchBody = () => {
    if (!gates.dataScope.isOrganizationWide) {
      return (
        <>
          <ModuleScopeRestrictedCard
            title={t('modShellScopeRestrictedTitle')}
            description={t('modShellScopeRestrictedDesc')}
            badgeText={t('roleHomeCenterScopeRestricted')}
          />
          <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
        </>
      );
    }

    const retail = retailSummaryQuery.data;
    const bulk = bulkDispatchSummaryQuery.data;

    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modDispatchRetailTitle')}</Text>
            <ClayBadge label={t('modShellScopeOrgWide')} variant="forest" />
          </View>
          {!gates.canQueryRetailSummary ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : retailSummaryQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : retailSummaryQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => retailSummaryQuery.refetch()}
            />
          ) : (
            <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('dashboardKpiValueLabel')}
                  value={formatInrCurrency(retail?.totalRevenue ?? 0)}
                  subtitle={`${t('modDispatchOrdersCountLabel')}: ${retail?.totalSalesCount ?? 0}`}
                  tone="forest"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('dashboardKpiMilkLabel')}
                  value={
                    retail && retail.isQuantityAggregateSafe && retail.totalQuantity !== null
                      ? `${formatMilkQuantity(retail.totalQuantity)} ${
                          retail.quantityUnitSuffix || ''
                        }`.trim()
                      : t('dashboardKpiMixedUnitsValue')
                  }
                  tone="green"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<MilkCanKpiIcon size={22} />}
                />
              </View>
            </View>
          )}
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modDispatchBulkTitle')}</Text>
          {!gates.canQueryBulkDispatchSummary ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : bulkDispatchSummaryQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : bulkDispatchSummaryQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => bulkDispatchSummaryQuery.refetch()}
            />
          ) : (
            <View style={[styles.kpiRow, isWide && styles.kpiRowWide]}>
              <View style={styles.kpiFlex}>
                <KpiCard
                  label={t('modDispatchSettledLabel')}
                  value={formatInrCurrency(bulk?.settledAmount ?? 0)}
                  subtitle={`${t('modDispatchOrdersCountLabel')}: ${
                    bulk?.dispatchCount ?? 0
                  } · ${formatInrCurrency(bulk?.totalInvoiceAmount ?? 0)}`}
                  tone="brass"
                  layout={isWide ? 'row' : 'compact'}
                  icon={<RupeeKpiIcon size={22} />}
                />
              </View>
            </View>
          )}
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderRateChartsBody = () => {
    const charts = rateChartsQuery.data || [];
    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modRatesOverviewTitle')}</Text>
            <ClayBadge
              label={
                gates.dataScope.isOrganizationWide
                  ? t('modShellScopeOrgWide')
                  : t('modShellScopeCenterBound')
              }
              variant="forest"
            />
          </View>
          {!gates.canQueryRateCharts ? (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          ) : rateChartsQuery.isLoading ? (
            <ModuleLoadingCard label={t('modShellLoadingData')} />
          ) : rateChartsQuery.isError ? (
            <ModuleErrorCard
              title={t('modShellErrorTitle')}
              retryLabel={t('modShellRetryBtn')}
              onRetry={() => rateChartsQuery.refetch()}
            />
          ) : charts.length === 0 ? (
            <Text style={styles.mutedBody}>{t('modRatesEmptyCharts')}</Text>
          ) : (
            charts.map((chart) => (
              <View key={`${chart.chartId}-${chart.versionNumber ?? 0}`} style={styles.listRow}>
                <View style={styles.listRowMain}>
                  <Text style={styles.rowTitle}>{chart.name}</Text>
                  <Text style={styles.rowMeta}>
                    {chart.milkCategory} · {chart.pricingType}
                    {chart.versionNumber !== null ? ` · v${chart.versionNumber}` : ''}
                    {chart.baseRate !== null
                      ? ` · ${t('modRatesBaseRateLabel')}: ${formatLocalizedCurrency(chart.baseRate, locale, { decimals: 2 })}`
                      : ''}
                  </Text>
                </View>
                <ClayBadge
                  label={chart.versionStatus}
                  variant={
                    chart.versionStatus === 'APPROVED' || chart.isActive ? 'success' : 'pending'
                  }
                />
              </View>
            ))
          )}
        </ClayCard>
        <ModuleReadOnlyFooter note={t('modRatesReadOnlyNotice')} />
      </>
    );
  };

  const renderBiometricsRfidBody = () => {
    const readiness = faceReadinessQuery.data;
    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t('modIdentityReadinessTitle')}</Text>
            <ClayBadge
              label={readiness?.ready ? t('modIdentityReadyBadge') : t('modIdentityPendingBadge')}
              variant={readiness?.ready ? 'success' : 'brass'}
            />
          </View>
          <Text style={styles.mutedBody}>
            {readiness?.provider || 'ON_DEVICE_EMBEDDING'}
            {readiness?.modelName ? ` · ${readiness.modelName}` : ''}
          </Text>
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modIdentityEnrollmentEntryTitle')}</Text>
          {canAccessStaffModule(permissions, 'farmers') ? (
            <ClayButton
              title={t('modIdentityOpenFarmersDir')}
              onPress={() => navigateGuarded('/(staff)/module/farmers')}
              variant="outline"
              size="md"
            />
          ) : (
            <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
          )}
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modIdentityNoWritesNotice')} />
      </>
    );
  };

  const renderSettingsBody = () => {
    const localeChoices: { code: CustomerLocale; label: string }[] = [
      { code: 'en', label: 'English' },
      { code: 'mr', label: 'मराठी' },
      { code: 'kn', label: 'ಕನ್ನಡ' },
    ];
    return (
      <>
        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modSettingsWorkspaceTitle')}</Text>
          <View style={styles.listRow}>
            <Text style={styles.rowMeta}>{t('staffModuleDairyLabel')}</Text>
            <Text style={styles.rowTitle}>{dairyTitle}</Text>
          </View>
          <View style={styles.listRow}>
            <Text style={styles.rowMeta}>{t('staffModuleRoleLabel')}</Text>
            <ClayBadge label={roleLabel} variant="forest" />
          </View>
          <View style={styles.listRow}>
            <Text style={styles.rowMeta}>{t('staffModuleScopeLabel')}</Text>
            <Text style={styles.rowTitle}>
              {gates.dataScope.isOrganizationWide ? t('modShellScopeOrgWide') : scopeSubtitle}
            </Text>
          </View>
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modSettingsLanguageTitle')}</Text>
          <View style={styles.chipRow}>
            {localeChoices.map((choice) => {
              const active = locale === choice.code;
              return (
                <Pressable
                  key={choice.code}
                  onPress={() => setLocale(choice.code)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t('brandSwitchLanguageA11y', { language: choice.label })}
                  style={[styles.langChip, active && styles.langChipActive]}
                >
                  <Text style={[styles.langChipText, active && styles.langChipTextActive]}>
                    {choice.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ClayCard>

        <ClayCard variant="raised" style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{t('modSettingsPermissionsTitle')}</Text>
          <View style={styles.chipRow}>
            {permissions.slice(0, 12).map((p) => (
              <ClayBadge key={p} label={p} variant="sage" />
            ))}
          </View>
          <ClayButton
            title={t('modSettingsSecurityEntry')}
            onPress={() => navigateGuarded('/(staff)/security')}
            variant="primary"
            size="md"
          />
          <Text style={styles.hintBody}>{t('modSettingsHardwarePreview')}</Text>
        </ClayCard>

        <ModuleReadOnlyFooter note={t('modShellReadOnlyNote')} />
      </>
    );
  };

  const renderModuleContent = () => {
    switch (moduleId) {
      case 'milk-collection':
        return renderMilkCollectionBody();
      case 'farmers':
        return renderFarmersBody();
      case 'billing-payments':
        return renderBillingPaymentsBody();
      case 'advances':
        return renderAdvancesBody();
      case 'ledger':
        return renderLedgerBody();
      case 'bonus-incentives':
        return renderBonusBody();
      case 'stock-inventory':
        return renderStockInventoryBody();
      case 'retail-dispatch':
        return renderRetailDispatchBody();
      case 'rate-charts':
        return renderRateChartsBody();
      case 'biometrics-rfid':
        return renderBiometricsRfidBody();
      case 'settings':
      default:
        return renderSettingsBody();
    }
  };

  return (
    <View style={styles.root}>
      <ConnectedStaffShellHeader title={titleText} subtitle={scopeSubtitle} />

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
              <ClayBadge label={t('modShellReadOnlyBadge')} variant="brass" />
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
  sectionCard: {
    padding: 14,
    gap: 10,
    backgroundColor: DFARM_COLORS.paper,
  },
  sectionTitle: {
    ...DFARM_TYPOGRAPHY.h3,
    fontSize: 15,
    fontWeight: '800',
    color: DFARM_COLORS.ink,
  },
  mutedBody: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    color: DFARM_COLORS.muted,
    lineHeight: 19,
  },
  hintBody: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.brassInk,
    backgroundColor: DFARM_COLORS.brassPale,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.sm,
    lineHeight: 16,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiRowWide: {
    gap: 12,
  },
  kpiFlex: {
    flex: 1,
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
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
    gap: 10,
  },
  listRowMain: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  rowMeta: {
    ...DFARM_TYPOGRAPHY.bodySm,
    color: DFARM_COLORS.muted,
  },
  rowRightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  rowAmount: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '800',
    color: DFARM_COLORS.forest,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  langChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 40,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
    justifyContent: 'center',
    alignItems: 'center',
  },
  langChipActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  langChipText: {
    ...DFARM_TYPOGRAPHY.bodyMd,
    fontWeight: '700',
    color: DFARM_COLORS.ink,
  },
  langChipTextActive: {
    color: '#FFFFFF',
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
