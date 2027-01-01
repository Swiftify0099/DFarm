import {
  DEFAULT_BUYER_MAP_COORDS,
  getBuyerGoogleMapsApiKey,
  hasBuyerStreetMapProvider,
} from '../features/buyer/mapConfig';
import {
  buildBuyerMapHtml,
  buildUpdatePositionScript,
  parseBuyerMapMessage,
  safeInvokeDomWebView,
} from '../components/buyer/buyerMapBridge';

describe('Buyer Address Map Configuration', () => {
  const original = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
    } else {
      process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = original;
    }
  });

  it('reports unavailable safely when EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is unset or blank', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
    expect(getBuyerGoogleMapsApiKey()).toBe('');
    expect(hasBuyerStreetMapProvider()).toBe(false);

    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = '   ';
    expect(hasBuyerStreetMapProvider()).toBe(false);
  });

  it('exposes configured key and valid default coordinates when set', () => {
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = 'test-key-placeholder';
    expect(getBuyerGoogleMapsApiKey()).toBe('test-key-placeholder');
    expect(hasBuyerStreetMapProvider()).toBe(true);
    expect(DEFAULT_BUYER_MAP_COORDS.latitude).toBeGreaterThan(-90);
    expect(DEFAULT_BUYER_MAP_COORDS.longitude).toBeLessThan(180);
  });
});

describe('Buyer Address Map Native WebView Bridge', () => {
  it('builds self-contained HTML with encoded API key and clamped coordinates', () => {
    const html = buildBuyerMapHtml({
      latitude: 18.5204303123,
      longitude: 73.8567437987,
      googleMapsApiKey: 'test&key</script>',
    });

    expect(html).toContain('maps.googleapis.com/maps/api/js?key=');
    expect(html).toContain(encodeURIComponent('test&key</script>'));
    expect(html).not.toContain('</script>"');
    expect(html).toContain('"lat":18.5204303');
    expect(html).toContain('"lng":73.8567438');
    expect(html).toContain("post({ type: 'ready' })");
    expect(html).toContain('window.gm_authFailure');
  });

  it('falls back to safe default coordinates for non-finite inputs', () => {
    const html = buildBuyerMapHtml({
      latitude: Number.NaN,
      longitude: Number.POSITIVE_INFINITY,
      googleMapsApiKey: 'demo-key',
    });

    expect(html).toContain(`"lat":${DEFAULT_BUYER_MAP_COORDS.latitude}`);
    expect(html).toContain(`"lng":${DEFAULT_BUYER_MAP_COORDS.longitude}`);
  });

  it('builds update scripts only for valid finite coordinates', () => {
    expect(buildUpdatePositionScript(Number.NaN, 73.8)).toBeNull();
    expect(buildUpdatePositionScript(95, 73.8)).toBeNull();
    expect(buildUpdatePositionScript(18.52, -190)).toBeNull();

    const script = buildUpdatePositionScript(18.52043034, 73.85674376);
    expect(script).toContain('window.__dfarmUpdatePosition(18.5204303,73.8567438)');
  });

  it('parses valid bridge messages and rejects malformed payloads', () => {
    expect(parseBuyerMapMessage('{"type":"ready"}')).toEqual({ type: 'ready' });
    expect(
      parseBuyerMapMessage('{"type":"pinChange","latitude":16.705,"longitude":74.243}')
    ).toEqual({ type: 'pinChange', latitude: 16.705, longitude: 74.243 });
    expect(parseBuyerMapMessage('{"type":"error","message":"Auth failed"}')).toEqual({
      type: 'error',
      message: 'Auth failed',
    });
    expect(parseBuyerMapMessage('{"type":"pinChange","latitude":999,"longitude":74}')).toBeNull();
    expect(parseBuyerMapMessage('not-json')).toBeNull();
    expect(parseBuyerMapMessage(null)).toBeNull();
  });

  it('swallows synchronous throws and rejected promises from DomWebView calls', async () => {
    expect(() =>
      safeInvokeDomWebView(() => {
        throw new Error('View detached');
      })
    ).not.toThrow();

    let unhandled: unknown = null;
    const onUnhandled = (reason: unknown) => {
      unhandled = reason;
    };
    process.once('unhandledRejection', onUnhandled);
    try {
      safeInvokeDomWebView(() =>
        Promise.reject(
          new Error(
            "Call to function 'DomWebView.injectJavaScript' has been rejected."
          )
        )
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
    }

    expect(unhandled).toBeNull();
  });
});
