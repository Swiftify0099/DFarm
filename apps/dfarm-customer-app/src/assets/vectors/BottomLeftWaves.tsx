import React from 'react';
import Svg, { Path, Defs, LinearGradient, Stop, SvgProps } from 'react-native-svg';

export interface BottomLeftWavesProps extends SvgProps {
  width?: number;
  height?: number;
}

/**
 * Bottom-left decorative orange/peach flowing wave asset.
 * Matches the reference screenshot composition: three layered
 * organic wave shapes rising from the bottom-left corner,
 * fading from deep orange at the bottom to transparent peach at top.
 */
export const BottomLeftWaves: React.FC<BottomLeftWavesProps> = ({
  width = 140,
  height = 90,
  ...props
}) => {
  return (
    <Svg
      width={width}
      height={height}
      viewBox="0 0 140 90"
      fill="none"
      {...props}
    >
      <Defs>
        {/* Deep background wave — Forest to Sage */}
        <LinearGradient id="wgBack" x1="0" y1="90" x2="100" y2="0" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#173F33" stopOpacity={0.85} />
          <Stop offset="55%" stopColor="#4F8D6A" stopOpacity={0.48} />
          <Stop offset="100%" stopColor="#DDE9DC" stopOpacity={0.08} />
        </LinearGradient>
        {/* Mid wave — Evergreen to soft Sage */}
        <LinearGradient id="wgMid" x1="0" y1="90" x2="85" y2="10" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#245844" stopOpacity={0.78} />
          <Stop offset="60%" stopColor="#77AF8E" stopOpacity={0.36} />
          <Stop offset="100%" stopColor="#EEF3EA" stopOpacity={0.05} />
        </LinearGradient>
        {/* Front wave — Sage highlight */}
        <LinearGradient id="wgFront" x1="0" y1="90" x2="70" y2="20" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#326D52" stopOpacity={0.68} />
          <Stop offset="50%" stopColor="#94C5A8" stopOpacity={0.38} />
          <Stop offset="100%" stopColor="#EEF3EA" stopOpacity={0.0} />
        </LinearGradient>
      </Defs>

      {/* Wave 1 — deepest / tallest */}
      <Path
        d="M0 20 C18 14, 46 36, 72 24 C95 14, 118 40, 140 30 L140 90 L0 90 Z"
        fill="url(#wgBack)"
      />

      {/* Wave 2 — mid */}
      <Path
        d="M0 38 C22 30, 52 56, 82 42 C105 32, 128 54, 140 46 L140 90 L0 90 Z"
        fill="url(#wgMid)"
      />

      {/* Wave 3 — front / smallest */}
      <Path
        d="M0 56 C16 50, 38 70, 64 60 C80 54, 102 68, 118 62 L118 90 L0 90 Z"
        fill="url(#wgFront)"
      />
    </Svg>
  );
};
