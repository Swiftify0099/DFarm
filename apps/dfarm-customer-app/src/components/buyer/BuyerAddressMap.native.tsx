import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import type { DomWebViewProps, DomWebViewRef } from '@expo/dom-webview';
import {
  buildBuyerMapHtml,
  buildUpdatePositionScript,
  normalizeMapCoordinate,
  parseBuyerMapMessage,
  safeInvokeDomWebView,
  type BuyerAddressMapProps,
} from './buyerMapBridge';

export type { BuyerAddressMapProps } from './buyerMapBridge';

const MAP_HTML_FILENAME = 'dfarm-buyer-address-map.html';

let CachedDomWebView: React.ComponentType<
  DomWebViewProps & React.RefAttributes<DomWebViewRef>
> | null = null;
try {
  // Optional resolution matches Expo's internal ExpoDOMWebView wrapper.
  CachedDomWebView = require('@expo/dom-webview').WebView ?? null;
} catch {
  CachedDomWebView = null;
}

function sameCoords(
  a: { latitude: number; longitude: number } | null,
  b: { latitude: number; longitude: number } | null
): boolean {
  if (!a || !b) return false;
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

/**
 * Native Google Maps view powered directly by `@expo/dom-webview` instead of `'use dom'`.
 *
 * Avoids Expo SDK 58's `webview-wrapper.js` bug where `useEffect` fires
 * `DomWebView.injectJavaScript` before the native Fabric view tag exists (or after teardown)
 * with no `.catch()` handler, causing uncaught ViewNotFound promise rejections on Android.
 */
export default function BuyerAddressMap({
  latitude,
  longitude,
  showMarker = true,
  googleMapsApiKey,
  onPinChange,
  onMapError,
}: BuyerAddressMapProps) {
  const webViewRef = useRef<DomWebViewRef | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  const onMapErrorRef = useRef(onMapError);
  const isMountedRef = useRef(true);
  const isReadyRef = useRef(false);
  const latestCoordsRef = useRef(normalizeMapCoordinate(latitude, longitude));
  const latestShowMarkerRef = useRef(showMarker);
  const loadedCoordsRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const loadedShowMarkerRef = useRef<boolean | null>(null);
  const lastCoordsFromMapRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const sourceUriRef = useRef<string | null>(null);
  const loadedApiKeyRef = useRef<string | null>(null);

  const [sourceUri, setSourceUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    onPinChangeRef.current = onPinChange;
  }, [onPinChange]);

  useEffect(() => {
    onMapErrorRef.current = onMapError;
  }, [onMapError]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isReadyRef.current = false;
    };
  }, []);

  const pushCoordsToWebView = useCallback(
    (coords: { latitude: number; longitude: number }, markerVisible: boolean) => {
      if (!isMountedRef.current || !isReadyRef.current || !webViewRef.current) return;
      const script = buildUpdatePositionScript(coords.latitude, coords.longitude, markerVisible);
      if (!script) return;
      safeInvokeDomWebView(() => webViewRef.current?.injectJavaScript(script));
    },
    []
  );

  useEffect(() => {
    const trimmedKey = googleMapsApiKey.trim();
    if (!trimmedKey) {
      const msg = 'Map provider key missing (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY).';
      setError(msg);
      setIsLoading(false);
      onMapErrorRef.current?.(msg);
      setSourceUri(null);
      sourceUriRef.current = null;
      loadedApiKeyRef.current = null;
      isReadyRef.current = false;
      return;
    }

    if (!CachedDomWebView) {
      const msg = 'Native WebView module (@expo/dom-webview) is unavailable. Rebuild the app dev client.';
      setError(msg);
      setIsLoading(false);
      onMapErrorRef.current?.(msg);
      return;
    }

    let cancelled = false;
    const initialCoords = latestCoordsRef.current;
    const initialShowMarker = latestShowMarkerRef.current;
    const html = buildBuyerMapHtml({
      latitude: initialCoords.latitude,
      longitude: initialCoords.longitude,
      showMarker: initialShowMarker,
      googleMapsApiKey: trimmedKey,
    });

    setError(null);
    setIsLoading(true);
    onMapErrorRef.current?.(null);
    isReadyRef.current = false;

    const writeHtml = async () => {
      try {
        const mapFile = new File(Paths.cache, MAP_HTML_FILENAME);
        mapFile.create({ overwrite: true });
        await mapFile.write(html);
        if (cancelled || !isMountedRef.current) return;

        loadedCoordsRef.current = initialCoords;
        loadedShowMarkerRef.current = initialShowMarker;
        const keyChangedWhileLoaded =
          sourceUriRef.current === mapFile.uri &&
          loadedApiKeyRef.current !== null &&
          loadedApiKeyRef.current !== trimmedKey;
        loadedApiKeyRef.current = trimmedKey;
        sourceUriRef.current = mapFile.uri;
        setSourceUri(mapFile.uri);

        if (keyChangedWhileLoaded) {
          safeInvokeDomWebView(() => webViewRef.current?.reload());
        }
      } catch (err: any) {
        if (!cancelled && isMountedRef.current) {
          const msg = err?.message || 'Unable to prepare interactive street map.';
          setError(msg);
          setIsLoading(false);
          onMapErrorRef.current?.(msg);
        }
      }
    };

    void writeHtml();

    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey, retryNonce]);

  useEffect(() => {
    const next = normalizeMapCoordinate(latitude, longitude);
    latestCoordsRef.current = next;
    latestShowMarkerRef.current = showMarker;

    // Avoid bouncing a pin drag/click from the map right back over the bridge.
    if (sameCoords(next, lastCoordsFromMapRef.current) && showMarker) {
      lastCoordsFromMapRef.current = null;
      return;
    }
    lastCoordsFromMapRef.current = null;

    if (!isReadyRef.current) return;
    loadedCoordsRef.current = next;
    loadedShowMarkerRef.current = showMarker;
    pushCoordsToWebView(next, showMarker);
  }, [latitude, longitude, showMarker, pushCoordsToWebView]);

  const handleMessage = useCallback(
    (event: { nativeEvent: { data: string } }) => {
      const msg = parseBuyerMapMessage(event?.nativeEvent?.data);
      if (!msg || !isMountedRef.current) return;

      if (msg.type === 'ready') {
        isReadyRef.current = true;
        setIsLoading(false);
        setError(null);
        onMapErrorRef.current?.(null);
        if (
          !sameCoords(latestCoordsRef.current, loadedCoordsRef.current) ||
          latestShowMarkerRef.current !== loadedShowMarkerRef.current
        ) {
          loadedCoordsRef.current = latestCoordsRef.current;
          loadedShowMarkerRef.current = latestShowMarkerRef.current;
          pushCoordsToWebView(latestCoordsRef.current, latestShowMarkerRef.current);
        }
        return;
      }

      if (msg.type === 'pinChange') {
        const next = { latitude: msg.latitude, longitude: msg.longitude };
        lastCoordsFromMapRef.current = next;
        latestCoordsRef.current = next;
        latestShowMarkerRef.current = true;
        loadedCoordsRef.current = next;
        loadedShowMarkerRef.current = true;
        onPinChangeRef.current(next);
        return;
      }

      if (msg.type === 'error') {
        isReadyRef.current = false;
        setIsLoading(false);
        setError(msg.message);
        onMapErrorRef.current?.(msg.message);
      }
    },
    [pushCoordsToWebView]
  );

  const handleProcessTerminated = useCallback(() => {
    isReadyRef.current = false;
    loadedCoordsRef.current = null;
    loadedShowMarkerRef.current = null;
    if (!isMountedRef.current) return;
    setIsLoading(true);
    safeInvokeDomWebView(() => webViewRef.current?.reload());
  }, []);

  if (error) {
    return (
      <View style={styles.errorBox}>
        <Text style={styles.errorText}>{error}</Text>
        <Pressable
          onPress={() => {
            setError(null);
            setIsLoading(true);
            setRetryNonce((n) => n + 1);
          }}
          style={styles.retryBtn}
          accessibilityRole="button"
          accessibilityLabel="Retry map"
        >
          <Text style={styles.retryBtnText}>Retry Map</Text>
        </Pressable>
      </View>
    );
  }

  if (!sourceUri || !CachedDomWebView) {
    return (
      <View style={styles.placeholder}>
        <ActivityIndicator size="small" color="#173F33" />
        <Text style={styles.loadingText}>Preparing street map…</Text>
      </View>
    );
  }

  const NativeDomWebView = CachedDomWebView;

  return (
    <View style={styles.container}>
      <NativeDomWebView
        key={`map-${retryNonce}`}
        ref={webViewRef}
        source={{ uri: sourceUri }}
        containerStyle={styles.webViewContainer}
        style={styles.webView}
        nestedScrollEnabled
        webviewDebuggingEnabled={__DEV__}
        onMessage={handleMessage}
        onRenderProcessGone={handleProcessTerminated}
        onContentProcessDidTerminate={handleProcessTerminated}
      />
      {isLoading ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color="#173F33" />
          <Text style={styles.loadingText}>Loading interactive street map…</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    minHeight: 200,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  webViewContainer: {
    flex: 1,
    overflow: 'hidden',
  },
  webView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  placeholder: {
    flex: 1,
    minHeight: 200,
    borderRadius: 12,
    backgroundColor: '#f5f3ec',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(245, 243, 236, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#173F33',
  },
  errorBox: {
    flex: 1,
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    gap: 10,
    backgroundColor: '#fbf5e6',
    borderRadius: 12,
  },
  errorText: {
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 17,
    color: '#6b4c14',
  },
  retryBtn: {
    backgroundColor: '#173F33',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
