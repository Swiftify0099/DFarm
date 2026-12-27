import React from 'react';
import Svg, { Path, Circle, Rect, Defs, LinearGradient, Stop } from 'react-native-svg';
import { MEMBER_COLORS } from './memberTheme';

export interface MemberIconProps {
  size?: number;
  color?: string;
}

/**
 * Refined golden-cream line-art cow head brand mark matching the DFarm hero header reference.
 */
export const DFarmCowLineLogo: React.FC<MemberIconProps> = ({
  size = 40,
  color = MEMBER_COLORS.logoCreamGold,
}) => (
  <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
    {/* Horns */}
    <Path
      d="M15 15 C12 9, 15 6, 17 8 C17.5 10, 17 12.5, 17.5 14"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M33 15 C36 9, 33 6, 31 8 C30.5 10, 31 12.5, 30.5 14"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Ears */}
    <Path
      d="M14 17 C8.5 15.5, 4.5 17.5, 5.5 20.5 C6.5 23, 10.5 23, 13.5 22"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M34 17 C39.5 15.5, 43.5 17.5, 42.5 20.5 C41.5 23, 37.5 23, 34.5 22"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Ear inner crease */}
    <Path d="M8.5 19.3 H12.5" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
    <Path d="M39.5 19.3 H35.5" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
    {/* Head & cheeks */}
    <Path
      d="M17.5 13.5 C20.5 11.8, 27.5 11.8, 30.5 13.5 C33.5 15.2, 34.5 19.5, 33.8 25 C33.3 29, 32.5 31.5, 32 33 C31.5 38.5, 28.5 41.5, 24 41.5 C19.5 41.5, 16.5 38.5, 16 33 C15.5 31.5, 14.7 29, 14.2 25 C13.5 19.5, 14.5 15.2, 17.5 13.5 Z"
      stroke={color}
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
    {/* Forehead tufts */}
    <Path
      d="M21 13.5 C21.5 15.5, 22.8 16.8, 24 16.8 C25.2 16.8, 26.5 15.5, 27 13.5"
      stroke={color}
      strokeWidth="1.6"
      strokeLinecap="round"
    />
    {/* Eyes */}
    <Circle cx="19.2" cy="23.2" r="1.45" fill={color} />
    <Circle cx="28.8" cy="23.2" r="1.45" fill={color} />
    {/* Subtle nose bridge */}
    <Path d="M21.5 28 C21 29.5, 20.5 30.5, 20.5 31.5" stroke={color} strokeWidth="1.4" strokeLinecap="round" opacity={0.8} />
    <Path d="M26.5 28 C27 29.5, 27.5 30.5, 27.5 31.5" stroke={color} strokeWidth="1.4" strokeLinecap="round" opacity={0.8} />
    {/* Muzzle line */}
    <Path
      d="M16.5 32.5 C19.5 30.5, 28.5 30.5, 31.5 32.5"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    {/* Nostrils */}
    <Circle cx="20.6" cy="35.6" r="1.4" fill={color} />
    <Circle cx="27.4" cy="35.6" r="1.4" fill={color} />
    {/* Smile / chin */}
    <Path
      d="M21 38.6 C22.5 39.5, 25.5 39.5, 27 38.6"
      stroke={color}
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </Svg>
);

export const MemberBellIcon: React.FC<MemberIconProps> = ({
  size = 24,
  color = '#FFFFFF',
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3 C8.7 3 6 5.7 6 9 V13.5 L4.2 16.2 C3.8 16.8 4.2 17.6 5 17.6 H19 C19.8 17.6 20.2 16.8 19.8 16.2 L18 13.5 V9 C18 5.7 15.3 3 12 3 Z"
      fill={color}
      fillOpacity={0.14}
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <Path d="M9.6 18.2 C9.9 19.8 10.9 20.8 12 20.8 C13.1 20.8 14.1 19.8 14.4 18.2" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </Svg>
);

export const MemberCalendarIcon: React.FC<MemberIconProps> = ({
  size = 18,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="5" width="18" height="16" rx="3" stroke={color} strokeWidth="1.9" />
    <Path d="M3 9.5 H21" stroke={color} strokeWidth="1.9" />
    <Path d="M8 3 V6.5 M16 3 V6.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <Rect x="7" y="12.5" width="2.4" height="2.4" rx="0.6" fill={color} />
    <Rect x="10.8" y="12.5" width="2.4" height="2.4" rx="0.6" fill={color} />
    <Rect x="14.6" y="12.5" width="2.4" height="2.4" rx="0.6" fill={color} />
    <Rect x="7" y="16.2" width="2.4" height="2.4" rx="0.6" fill={color} />
    <Rect x="10.8" y="16.2" width="2.4" height="2.4" rx="0.6" fill={color} />
  </Svg>
);

export const MemberProfileCircleIcon: React.FC<MemberIconProps> = ({
  size = 34,
  color = '#FFFFFF',
}) => (
  <Svg width={size} height={size} viewBox="0 0 36 36" fill="none">
    <Circle cx="18" cy="18" r="16.5" fill="#134E34" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
    <Circle cx="18" cy="13.5" r="5" fill={color} />
    <Path
      d="M8.5 28.5 C9.8 22.8 13.5 20.5 18 20.5 C22.5 20.5 26.2 22.8 27.5 28.5"
      fill={color}
    />
  </Svg>
);

export const MemberBackArrowIcon: React.FC<MemberIconProps> = ({
  size = 24,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M19 12 H5 M11 6 L5 12 L11 18"
      stroke={color}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const MemberChevronDownIcon: React.FC<MemberIconProps> = ({
  size = 16,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
    <Path d="M5.5 7.5 L10 12.5 L14.5 7.5" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const MemberChevronRightIcon: React.FC<MemberIconProps> = ({
  size = 18,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
    <Path d="M7.5 4.5 L13 10 L7.5 15.5" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const MemberArrowRightIcon: React.FC<MemberIconProps> = ({
  size = 16,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
    <Path
      d="M4 10 H16 M11 5 L16 10 L11 15"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const MemberDairyBuildingIcon: React.FC<MemberIconProps> = ({
  size = 20,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M3 10 L12 4 L21 10 V20 H3 V10 Z"
      stroke={color}
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <Path d="M9 20 V13 H15 V20" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    <Rect x="6" y="12.5" width="2" height="2" rx="0.4" fill={color} />
    <Rect x="16" y="12.5" width="2" height="2" rx="0.4" fill={color} />
    <Path d="M8 7.5 L12 5 L16 7.5" stroke={color} strokeWidth="1.2" opacity={0.6} />
  </Svg>
);

export const MemberDropletFilledIcon: React.FC<MemberIconProps> = ({
  size = 22,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Defs>
      <LinearGradient id="mDropGrad" x1="0.2" y1="0.1" x2="0.8" y2="1">
        <Stop offset="0%" stopColor="#5BB5F8" />
        <Stop offset="55%" stopColor="#2480D8" />
        <Stop offset="100%" stopColor="#0E56A3" />
      </LinearGradient>
    </Defs>
    <Path
      d="M12 2.5 C12 2.5 5 10.6 5 15.2 C5 19.1 8.1 22 12 22 C15.9 22 19 19.1 19 15.2 C19 10.6 12 2.5 12 2.5 Z"
      fill="url(#mDropGrad)"
    />
    <Path
      d="M8.8 14.8 C8.8 12.6 10.1 10.4 11.2 8.7"
      stroke="rgba(255,255,255,0.68)"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </Svg>
);

export const MemberLabFlaskIcon: React.FC<MemberIconProps> = ({
  size = 22,
  color = MEMBER_COLORS.flaskGreen,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M9 3 H15" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <Path
      d="M10 3 V9.5 L4.8 18.4 C4.1 19.6 5 21 6.4 21 H17.6 C19 21 19.9 19.6 19.2 18.4 L14 9.5 V3"
      stroke={color}
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    <Path
      d="M7.2 15.2 H16.8 L18.5 18.2 C18.8 18.8 18.4 19.6 17.6 19.6 H6.4 C5.6 19.6 5.2 18.8 5.5 18.2 L7.2 15.2 Z"
      fill={color}
      fillOpacity={0.2}
    />
    <Circle cx="10.2" cy="17.5" r="1" fill={color} />
    <Circle cx="13.8" cy="18.2" r="0.8" fill={color} />
  </Svg>
);

export const MemberRupeeIcon: React.FC<MemberIconProps> = ({
  size = 22,
  color = MEMBER_COLORS.rupeeGreen,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M7 5 H17 M7 9.5 H17 M7 13 H10.8 C13.2 13 14.4 11.4 14.4 9.2 C14.4 6.9 13 5 10.6 5 M8 13 L14.5 20"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

export const MemberWalletIcon: React.FC<MemberIconProps> = ({
  size = 40,
  color = MEMBER_COLORS.walletIconGreen,
}) => (
  <Svg width={size} height={size} viewBox="0 0 44 44" fill="none">
    <Path
      d="M7 13.5 C7 10.8 9.2 8.6 12 8.6 H32 C34.8 8.6 37 10.8 37 13.5 V15.5 H10.5 C8.6 15.5 7 14.6 7 13.5 Z"
      fill="#0D7A36"
    />
    <Rect x="6" y="13.5" width="32" height="22" rx="4.5" fill={color} />
    <Path
      d="M27.5 20.5 H38.5 V28.5 H27.5 C25.3 28.5 23.5 26.7 23.5 24.5 C23.5 22.3 25.3 20.5 27.5 20.5 Z"
      fill="#E1ECC6"
    />
    <Circle cx="28" cy="24.5" r="2.2" fill={color} />
  </Svg>
);

export const MemberClockIcon: React.FC<MemberIconProps> = ({
  size = 20,
  color = MEMBER_COLORS.inkDeep,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
    <Path d="M12 7.2 V12.4 L15.6 14.6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

export const MemberBarChartIcon: React.FC<MemberIconProps> = ({
  size = 20,
  color = MEMBER_COLORS.totalBarGreen,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="4" y="12.5" width="4" height="7.5" rx="1.2" fill={color} />
    <Rect x="10" y="8" width="4" height="12" rx="1.2" fill={color} />
    <Rect x="16" y="4" width="4" height="16" rx="1.2" fill={color} />
  </Svg>
);

export const MemberMorningSunIcon: React.FC<MemberIconProps> = ({
  size = 20,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="5" fill="#FBBF24" stroke="#EA8A00" strokeWidth="1" />
    <Path
      d="M12 2.5 V5 M12 19 V21.5 M2.5 12 H5 M19 12 H21.5 M5.3 5.3 L7.1 7.1 M16.9 16.9 L18.7 18.7 M5.3 18.7 L7.1 16.9 M16.9 7.1 L18.7 5.3"
      stroke="#F59E0B"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
  </Svg>
);

export const MemberEveningMoonIcon: React.FC<MemberIconProps> = ({
  size = 20,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M17.2 14.5 C15.9 15.2 14.4 15.5 12.8 15.3 C9.2 14.8 6.5 11.7 6.8 8 C7 6.2 7.8 4.6 9 3.5 C5.6 4.5 3.2 7.7 3.5 11.5 C3.9 16.1 7.7 19.7 12.4 19.8 C15.6 19.9 18.4 18.2 19.8 15.6 C19 15.6 18 15.2 17.2 14.5 Z"
      fill={MEMBER_COLORS.moonBlue}
    />
    <Circle cx="17.5" cy="7" r="1.4" fill={MEMBER_COLORS.moonStar} />
    <Circle cx="14.2" cy="4.8" r="1" fill="#3B82F6" />
    <Circle cx="20" cy="10.2" r="0.9" fill="#3B82F6" />
  </Svg>
);

export const MemberCameraFaceIcon: React.FC<MemberIconProps> = ({
  size = 20,
  color = MEMBER_COLORS.totalBarGreen,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M4 8.5 V6 C4 4.9 4.9 4 6 4 H8.5 M15.5 4 H18 C19.1 4 20 4.9 20 6 V8.5 M4 15.5 V18 C4 19.1 4.9 20 6 20 H8.5 M15.5 20 H18 C19.1 20 20 19.1 20 18 V15.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <Circle cx="12" cy="10" r="2.6" stroke={color} strokeWidth="1.8" />
    <Path d="M7.5 16.5 C8.5 14.3 10.2 13.5 12 13.5 C13.8 13.5 15.5 14.3 16.5 16.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
  </Svg>
);

/* ===== Bottom Navigation Icons (Matching Reference Filled-Active / Outline-Inactive) ===== */

export interface MemberTabIconProps extends MemberIconProps {
  focused?: boolean;
}

export const MemberTabHomeIcon: React.FC<MemberTabIconProps> = ({
  size = 24,
  color = MEMBER_COLORS.tabBarInactive,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {focused ? (
      <>
        <Path
          d="M3 10.8 L12 3 L21 10.8 V19.5 C21 20.3 20.3 21 19.5 21 H14.5 V14.5 H9.5 V21 H4.5 C3.7 21 3 20.3 3 19.5 V10.8 Z"
          fill={color}
        />
      </>
    ) : (
      <Path
        d="M3 10.8 L12 3 L21 10.8 V19.5 C21 20.3 20.3 21 19.5 21 H14.5 V14.5 H9.5 V21 H4.5 C3.7 21 3 20.3 3 19.5 V10.8 Z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )}
  </Svg>
);

export const MemberTabDropIcon: React.FC<MemberTabIconProps> = ({
  size = 24,
  color = MEMBER_COLORS.tabBarInactive,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 2.8 C12 2.8 5.2 10.6 5.2 15.1 C5.2 19 8.2 21.8 12 21.8 C15.8 21.8 18.8 19 18.8 15.1 C18.8 10.6 12 2.8 12 2.8 Z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth={focused ? '1.4' : '1.9'}
      strokeLinejoin="round"
    />
    {focused ? (
      <Path
        d="M9.4 15.2 C9.4 13.4 10.4 11.7 11.4 10.4"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    ) : null}
  </Svg>
);

export const MemberTabBookIcon: React.FC<MemberTabIconProps> = ({
  size = 24,
  color = MEMBER_COLORS.tabBarInactive,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M3 6.5 C3 5.4 3.9 4.5 5 4.5 H9.5 C10.9 4.5 12 5.6 12 7 V19.5 C12 18.7 11.1 18 10 18 H4.5 C3.7 18 3 17.3 3 16.5 V6.5 Z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <Path
      d="M21 6.5 C21 5.4 20.1 4.5 19 4.5 H14.5 C13.1 4.5 12 5.6 12 7 V19.5 C12 18.7 12.9 18 14 18 H19.5 C20.3 18 21 17.3 21 16.5 V6.5 Z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <Path
      d="M6.2 9 H9.4 M6.2 12.2 H9.4 M14.6 9 H17.8 M14.6 12.2 H17.8"
      stroke={focused ? '#FFFFFF' : color}
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </Svg>
);

export const MemberTabBillIcon: React.FC<MemberTabIconProps> = ({
  size = 24,
  color = MEMBER_COLORS.tabBarInactive,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M6 3 H14.5 L19 7.5 V19.5 C19 20.3 18.3 21 17.5 21 H6 C5.2 21 4.5 20.3 4.5 19.5 V4.5 C4.5 3.7 5.2 3 6 3 Z"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <Path d="M14 3 V8 H19" stroke={focused ? '#FFFFFF' : color} strokeWidth="1.6" strokeLinejoin="round" />
    <Path
      d="M8 11.5 H15.5 M8 14.8 H15.5 M8 17.8 H12.5"
      stroke={focused ? '#FFFFFF' : color}
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </Svg>
);

export const MemberTabUserIcon: React.FC<MemberTabIconProps> = ({
  size = 24,
  color = MEMBER_COLORS.tabBarInactive,
  focused = false,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle
      cx="12"
      cy="7.8"
      r="4"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth="1.8"
    />
    <Path
      d="M4.5 20 C5.2 16 8.3 13.8 12 13.8 C15.7 13.8 18.8 16 19.5 20"
      fill={focused ? color : 'none'}
      stroke={color}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);
