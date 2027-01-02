import fs from 'node:fs';
import path from 'node:path';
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
import {
  applyReverseGeocodeToDraft,
  buildAddressPayloadFromDraft,
  classifyGeocodingError,
  createEditAddressDraft,
  createInitialAddressDraft,
  createSequenceGuard,
  formatSelectedCoordBadge,
  parseExpoReverseGeocodeResult,
  withTimeout,
} from '../features/buyer/addressGeocoding';

const appRoot = path.resolve(__dirname, '../..');
const readRel = (rel: string) => fs.readFileSync(path.join(appRoot, rel), 'utf8');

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
    expect(script).toContain('window.__dfarmUpdatePosition(18.5204303,73.8567438,true)');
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

  it('supports showMarker flag and loading timeout in generated map HTML and update script', () => {
    const htmlHidden = buildBuyerMapHtml({
      latitude: 18.5204303,
      longitude: 73.8567437,
      showMarker: false,
      googleMapsApiKey: 'test-key',
    });
    expect(htmlHidden).toContain('var initialMarkerVisible = false;');
    expect(htmlHidden).toContain('Street map timed out while loading');
    expect(htmlHidden).toContain('marker.setVisible(true);');

    const scriptHidden = buildUpdatePositionScript(16.705, 74.243, false);
    expect(scriptHidden).toContain('window.__dfarmUpdatePosition(16.705,74.243,false)');
  });
});

describe('Phase 23.5: Reverse Geocoding, State Reset & Non-Fabricated Address Handling', () => {
  it('resets all coordinates, source, search text & selection state for a brand new address', () => {
    const editDraft = createEditAddressDraft({
      id: 'addr-1',
      label: 'HOME',
      customLabel: null,
      recipientName: 'Buyer One',
      houseBuilding: '12A, Shahu Apt',
      streetArea: 'Shahupuri',
      landmark: 'Near Park',
      city: 'Kolhapur',
      state: 'Maharashtra',
      pinCode: '416001',
      formattedAddress: '12A, Shahu Apt, Shahupuri, Kolhapur - 416001',
      latitude: 16.7051234,
      longitude: 74.2432567,
      coordSource: 'GPS',
      isDefault: true,
      deliveryEligibilityNote: '',
      createdAt: '2027-01-01T00:00:00Z',
      updatedAt: '2027-01-01T00:00:00Z',
    });
    expect(editDraft.hasSelectedLocation).toBe(true);
    expect(editDraft.latitude).toBe(16.7051234);
    expect(editDraft.longitude).toBe(74.2432567);
    expect(editDraft.coordSource).toBe('GPS');

    const fresh = createInitialAddressDraft('Buyer Two');
    expect(fresh.latitude).toBeNull();
    expect(fresh.longitude).toBeNull();
    expect(fresh.coordSource).toBeNull();
    expect(fresh.hasSelectedLocation).toBe(false);
    expect(fresh.searchText).toBe('');
    expect(fresh.houseBuilding).toBe('');
    expect(fresh.streetArea).toBe('');
    expect(fresh.city).toBe('');
    expect(fresh.pinCode).toBe('');
    expect(formatSelectedCoordBadge(fresh.latitude, fresh.longitude, fresh.coordSource, fresh.hasSelectedLocation)).toBe(
      'No location pinned yet'
    );
  });

  it('never fabricates missing fields or substitutes Pune default coordinates on save', () => {
    const fresh = createInitialAddressDraft();
    const draft = {
      ...fresh,
      houseBuilding: 'Flat 4',
      streetArea: 'Main Road',
      city: 'Kolhapur',
      pinCode: '416001',
    };
    const built = buildAddressPayloadFromDraft(draft);
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.payload.latitude).toBeNull();
      expect(built.payload.longitude).toBeNull();
      expect(built.payload.coordSource).toBeNull();
    }
  });

  it('parses full and partial reverse-geocode responses and clears stale auto-filled PIN when pin moves', () => {
    const full = parseExpoReverseGeocodeResult({
      name: '86C4+9W',
      street: 'Shahupuri Road',
      district: 'Shahupuri',
      city: 'Kolhapur',
      region: 'Maharashtra',
      postalCode: '416001',
    });
    expect(full.streetArea).toBe('Shahupuri Road, Shahupuri');
    expect(full.city).toBe('Kolhapur');
    expect(full.stateName).toBe('Maharashtra');
    expect(full.pinCode).toBe('416001');
    expect(full.isPartial).toBe(false);

    // First pin populates auto-filled fields while leaving houseBuilding blank
    const step1 = applyReverseGeocodeToDraft(createInitialAddressDraft(), full);
    expect(step1.houseBuilding).toBe('');
    expect(step1.streetArea).toBe('Shahupuri Road, Shahupuri');
    expect(step1.pinCode).toBe('416001');
    expect(step1.autoFilledFields.pinCode).toBe(true);

    // User enters houseBuilding manually, then moves pin to a partial result (Satara, NO postalCode)
    const withManualHouse = { ...step1, houseBuilding: 'Flat 202, Sai Apt' };
    const partial = parseExpoReverseGeocodeResult({
      name: 'MH11',
      city: 'Satara',
      region: 'Maharashtra',
      postalCode: null,
    });
    expect(partial.isPartial).toBe(true);
    expect(partial.missingFields).toContain('pinCode');

    const step2 = applyReverseGeocodeToDraft(withManualHouse, partial);
    expect(step2.houseBuilding).toBe('Flat 202, Sai Apt'); // preserved
    expect(step2.city).toBe('Satara'); // updated
    expect(step2.pinCode).toBe(''); // stale auto-filled 416001 cleared!
    expect(step2.reverseGeocodeStatus).toBe('PARTIAL');
  });

  it('rejects out-of-order async geocoding responses via sequence guard and handles timeouts/errors', async () => {
    const guard = createSequenceGuard();
    const id1 = guard.next();
    const id2 = guard.next();
    expect(guard.isLatest(id1)).toBe(false);
    expect(guard.isLatest(id2)).toBe(true);
    guard.invalidate();
    expect(guard.isLatest(id2)).toBe(false);

    await expect(
      withTimeout(new Promise(() => {}), 20, 'Lookup')
    ).rejects.toThrow(/timed out/i);

    expect(classifyGeocodingError(new Error('Lookup timed out')).code).toBe('TIMEOUT');
    expect(classifyGeocodingError(new Error('E_GEOCODER_UNAVAILABLE')).code).toBe('NETWORK');
    expect(classifyGeocodingError(new Error('OVER_QUERY_LIMIT')).code).toBe('QUOTA');
    expect(classifyGeocodingError(new Error('permission denied')).code).toBe('PERMISSION');
  });

  it('verifies manifest, package declaration, env placeholder, and addresses.tsx safety invariants', () => {
    const pkg = JSON.parse(readRel('package.json'));
    expect(pkg.dependencies['@expo/dom-webview']).toBe('~58.0.2');

    const envExample = readRel('.env.example');
    expect(envExample).toContain('EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=');

    const addressesSrc = readRel('src/app/(buyer)/addresses.tsx');
    expect(addressesSrc).toContain('createInitialAddressDraft');
    expect(addressesSrc).toContain('createEditAddressDraft');
    expect(addressesSrc).toContain('runReverseGeocode');
    expect(addressesSrc).toContain('geocodeSeqRef');
    expect(addressesSrc).toContain('Use This Location');
    expect(addressesSrc).toContain('Pick on Map');
    expect(addressesSrc).toContain('Clear Pin');
    expect(addressesSrc).toContain('Retry Lookup');
    // Must not use fake Pune PanResponder fallback
    expect(addressesSrc).not.toContain('pinPanResponder');

    const nativeMapSrc = readRel('src/components/buyer/BuyerAddressMap.native.tsx');
    expect(nativeMapSrc).toContain('Retry Map');
    expect(nativeMapSrc).toContain('showMarker');

    const webMapSrc = readRel('src/components/buyer/BuyerAddressMap.tsx');
    expect(webMapSrc).toContain('gm_authFailure');
    expect(webMapSrc).toContain('Retry Map');
  });
});
