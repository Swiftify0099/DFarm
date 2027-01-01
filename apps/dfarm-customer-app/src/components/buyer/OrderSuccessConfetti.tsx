import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { DDFARM_PALETTE } from '../../design-system/theme';

const CONFETTI_COLORS = [
  DDFARM_PALETTE.forest, // #173F33
  DDFARM_PALETTE.evergreen, // #245844
  DDFARM_PALETTE.evergreenBright, // #326D52
  DDFARM_PALETTE.brass, // #C6A66A
  DDFARM_PALETTE.brassBorder, // #DFC99B
  '#E7C27D',
  DDFARM_PALETTE.sage, // #DDE9DC
] as const;

interface ConfettiSpec {
  id: number;
  dx: number;
  dy: number;
  rotateDeg: number;
  delay: number;
  duration: number;
  width: number;
  height: number;
  shape: 'ribbon' | 'dot' | 'diamond';
  color: string;
}

function buildConfettiSpecs(count = 28): ConfettiSpec[] {
  const specs: ConfettiSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic pseudo-random distribution so rendering stays stable & lightweight
    const seed = ((i + 1) * 9301 + 49297) % 233280;
    const norm = seed / 233280;
    const angleDeg = -165 + (i / Math.max(1, count - 1)) * 150 + (norm - 0.5) * 16;
    const rad = (angleDeg * Math.PI) / 180;
    const dist = 74 + norm * 116;
    const dx = Math.cos(rad) * dist;
    const dy = Math.sin(rad) * dist * 0.85 - 24;
    const shapeIdx = i % 3;
    const shape: ConfettiSpec['shape'] =
      shapeIdx === 0 ? 'ribbon' : shapeIdx === 1 ? 'diamond' : 'dot';
    specs.push({
      id: i,
      dx,
      dy,
      rotateDeg: (i % 2 === 0 ? 1 : -1) * (200 + Math.round(norm * 320)),
      delay: (i % 6) * 45,
      duration: 1550 + Math.round(norm * 850),
      width: shape === 'ribbon' ? 9 : shape === 'diamond' ? 8 : 6,
      height: shape === 'ribbon' ? 14 : shape === 'diamond' ? 8 : 6,
      shape,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
    });
  }
  return specs;
}

export interface OrderSuccessConfettiProps {
  /** Must be true ONLY after genuine backend order confirmation (never on pending/failed). */
  shouldCelebrate: boolean;
  /** Unique persisted checkout reference; ensures celebration plays strictly once per order. */
  checkoutRef: string;
  /** Invoked once the one-shot celebration has been triggered so caller can persist completion. */
  onCelebrationStarted?: (checkoutRef: string) => void;
}

export const OrderSuccessConfetti: React.FC<OrderSuccessConfettiProps> = ({
  shouldCelebrate,
  checkoutRef,
  onCelebrationStarted,
}) => {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [motionChecked, setMotionChecked] = useState(false);
  const [burstVisible, setBurstVisible] = useState(false);
  const animatedRef = useRef<string | null>(null);

  const badgeScale = useRef(new Animated.Value(0.65)).current;
  const badgeOpacity = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.85)).current;
  const ringOpacity = useRef(new Animated.Value(0)).current;

  const specs = useMemo(() => buildConfettiSpecs(28), []);
  const particleAnims = useRef(specs.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) {
          setReduceMotion(Boolean(enabled));
          setMotionChecked(true);
        }
      })
      .catch(() => {
        if (active) setMotionChecked(true);
      });

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setReduceMotion(Boolean(enabled));
    });

    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (!motionChecked) return;

    // Static clean badge when reduced motion is enabled or order already celebrated
    if (reduceMotion || !shouldCelebrate || !checkoutRef) {
      badgeScale.setValue(1);
      badgeOpacity.setValue(1);
      ringOpacity.setValue(0);
      setBurstVisible(false);
      return;
    }

    if (animatedRef.current === checkoutRef) {
      return;
    }
    animatedRef.current = checkoutRef;
    onCelebrationStarted?.(checkoutRef);
    setBurstVisible(true);

    // Gentle native haptic confirmation (safely ignored on web/unsupported hardware)
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Haptics = require('expo-haptics');
      Haptics?.notificationAsync?.(Haptics.NotificationFeedbackType?.Success)?.catch?.(() => {});
    } catch {}

    badgeScale.setValue(0.6);
    badgeOpacity.setValue(0);
    ringScale.setValue(0.8);
    ringOpacity.setValue(0.65);
    for (const v of particleAnims) v.setValue(0);

    Animated.parallel([
      Animated.timing(badgeOpacity, {
        toValue: 1,
        duration: 240,
        useNativeDriver: true,
      }),
      Animated.spring(badgeScale, {
        toValue: 1,
        friction: 5,
        tension: 120,
        useNativeDriver: true,
      }),
      Animated.timing(ringScale, {
        toValue: 1.85,
        duration: 780,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(ringOpacity, {
        toValue: 0,
        duration: 780,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();

    const confettiAnims = particleAnims.map((anim, idx) => {
      const spec = specs[idx]!;
      return Animated.sequence([
        Animated.delay(spec.delay),
        Animated.timing(anim, {
          toValue: 1,
          duration: spec.duration,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
    });

    const composite = Animated.parallel(confettiAnims);
    composite.start(({ finished }) => {
      if (finished) {
        setBurstVisible(false);
      }
    });

    return () => {
      composite.stop();
    };
  }, [
    motionChecked,
    reduceMotion,
    shouldCelebrate,
    checkoutRef,
    onCelebrationStarted,
    badgeOpacity,
    badgeScale,
    ringOpacity,
    ringScale,
    particleAnims,
    specs,
  ]);

  return (
    <View style={styles.stage} pointerEvents="none" accessible={false}>
      {burstVisible && !reduceMotion && shouldCelebrate ? (
        <View style={styles.confettiLayer} pointerEvents="none">
          {specs.map((spec, idx) => {
            const p = particleAnims[idx]!;
            const translateX = p.interpolate({
              inputRange: [0, 0.45, 1],
              outputRange: [0, spec.dx * 0.85, spec.dx * 1.1],
            });
            const translateY = p.interpolate({
              inputRange: [0, 0.35, 1],
              outputRange: [0, spec.dy, spec.dy + 150],
            });
            const rotate = p.interpolate({
              inputRange: [0, 1],
              outputRange: [
                spec.shape === 'diamond' ? '45deg' : '0deg',
                `${spec.rotateDeg}deg`,
              ],
            });
            const opacity = p.interpolate({
              inputRange: [0, 0.12, 0.72, 1],
              outputRange: [0, 1, 0.92, 0],
            });
            const scale = p.interpolate({
              inputRange: [0, 0.2, 1],
              outputRange: [0.4, 1, 0.75],
            });

            return (
              <Animated.View
                key={spec.id}
                style={[
                  styles.particle,
                  {
                    width: spec.width,
                    height: spec.height,
                    backgroundColor: spec.color,
                    borderRadius: spec.shape === 'dot' ? spec.width / 2 : spec.shape === 'diamond' ? 2 : 3,
                    opacity,
                    transform: [{ translateX }, { translateY }, { rotate }, { scale }],
                  },
                ]}
              />
            );
          })}
        </View>
      ) : null}

      <Animated.View
        style={[
          styles.pulseRing,
          {
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          },
        ]}
      />

      <Animated.View
        style={[
          styles.outerSeal,
          {
            opacity: badgeOpacity,
            transform: [{ scale: badgeScale }],
          },
        ]}
        accessibilityRole="image"
        accessibilityLabel="Order placed successfully"
      >
        <View style={styles.innerSeal}>
          <Svg width={44} height={44} viewBox="0 0 24 24" fill="none">
            <Path
              d="M5 12.6L9.6 17.2L19 7.5"
              stroke={DDFARM_PALETTE.ivory}
              strokeWidth={2.7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </View>
        <View style={styles.brassAccentDot}>
          <Svg width={18} height={18} viewBox="0 0 18 18">
            <Circle cx={9} cy={9} r={8} fill={DDFARM_PALETTE.brass} stroke={DDFARM_PALETTE.ivory} strokeWidth={2} />
          </Svg>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  stage: {
    width: '100%',
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'visible',
  },
  confettiLayer: {
    position: 'absolute',
    width: '100%',
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
  },
  particle: {
    position: 'absolute',
  },
  pulseRing: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2.5,
    borderColor: DDFARM_PALETTE.brass,
    backgroundColor: 'rgba(198, 166, 106, 0.14)',
  },
  outerSeal: {
    width: 98,
    height: 98,
    borderRadius: 49,
    backgroundColor: DDFARM_PALETTE.sageSoft,
    borderWidth: 2,
    borderColor: DDFARM_PALETTE.brassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: DDFARM_PALETTE.forest,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 6,
  },
  innerSeal: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: DDFARM_PALETTE.forest,
    borderWidth: 1.5,
    borderColor: DDFARM_PALETTE.evergreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brassAccentDot: {
    position: 'absolute',
    top: 2,
    right: 2,
  },
});
