import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { setOptions, importLibrary } from '@googlemaps/js-api-loader'
import { DairyLocationPicker } from '../features/dairies/DairyLocationPicker'

describe('DairyLocationPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-only-google-maps-placeholder')
  })

  afterEach(() => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-only-google-maps-placeholder')
  })

  it('renders interactive map container and initializes mocked Maps SDK when API key is provided', async () => {
    const onLocationSelect = vi.fn()
    render(<DairyLocationPicker onLocationSelect={onLocationSelect} />)

    // With test-only VITE_GOOGLE_MAPS_API_KEY configured, Interactive Map Offline should NOT be shown
    expect(screen.queryByText('Interactive Map Offline')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Search village, city, landmark/i)).toBeInTheDocument()
    expect(screen.getByText('Use Current Location')).toBeInTheDocument()

    await waitFor(() => {
      expect(setOptions).toHaveBeenCalledWith({ key: 'test-only-google-maps-placeholder' })
      expect(importLibrary).toHaveBeenCalledWith('maps')
      expect(importLibrary).toHaveBeenCalledWith('marker')
      expect(importLibrary).toHaveBeenCalledWith('geocoding')
      expect(importLibrary).toHaveBeenCalledWith('places')
      expect(screen.getByText(/Click anywhere on map or drag pin to adjust/i)).toBeInTheDocument()
    })
    expect(screen.queryByText('Interactive Map Offline')).not.toBeInTheDocument()

    // Ensure no external Google Maps <script> was injected into the DOM
    expect(document.querySelector('script[src*="maps.googleapis.com"]')).toBeNull()
  })

  it('renders offline fallback UI and supports manual coordinates when API key is absent', () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '')
    const onLocationSelect = vi.fn()
    render(<DairyLocationPicker onLocationSelect={onLocationSelect} />)

    expect(screen.getByText('Interactive Map Offline')).toBeInTheDocument()
    expect(
      screen.getByText(/Google Maps API key is not configured in environment \(VITE_GOOGLE_MAPS_API_KEY\)/i)
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Detect GPS Coordinates/i })).toBeInTheDocument()
    expect(setOptions).not.toHaveBeenCalled()
    expect(importLibrary).not.toHaveBeenCalled()

    const latInput = screen.getByPlaceholderText(/Lat \(e\.g\. 18\.5204\)/i)
    fireEvent.change(latInput, { target: { value: '19.0760' } })
    expect(onLocationSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: 19.076,
      })
    )
  })

  it('displays confirmed geographic location coordinates and address', async () => {
    const onLocationSelect = vi.fn()
    render(
      <DairyLocationPicker
        initialLatitude={18.5204}
        initialLongitude={73.8567}
        initialAddress="Pune, Maharashtra"
        onLocationSelect={onLocationSelect}
      />
    )

    // Confirmed Geographic Location card shows formatted coordinates
    expect(screen.getByText('Confirmed Geographic Location')).toBeInTheDocument()
    expect(screen.getByText('18.5204000')).toBeInTheDocument()
    expect(screen.getByText('73.8567000')).toBeInTheDocument()
    expect(screen.getByText(/Pune, Maharashtra/i)).toBeInTheDocument()

    await waitFor(() => {
      expect(setOptions).toHaveBeenCalledTimes(1)
    })
  })
})
