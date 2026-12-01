import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'

// Provide an isolated test-only Google Maps placeholder so Vitest never depends on
// production .env values or CI secrets, and mock the loader to block external script injection.
vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-only-google-maps-placeholder')

class MockMap {
  setCenter = vi.fn()
  setZoom = vi.fn()
  addListener = vi.fn()
}

class MockMarker {
  setPosition = vi.fn()
  getPosition = vi.fn(() => ({ lat: () => 18.5204, lng: () => 73.8567 }))
  addListener = vi.fn()
}

class MockGeocoder {
  geocode = vi.fn()
}

class MockAutocompleteService {
  getPlacePredictions = vi.fn()
}

vi.mock('@googlemaps/js-api-loader', () => ({
  setOptions: vi.fn(),
  importLibrary: vi.fn(async (lib: string) => {
    if (lib === 'maps') return { Map: MockMap }
    if (lib === 'marker') return { Marker: MockMarker }
    if (lib === 'geocoding') return { Geocoder: MockGeocoder }
    if (lib === 'places') return { AutocompleteService: MockAutocompleteService }
    return {}
  }),
}))
