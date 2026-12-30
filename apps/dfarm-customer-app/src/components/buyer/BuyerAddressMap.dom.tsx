'use dom';

import React, { useEffect, useRef, useState } from 'react';

export interface BuyerAddressMapProps {
  latitude: number;
  longitude: number;
  googleMapsApiKey: string;
  onPinChange: (coords: { latitude: number; longitude: number }) => void;
}

declare global {
  interface Window {
    google?: any;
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
    script.onerror = () => reject(new Error('Google Maps JavaScript API failed to load.'));
    document.head.appendChild(script);
  });
  return window.__dfarmBuyerMapsLoading;
}

export default function BuyerAddressMap({
  latitude,
  longitude,
  googleMapsApiKey,
  onPinChange,
}: BuyerAddressMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const onPinChangeRef = useRef(onPinChange);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onPinChangeRef.current = onPinChange;
  }, [onPinChange]);

  useEffect(() => {
    if (!googleMapsApiKey) {
      setError('Map provider key missing (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY).');
      return;
    }

    let cancelled = false;
    setError(null);
    loadGoogleMapsScript(googleMapsApiKey)
      .then(() => {
        if (cancelled || !containerRef.current || !window.google?.maps?.Map) return;
        const center = { lat: latitude, lng: longitude };
        const map = new window.google.maps.Map(containerRef.current, {
          center,
          zoom: 16,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          zoomControl: true,
        });
        const marker = new window.google.maps.Marker({
          position: center,
          map,
          draggable: true,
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
            onPinChangeRef.current({ latitude: lat, longitude: lng });
          }
        });

        mapRef.current = map;
        markerRef.current = marker;
        setReady(true);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message || 'Unable to load street map tiles.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey]);

  useEffect(() => {
    if (!ready || !mapRef.current || !markerRef.current) return;
    const nextPos = { lat: latitude, lng: longitude };
    markerRef.current.setPosition(nextPos);
    mapRef.current.panTo(nextPos);
  }, [latitude, longitude, ready]);

  if (error) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 12,
          textAlign: 'center',
          fontFamily: 'system-ui, sans-serif',
          fontSize: 12,
          color: '#6b4c14',
          backgroundColor: '#fbf5e6',
          borderRadius: 12,
        }}
      >
        {error}
      </div>
    );
  }

  return (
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
  );
}
