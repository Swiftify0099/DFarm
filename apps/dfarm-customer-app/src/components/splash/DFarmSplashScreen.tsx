import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useVideoPlayer, VideoView } from 'expo-video';

/**
 * Exact Forest Green background color matched to the opening frame of the
 * supplied DDFarm splash video and Android native splash configuration.
 */
export const DFARM_SPLASH_BACKGROUND_COLOR = '#0E3327';

/**
 * Supplied DDFarm splash screen video asset (720x1280 H.264 MP4, 10.0s, 24fps).
 */
export const DFARM_SPLASH_VIDEO_ASSET = require('../../assets/images/splash/ddfarm-splash.mp4');

export interface DFarmSplashScreenProps {
  onFinish?: () => void;
  isLoading?: boolean;
  minDurationMs?: number;
  autoNavigate?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Premium DDFarm Mobile App Splash Screen
 *
 * Plays the exact supplied Forest Green, Emerald & Gold DDFarm MP4 launch
 * artwork with zero competing logos, overlays, or duplicate text.
 *
 * Launch lifecycle:
 * 1. Android native splash (#0E3327) displays immediately at cold start.
 * 2. Native splash hides once this view mounts; the video fades in cleanly on
 *    its first rendered frame (no white/black flash).
 * 3. Full 9:16 artwork stays visible with `contentFit="contain"` across all
 *    screen widths (320dp, 360dp, 400dp, tall phones, tablets) without cropping
 *    or distortion.
 * 4. Holds while `isLoading` (auth/session restoration, offline startup) is true.
 * 5. Never hangs on video playback errors; smoothly fades out once ready.
 */
export const DFarmSplashScreen: React.FC<DFarmSplashScreenProps> = ({
  onFinish,
  isLoading = true,
  minDurationMs = 3200,
  autoNavigate = true,
  style,
}) => {
  const containerOpacity = useRef(new Animated.Value(1)).current;
  const videoOpacity = useRef(new Animated.Value(0)).current;
  const hasHiddenNativeRef = useRef(false);
  const hasFinishedRef = useRef(false);

  const [minDurationElapsed, setMinDurationElapsed] = useState(minDurationMs <= 0);
  const [videoFailed, setVideoFailed] = useState(false);

  const hideNativeSplashOnce = useCallback(() => {
    if (hasHiddenNativeRef.current) return;
    hasHiddenNativeRef.current = true;
    SplashScreen.hideAsync().catch(() => {
      // Ignore if native splash is already hidden or unavailable
    });
  }, []);

  const player = useVideoPlayer(DFARM_SPLASH_VIDEO_ASSET, (instance) => {
    instance.loop = false;
    instance.muted = true;
    instance.volume = 0;
    instance.play();
  });

  // Hide native splash screen as soon as our matched Forest Green view mounts
  useEffect(() => {
    hideNativeSplashOnce();
  }, [hideNativeSplashOnce]);

  // Listen for playback errors so startup can never hang indefinitely
  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') {
        setVideoFailed(true);
        hideNativeSplashOnce();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [player, hideNativeSplashOnce]);

  // Track minimum reveal duration so the DDFarm wordmark animates in smoothly
  useEffect(() => {
    if (minDurationMs <= 0) {
      setMinDurationElapsed(true);
      return;
    }

    const timer = setTimeout(() => {
      setMinDurationElapsed(true);
    }, minDurationMs);

    return () => clearTimeout(timer);
  }, [minDurationMs]);

  const handleFirstFrameRender = useCallback(() => {
    hideNativeSplashOnce();
    Animated.timing(videoOpacity, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.ease),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [hideNativeSplashOnce, videoOpacity]);

  // Transition cleanly to the destination once initialization & reveal finish
  useEffect(() => {
    if (!autoNavigate || !onFinish || hasFinishedRef.current) return;
    if (isLoading) return;
    if (!minDurationElapsed && !videoFailed) return;

    hasFinishedRef.current = true;

    const fadeOut = Animated.timing(containerOpacity, {
      toValue: 0,
      duration: 240,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: Platform.OS !== 'web',
    });

    fadeOut.start(() => {
      onFinish();
    });

    return () => {
      fadeOut.stop();
    };
  }, [autoNavigate, isLoading, minDurationElapsed, videoFailed, onFinish, containerOpacity]);

  return (
    <Animated.View
      style={[
        styles.container,
        { opacity: containerOpacity },
        style,
      ]}
      accessible
      accessibilityLabel="DDFarm Splash Screen"
    >
      <StatusBar style="light" />

      {!videoFailed && (
        <Animated.View style={[styles.videoWrapper, { opacity: videoOpacity }]}>
          <VideoView
            player={player}
            style={styles.video}
            contentFit="contain"
            nativeControls={false}
            controllerAutoShow={false}
            allowsPictureInPicture={false}
            startsPictureInPictureAutomatically={false}
            requiresLinearPlayback
            useExoShutter={false}
            surfaceType="textureView"
            onFirstFrameRender={handleFirstFrameRender}
          />
        </Animated.View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DFARM_SPLASH_BACKGROUND_COLOR,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  videoWrapper: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: DFARM_SPLASH_BACKGROUND_COLOR,
  },
  video: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: DFARM_SPLASH_BACKGROUND_COLOR,
  },
});
