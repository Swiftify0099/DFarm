import React from 'react';
import Svg, { Path, Circle, Defs, LinearGradient, Stop, SvgProps } from 'react-native-svg';
import { DFARM_COLORS } from '../../design-system/theme';

export interface VectorIconProps extends SvgProps {
  size?: number;
  color?: string;
}

/**
 * DDFarm circular/droplet emblem matching the Owner Command Center reference header:
 * Forest green pasture drop with warm brass crest and crisp white dairy cow silhouette.
 */
export const DDFarmEmblemIcon: React.FC<VectorIconProps> = ({
  size = 42,
  ...props
}) => {
  const height = Math.round(size * 1.12);
  return (
    <Svg width={size} height={height} viewBox="0 0 48 54" fill="none" {...props}>
      <Defs>
        <LinearGradient id="ddfarmCrestGrad" x1="24" y1="2" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#E6C265" />
          <Stop offset="100%" stopColor="#C6A66A" />
        </LinearGradient>
        <LinearGradient id="ddfarmBodyGrad" x1="24" y1="14" x2="24" y2="52" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor={DFARM_COLORS.evergreen} />
          <Stop offset="100%" stopColor={DFARM_COLORS.forest} />
        </LinearGradient>
      </Defs>
      {/* Golden drop crest */}
      <Path
        d="M24 2 C24 2 9 18 9 31 C9 41.5 15.7 50 24 50 C32.3 50 39 41.5 39 31 C39 18 24 2 24 2 Z"
        fill="url(#ddfarmCrestGrad)"
      />
      {/* Forest green lower drop */}
      <Path
        d="M6.5 30.5 C6.5 21 15 17 24 17 C33 17 41.5 21 41.5 30.5 C41.5 41.5 33.8 51 24 51 C14.2 51 6.5 41.5 6.5 30.5 Z"
        fill="url(#ddfarmBodyGrad)"
        stroke="#FFFFFF"
        strokeWidth="1.5"
      />
      {/* Stylized white cow head + body silhouette */}
      <Path
        d="M15 35 C15 30 18.5 27 24 27 C29.5 27 33 30 33 35 L31.5 42.5 H28.5 L28 38.5 H20 L19.5 42.5 H16.5 Z"
        fill="#FFFFFF"
      />
      <Path d="M18 27 C16 24.5 14.5 25.5 15.5 28 Z" fill="#FFFFFF" />
      <Path d="M30 27 C32 24.5 33.5 25.5 32.5 28 Z" fill="#FFFFFF" />
      <Circle cx="21.5" cy="32" r="1.1" fill={DFARM_COLORS.forest} />
      <Circle cx="26.5" cy="32" r="1.1" fill={DFARM_COLORS.forest} />
    </Svg>
  );
};

export const DFarmBrandMark: React.FC<{ width?: number; height?: number }> = ({
  width = 170,
  height = 42,
}) => {
  return (
    <Svg width={width} height={height} viewBox="0 0 170 42" fill="none">
      <Defs>
        <LinearGradient id="dfarmBrandGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={DFARM_COLORS.forest} />
          <Stop offset="100%" stopColor={DFARM_COLORS.evergreen} />
        </LinearGradient>
      </Defs>

      {/* Tactile Droplet & Leaf Symbol */}
      <Circle cx="21" cy="21" r="19" fill={DFARM_COLORS.paper} stroke={DFARM_COLORS.line} strokeWidth="1.5" />
      {/* Specular rim */}
      <Path
        d="M6 14 C10 7, 32 7, 36 14"
        stroke="rgba(255, 255, 255, 0.9)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Organic Milk Drop Shape */}
      <Path
        d="M21 9 C21 9 12 21 12 26 C12 30.97 16.03 35 21 35 C25.97 35 30 30.97 30 26 C30 21 21 9 21 9 Z"
        fill="url(#dfarmBrandGrad)"
      />
      {/* Brass Pale Glow Center */}
      <Circle cx="18" cy="23" r="2.5" fill={DFARM_COLORS.brassPale} opacity={0.9} />

      {/* DFARM Geometric Typography */}
      {/* D */}
      <Path
        d="M50 12 H62 C67.5 12 71 15.5 71 21 C71 26.5 67.5 30 62 30 H50 V12 Z M55 17 V25 H61.5 C64.2 25 66 23.5 66 21 C66 18.5 64.2 17 61.5 17 H55 Z"
        fill={DFARM_COLORS.ink}
      />
      {/* F */}
      <Path
        d="M76 12 H90 V16.5 H81 V19 H88 V23 H81 V30 H76 V12 Z"
        fill={DFARM_COLORS.ink}
      />
      {/* A */}
      <Path
        d="M100.5 12 H106.5 L113.5 30 H108 L106.8 26.5 H100.2 L99 30 H93.5 L100.5 12 Z M103.5 16.5 L101.4 22.5 H105.6 L103.5 16.5 Z"
        fill={DFARM_COLORS.forest}
      />
      {/* R */}
      <Path
        d="M118 12 H127.5 C131.5 12 134 14.5 134 18 C134 20.8 132.2 22.8 129.5 23.5 L135 30 H129 L124 24 H123 V30 H118 V12 Z M123 16 V20.5 H127 C128.8 20.5 129.8 19.6 129.8 18.2 C129.8 16.8 128.8 16 127 16 H123 Z"
        fill={DFARM_COLORS.ink}
      />
      {/* M */}
      <Path
        d="M139 12 H145 L149 21.5 L153 12 H159 V30 H154.5 V18 L150.8 26.5 H147.2 L143.5 18 V30 H139 V12 Z"
        fill={DFARM_COLORS.ink}
      />
    </Svg>
  );
};
