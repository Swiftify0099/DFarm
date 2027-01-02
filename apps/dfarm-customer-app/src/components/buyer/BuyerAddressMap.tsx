import React, { useEffect, useRef, useState } from 'react';
import type { BuyerAddressMapProps } from './buyerMapBridge';

export type { BuyerAddressMapProps } from './buyerMapBridge';

declare global {
  interface Window {
    google?: any;
    gm_authFailure?: () => void;
    __dfarmBuyerMapsLoading?: Promise<void>;
  }
}

function loadGoogleMapsScript(apiKey: string): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.maps?.Map) return Promise.resolve();
  if (window.__dfarmBuyerMapsLoading) return window.__dfarmBuyerMapsLoading;

  window.__dfarmBuyerMapsLoading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      delete window.__dfarmBuyerMapsLoading;
      reject(new Error('Google Maps JavaScript API failed to load. Check network access and API key configuration.'));
    };
    document.head.appendChild(script);
  });
  return window.__dfarmBuyerMapsLoading;
}

export default function BuyerAddressMap({
  latitude,
  longitude,
  showMarker = true,
  googleMapsApiKey,
  onPinChange,
  onMapError,
}: BuyerAddressMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const onPinChangeRef = useRef(onPinChange);
  const onMapErrorRef = useRef(onMapError);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    onPinChangeRef.current = onPinChange;
  }, [onPinChange]);

  useEffect(() => {
    onMapErrorRef.current = onMapError;
  }, [onMapError]);

  useEffect(() => {
    const trimmedKey = googleMapsApiKey.trim();
    if (!trimmedKey) {
      const msg = 'Map provider key missing (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY).';
      setError(msg);
      onMapErrorRef.current?.(msg);
      return;
    }

    let cancelled = false;
    setError(null);
    setReady(false);
    onMapErrorRef.current?.(null);

    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (cancelled) return;
      const msg =
        'Google Maps API key was rejected. Check HTTP referrer restrictions, billing, and Maps JavaScript API enablement.';
      setError(msg);
      setReady(false);
      onMapErrorRef.current?.(msg);
    };

    loadGoogleMapsScript(trimmedKey)
      .then(() => {
        if (cancelled || !containerRef.current || !window.google?.maps?.Map) return;
        const center = { lat: latitude, lng: longitude };
        const map = new window.google.maps.Map(containerRef.current, {
          center,
          zoom: showMarker ? 16 : 12,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          zoomControl: true,
        });
        const marker = new window.google.maps.Marker({
          position: center,
          map,
          draggable: true,
          visible: showMarker,
          title: 'Drag to set delivery location',
        });

        marker.addListener('dragend', () => {
          const pos = marker.getPosition();
          if (pos) {
            onPinChangeRef.current({
              latitude: Number(pos.lat().toFixed(7)),
              longitude: Number(pos.lng().toFixed(7)),
            });
          }
        });

        map.addListener('click', (evt: any) => {
          if (evt?.latLng) {
            const lat = Number(evt.latLng.lat().toFixed(7));
            const lng = Number(evt.latLng.lng().toFixed(7));
            marker.setPosition({ lat, lng });
            marker.setVisible(true);
            onPinChangeRef.current({ latitude: lat, longitude: lng });
          }
        });

        mapRef.current = map;
        markerRef.current = marker;
        setReady(true);
      })
      .catch((err: any) => {
        if (!cancelled) {
          const msg = err?.message || 'Unable to load street map tiles.';
          setError(msg);
          onMapErrorRef.current?.(msg);
        }
      });

    return () => {
      cancelled = true;
      window.gm_authFailure = prevAuthFailure;
    };
  }, [googleMapsApiKey, retryNonce]);

  useEffect(() => {
    if (!ready || !mapRef.current || !markerRef.current) return;
    const nextPos = { lat: latitude, lng: longitude };
    markerRef.current.setPosition(nextPos);
    markerRef.current.setVisible(showMarker);
    mapRef.current.panTo(nextPos);
    if (showMarker && mapRef.current.getZoom() < 15) {
      mapRef.current.setZoom(16);
    }
  }, [latitude, longitude, showMarker, ready]);

  if (error) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          padding: 12,
          textAlign: 'center',
          fontFamily: 'system-ui, sans-serif',
          fontSize: 12,
          color: '#6b4c14',
          backgroundColor: '#fbf5e6',
          borderRadius: 12,
        }}
      >
        <div>{error}</div>
        <button
          type="button"
          onClick={() => {
            delete window.__dfarmBuyerMapsLoading;
            setRetryNonce((n) => n + 1);
          }}
          style={{
            backgroundColor: '#173F33',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: 999,
            padding: '6px 14px',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Retry Map
        </button>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: 200 }}>
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          minHeight: 200,
          borderRadius: 12,
          overflow: 'hidden',
        }}
      />
      {!ready ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(245, 243, 236, 0.85)',
            fontFamily: 'system-ui, sans-serif',
            fontSize: 12,
            color: '#173F33',
            fontWeight: 600,
          }}
        >
          Loading interactive street map…
        </div>
      ) : null}
    </div>
  );
}
