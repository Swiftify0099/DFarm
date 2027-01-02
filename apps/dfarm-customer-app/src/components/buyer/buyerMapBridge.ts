export interface BuyerAddressMapProps {
  latitude: number;
  longitude: number;
  showMarker?: boolean;
  googleMapsApiKey: string;
  onPinChange: (coords: { latitude: number; longitude: number }) => void;
  onMapError?: (message: string | null) => void;
}

export type BuyerMapMessage =
  | { type: 'ready' }
  | { type: 'pinChange'; latitude: number; longitude: number }
  | { type: 'error'; message: string };

const DEFAULT_FALLBACK_LAT = 18.5204303;
const DEFAULT_FALLBACK_LNG = 73.8567437;

export function isValidMapCoordinate(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export function normalizeMapCoordinate(latitude: number, longitude: number): {
  latitude: number;
  longitude: number;
} {
  return {
    latitude: Number(
      (Number.isFinite(latitude) ? Math.max(-90, Math.min(90, latitude)) : DEFAULT_FALLBACK_LAT).toFixed(7)
    ),
    longitude: Number(
      (Number.isFinite(longitude) ? Math.max(-180, Math.min(180, longitude)) : DEFAULT_FALLBACK_LNG).toFixed(7)
    ),
  };
}

function escapeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildBuyerMapHtml(params: {
  latitude: number;
  longitude: number;
  showMarker?: boolean;
  googleMapsApiKey: string;
}): string {
  const initial = normalizeMapCoordinate(params.latitude, params.longitude);
  const initialShowMarker = params.showMarker !== false;
  const encodedKey = encodeURIComponent(params.googleMapsApiKey.trim());
  const scriptSrcJson = escapeForInlineScript(`https://maps.googleapis.com/maps/api/js?key=${encodedKey}`);
  const initialJson = escapeForInlineScript({ lat: initial.latitude, lng: initial.longitude });
  const initialVisibleJson = initialShowMarker ? 'true' : 'false';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"
    />
    <style>
      html, body, #map {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #f5f3ec;
        font-family: system-ui, -apple-system, sans-serif;
      }
      #error {
        display: none;
        box-sizing: border-box;
        width: 100%;
        height: 100%;
        padding: 12px;
        align-items: center;
        justify-content: center;
        text-align: center;
        font-size: 12px;
        color: #6b4c14;
        background: #fbf5e6;
      }
    </style>
  </head>
  <body>
    <div id="map"></div>
    <div id="error"></div>
    <script>
      (function () {
        var map = null;
        var marker = null;
        var pendingPos = null;
        var pendingShowMarker = null;
        var didInit = false;
        var didFail = false;
        var initialCenter = ${initialJson};
        var initialMarkerVisible = ${initialVisibleJson};
        var mapEl = document.getElementById('map');
        var errEl = document.getElementById('error');

        function post(payload) {
          try {
            if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
              window.ReactNativeWebView.postMessage(JSON.stringify(payload));
            }
          } catch (e) {}
        }

        function showError(message) {
          if (didFail) return;
          didFail = true;
          clearTimeout(initTimer);
          var text = message || 'Unable to load street map tiles.';
          if (mapEl) mapEl.style.display = 'none';
          if (errEl) {
            errEl.textContent = text;
            errEl.style.display = 'flex';
          }
          post({ type: 'error', message: text });
        }

        var initTimer = setTimeout(function () {
          if (!didInit && !didFail) {
            showError('Street map timed out while loading. Check your internet connection and tap Retry.');
          }
        }, 12000);

        window.gm_authFailure = function () {
          showError('Google Maps API key was rejected. Check API restrictions, billing, and Maps JavaScript API enablement.');
        };

        window.__dfarmUpdatePosition = function (lat, lng, showMarker) {
          if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) {
            return;
          }
          var nextPos = { lat: lat, lng: lng };
          var shouldShow = typeof showMarker === 'boolean' ? showMarker : true;
          if (!map || !marker) {
            pendingPos = nextPos;
            pendingShowMarker = shouldShow;
            return;
          }
          marker.setPosition(nextPos);
          marker.setVisible(shouldShow);
          map.panTo(nextPos);
        };

        function emitPin(lat, lng) {
          post({
            type: 'pinChange',
            latitude: Number(lat.toFixed(7)),
            longitude: Number(lng.toFixed(7)),
          });
        }

        function initMap() {
          if (didFail) return;
          if (!window.google || !window.google.maps || !window.google.maps.Map) {
            showError('Google Maps JavaScript API failed to initialize.');
            return;
          }
          clearTimeout(initTimer);
          didInit = true;
          var center = pendingPos || initialCenter;
          var markerVisible = pendingShowMarker !== null ? pendingShowMarker : initialMarkerVisible;
          pendingPos = null;
          pendingShowMarker = null;
          map = new window.google.maps.Map(mapEl, {
            center: center,
            zoom: markerVisible ? 16 : 12,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            zoomControl: true,
          });
          marker = new window.google.maps.Marker({
            position: center,
            map: map,
            draggable: true,
            visible: markerVisible,
            title: 'Drag to set delivery location',
          });
          marker.addListener('dragend', function () {
            var pos = marker.getPosition();
            if (pos) emitPin(pos.lat(), pos.lng());
          });
          map.addListener('click', function (evt) {
            if (evt && evt.latLng) {
              var lat = Number(evt.latLng.lat().toFixed(7));
              var lng = Number(evt.latLng.lng().toFixed(7));
              marker.setPosition({ lat: lat, lng: lng });
              marker.setVisible(true);
              emitPin(lat, lng);
            }
          });
          post({ type: 'ready' });
        }

        var script = document.createElement('script');
        script.src = ${scriptSrcJson};
        script.async = true;
        script.defer = true;
        script.onload = initMap;
        script.onerror = function () {
          showError('Google Maps JavaScript API failed to load. Check network access and API key configuration.');
        };
        document.head.appendChild(script);
      })();
    </script>
  </body>
</html>`;
}

export function buildUpdatePositionScript(
  latitude: number,
  longitude: number,
  showMarker: boolean = true
): string | null {
  if (!isValidMapCoordinate(latitude, longitude)) return null;
  const next = normalizeMapCoordinate(latitude, longitude);
  return `;(function(){try{if(typeof window.__dfarmUpdatePosition==='function'){window.__dfarmUpdatePosition(${next.latitude},${next.longitude},${showMarker ? 'true' : 'false'});}}catch(e){}})();true;`;
}

export function parseBuyerMapMessage(raw: unknown): BuyerMapMessage | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    if (parsed.type === 'ready') {
      return { type: 'ready' };
    }

    if (parsed.type === 'pinChange' && isValidMapCoordinate(parsed.latitude, parsed.longitude)) {
      const normalized = normalizeMapCoordinate(
        parsed.latitude as number,
        parsed.longitude as number
      );
      return {
        type: 'pinChange',
        latitude: normalized.latitude,
        longitude: normalized.longitude,
      };
    }

    if (parsed.type === 'error') {
      return {
        type: 'error',
        message:
          typeof parsed.message === 'string' && parsed.message.trim()
            ? parsed.message.trim()
            : 'Unable to load street map tiles.',
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Safely invokes async native DomWebView imperative calls (`injectJavaScript`, `reload`)
 * so transient mount/unmount ViewNotFound rejections never surface as uncaught promise errors.
 */
export function safeInvokeDomWebView(invoke: () => unknown): void {
  try {
    const result = invoke();
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
      Promise.resolve(result).catch(() => {
        // Native DomWebView may not be attached yet or may already be torn down.
      });
    }
  } catch {
    // Ignore synchronous teardown errors.
  }
}
