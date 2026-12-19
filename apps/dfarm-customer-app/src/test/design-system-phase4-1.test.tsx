import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) {
      return Object.assign({}, ...style.map(flatten));
    }
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      const flat = flatten(resolvedStyle);
      return React.createElement(
        tag,
        {
          ...rest,
          'data-style': JSON.stringify(flat),
        },
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });
    Comp.displayName = tag;
    return Comp;
  };
  return {
    View: makeHost('rn-view'),
    Image: makeHost('rn-image'),
    Text: makeHost('rn-text'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    Modal: ({ visible, children }: any) =>
      visible ? React.createElement('rn-modal', null, children) : null,
    TouchableWithoutFeedback: ({ children }: any) =>
      React.createElement('rn-touchable', null, children),
    ActivityIndicator: makeHost('rn-activity-indicator'),
    Platform: { OS: 'android', Version: '14' },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
      flatten,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const makeSvgHost = (tag: string) => (props: any) =>
    React.createElement(tag, props, props?.children);
  return {
    __esModule: true,
    default: makeSvgHost('svg-root'),
    Svg: makeSvgHost('svg-root'),
    Path: makeSvgHost('svg-path'),
    Circle: makeSvgHost('svg-circle'),
    Rect: makeSvgHost('svg-rect'),
    Ellipse: makeSvgHost('svg-ellipse'),
    G: makeSvgHost('svg-g'),
    Defs: makeSvgHost('svg-defs'),
    LinearGradient: makeSvgHost('svg-linear-gradient'),
    RadialGradient: makeSvgHost('svg-radial-gradient'),
    Stop: makeSvgHost('svg-stop'),
  };
});

import {
  DDFARM_PALETTE,
  DFARM_COLORS,
  DFARM_TILE_TINTS,
  DFARM_SHADOWS,
  DFARM_TYPOGRAPHY,
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayHeader,
  ClayInput,
  ClayModal,
  ClayOTPInput,
  ClayEmptyState,
  ClayErrorState,
  ClayLoadingState,
  DistanceBadge,
  AnimalSelector,
  StatusTimeline,
  CommandTile,
  KpiCard,
  HeroBannerCard,
  computeHeroArtworkSize,
} from '../design-system';

import {
  DDFarmEmblemIcon,
  DFarmBrandMark,
  DFarmSproutBrandMark,
  DFarmSplashLogo,
  DairyFarmIllustration,
  BottomLeftWaves,
  BottomRightLeaves,
  TopLeftLeaves,
  CurvedAccentLine,
  CurvedPastureDivider,
  BellIcon,
  SyncArrowsIcon,
  QrScanIcon,
  AnalyticsBarIcon,
  MoreDotsIcon,
  ChevronRightIcon,
  RoleHouseIcon,
  MilkCanKpiIcon,
  RupeeKpiIcon,
  FarmersGroupKpiIcon,
  MilkCollectionTileIcon,
  BillingPaymentsTileIcon,
  ReportsTileIcon,
  FarmersTileIcon,
  AdvancesTileIcon,
  StockInventoryTileIcon,
  BonusIncentivesTileIcon,
  SupportTileIcon,
  RetailDispatchTileIcon,
  SettingsTileIcon,
  LedgerTileIcon,
  HelpCenterTileIcon,
  SecurityShieldSolidIcon,
  CalendarBadgeIcon,
  ClockOutlineIcon,
  TaskDocIcon,
  HeroPastureIllustration,
  LocationPinIcon,
  GpsPulseIcon,
  DairyCenterIcon,
  StatusPendingIllustration,
  StatusApprovedIllustration,
  StatusRejectedIllustration,
  FaceOvalGuide,
  BiometricSuccessBadge,
  CameraPermissionIllustration,
  CowIcon,
  BuffaloIcon,
  HerdIcon,
  NavHomeIcon,
  NavMilkIcon,
  NavKhataIcon,
  NavBillsIcon,
  NavProfileIcon,
  ShiftSunIcon,
  ShiftMoonIcon,
  ReceiptSealIcon,
} from '../assets/vectors';

describe('Phase 4.1 — Forest Green & Ivory Theme Tokens, Clay Compatibility & New Primitives', () => {
  it('exposes approved Forest + Ivory tokens and preserves all legacy DFARM_COLORS keys', () => {
    expect(DDFARM_PALETTE.forest).toBe('#173F33');
    expect(DDFARM_PALETTE.evergreen).toBe('#245844');
    expect(DDFARM_PALETTE.ivory).toBe('#F7F5EB');
    expect(DDFARM_PALETTE.paper).toBe('#FFFEFA');
    expect(DDFARM_PALETTE.sage).toBe('#DDE9DC');
    expect(DDFARM_PALETTE.brass).toBe('#C6A66A');
    expect(DDFARM_PALETTE.ink).toBe('#1C2C25');

    // Legacy compatibility keys mapped cleanly
    expect(DFARM_COLORS.primaryCream).toBe('#F7F5EB');
    expect(DFARM_COLORS.primaryOrange).toBe('#173F33');
    expect(DFARM_COLORS.secondaryOrange).toBe('#245844');
    expect(DFARM_COLORS.peach).toBe('#EEF3EA');
    expect(DFARM_COLORS.primaryText).toBe('#1C2C25');
    expect(DFARM_COLORS.secondaryText).toBe('#6C7A70');
    expect(DFARM_COLORS.border).toBe('#E1E6DC');
    expect(DFARM_COLORS.surfaceWhite).toBe('#FFFEFA');
    expect(DFARM_COLORS.surfaceCard).toBe('#FFFEFA');
    expect(DFARM_COLORS.surfaceInset).toBe('#F1F0E6');
    expect(DFARM_COLORS.cowTag).toBe('#A86A18');
    expect(DFARM_COLORS.buffaloTag).toBe('#386B88');

    // Shadows and typography keys remain intact
    expect(DFARM_SHADOWS.clayCard.shadowColor).toBe('#193628');
    expect(DFARM_SHADOWS.heroCard).toBeDefined();
    expect(DFARM_TYPOGRAPHY.numberDisplay.color).toBe('#173F33');
    expect(DFARM_TYPOGRAPHY.heroTitle.color).toBe('#FFFFFF');
    expect(Object.keys(DFARM_TILE_TINTS)).toEqual(
      expect.arrayContaining(['forest', 'blue', 'green', 'violet', 'amber', 'teal', 'rose', 'orange', 'brass'])
    );
  });

  it('renders all existing Clay components with backward-compatible props and legible contrast', () => {
    // Critical regression check: ClayCard variant="orange" must remain a light Sage surface so dark Ink text inside existing screens remains legible
    const orangeCardHtml = renderToStaticMarkup(
      <ClayCard variant="orange" decorativeCorner>
        <MilkCanKpiIcon />
      </ClayCard>
    );
    expect(orangeCardHtml).toContain(DFARM_COLORS.sageSoft);
    expect(orangeCardHtml).not.toContain(`"backgroundColor":"${DFARM_COLORS.forest}"`);

    const allCardsHtml = renderToStaticMarkup(
      <>
        <ClayCard variant="raised">Raised</ClayCard>
        <ClayCard variant="highlight">Highlight</ClayCard>
        <ClayCard variant="inset">Inset</ClayCard>
        <ClayCard variant="forest" onPress={() => {}}>Forest</ClayCard>
        <ClayCard variant="sage">Sage</ClayCard>
        <ClayCard variant="brass">Brass</ClayCard>
      </>
    );
    expect(allCardsHtml).toContain('Raised');
    expect(allCardsHtml).toContain('Forest');
    expect(allCardsHtml).toContain('Brass');

    const buttonsHtml = renderToStaticMarkup(
      <>
        <ClayButton title="Primary" onPress={() => {}} variant="primary" size="lg" />
        <ClayButton title="Secondary" onPress={() => {}} variant="secondary" size="md" />
        <ClayButton title="Outline" onPress={() => {}} variant="outline" size="sm" />
        <ClayButton title="Ghost" onPress={() => {}} variant="ghost" />
        <ClayButton title="Danger" onPress={() => {}} variant="danger" />
        <ClayButton title="Brass" onPress={() => {}} variant="brass" />
        <ClayButton title="Loading" onPress={() => {}} loading />
      </>
    );
    expect(buttonsHtml).toContain('Primary');
    expect(buttonsHtml).toContain('Brass');
    expect(buttonsHtml).toContain('rn-activity-indicator');

    const badgesHtml = renderToStaticMarkup(
      <>
        <ClayBadge label="COW" variant="cow" />
        <ClayBadge label="BUFFALO" variant="buffalo" />
        <ClayBadge label="ACTIVE" variant="success" />
        <ClayBadge label="PENDING" variant="pending" />
        <ClayBadge label="WARN" variant="warning" />
        <ClayBadge label="ERROR" variant="error" />
        <ClayBadge label="STAFF" variant="orange" />
        <ClayBadge label="NEUTRAL" variant="neutral" />
        <ClayBadge label="OWNER" variant="brass" />
        <ClayBadge label="VERIFIED" variant="forest" />
      </>
    );
    expect(badgesHtml).toContain('COW');
    expect(badgesHtml).toContain('OWNER');
    expect(badgesHtml).toContain('VERIFIED');

    const miscHtml = renderToStaticMarkup(
      <>
        <ClayHeader title="DDFarm" subtitle="Header Sub" onBack={() => {}} showBrandDot />
        <ClayInput label="Phone" value="9876543210" error="Invalid" helperText="10 digits" />
        <ClayModal visible onClose={() => {}} title="Modal Title" subtitle="Sub">
          Modal Body
        </ClayModal>
        <ClayOTPInput value="123" onChange={() => {}} />
        <ClayEmptyState title="Empty" description="Nothing yet" actionTitle="Retry" onAction={() => {}} />
        <ClayErrorState message="Failed" onRetry={() => {}} />
        <ClayLoadingState message="Loading" />
        <DistanceBadge distanceKm={0.45} />
        <DistanceBadge distanceKm={2.4} />
        <AnimalSelector value="BOTH" onChange={() => {}} />
        <StatusTimeline
          steps={[
            { title: 'Step 1', subtitle: 'Done', status: 'completed' },
            { title: 'Step 2', subtitle: 'Now', status: 'current' },
            { title: 'Step 3', subtitle: 'Next', status: 'pending' },
          ]}
        />
      </>
    );
    expect(miscHtml).toContain('Header Sub');
    expect(miscHtml).toContain('Modal Body');
    expect(miscHtml).toContain('450 m');
    expect(miscHtml).toContain('2.4 km');
    expect(miscHtml).toContain('Buffalo');
    expect(miscHtml).toContain('Step 2');
  });

  it('renders HeroBannerCard, KpiCard, and CommandTile across variants and states', () => {
    const heroHtml = renderToStaticMarkup(
      <HeroBannerCard
        testID="test-hero"
        greeting="Welcome Back!"
        title="Ramesh Patil"
        subtitle="Green Valley Dairy"
        roleLabel="Owner"
        onRolePress={() => {}}
      />
    );
    expect(heroHtml).toContain('Welcome Back!');
    expect(heroHtml).toContain('Ramesh Patil');
    expect(heroHtml).toContain('Green Valley Dairy');
    expect(heroHtml).toContain('Owner');
    expect(heroHtml).toContain('rn-image');
    expect(heroHtml).toContain('heroEmeraldGlow');
    expect(heroHtml).toContain('heroChampagneAmbient');
    expect(heroHtml).toContain('heroArtworkLeftFade');
    expect(heroHtml).toContain('heroArtworkGoldArc');
    expect(heroHtml).toContain('heroGoldPillGrad');
    expect(heroHtml).toContain('svg-root');

    // Explicit 1:1 square image dimensions matching artwork slot (no aspectRatio crop bug)
    expect(heroHtml).toContain('&quot;width&quot;:157,&quot;height&quot;:157');
    expect(heroHtml).toContain('test-hero-artwork-slot');
    expect(heroHtml).toContain('test-hero-image');

    // Responsive square sizing leaves readable text column across narrow phones to tablets
    expect(computeHeroArtworkSize(289, 158)).toBe(133); // 320dp phone
    expect(289 - computeHeroArtworkSize(289, 158)).toBeGreaterThanOrEqual(156);
    expect(computeHeroArtworkSize(329, 158)).toBe(157); // 360dp phone (48% of 329)
    expect(computeHeroArtworkSize(369, 158)).toBe(158); // 400dp phone
    expect(computeHeroArtworkSize(717, 158)).toBe(158); // 768dp tablet
    expect(computeHeroArtworkSize(329, 204)).toBe(157); // 360dp phone, larger font height

    const heroStaticHtml = renderToStaticMarkup(
      <HeroBannerCard
        title="Shift Operations"
        roleLabel="Supervisor"
        showPastureArtwork={false}
        badgeVariant="sage"
        footerContent={<span>74 / 90 Farmers</span>}
      />
    );
    expect(heroStaticHtml).toContain('74 / 90 Farmers');
    expect(heroStaticHtml).toContain('Supervisor');
    expect(heroStaticHtml).not.toContain('rn-image');

    const heroCustomHtml = renderToStaticMarkup(
      <HeroBannerCard
        title="Custom Banner"
        rightArtwork={<span data-custom-art="yes">art</span>}
      />
    );
    expect(heroCustomHtml).toContain('data-custom-art="yes"');
    expect(heroCustomHtml).not.toContain('rn-image');

    const kpiHtml = renderToStaticMarkup(
      <>
        <KpiCard
          label="Today's Milk"
          value="1,248 L"
          trendText="↑ 6%"
          trendDirection="up"
          tone="blue"
          layout="compact"
          icon={<MilkCanKpiIcon size={20} />}
        />
        <KpiCard
          label="Today's Collection"
          value="₹ 1,24,850"
          trendText="↑ 8%"
          tone="green"
          layout="row"
          icon={<RupeeKpiIcon size={22} />}
          onPress={() => {}}
        />
        <KpiCard label="Active Farmers" value={86} loading tone="forest" />
      </>
    );
    expect(kpiHtml).toContain('1,248 L');
    expect(kpiHtml).toContain('₹ 1,24,850');
    expect(kpiHtml).toContain('↑ 6%');
    expect(kpiHtml).toContain('—');

    const tileHtml = renderToStaticMarkup(
      <>
        <CommandTile
          title="Milk Collection"
          icon={<MilkCollectionTileIcon />}
          tone="blue"
          onPress={() => {}}
        />
        <CommandTile
          title="Billing & Payments"
          subtitle="Cycle 2"
          badgeText="NEW"
          icon={<BillingPaymentsTileIcon />}
          tone="green"
          disabled
        />
      </>
    );
    expect(tileHtml).toContain('Milk Collection');
    expect(tileHtml).toContain('Billing &amp; Payments');
    expect(tileHtml).toContain('NEW');
  });

  it('renders all shared vector marks and dashboard icons cleanly', () => {
    const vectorsHtml = renderToStaticMarkup(
      <>
        <DDFarmEmblemIcon />
        <DFarmBrandMark />
        <DFarmSproutBrandMark />
        <DFarmSplashLogo />
        <DairyFarmIllustration />
        <BottomLeftWaves />
        <BottomRightLeaves />
        <TopLeftLeaves />
        <CurvedAccentLine />
        <CurvedPastureDivider />
        <BellIcon />
        <SyncArrowsIcon />
        <QrScanIcon />
        <AnalyticsBarIcon />
        <MoreDotsIcon />
        <ChevronRightIcon />
        <RoleHouseIcon />
        <MilkCanKpiIcon />
        <RupeeKpiIcon />
        <FarmersGroupKpiIcon />
        <MilkCollectionTileIcon />
        <BillingPaymentsTileIcon />
        <ReportsTileIcon />
        <FarmersTileIcon />
        <AdvancesTileIcon />
        <StockInventoryTileIcon />
        <BonusIncentivesTileIcon />
        <SupportTileIcon />
        <RetailDispatchTileIcon />
        <SettingsTileIcon />
        <LedgerTileIcon />
        <HelpCenterTileIcon />
        <SecurityShieldSolidIcon />
        <CalendarBadgeIcon />
        <ClockOutlineIcon />
        <TaskDocIcon />
        <HeroPastureIllustration />
        <LocationPinIcon />
        <GpsPulseIcon />
        <DairyCenterIcon />
        <StatusPendingIllustration />
        <StatusApprovedIllustration />
        <StatusRejectedIllustration />
        <FaceOvalGuide />
        <BiometricSuccessBadge />
        <CameraPermissionIllustration />
        <CowIcon />
        <BuffaloIcon />
        <HerdIcon />
        <NavHomeIcon />
        <NavMilkIcon />
        <NavKhataIcon />
        <NavBillsIcon />
        <NavProfileIcon />
        <ShiftSunIcon />
        <ShiftMoonIcon />
        <ReceiptSealIcon />
      </>
    );
    expect(vectorsHtml).toContain('svg-root');
    expect(vectorsHtml).toContain('Smart Dairy Transparency');
  });
});
