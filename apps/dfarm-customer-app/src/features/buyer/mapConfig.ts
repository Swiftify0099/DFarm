export function getBuyerGoogleMapsApiKey(): string {
  const key =
    (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY) || '';
  return String(key).trim();
}

export function hasBuyerStreetMapProvider(): boolean {
  return getBuyerGoogleMapsApiKey().length > 0;
}

export const DEFAULT_BUYER_MAP_COORDS = {
  latitude: 18.5204303,
  longitude: 73.8567437,
} as const;
