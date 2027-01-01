import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
  googleMapsApiKey,
  onPinChange,
}: BuyerAddressMapProps) {
  const webViewRef = useRef<DomWebViewRef | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  const isMountedRef = useRef(true);
  const isReadyRef = useRef(false);
  const latestCoordsRef = useRef(normalizeMapCoordinate(latitude, longitude));
  const loadedCoordsRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const lastCoordsFromMapRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const sourceUriRef = useRef<string | null>(null);
  const loadedApiKeyRef = useRef<string | null>(null);

  const [sourceUri, setSourceUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onPinChangeRef.current = onPinChange;
  }, [onPinChange]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isReadyRef.current = false;
    };
  }, []);

  const pushCoordsToWebView = useCallback((coords: { latitude: number; longitude: number }) => {
    if (!isMountedRef.current || !isReadyRef.current || !webViewRef.current) return;
    const script = buildUpdatePositionScript(coords.latitude, coords.longitude);
    if (!script) return;
    safeInvokeDomWebView(() => webViewRef.current?.injectJavaScript(script));
  }, []);

  useEffect(() => {
    const trimmedKey = googleMapsApiKey.trim();
    if (!trimmedKey) {
      setError('Map provider key missing (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY).');
      setSourceUri(null);
      sourceUriRef.current = null;
      loadedApiKeyRef.current = null;
      isReadyRef.current = false;
      return;
    }

    if (!CachedDomWebView) {
      setError('Native WebView module (@expo/dom-webview) is unavailable.');
      return;
    }

    let cancelled = false;
    const initialCoords = latestCoordsRef.current;
    const html = buildBuyerMapHtml({
      latitude: initialCoords.latitude,
      longitude: initialCoords.longitude,
      googleMapsApiKey: trimmedKey,
    });

    setError(null);
    isReadyRef.current = false;

    const writeHtml = async () => {
      try {
        const mapFile = new File(Paths.cache, MAP_HTML_FILENAME);
        mapFile.create({ overwrite: true });
        await mapFile.write(html);
        if (cancelled || !isMountedRef.current) return;

        loadedCoordsRef.current = initialCoords;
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
          setError(err?.message || 'Unable to prepare interactive street map.');
        }
      }
    };

    void writeHtml();

    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey]);

  useEffect(() => {
    const next = normalizeMapCoordinate(latitude, longitude);
    latestCoordsRef.current = next;

    // Avoid bouncing a pin drag/click from the map right back over the bridge.
    if (sameCoords(next, lastCoordsFromMapRef.current)) {
      lastCoordsFromMapRef.current = null;
      return;
    }
    lastCoordsFromMapRef.current = null;

    if (!isReadyRef.current) return;
    pushCoordsToWebView(next);
  }, [latitude, longitude, pushCoordsToWebView]);

  const handleMessage = useCallback(
    (event: { nativeEvent: { data: string } }) => {
      const msg = parseBuyerMapMessage(event?.nativeEvent?.data);
      if (!msg || !isMountedRef.current) return;

      if (msg.type === 'ready') {
        isReadyRef.current = true;
        if (!sameCoords(latestCoordsRef.current, loadedCoordsRef.current)) {
          loadedCoordsRef.current = latestCoordsRef.current;
          pushCoordsToWebView(latestCoordsRef.current);
        }
        return;
      }

      if (msg.type === 'pinChange') {
        const next = { latitude: msg.latitude, longitude: msg.longitude };
        lastCoordsFromMapRef.current = next;
        latestCoordsRef.current = next;
        loadedCoordsRef.current = next;
        onPinChangeRef.current(next);
        return;
      }

      if (msg.type === 'error') {
        isReadyRef.current = false;
        setError(msg.message);
      }
    },
    [pushCoordsToWebView]
  );

  const handleProcessTerminated = useCallback(() => {
    isReadyRef.current = false;
    loadedCoordsRef.current = null;
    if (!isMountedRef.current) return;
    safeInvokeDomWebView(() => webViewRef.current?.reload());
  }, []);

  if (error) {
    return (
      <View style={styles.errorBox}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }

  if (!sourceUri || !CachedDomWebView) {
    return <View style={styles.placeholder} />;
  }

  const NativeDomWebView = CachedDomWebView;

  return (
    <View style={styles.container}>
      <NativeDomWebView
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
  },
  errorBox: {
    flex: 1,
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    backgroundColor: '#fbf5e6',
    borderRadius: 12,
  },
  errorText: {
    textAlign: 'center',
    fontSize: 12,
    color: '#6b4c14',
  },
});
