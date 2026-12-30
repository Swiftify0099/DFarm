import {
  DEFAULT_BUYER_MAP_COORDS,
  getBuyerGoogleMapsApiKey,
  hasBuyerStreetMapProvider,
} from '../features/buyer/mapConfig';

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
