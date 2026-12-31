import React from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { BUYER_COLORS } from './buyerTheme';

export interface BuyerIconProps {
  size?: number;
  color?: string;
  focused?: boolean;
}

export const BuyerBackIcon: React.FC<BuyerIconProps> = ({
  size = 22,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M19 12H5M11 6l-6 6 6 6"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerLocationPinIcon: React.FC<BuyerIconProps> = ({
  size = 18,
  color = BUYER_COLORS.forest,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 21.5s-6.5-5.6-6.5-11a6.5 6.5 0 1113 0c0 5.4-6.5 11-6.5 11z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth={2}
      strokeLinejoin="round"
    />
    <Circle
      cx={12}
      cy={10.2}
      r={2.5}
      fill={focused ? '#FFFFFF' : 'none'}
      stroke={focused ? '#FFFFFF' : color}
      strokeWidth={1.8}
    />
  </Svg>
);

export const BuyerChevronDownIcon: React.FC<BuyerIconProps> = ({
  size = 16,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M6.5 9.5L12 15l5.5-5.5"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerChevronRightIcon: React.FC<BuyerIconProps> = ({
  size = 16,
  color = BUYER_COLORS.inkMuted,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M9 6l6 6-6 6"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerArrowRightIcon: React.FC<BuyerIconProps> = ({
  size = 16,
  color = BUYER_COLORS.forest,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M5 12h14M13 6l6 6-6 6"
      stroke={color}
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerBellIcon: React.FC<BuyerIconProps> = ({
  size = 21,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3a5.5 5.5 0 00-5.5 5.5v4.2L4.8 15.6c-.3.5.1 1.2.7 1.2h13c.6 0 1-.7.7-1.2l-1.7-2.9V8.5A5.5 5.5 0 0012 3z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth={1.85}
      strokeLinejoin="round"
    />
    <Path
      d="M9.6 17.5a2.4 2.4 0 004.8 0"
      stroke={color}
      strokeWidth={1.85}
      strokeLinecap="round"
    />
  </Svg>
);

export const BuyerSearchIcon: React.FC<BuyerIconProps> = ({
  size = 21,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={11} cy={11} r={6.8} stroke={color} strokeWidth={2} />
    <Path d="M16.2 16.2L20.5 20.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

export const BuyerFilterIcon: React.FC<BuyerIconProps> = ({
  size = 21,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Line x1={4} y1={7} x2={20} y2={7} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    <Circle cx={9} cy={7} r={2.2} fill={BUYER_COLORS.ivory} stroke={color} strokeWidth={1.9} />
    <Line x1={4} y1={13} x2={20} y2={13} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    <Circle cx={15.5} cy={13} r={2.2} fill={BUYER_COLORS.ivory} stroke={color} strokeWidth={1.9} />
    <Line x1={4} y1={19} x2={20} y2={19} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    <Circle cx={10.5} cy={19} r={2.2} fill={BUYER_COLORS.ivory} stroke={color} strokeWidth={1.9} />
  </Svg>
);

export const BuyerShareIcon: React.FC<BuyerIconProps> = ({
  size = 19,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={18} cy={5.5} r={2.5} stroke={color} strokeWidth={1.85} />
    <Circle cx={6} cy={12} r={2.5} stroke={color} strokeWidth={1.85} />
    <Circle cx={18} cy={18.5} r={2.5} stroke={color} strokeWidth={1.85} />
    <Path d="M8.3 10.7l7.4-4M8.3 13.3l7.4 4" stroke={color} strokeWidth={1.85} />
  </Svg>
);

export const BuyerHeartIcon: React.FC<BuyerIconProps> = ({
  size = 19,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 20.5S4 15.6 4 9.5A4.6 4.6 0 0112 6.3a4.6 4.6 0 018 3.2c0 6.1-8 11-8 11z"
      fill={focused ? '#D93B2B' : 'none'}
      stroke={focused ? '#D93B2B' : color}
      strokeWidth={1.85}
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerTrashIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M4 7h16M9.5 4h5M6.5 7l.8 12.2A1.8 1.8 0 009.1 21h5.8a1.8 1.8 0 001.8-1.8L17.5 7" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M10.2 11v6M13.8 11v6" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
  </Svg>
);

export const BuyerMoreDotsIcon: React.FC<BuyerIconProps> = ({
  size = 18,
  color = BUYER_COLORS.inkMuted,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={5.5} r={1.8} fill={color} />
    <Circle cx={12} cy={12} r={1.8} fill={color} />
    <Circle cx={12} cy={18.5} r={1.8} fill={color} />
  </Svg>
);

export const BuyerCartOutlineIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = '#FFFFFF',
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M3 4.5h2.2l2.1 9.8a1.5 1.5 0 001.5 1.2h8.5a1.5 1.5 0 001.4-1.1L20.5 8H6.3"
      stroke={color}
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Circle cx={9.5} cy={19} r={1.5} fill={color} />
    <Circle cx={16.8} cy={19} r={1.5} fill={color} />
  </Svg>
);

export const BuyerSettingsIcon: React.FC<BuyerIconProps> = ({
  size = 21,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={3.2} stroke={color} strokeWidth={1.85} />
    <Path
      d="M12 2.8v2.1M12 19.1v2.1M4.8 6.4l1.5 1.5M17.7 16.1l1.5 1.5M2.8 12h2.1M19.1 12h2.1M4.8 17.6l1.5-1.5M17.7 7.9l1.5-1.5"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
    />
    <Circle cx={12} cy={12} r={6.8} stroke={color} strokeWidth={1.6} strokeDasharray="3.2 2.8" />
  </Svg>
);

export const BuyerEditIcon: React.FC<BuyerIconProps> = ({
  size = 18,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M15.8 4.2l4 4L8.5 19.5H4.5v-4L15.8 4.2z"
      stroke={color}
      strokeWidth={1.85}
      strokeLinejoin="round"
    />
    <Path d="M13.5 6.5l4 4" stroke={color} strokeWidth={1.8} />
  </Svg>
);

export const BuyerCheckCircleIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.forest,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={10} fill={color} />
    <Path
      d="M7.5 12.4l3 3 6-6.2"
      stroke="#FFFFFF"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerAlertCircleIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.errorText,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={10} fill={color} />
    <Path d="M12 7.5v5.5" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" />
    <Circle cx={12} cy={16.5} r={1.2} fill="#FFFFFF" />
  </Svg>
);

export const BuyerOrdersDocIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect
      x={5}
      y={3.5}
      width={14}
      height={17}
      rx={2.5}
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth={1.85}
    />
    <Path
      d="M9 8.5h6M9 12.2h6M9 15.8h4"
      stroke={focused ? '#FFFFFF' : color}
      strokeWidth={1.8}
      strokeLinecap="round"
    />
  </Svg>
);

export const BuyerCalendarIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={3.5} y={5} width={17} height={15.5} rx={2.5} stroke={color} strokeWidth={1.85} />
    <Path d="M3.5 9.5h17M8 3v3.5M16 3v3.5" stroke={color} strokeWidth={1.85} strokeLinecap="round" />
    <Circle cx={8.5} cy={13.5} r={1} fill={color} />
    <Circle cx={12} cy={13.5} r={1} fill={color} />
    <Circle cx={15.5} cy={13.5} r={1} fill={color} />
    <Circle cx={8.5} cy={17} r={1} fill={color} />
    <Circle cx={12} cy={17} r={1} fill={color} />
  </Svg>
);

export const BuyerHelpIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={9.2} fill={color} />
    <Path
      d="M9.7 9.3a2.4 2.4 0 114.2 1.6c-.8.8-1.9 1.2-1.9 2.4"
      stroke="#FFFFFF"
      strokeWidth={1.9}
      strokeLinecap="round"
    />
    <Circle cx={12} cy={16.7} r={1.1} fill="#FFFFFF" />
  </Svg>
);

export const BuyerInfoIcon: React.FC<BuyerIconProps> = ({
  size = 20,
  color = BUYER_COLORS.ink,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={9.2} fill={color} />
    <Circle cx={12} cy={7.8} r={1.15} fill="#FFFFFF" />
    <Path d="M12 11.2v5.3" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" />
  </Svg>
);

export const BuyerLeafBadgeIcon: React.FC<BuyerIconProps> = ({
  size = 15,
  color = BUYER_COLORS.forest,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M19.5 4.5C12.5 4.5 6.5 8.5 5 16.5c6 1 12-1 14.5-12z"
      fill={color}
      fillOpacity={0.22}
      stroke={color}
      strokeWidth={1.8}
      strokeLinejoin="round"
    />
    <Path d="M5 19.5l8-8" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
  </Svg>
);

export const BuyerShieldIcon: React.FC<BuyerIconProps> = ({
  size = 15,
  color = BUYER_COLORS.forest,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3l7 3v5.5c0 4.6-3 8.1-7 9.5-4-1.4-7-4.9-7-9.5V6l7-3z"
      fill={color}
      fillOpacity={0.18}
      stroke={color}
      strokeWidth={1.8}
      strokeLinejoin="round"
    />
    <Path d="M9 12l2 2 4-4" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const BuyerFreshIcon: React.FC<BuyerIconProps> = ({
  size = 15,
  color = BUYER_COLORS.forest,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3a9 9 0 108.5 11.8"
      stroke={color}
      strokeWidth={1.8}
      strokeLinecap="round"
    />
    <Path d="M12 7.5v4.8l3.2 1.8" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    <Path d="M16.5 3.5l4.2 1.2-1.2 4.2" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const BuyerGpsTargetIcon: React.FC<BuyerIconProps> = ({
  size = 18,
  color = BUYER_COLORS.forest,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx={12} cy={12} r={6.5} stroke={color} strokeWidth={1.9} />
    <Circle cx={12} cy={12} r={2.4} fill={color} />
    <Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
  </Svg>
);

export const BuyerStorefrontIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <Svg width={size} height={size} viewBox="0 0 36 36" fill="none">
    <Rect x={5} y={15} width={26} height={16} rx={2.5} fill="#F4DFC0" stroke="#7A4F2B" strokeWidth={1.8} />
    <Rect x={14} y={20} width={8} height={11} rx={1.2} fill="#8C5A34" />
    <Rect x={7.5} y={18.5} width={4.5} height={5.5} rx={0.8} fill="#7CB9E8" stroke="#5A3A1E" strokeWidth={1.2} />
    <Rect x={24} y={18.5} width={4.5} height={5.5} rx={0.8} fill="#7CB9E8" stroke="#5A3A1E" strokeWidth={1.2} />
    <Path d="M3 15L6 7h24l3 8H3z" fill="#326FA8" stroke="#1E4B75" strokeWidth={1.6} strokeLinejoin="round" />
    <Path d="M9.5 7L8 15h4l1-8H9.5zM16 7l-.5 8h5L20 7h-4zM23 7l1 8h4l-1.5-8H23z" fill="#FFFDF7" />
    <Path d="M3 15a3 2.6 0 006 0 3 2.6 0 006 0 3 2.6 0 006 0 3 2.6 0 006 0 3 2.6 0 006 0" fill="#326FA8" stroke="#1E4B75" strokeWidth={1.2} />
  </Svg>
);

export const BuyerAvatarCircle: React.FC<{ size?: number; darkBg?: boolean }> = ({
  size = 36,
  darkBg = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
    <Circle
      cx={20}
      cy={20}
      r={19}
      fill={darkBg ? BUYER_COLORS.forest : BUYER_COLORS.sageAvatarBg}
    />
    <Circle cx={20} cy={15} r={6} fill={darkBg ? '#FFFFFF' : BUYER_COLORS.forest} />
    <Path
      d="M8.8 33.2C10.2 26.8 14.3 23.6 20 23.6c5.7 0 9.8 3.2 11.2 9.6A18.8 18.8 0 0120 38a18.8 18.8 0 01-11.2-4.8z"
      fill={darkBg ? '#FFFFFF' : BUYER_COLORS.forest}
    />
  </Svg>
);

/* ===== Bottom Navigation Bar Icons (Reference Exact Match) ===== */

export const BuyerTabHomeIcon: React.FC<BuyerIconProps> = ({
  size = 22,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M3.5 10.6L12 3.3l8.5 7.3V19a1.8 1.8 0 01-1.8 1.8h-4.4v-5.7H9.7v5.7H5.3A1.8 1.8 0 013.5 19v-8.4z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth={1.85}
      strokeLinejoin="round"
    />
  </Svg>
);

export const BuyerTabCategoriesIcon: React.FC<BuyerIconProps> = ({
  size = 21,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x={3.8} y={3.8} width={6.8} height={6.8} rx={1.7} fill={focused ? color : 'none'} stroke={color} strokeWidth={1.85} />
    <Rect x={13.4} y={3.8} width={6.8} height={6.8} rx={1.7} fill={focused ? color : 'none'} stroke={color} strokeWidth={1.85} />
    <Rect x={3.8} y={13.4} width={6.8} height={6.8} rx={1.7} fill={focused ? color : 'none'} stroke={color} strokeWidth={1.85} />
    <Rect x={13.4} y={13.4} width={6.8} height={6.8} rx={1.7} fill={focused ? color : 'none'} stroke={color} strokeWidth={1.85} />
  </Svg>
);

export const BuyerTabCartIcon: React.FC<BuyerIconProps> = ({
  size = 22,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M2.8 4.5h2.4l2.1 9.8a1.5 1.5 0 001.5 1.2h8.5a1.5 1.5 0 001.4-1.1L20.5 8H6.2"
      fill={focused ? color : 'none'}
      fillOpacity={focused ? 0.16 : 0}
      stroke={color}
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Circle cx={9.4} cy={19.2} r={1.6} fill={focused ? color : 'none'} stroke={color} strokeWidth={1.6} />
    <Circle cx={16.8} cy={19.2} r={1.6} fill={focused ? color : 'none'} stroke={color} strokeWidth={1.6} />
  </Svg>
);

export const BuyerTabOrdersIcon: React.FC<BuyerIconProps> = ({
  size = 21,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <BuyerOrdersDocIcon size={size} color={color} focused={focused} />
);

export const BuyerTabProfileIcon: React.FC<BuyerIconProps> = ({
  size = 22,
  color = BUYER_COLORS.ink,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {focused ? (
      <>
        <Circle cx={12} cy={12} r={10} fill={color} />
        <Circle cx={12} cy={9.6} r={3.1} fill="#FFFFFF" />
        <Path
          d="M6.4 18.2c.8-3 2.9-4.5 5.6-4.5s4.8 1.5 5.6 4.5a8.5 8.5 0 01-11.2 0z"
          fill="#FFFFFF"
        />
      </>
    ) : (
      <>
        <Circle cx={12} cy={8} r={3.7} stroke={color} strokeWidth={1.85} />
        <Path
          d="M4.8 19.8c.7-3.8 3.3-5.8 7.2-5.8s6.5 2 7.2 5.8"
          stroke={color}
          strokeWidth={1.85}
          strokeLinecap="round"
        />
      </>
    )}
  </Svg>
);
