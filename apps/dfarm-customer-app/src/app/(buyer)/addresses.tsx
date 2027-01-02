import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import {
  BuyerEditIcon,
  BuyerGpsTargetIcon,
  BuyerLocationPinIcon,
  BuyerSearchIcon,
} from '../../components/buyer/BuyerIcons';
import { BuyerScreenHeader } from '../../components/buyer/BuyerScreenHeader';
import {
  BUYER_COLORS,
  BUYER_RADIUS,
  BUYER_SHADOWS,
  BUYER_SPACING,
} from '../../components/buyer/buyerTheme';
import BuyerAddressMap from '../../components/buyer/BuyerAddressMap';
import { useAuth } from '../../features/auth/useAuth';
import { locationService } from '../../services/location-service';
import { buyerApi, type BuyerAddress } from '../../features/buyer/buyerApi';
import {
  getAddressDisplayTitle,
  getAddressShortTag,
} from '../../features/buyer/buyerFormat';
import {
  applyReverseGeocodeToDraft,
  buildAddressPayloadFromDraft,
  classifyGeocodingError,
  createEditAddressDraft,
  createInitialAddressDraft,
  createSequenceGuard,
  formatSelectedCoordBadge,
  isValidCoordPair,
  parseExpoReverseGeocodeResult,
  roundCoord,
  withTimeout,
  type AddressDraft,
  type BuyerCoordSource,
} from '../../features/buyer/addressGeocoding';
import { classifyCheckoutError } from '../../features/buyer/checkoutFlow';
import {
  DEFAULT_BUYER_MAP_COORDS,
  getBuyerGoogleMapsApiKey,
} from '../../features/buyer/mapConfig';

const LABELS = ['HOME', 'WORK', 'OTHER'] as const;
const REVERSE_GEOCODE_DEBOUNCE_MS = 400;
const GEOCODE_TIMEOUT_MS = 10000;

export default function BuyerAddressesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const mapsApiKey = getBuyerGoogleMapsApiKey();

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BuyerAddress | null>(null);
  // True when user tapped "Pick on Map" from the modal or started locating for a NEW address
  const [mapDraftMode, setMapDraftMode] = useState(false);

  const [draft, setDraft] = useState<AddressDraft>(() =>
    createInitialAddressDraft(session?.fullName || '')
  );
  const [searchText, setSearchText] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);

  // Monotonic sequence guard & debounce timer so stale async lookups never overwrite the latest pin
  const geocodeSeqRef = useRef(createSequenceGuard());
  const reverseDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      geocodeSeqRef.current.invalidate();
      if (reverseDebounceRef.current) {
        clearTimeout(reverseDebounceRef.current);
      }
    };
  }, []);

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token),
  });

  const addresses = addressesQuery.data || [];
  const selectedSavedAddress =
    addresses.find((a) => a.id === selectedAddressId) || null;
  const addressesError = addressesQuery.isError
    ? classifyCheckoutError(addressesQuery.error)
    : null;

  // Keep selectedAddressId aligned with loaded saved addresses; never hijack draft coords
  useEffect(() => {
    if (addresses.length === 0) {
      if (selectedAddressId !== null) setSelectedAddressId(null);
      return;
    }
    if (!selectedAddressId || !addresses.some((a) => a.id === selectedAddressId)) {
      const def = addresses.find((a) => a.isDefault) || addresses[0]!;
      setSelectedAddressId(def.id);
    }
  }, [addresses, selectedAddressId]);

  const invalidateAddressAndQuote = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['buyerAddresses'] });
    qc.invalidateQueries({ queryKey: ['buyerCheckoutQuote'] });
  }, [qc]);

  const cancelPendingGeocoding = useCallback(() => {
    geocodeSeqRef.current.invalidate();
    if (reverseDebounceRef.current) {
      clearTimeout(reverseDebounceRef.current);
      reverseDebounceRef.current = null;
    }
  }, []);

  const runReverseGeocode = useCallback(
    async (lat: number, lng: number, seqId: number, prefixNote?: string) => {
      if (!isMountedRef.current || !geocodeSeqRef.current.isLatest(seqId)) return;

      setDraft((prev) => ({
        ...prev,
        reverseGeocodeStatus: 'LOADING',
        reverseGeocodeMessage: prefixNote
          ? `${prefixNote} Looking up address…`
          : 'Looking up street address for selected pin…',
      }));
      setStatusMessage(
        prefixNote ? `${prefixNote} Looking up address…` : 'Looking up street address…'
      );

      try {
        const results = await withTimeout(
          Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }),
          GEOCODE_TIMEOUT_MS,
          'Reverse geocoding'
        );
        if (!isMountedRef.current || !geocodeSeqRef.current.isLatest(seqId)) return;

        const first = Array.isArray(results) && results.length > 0 ? results[0] : null;
        if (!first) {
          setDraft((prev) =>
            applyReverseGeocodeToDraft(prev, parseExpoReverseGeocodeResult(null))
          );
          setStatusMessage(
            'No address details found for this pin. Enter street, city, and PIN manually.'
          );
          return;
        }

        const parsed = parseExpoReverseGeocodeResult(first);
        setDraft((prev) => applyReverseGeocodeToDraft(prev, parsed));
        setStatusMessage(
          parsed.isPartial
            ? `Partial address found (missing ${parsed.missingFields.join(', ')}). Review and fill missing fields.`
            : 'Address preview updated from map location. Verify details and add house/flat number.'
        );
      } catch (err) {
        if (!isMountedRef.current || !geocodeSeqRef.current.isLatest(seqId)) return;
        const classified = classifyGeocodingError(err);
        setDraft((prev) => ({
          ...prev,
          reverseGeocodeStatus: 'ERROR',
          reverseGeocodeMessage: classified.message,
        }));
        setStatusMessage(classified.message);
      }
    },
    []
  );

  const scheduleReverseGeocode = useCallback(
    (lat: number, lng: number, source: BuyerCoordSource, immediate: boolean, note?: string) => {
      cancelPendingGeocoding();
      const seqId = geocodeSeqRef.current.next();
      const cleanLat = roundCoord(lat);
      const cleanLng = roundCoord(lng);

      setDraft((prev) => ({
        ...prev,
        latitude: cleanLat,
        longitude: cleanLng,
        coordSource: source,
        hasSelectedLocation: true,
        reverseGeocodeStatus: 'LOADING',
        reverseGeocodeMessage: note || 'Location updated. Looking up address…',
      }));

      if (immediate) {
        void runReverseGeocode(cleanLat, cleanLng, seqId, note);
      } else {
        setStatusMessage('Pin moved. Looking up address…');
        reverseDebounceRef.current = setTimeout(() => {
          reverseDebounceRef.current = null;
          void runReverseGeocode(cleanLat, cleanLng, seqId);
        }, REVERSE_GEOCODE_DEBOUNCE_MS);
      }
    },
    [cancelPendingGeocoding, runReverseGeocode]
  );

  const startNewAddressDraft = useCallback(
    (keepFormOpen: boolean) => {
      cancelPendingGeocoding();
      setEditing(null);
      setFormError(null);
      setSearchText('');
      setStatusMessage(null);
      setDraft(createInitialAddressDraft(session?.fullName || ''));
      setMapDraftMode(true);
      setFormOpen(keepFormOpen);
    },
    [cancelPendingGeocoding, session?.fullName]
  );

  const openAdd = () => {
    startNewAddressDraft(true);
  };

  const openEdit = (addr: BuyerAddress) => {
    cancelPendingGeocoding();
    setEditing(addr);
    setFormError(null);
    setSearchText('');
    setStatusMessage(null);
    setDraft(createEditAddressDraft(addr));
    setMapDraftMode(true);
    setFormOpen(true);
  };

  const closeForm = () => {
    cancelPendingGeocoding();
    setFormOpen(false);
    setEditing(null);
    setMapDraftMode(false);
    setFormError(null);
    setStatusMessage(null);
    setDraft(createInitialAddressDraft(session?.fullName || ''));
  };

  const handlePinChange = useCallback(
    (coords: { latitude: number; longitude: number }) => {
      // Ensure viewing a saved address does not silently overwrite that address; enter draft mode cleanly
      if (!mapDraftMode) {
        setEditing(null);
        setFormError(null);
        setMapDraftMode(true);
        const fresh = createInitialAddressDraft(session?.fullName || '');
        setDraft({
          ...fresh,
          latitude: roundCoord(coords.latitude),
          longitude: roundCoord(coords.longitude),
          coordSource: 'PIN_ADJUST',
          hasSelectedLocation: true,
        });
      }
      scheduleReverseGeocode(coords.latitude, coords.longitude, 'PIN_ADJUST', false);
    },
    [mapDraftMode, scheduleReverseGeocode, session?.fullName]
  );

  const handleDetectGps = async () => {
    if (isLocatingGps) return;
    cancelPendingGeocoding();
    setIsLocatingGps(true);
    setStatusMessage('Requesting location permission and detecting GPS…');
    try {
      const coords = await locationService.getCurrentLocation(true);
      if (!isMountedRef.current) return;
      if (!coords || !isValidCoordPair(coords.latitude, coords.longitude)) {
        setStatusMessage(
          'Location permission denied or GPS is off. Search your area, tap the map, or enter address manually.'
        );
        return;
      }

      if (!mapDraftMode) {
        setEditing(null);
        setFormError(null);
        setMapDraftMode(true);
        setDraft(createInitialAddressDraft(session?.fullName || ''));
      }

      scheduleReverseGeocode(
        coords.latitude,
        coords.longitude,
        'GPS',
        true,
        'GPS location captured.'
      );
    } catch (err) {
      if (!isMountedRef.current) return;
      setStatusMessage(classifyGeocodingError(err).message);
    } finally {
      if (isMountedRef.current) {
        setIsLocatingGps(false);
      }
    }
  };

  const handleGeocodeSearch = async () => {
    const query = searchText.trim();
    if (!query || isSearching) return;
    cancelPendingGeocoding();
    const searchSeq = geocodeSeqRef.current.next();
    setIsSearching(true);
    setStatusMessage('Searching location…');

    try {
      const res = await withTimeout(
        Location.geocodeAsync(query),
        GEOCODE_TIMEOUT_MS,
        'Address search'
      );
      if (!isMountedRef.current || !geocodeSeqRef.current.isLatest(searchSeq)) return;

      const first = Array.isArray(res) && res.length > 0 ? res[0] : null;
      if (!first || !isValidCoordPair(first.latitude, first.longitude)) {
        setStatusMessage('No location found for that search. Try a nearby landmark or enter manually.');
        return;
      }

      if (!mapDraftMode) {
        setEditing(null);
        setFormError(null);
        setMapDraftMode(true);
        setDraft(createInitialAddressDraft(session?.fullName || ''));
      }

      const lat = roundCoord(first.latitude);
      const lng = roundCoord(first.longitude);
      setDraft((prev) => ({
        ...prev,
        searchText: query,
        latitude: lat,
        longitude: lng,
        coordSource: 'GEOCODE',
        hasSelectedLocation: true,
      }));
      await runReverseGeocode(lat, lng, searchSeq, 'Search location found.');
    } catch (err) {
      if (!isMountedRef.current || !geocodeSeqRef.current.isLatest(searchSeq)) return;
      setStatusMessage(classifyGeocodingError(err).message);
    } finally {
      if (isMountedRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleRetryReverseGeocode = () => {
    if (!draft.hasSelectedLocation || !isValidCoordPair(draft.latitude, draft.longitude)) return;
    cancelPendingGeocoding();
    const seqId = geocodeSeqRef.current.next();
    void runReverseGeocode(draft.latitude as number, draft.longitude as number, seqId);
  };

  const handleClearDraftPin = () => {
    cancelPendingGeocoding();
    setDraft((prev) => ({
      ...prev,
      latitude: null,
      longitude: null,
      coordSource: null,
      hasSelectedLocation: false,
      addressPreview: null,
      reverseGeocodeStatus: 'IDLE',
      reverseGeocodeMessage: null,
    }));
    setStatusMessage('Map pin cleared. Tap the map, search, or use GPS to select a location.');
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const built = buildAddressPayloadFromDraft(draft);
      if (!built.ok) {
        throw new Error(built.error);
      }
      return editing
        ? buyerApi.updateAddress(editing.id, built.payload)
        : buyerApi.createAddress(built.payload);
    },
    onSuccess: (saved) => {
      invalidateAddressAndQuote();
      if (saved?.id) setSelectedAddressId(saved.id);
      closeForm();
    },
    onError: (err: any) => setFormError(err?.message || 'Unable to save address.'),
  });

  const selectMutation = useMutation({
    mutationFn: (id: string) => buyerApi.selectAddress(id),
    onSuccess: () => {
      invalidateAddressAndQuote();
      if (router.canGoBack()) router.back();
      else router.replace('/(buyer)' as any);
    },
    onError: (err: any) => {
      const classified = classifyCheckoutError(err);
      setStatusMessage(classified.message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => buyerApi.deleteAddress(id),
    onSuccess: (_res, deletedId) => {
      invalidateAddressAndQuote();
      if (selectedAddressId === deletedId) {
        setSelectedAddressId(null);
      }
      closeForm();
    },
    onError: (err: any) => {
      setFormError(err?.message || 'Unable to delete address.');
    },
  });

  const confirmDelete = (addr: BuyerAddress) => {
    Alert.alert(
      'Delete Address',
      `Remove "${getAddressShortTag(addr.label, addr.customLabel)}" address?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(addr.id) },
      ]
    );
  };

  const handleUseAddress = () => {
    if (mapDraftMode && draft.hasSelectedLocation) {
      setFormOpen(true);
      return;
    }
    if (selectedAddressId) {
      selectMutation.mutate(selectedAddressId);
    } else {
      openAdd();
    }
  };

  // Determine map viewport & marker honestly:
  // - In draft mode: show marker ONLY when user explicitly selected coordinates (GPS/search/tap/drag).
  //   Default Pune coordinates serve strictly as an unpinned initial camera center, never as a saved location.
  // - In browse mode: show the selected saved address's exact coordinates (or unpinned camera center if none).
  const activeSavedHasCoords =
    selectedSavedAddress !== null &&
    isValidCoordPair(selectedSavedAddress.latitude, selectedSavedAddress.longitude);

  const mapHasMarker = mapDraftMode ? draft.hasSelectedLocation : activeSavedHasCoords;
  const mapLatitude = mapDraftMode
    ? draft.hasSelectedLocation && draft.latitude !== null
      ? draft.latitude
      : DEFAULT_BUYER_MAP_COORDS.latitude
    : activeSavedHasCoords
      ? (selectedSavedAddress!.latitude as number)
      : DEFAULT_BUYER_MAP_COORDS.latitude;
  const mapLongitude = mapDraftMode
    ? draft.hasSelectedLocation && draft.longitude !== null
      ? draft.longitude
      : DEFAULT_BUYER_MAP_COORDS.longitude
    : activeSavedHasCoords
      ? (selectedSavedAddress!.longitude as number)
      : DEFAULT_BUYER_MAP_COORDS.longitude;

  const coordBadgeText = mapDraftMode
    ? formatSelectedCoordBadge(
        draft.latitude,
        draft.longitude,
        draft.coordSource,
        draft.hasSelectedLocation
      )
    : activeSavedHasCoords
      ? formatSelectedCoordBadge(
          selectedSavedAddress!.latitude,
          selectedSavedAddress!.longitude,
          selectedSavedAddress!.coordSource || 'PIN_ADJUST',
          true
        )
      : 'No location pinned for selected address';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <BuyerScreenHeader
        title="Delivery Addresses"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        rightElement={
          <Pressable onPress={openAdd} style={styles.headerAddBtn} accessibilityRole="button">
            <Text style={styles.headerAddText}>+ Add New</Text>
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Search Bar */}
        <View style={styles.searchBar}>
          <BuyerSearchIcon size={17} color={BUYER_COLORS.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search area, street or landmark…"
            placeholderTextColor={BUYER_COLORS.muted}
            value={searchText}
            onChangeText={setSearchText}
            onSubmitEditing={() => void handleGeocodeSearch()}
            returnKeyType="search"
          />
          <Pressable
            disabled={isSearching || !searchText.trim()}
            onPress={() => void handleGeocodeSearch()}
            style={[styles.searchFindBtn, (!searchText.trim() || isSearching) && styles.disabledBtn]}
          >
            <Text style={styles.searchFindText}>{isSearching ? '…' : 'Find'}</Text>
          </Pressable>
        </View>

        {/* Map Area: Google Maps JS (Web) / @expo/dom-webview (Native) when key configured */}
        {mapsApiKey ? (
          <View style={styles.mapFrame}>
            <BuyerAddressMap
              latitude={mapLatitude}
              longitude={mapLongitude}
              showMarker={mapHasMarker}
              googleMapsApiKey={mapsApiKey}
              onPinChange={handlePinChange}
              onMapError={setMapError}
            />
            {!mapError ? (
              <View style={styles.mapTooltipPill} pointerEvents="none">
                <Text style={styles.mapTooltipText}>
                  {mapHasMarker ? 'Tap map or drag pin to update' : 'Tap map to pin delivery location'}
                </Text>
              </View>
            ) : null}
            <Pressable
              disabled={isLocatingGps}
              onPress={() => void handleDetectGps()}
              style={styles.gpsFab}
              accessibilityRole="button"
              accessibilityLabel="Detect GPS location"
            >
              {isLocatingGps ? (
                <ActivityIndicator size="small" color={BUYER_COLORS.forest} />
              ) : (
                <BuyerGpsTargetIcon size={19} color={BUYER_COLORS.forest} />
              )}
            </Pressable>
          </View>
        ) : (
          <View style={styles.mapBlockerCard}>
            <View style={styles.mapBlockerTopRow}>
              <View style={styles.mapBlockerBadge}>
                <Text style={styles.mapBlockerBadgeText}>Map Provider Required</Text>
              </View>
              <Pressable
                disabled={isLocatingGps}
                onPress={() => void handleDetectGps()}
                style={styles.gpsInlineBtn}
              >
                <BuyerGpsTargetIcon size={15} color={BUYER_COLORS.forest} />
                <Text style={styles.gpsInlineText}>{isLocatingGps ? 'Locating…' : 'Detect GPS'}</Text>
              </Pressable>
            </View>

            <View style={styles.mapBlockerCenter}>
              <BuyerLocationPinIcon size={28} color={BUYER_COLORS.forest} focused />
              <Text style={styles.mapBlockerTitle}>Interactive street map unavailable</Text>
              <Text style={styles.mapBlockerDesc}>
                Configure EXPO_PUBLIC_GOOGLE_MAPS_API_KEY in apps/dfarm-customer-app/.env and restart Metro to load street map tiles. You can still use Detect GPS, Search, or Enter Address Manually.
              </Text>
              <Pressable onPress={openAdd} style={styles.manualInlineBtn} accessibilityRole="button">
                <Text style={styles.manualInlineBtnText}>Enter Address Manually</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Selected Pin Preview & Reverse-Geocoding Status Panel */}
        <View style={styles.pinPreviewCard}>
          <View style={styles.pinPreviewTop}>
            <View style={styles.coordChip}>
              <Text style={styles.coordChipText}>{coordBadgeText}</Text>
            </View>
            {mapDraftMode && draft.hasSelectedLocation ? (
              <Pressable onPress={handleClearDraftPin} hitSlop={8}>
                <Text style={styles.clearLink}>Clear Pin</Text>
              </Pressable>
            ) : null}
          </View>

          {mapDraftMode ? (
            <>
              {draft.reverseGeocodeStatus === 'LOADING' ? (
                <View style={styles.geoLoadingRow}>
                  <ActivityIndicator size="small" color={BUYER_COLORS.forest} />
                  <Text style={styles.gpsStatusText}>
                    {draft.reverseGeocodeMessage || 'Looking up address for selected pin…'}
                  </Text>
                </View>
              ) : draft.addressPreview ? (
                <Text style={styles.previewAddressText}>{draft.addressPreview}</Text>
              ) : null}

              {draft.reverseGeocodeStatus !== 'LOADING' && draft.reverseGeocodeMessage ? (
                <Text
                  style={
                    draft.reverseGeocodeStatus === 'ERROR' ||
                    draft.reverseGeocodeStatus === 'PARTIAL' ||
                    draft.reverseGeocodeStatus === 'EMPTY'
                      ? styles.warnStatusText
                      : styles.gpsStatusText
                  }
                >
                  {draft.reverseGeocodeMessage}
                </Text>
              ) : null}

              <View style={styles.pinActionsRow}>
                <Pressable
                  onPress={() => setFormOpen(true)}
                  style={styles.usePinBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.usePinBtnText}>
                    {editing ? 'Continue Editing Details' : 'Use This Location'}
                  </Text>
                </Pressable>
                {draft.hasSelectedLocation &&
                (draft.reverseGeocodeStatus === 'ERROR' || draft.reverseGeocodeStatus === 'EMPTY') ? (
                  <Pressable onPress={handleRetryReverseGeocode} style={styles.outlineSmallBtn}>
                    <Text style={styles.outlineSmallBtnText}>Retry Lookup</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={closeForm} style={styles.outlineSmallBtn}>
                  <Text style={styles.outlineSmallBtnText}>Cancel</Text>
                </Pressable>
              </View>
            </>
          ) : statusMessage ? (
            <Text style={styles.gpsStatusText}>{statusMessage}</Text>
          ) : null}
        </View>

        {/* Saved Addresses List */}
        <View style={styles.listSection}>
          {addressesQuery.isLoading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
            </View>
          ) : addressesQuery.isError && addressesError ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>
                {addressesError.requiresReauth
                  ? addressesError.title
                  : addressesError.code === 'FORBIDDEN' ||
                      addressesError.code === 'CROSS_DAIRY_FORBIDDEN' ||
                      addressesError.code === 'BUYER_INACTIVE' ||
                      addressesError.code === 'BUYER_CONTEXT_REQUIRED'
                    ? 'Access Denied'
                    : 'Unable to load saved addresses'}
              </Text>
              <Text style={styles.errorDesc}>{addressesError.message}</Text>
              {addressesError.requiresReauth ? (
                <Pressable
                  onPress={() => router.replace('/(auth)/unified-login' as any)}
                  style={styles.retryBtn}
                >
                  <Text style={styles.retryBtnText}>Sign In Again</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => addressesQuery.refetch()} style={styles.retryBtn}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </Pressable>
              )}
            </View>
          ) : addresses.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No saved addresses yet</Text>
              <Text style={styles.emptyDesc}>
                Pin a location on the map, search an area, detect GPS, or enter your delivery address manually.
              </Text>
              <Pressable onPress={openAdd} style={styles.emptyAddBtn}>
                <Text style={styles.emptyAddText}>+ Add New Address</Text>
              </Pressable>
            </View>
          ) : (
            addresses.map((addr) => {
              const selected = !mapDraftMode && selectedAddressId === addr.id;
              const hasSavedCoords = isValidCoordPair(addr.latitude, addr.longitude);
              return (
                <Pressable
                  key={addr.id}
                  onPress={() => {
                    cancelPendingGeocoding();
                    setMapDraftMode(false);
                    setEditing(null);
                    setStatusMessage(null);
                    setSelectedAddressId(addr.id);
                  }}
                  style={[styles.addrCard, selected && styles.addrCardSelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                >
                  <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                    {selected ? <View style={styles.radioInner} /> : null}
                  </View>

                  <View style={styles.addrBody}>
                    <View style={styles.addrTitleRow}>
                      <Text style={styles.addrTitle} numberOfLines={1}>
                        {getAddressDisplayTitle(addr.label, addr.customLabel, addr.isDefault)}
                      </Text>
                      <View style={styles.addrRightControls}>
                        <View style={styles.tagPill}>
                          <Text style={styles.tagPillText}>
                            {getAddressShortTag(addr.label, addr.customLabel)}
                          </Text>
                        </View>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            openEdit(addr);
                          }}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${addr.label} address`}
                        >
                          <BuyerEditIcon size={17} color={BUYER_COLORS.ink} />
                        </Pressable>
                      </View>
                    </View>
                    <Text style={styles.addrLine} numberOfLines={2}>
                      {addr.formattedAddress}
                    </Text>
                    <View style={styles.addrMetaRow}>
                      {addr.landmark ? (
                        <Text style={styles.addrSub}>Landmark: {addr.landmark}</Text>
                      ) : null}
                      <Text style={styles.addrPinMeta}>
                        {hasSavedCoords
                          ? `Pin saved (${addr.coordSource || 'PIN'})`
                          : 'No map pin saved'}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })
          )}
        </View>

        <Text style={styles.neutralFoot}>
          Delivery availability and COD eligibility are confirmed at checkout based on your saved PIN code.
        </Text>
      </ScrollView>

      {/* Bottom Primary Action */}
      <View style={styles.bottomBar}>
        <Pressable
          disabled={selectMutation.isPending || addressesQuery.isError}
          onPress={handleUseAddress}
          style={[
            styles.primaryBtn,
            (selectMutation.isPending || addressesQuery.isError) && styles.disabledBtn,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            mapDraftMode && draft.hasSelectedLocation
              ? 'Save Location Details'
              : addresses.length > 0
                ? 'Use This Address'
                : 'Add Delivery Address'
          }
        >
          <Text style={styles.primaryBtnText}>
            {selectMutation.isPending
              ? 'Selecting…'
              : mapDraftMode && draft.hasSelectedLocation
                ? editing
                  ? 'Continue Editing Address'
                  : 'Use This Location'
                : addresses.length > 0
                  ? 'Use This Address'
                  : 'Add Delivery Address'}
          </Text>
        </Pressable>
      </View>

      {/* Add / Edit Address Modal */}
      <Modal
        visible={formOpen}
        animationType="slide"
        transparent
        onRequestClose={closeForm}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editing ? 'Edit Delivery Address' : 'Add Delivery Address'}
              </Text>
              {editing ? (
                <Pressable onPress={() => confirmDelete(editing)} hitSlop={8}>
                  <Text style={styles.deleteLink}>Delete</Text>
                </Pressable>
              ) : null}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.formBody}>
              {formError ? <Text style={styles.errText}>{formError}</Text> : null}

              {/* Pinned Map Location Summary & Controls */}
              <View style={styles.modalLocationBox}>
                <View style={styles.modalLocationTop}>
                  <Text style={styles.modalLocationTitle}>Map Location</Text>
                  <Text style={styles.modalLocationBadge}>
                    {formatSelectedCoordBadge(
                      draft.latitude,
                      draft.longitude,
                      draft.coordSource,
                      draft.hasSelectedLocation
                    )}
                  </Text>
                </View>

                {draft.addressPreview ? (
                  <Text style={styles.modalLocationPreview}>{draft.addressPreview}</Text>
                ) : null}

                {draft.reverseGeocodeMessage ? (
                  <Text
                    style={
                      draft.reverseGeocodeStatus === 'ERROR' ||
                      draft.reverseGeocodeStatus === 'PARTIAL' ||
                      draft.reverseGeocodeStatus === 'EMPTY'
                        ? styles.warnStatusText
                        : styles.gpsStatusText
                    }
                  >
                    {draft.reverseGeocodeMessage}
                  </Text>
                ) : null}

                <View style={styles.modalLocationBtns}>
                  <Pressable
                    disabled={isLocatingGps}
                    onPress={() => void handleDetectGps()}
                    style={styles.outlineSmallBtn}
                  >
                    <Text style={styles.outlineSmallBtnText}>
                      {isLocatingGps ? 'Locating…' : 'Use GPS'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setFormOpen(false);
                      setMapDraftMode(true);
                    }}
                    style={styles.outlineSmallBtn}
                  >
                    <Text style={styles.outlineSmallBtnText}>Pick on Map</Text>
                  </Pressable>
                  {draft.hasSelectedLocation ? (
                    <Pressable onPress={handleClearDraftPin} style={styles.outlineSmallBtn}>
                      <Text style={styles.clearLink}>Clear Pin</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Text style={styles.fieldLabel}>Address Label</Text>
              <View style={styles.labelChips}>
                {LABELS.map((l) => (
                  <Pressable
                    key={l}
                    onPress={() => setDraft((prev) => ({ ...prev, label: l }))}
                    style={[styles.labelChip, draft.label === l && styles.labelChipActive]}
                  >
                    <Text
                      style={[
                        styles.labelChipText,
                        draft.label === l && styles.labelChipTextActive,
                      ]}
                    >
                      {l === 'HOME' ? 'Home' : l === 'WORK' ? 'Work' : 'Other'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {draft.label === 'OTHER' ? (
                <>
                  <Text style={styles.fieldLabel}>Custom Label</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g., Shop, Hostel"
                    placeholderTextColor={BUYER_COLORS.muted}
                    value={draft.customLabel}
                    onChangeText={(v) => setDraft((prev) => ({ ...prev, customLabel: v }))}
                  />
                </>
              ) : null}

              <Text style={styles.fieldLabel}>Recipient Name (Optional)</Text>
              <TextInput
                style={styles.input}
                value={draft.recipientName}
                onChangeText={(v) => setDraft((prev) => ({ ...prev, recipientName: v }))}
                placeholder="Recipient full name"
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <Text style={styles.fieldLabel}>House / Flat / Building *</Text>
              <TextInput
                style={styles.input}
                value={draft.houseBuilding}
                onChangeText={(v) => setDraft((prev) => ({ ...prev, houseBuilding: v }))}
                placeholder="e.g., 123, Shahu Apartments"
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <Text style={styles.fieldLabel}>Street / Area *</Text>
              <TextInput
                style={styles.input}
                value={draft.streetArea}
                onChangeText={(v) =>
                  setDraft((prev) => ({
                    ...prev,
                    streetArea: v,
                    autoFilledFields: { ...prev.autoFilledFields, streetArea: false },
                  }))
                }
                placeholder="e.g., Shahu Nagar"
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <Text style={styles.fieldLabel}>Landmark (Optional)</Text>
              <TextInput
                style={styles.input}
                value={draft.landmark}
                onChangeText={(v) => setDraft((prev) => ({ ...prev, landmark: v }))}
                placeholder="Near temple, school, etc."
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.fieldLabel}>City / Town *</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.city}
                    onChangeText={(v) =>
                      setDraft((prev) => ({
                        ...prev,
                        city: v,
                        autoFilledFields: { ...prev.autoFilledFields, city: false },
                      }))
                    }
                    placeholder="Kolhapur"
                    placeholderTextColor={BUYER_COLORS.muted}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.fieldLabel}>PIN Code *</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.pinCode}
                    onChangeText={(v) =>
                      setDraft((prev) => ({
                        ...prev,
                        pinCode: v,
                        autoFilledFields: { ...prev.autoFilledFields, pinCode: false },
                      }))
                    }
                    placeholder="416001"
                    placeholderTextColor={BUYER_COLORS.muted}
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>State (Optional)</Text>
              <TextInput
                style={styles.input}
                value={draft.stateName}
                onChangeText={(v) =>
                  setDraft((prev) => ({
                    ...prev,
                    stateName: v,
                    autoFilledFields: { ...prev.autoFilledFields, stateName: false },
                  }))
                }
                placeholder="Maharashtra"
                placeholderTextColor={BUYER_COLORS.muted}
              />
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable onPress={closeForm} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={saveMutation.isPending}
                onPress={() => {
                  setFormError(null);
                  saveMutation.mutate();
                }}
                style={[styles.saveBtn, saveMutation.isPending && styles.disabledBtn]}
              >
                <Text style={styles.saveBtnText}>
                  {saveMutation.isPending ? 'Saving…' : 'Save Address'}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BUYER_COLORS.ivory,
  },
  headerAddBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.forest,
    backgroundColor: BUYER_COLORS.paper,
  },
  headerAddText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  scrollContent: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingBottom: 20,
    gap: 12,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
    ...BUYER_SHADOWS.card,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: BUYER_COLORS.ink,
    paddingVertical: 0,
  },
  searchFindBtn: {
    backgroundColor: BUYER_COLORS.sageSoftBg,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.pill,
  },
  searchFindText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  mapFrame: {
    height: 240,
    borderRadius: BUYER_RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivorySoft,
    position: 'relative',
    ...BUYER_SHADOWS.card,
  },
  mapTooltipPill: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    backgroundColor: 'rgba(255, 255, 250, 0.96)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    ...BUYER_SHADOWS.card,
  },
  mapTooltipText: {
    fontSize: 12,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  gpsFab: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...BUYER_SHADOWS.floatingBtn,
  },
  mapBlockerCard: {
    minHeight: 192,
    borderRadius: BUYER_RADIUS.lg,
    backgroundColor: '#EFF2EB',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#C4CEC0',
    padding: 14,
    gap: 10,
  },
  mapBlockerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mapBlockerBadge: {
    backgroundColor: BUYER_COLORS.amberBg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.amberBorder,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: BUYER_RADIUS.pill,
  },
  mapBlockerBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: BUYER_COLORS.amberText,
  },
  gpsInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.pill,
    ...BUYER_SHADOWS.card,
  },
  gpsInlineText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  mapBlockerCenter: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  mapBlockerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    textAlign: 'center',
  },
  mapBlockerDesc: {
    fontSize: 11.5,
    color: BUYER_COLORS.inkMuted,
    textAlign: 'center',
    lineHeight: 16,
  },
  manualInlineBtn: {
    marginTop: 4,
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
  },
  manualInlineBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  pinPreviewCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 12,
    gap: 7,
  },
  pinPreviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  coordChip: {
    backgroundColor: BUYER_COLORS.ivorySoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
  },
  coordChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
  },
  clearLink: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
  },
  geoLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewAddressText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
    lineHeight: 17,
  },
  gpsStatusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
    flexShrink: 1,
  },
  warnStatusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.amberText,
    flexShrink: 1,
  },
  pinActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  usePinBtn: {
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
  },
  usePinBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  outlineSmallBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BUYER_RADIUS.pill,
  },
  outlineSmallBtnText: {
    color: BUYER_COLORS.forest,
    fontSize: 11.5,
    fontWeight: '700',
  },
  listSection: {
    gap: 10,
  },
  center: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  errorCard: {
    backgroundColor: BUYER_COLORS.errorBg,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.errorBorder,
    padding: 16,
    gap: 6,
  },
  errorTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
  },
  errorDesc: {
    fontSize: 12,
    color: BUYER_COLORS.errorText,
    lineHeight: 17,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: BUYER_COLORS.forest,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  emptyDesc: {
    fontSize: 12.5,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
  },
  emptyAddBtn: {
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: BUYER_RADIUS.pill,
    backgroundColor: BUYER_COLORS.sageSoftBg,
  },
  emptyAddText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  addrCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: BUYER_COLORS.paper,
    borderRadius: BUYER_RADIUS.lg,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 14,
    gap: 12,
    ...BUYER_SHADOWS.card,
  },
  addrCardSelected: {
    borderColor: BUYER_COLORS.forest,
    borderWidth: 1.5,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#AEB6B0',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioOuterSelected: {
    borderColor: BUYER_COLORS.forest,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: BUYER_COLORS.forest,
  },
  addrBody: {
    flex: 1,
    gap: 3,
  },
  addrTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  addrTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
    flexShrink: 1,
  },
  addrRightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tagPill: {
    backgroundColor: BUYER_COLORS.sagePillBg,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: BUYER_RADIUS.pill,
  },
  tagPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: BUYER_COLORS.sagePillText,
  },
  addrLine: {
    fontSize: 12.5,
    color: BUYER_COLORS.inkMuted,
    lineHeight: 17,
  },
  addrMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  addrSub: {
    fontSize: 11,
    color: BUYER_COLORS.muted,
  },
  addrPinMeta: {
    fontSize: 11,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
  },
  neutralFoot: {
    fontSize: 11,
    color: BUYER_COLORS.muted,
    textAlign: 'center',
  },
  bottomBar: {
    paddingHorizontal: BUYER_SPACING.screenX,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: BUYER_COLORS.ivory,
    borderTopWidth: 1,
    borderTopColor: BUYER_COLORS.lineSoft,
  },
  primaryBtn: {
    backgroundColor: BUYER_COLORS.forest,
    height: 50,
    borderRadius: BUYER_RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    ...BUYER_SHADOWS.cardRaised,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.55,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 29, 0.48)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '90%',
    backgroundColor: BUYER_COLORS.paper,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  deleteLink: {
    fontSize: 12.5,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
  },
  formBody: {
    gap: 8,
    paddingBottom: 10,
  },
  modalLocationBox: {
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    padding: 10,
    gap: 6,
  },
  modalLocationTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  modalLocationTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
  },
  modalLocationBadge: {
    fontSize: 10.5,
    fontWeight: '600',
    color: BUYER_COLORS.inkMuted,
  },
  modalLocationPreview: {
    fontSize: 12,
    color: BUYER_COLORS.ink,
    lineHeight: 16,
  },
  modalLocationBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  errText: {
    fontSize: 12,
    fontWeight: '700',
    color: BUYER_COLORS.errorText,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: BUYER_COLORS.forest,
    marginTop: 2,
  },
  labelChips: {
    flexDirection: 'row',
    gap: 8,
  },
  labelChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    backgroundColor: BUYER_COLORS.ivory,
  },
  labelChipActive: {
    backgroundColor: BUYER_COLORS.forest,
    borderColor: BUYER_COLORS.forest,
  },
  labelChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: BUYER_COLORS.ink,
  },
  labelChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  input: {
    backgroundColor: BUYER_COLORS.ivorySoft,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: BUYER_COLORS.ink,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: BUYER_RADIUS.md,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BUYER_COLORS.ivory,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: BUYER_COLORS.ink,
  },
  saveBtn: {
    flex: 2,
    height: 46,
    borderRadius: BUYER_RADIUS.md,
    backgroundColor: BUYER_COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
