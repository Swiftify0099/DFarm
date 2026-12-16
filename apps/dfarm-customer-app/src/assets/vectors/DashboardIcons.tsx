import React from 'react';
import Svg, {
  Path,
  Circle,
  Rect,
  Ellipse,
  G,
  Defs,
  LinearGradient,
  Stop,
} from 'react-native-svg';
import { DFARM_COLORS } from '../../design-system/theme';
import type { VectorIconProps } from './DFarmBrandMark';

export const BellIcon: React.FC<VectorIconProps> = ({
  size = 24,
  color = DFARM_COLORS.forest,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Path
      d="M18 9a6 6 0 0 0-12 0c0 6.5-3 7.5-3 9h18c0-1.5-3-2.5-3-9Z"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M10 21h4"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
  </Svg>
);

export const SyncArrowsIcon: React.FC<VectorIconProps> = ({
  size = 20,
  color = '#FFFFFF',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Path
      d="M20 7v5h-5M4 17v-5h5"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M6.2 9.2A7 7 0 0 1 18 7l2 5M4 12l2 5a7 7 0 0 0 11.8-2.2"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const QrScanIcon: React.FC<VectorIconProps> = ({
  size = 26,
  color = '#FFFFFF',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Path
      d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <Rect x="7.5" y="7.5" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.8" />
    <Rect x="13" y="7.5" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.8" />
    <Rect x="7.5" y="13" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.8" />
    <Rect x="13" y="13" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.8" />
  </Svg>
);

export const AnalyticsBarIcon: React.FC<VectorIconProps> = ({
  size = 22,
  color = DFARM_COLORS.muted,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Path
      d="M4 20V13h3.5v7M10.25 20V9h3.5v11M16.5 20V5H20v15"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M3.5 9.5 9.5 5l4 2.5L20 3"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const MoreDotsIcon: React.FC<VectorIconProps> = ({
  size = 22,
  color = DFARM_COLORS.muted,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Circle cx="6" cy="12" r="2" fill={color} />
    <Circle cx="12" cy="12" r="2" fill={color} />
    <Circle cx="18" cy="12" r="2" fill={color} />
  </Svg>
);

export const ChevronRightIcon: React.FC<VectorIconProps> = ({
  size = 16,
  color = DFARM_COLORS.forest,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Path
      d="m9 6 6 6-6 6"
      stroke={color}
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const RoleHouseIcon: React.FC<VectorIconProps> = ({
  size = 16,
  color = DFARM_COLORS.forest,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Path
      d="m3 10.5 9-7 9 7V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1v-9.5Z"
      fill={color}
      stroke={color}
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  </Svg>
);

/* --- KPI Icons --- */
export const MilkCanKpiIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#1688D6',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Rect x="10" y="4" width="12" height="3.2" rx="1.4" fill={color} opacity={0.22} stroke={color} strokeWidth="1.8" />
    <Path d="M11 7.5 9 11.5h14l-2-4" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    <Path
      d="M9 11.5V25a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 23 25V11.5H9Z"
      fill={color}
      fillOpacity={0.14}
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <Path d="M16 15.5c0 0-3 3.4-3 5a3 3 0 0 0 6 0c0-1.6-3-5-3-5Z" fill={color} />
  </Svg>
);

export const RupeeKpiIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#087B5A',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Rect x="5" y="6" width="22" height="20" rx="5" fill={color} fillOpacity={0.14} stroke={color} strokeWidth="2" />
    <Path
      d="M12 11h8M12 15h8M12 11c2.8 0 4.5 1.3 4.5 4s-1.7 4-4.5 4h-.5l5.5 5"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const FarmersGroupKpiIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#173F33',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Circle cx="12.5" cy="11.5" r="4" fill={color} fillOpacity={0.16} stroke={color} strokeWidth="1.9" />
    <Path
      d="M5.5 24.5c0-3.6 3.1-6 7-6s7 2.4 7 6"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
    <Circle cx="21.5" cy="13" r="3" stroke={color} strokeWidth="1.7" />
    <Path
      d="M21 18.8c2.9.3 5.2 2.2 5.5 5.2"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </Svg>
);

/* --- 12 Module Tile Icons --- */
export const MilkCollectionTileIcon = MilkCanKpiIcon;

export const BillingPaymentsTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#087B5A',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Path
      d="M7 5h18v21l-3-2-3 2-3-2-3 2-3-2-3 2V5Z"
      fill={color}
      fillOpacity={0.14}
      stroke={color}
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    <Path
      d="M12.5 10.5h7M12.5 13.5h7M12.5 10.5c2 0 3.3 1 3.3 3s-1.3 3-3.3 3h-.3l4 3.5"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const ReportsTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#7143C9',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Rect x="6" y="18" width="4.5" height="8" rx="1.2" fill={color} fillOpacity={0.25} stroke={color} strokeWidth="1.8" />
    <Rect x="13.75" y="14" width="4.5" height="12" rx="1.2" fill={color} fillOpacity={0.45} stroke={color} strokeWidth="1.8" />
    <Rect x="21.5" y="10" width="4.5" height="16" rx="1.2" fill={color} fillOpacity={0.7} stroke={color} strokeWidth="1.8" />
    <Path d="M6.5 13 13 8l5 2.5L25.5 5" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M21.5 5h4v4" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const FarmersTileIcon = FarmersGroupKpiIcon;

export const AdvancesTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#087B5A',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Path
      d="M12.5 6.5h7M12.5 10h7M12.5 6.5c2.2 0 3.5 1.1 3.5 3.5s-1.3 3.5-3.5 3.5h-.3l4.2 3.8"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M5 21.5h7l4.5 2h8.5c1.1 0 2 .9 2 2s-.9 2-2 2H11l-6-2.5V21.5Z"
      fill={color}
      fillOpacity={0.18}
      stroke={color}
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
  </Svg>
);

export const StockInventoryTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#098082',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Path
      d="M6 10.5 16 5.5l10 5v11L16 26.5 6 21.5v-11Z"
      fill={color}
      fillOpacity={0.14}
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <Path d="M6 10.5 16 15.5l10-5M16 15.5v11" stroke={color} strokeWidth="1.9" strokeLinejoin="round" />
    <Path d="M11 8 21 13" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
  </Svg>
);

export const BonusIncentivesTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#C23D7A',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Rect x="6" y="13" width="20" height="13" rx="2" fill={color} fillOpacity={0.14} stroke={color} strokeWidth="2" />
    <Rect x="5" y="10" width="22" height="4" rx="1.5" fill={color} fillOpacity={0.22} stroke={color} strokeWidth="1.9" />
    <Path d="M16 10v16" stroke={color} strokeWidth="2" />
    <Path
      d="M16 10c-2.5 0-4.5-1.3-4.5-3 0-1.3 1.3-2 2.5-1.5 1.1.4 2 2 2 4.5ZM16 10c2.5 0 4.5-1.3 4.5-3 0-1.3-1.3-2-2.5-1.5-1.1.4-2 2-2 4.5Z"
      stroke={color}
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </Svg>
);

export const SupportTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#7143C9',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Path
      d="M7 17v-1a9 9 0 0 1 18 0v1"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <Rect x="5.5" y="15.5" width="4" height="6.5" rx="2" fill={color} fillOpacity={0.22} stroke={color} strokeWidth="1.8" />
    <Rect x="22.5" y="15.5" width="4" height="6.5" rx="2" fill={color} fillOpacity={0.22} stroke={color} strokeWidth="1.8" />
    <Path d="M24.5 22c0 2.8-2.2 4.5-6 4.5h-2.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    <Circle cx="15" cy="26.5" r="1.5" fill={color} />
  </Svg>
);

export const RetailDispatchTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#C96310',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Rect x="4.5" y="9" width="14.5" height="12" rx="2" fill={color} fillOpacity={0.16} stroke={color} strokeWidth="2" />
    <Path
      d="M19 12.5h5.2l3.3 3.8V21H19v-8.5Z"
      fill={color}
      fillOpacity={0.24}
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <Circle cx="10" cy="23.5" r="2.5" fill="#FFFFFF" stroke={color} strokeWidth="2" />
    <Circle cx="23.5" cy="23.5" r="2.5" fill="#FFFFFF" stroke={color} strokeWidth="2" />
  </Svg>
);

export const SettingsTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#173F33',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Circle cx="16" cy="16" r="4" fill={color} fillOpacity={0.16} stroke={color} strokeWidth="2" />
    <Path
      d="M16 5.5v2.3M16 24.2v2.3M5.5 16h2.3M24.2 16h2.3M8.6 8.6l1.7 1.7M21.7 21.7l1.7 1.7M23.4 8.6l-1.7 1.7M10.3 21.7l-1.7 1.7"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <Circle cx="16" cy="16" r="8.2" stroke={color} strokeWidth="1.9" />
  </Svg>
);

export const LedgerTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#1688D6',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Rect x="7" y="5" width="18" height="22" rx="2.5" fill={color} fillOpacity={0.14} stroke={color} strokeWidth="2" />
    <Path d="M11 5v22" stroke={color} strokeWidth="1.8" strokeDasharray="2.5 2" />
    <Path d="M14.5 11.5h7M14.5 16h7M14.5 20.5h4.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
  </Svg>
);

export const HelpCenterTileIcon: React.FC<VectorIconProps> = ({
  size = 28,
  color = '#098082',
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" {...props}>
    <Circle cx="16" cy="16" r="10.5" fill={color} fillOpacity={0.14} stroke={color} strokeWidth="2" />
    <Path
      d="M13.2 12.6a3 3 0 0 1 5.7 1.2c0 2-2.9 2.4-2.9 4.2"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <Circle cx="16" cy="21.5" r="1.3" fill={color} />
  </Svg>
);

/* --- Security & Activity Strip Icons --- */
export const SecurityShieldSolidIcon: React.FC<VectorIconProps> = ({
  size = 36,
  color = DFARM_COLORS.success,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 36 36" fill="none" {...props}>
    <Path
      d="M18 3 30 7.5v9c0 8-4.8 13.4-12 16.5-7.2-3.1-12-8.5-12-16.5v-9L18 3Z"
      fill={color}
      stroke="#FFFFFF"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <Path
      d="m12.5 18 3.8 3.8 7.5-8"
      stroke="#FFFFFF"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const CalendarBadgeIcon: React.FC<VectorIconProps> = ({
  size = 20,
  color = DFARM_COLORS.forest,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Rect x="3" y="5" width="18" height="16" rx="2.5" stroke={color} strokeWidth="2" />
    <Path d="M8 3v4M16 3v4M3 10h18M8 14h2.5M13.5 14H16M8 17.5h2.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </Svg>
);

export const ClockOutlineIcon: React.FC<VectorIconProps> = ({
  size = 18,
  color = DFARM_COLORS.warning,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
    <Path d="M12 7.5v4.8l3.2 1.8" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const TaskDocIcon: React.FC<VectorIconProps> = ({
  size = 18,
  color = DFARM_COLORS.brassInk,
  ...props
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
    <Rect x="5" y="4" width="14" height="17" rx="2" stroke={color} strokeWidth="2" />
    <Path d="M9 4V2.5h6V4M8.5 10h7M8.5 14h7M8.5 17.5h4.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
  </Svg>
);

/* --- Hero Pasture Artwork for Right Side of HeroBannerCard --- */
export const HeroPastureIllustration: React.FC<{ width?: number; height?: number }> = ({
  width = 160,
  height = 148,
}) => (
  <Svg width={width} height={height} viewBox="0 0 180 156" preserveAspectRatio="xMaxYMid slice" fill="none">
    <Defs>
      <LinearGradient id="heroSky" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0%" stopColor="#A6DC86" />
        <Stop offset="100%" stopColor="#6EBA5A" />
      </LinearGradient>
      <LinearGradient id="heroHill" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0%" stopColor="#77C347" />
        <Stop offset="100%" stopColor="#3B8333" />
      </LinearGradient>
      <LinearGradient id="heroCan" x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0%" stopColor="#8E9FA9" />
        <Stop offset="35%" stopColor="#F5F8FA" />
        <Stop offset="75%" stopColor="#C8D4DB" />
        <Stop offset="100%" stopColor="#788C96" />
      </LinearGradient>
    </Defs>

    {/* Curved organic pasture backdrop */}
    <Path
      d="M44 -14 H188 V170 H26 C0 114, 6 42, 44 -14 Z"
      fill="url(#heroSky)"
    />
    {/* Crisp bright sage/lime separator rim */}
    <Path
      d="M44 -14 C6 42, 0 114, 26 170"
      stroke="#BEE56A"
      strokeWidth="6"
      strokeLinecap="butt"
    />

    {/* Distant foliage silhouette */}
    <Circle cx="68" cy="64" r="24" fill="#469244" opacity={0.65} />
    <Circle cx="94" cy="58" r="28" fill="#52A44D" opacity={0.75} />
    <Circle cx="164" cy="58" r="22" fill="#469244" opacity={0.6} />

    {/* Rolling green meadow */}
    <Path
      d="M12 104 C60 88, 122 92, 180 100 V156 H22 C14 136, 10 120, 12 104 Z"
      fill="url(#heroHill)"
    />

    {/* Stainless steel milk can */}
    <G>
      <Ellipse cx="58" cy="136" rx="17" ry="4" fill="#1F4D21" opacity={0.45} />
      <Rect x="44" y="102" width="28" height="32" rx="3" fill="url(#heroCan)" />
      <Path d="M44 102 L48 90 H68 L72 102 Z" fill="url(#heroCan)" />
      <Rect x="47" y="84" width="22" height="6" rx="2" fill="url(#heroCan)" />
      <Path d="M53 84 C53 79, 63 79, 63 84" stroke="#607580" strokeWidth="2.2" strokeLinecap="round" />
      <Rect x="51" y="104" width="3.5" height="28" fill="#FFFFFF" opacity={0.45} />
    </G>

    {/* Holstein dairy cow */}
    <G>
      <Ellipse cx="128" cy="140" rx="36" ry="5" fill="#1F4D21" opacity={0.48} />
      {/* Back legs */}
      <Path d="M101 112 L99 138 H105 L108 114 Z" fill="#D5DDD7" />
      <Path d="M148 110 L146 138 H152 L154 114 Z" fill="#D5DDD7" />
      {/* Tail */}
      <Path d="M92 86 C86 98, 86 110, 90 120" stroke="#F5F7F5" strokeWidth="2.5" strokeLinecap="round" />
      <Circle cx="90" cy="122" r="3" fill="#1E2421" />
      {/* Torso */}
      <Path
        d="M93 78 C92 68, 108 66, 128 67 C148 68, 162 74, 164 85 C166 98, 158 114, 146 116 C126 119, 102 117, 94 108 C89 98, 90 86, 93 78 Z"
        fill="#FFFFFF"
        stroke="#DCE3DD"
        strokeWidth="0.8"
      />
      {/* Udder */}
      <Path d="M110 112 C110 121, 124 121, 124 112 Z" fill="#F8BBD0" />
      {/* Holstein patches */}
      <Path d="M108 68 C118 67, 128 73, 126 85 C124 96, 112 97, 106 88 C102 80, 103 70, 108 68 Z" fill="#1B211E" />
      <Path d="M138 70 C149 71, 158 78, 156 90 C154 98, 144 98, 140 88 C136 80, 134 72, 138 70 Z" fill="#1B211E" />
      {/* Front legs */}
      <Path d="M107 110 L106 139 H112 L114 112 Z" fill="#FFFFFF" />
      <Path d="M142 108 L142 139 H148 L149 110 Z" fill="#FFFFFF" />
      <Rect x="106" y="137" width="6" height="3" rx="1" fill="#212B26" />
      <Rect x="142" y="137" width="6" height="3" rx="1" fill="#212B26" />
      {/* Head */}
      <Path
        d="M144 50 C142 42, 164 41, 165 51 C167 60, 163 72, 156 76 C149 80, 141 77, 139 68 C138 60, 142 54, 144 50 Z"
        fill="#FFFFFF"
        stroke="#DCE3DD"
        strokeWidth="0.8"
      />
      <Path d="M144 46 C150 43, 159 45, 161 52 C162 58, 156 60, 151 56 C147 52, 144 50, 144 46 Z" fill="#1B211E" />
      <Path d="M139 50 C131 48, 131 54, 139 55 Z" fill="#1B211E" />
      <Path d="M165 50 C172 48, 172 54, 165 55 Z" fill="#FFFFFF" />
      <Circle cx="148" cy="56" r="1.8" fill="#1C2C25" />
      <Circle cx="159" cy="56" r="1.8" fill="#1C2C25" />
      <Path d="M145 64 C145 61, 160 61, 160 64 C161 70, 158 73, 152.5 73 C147 73, 144 70, 145 64 Z" fill="#F8BBD0" />
    </G>
  </Svg>
);
