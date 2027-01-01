import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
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
  DEFAULT_BUYER_MAP_COORDS,
  getBuyerGoogleMapsApiKey,
} from '../../features/buyer/mapConfig';

const LABELS = ['HOME', 'WORK', 'OTHER'] as const;

export default function BuyerAddressesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const mapsApiKey = getBuyerGoogleMapsApiKey();

  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BuyerAddress | null>(null);
  const [label, setLabel] = useState<'HOME' | 'WORK' | 'OTHER'>('HOME');
  const [customLabel, setCustomLabel] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [houseBuilding, setHouseBuilding] = useState('');
  const [streetArea, setStreetArea] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [searchText, setSearchText] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [coordSource, setCoordSource] = useState<'GPS' | 'PIN_ADJUST' | 'GEOCODE' | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token),
  });

  const addresses = addressesQuery.data || [];

  useEffect(() => {
    if (addresses.length === 0) return;
    if (!selectedAddressId || !addresses.some((a) => a.id === selectedAddressId)) {
      const def = addresses.find((a) => a.isDefault) || addresses[0]!;
      setSelectedAddressId(def.id);
      if (def.latitude !== null && def.longitude !== null && latitude === null) {
        setLatitude(def.latitude);
        setLongitude(def.longitude);
        setCoordSource(def.coordSource);
      }
    }
  }, [addresses, selectedAddressId, latitude]);

  const pinBaseRef = useRef<{ lat: number; lng: number }>({
    lat: DEFAULT_BUYER_MAP_COORDS.latitude,
    lng: DEFAULT_BUYER_MAP_COORDS.longitude,
  });
  const pinPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        pinBaseRef.current = {
          lat: latitude ?? DEFAULT_BUYER_MAP_COORDS.latitude,
          lng: longitude ?? DEFAULT_BUYER_MAP_COORDS.longitude,
        };
      },
      onPanResponderMove: (_evt, gesture) => {
        const nextLat = Number((pinBaseRef.current.lat - gesture.dy * 0.0001).toFixed(7));
        const nextLng = Number((pinBaseRef.current.lng + gesture.dx * 0.0001).toFixed(7));
        setLatitude(Math.max(-90, Math.min(90, nextLat)));
        setLongitude(Math.max(-180, Math.min(180, nextLng)));
        setCoordSource('PIN_ADJUST');
      },
    })
  ).current;

  const invalidate = () => qc.invalidateQueries({ queryKey: ['buyerAddresses'] });

  const handlePinChange = useCallback(
    (coords: { latitude: number; longitude: number }) => {
      setLatitude(coords.latitude);
      setLongitude(coords.longitude);
      setCoordSource('PIN_ADJUST');
    },
    []
  );

  const openAdd = () => {
    setEditing(null);
    setLabel('HOME');
    setCustomLabel('');
    setRecipientName(session?.fullName || '');
    setHouseBuilding('');
    setStreetArea('');
    setLandmark('');
    setCity('');
    setStateName('');
    setPinCode('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (addr: BuyerAddress) => {
    setEditing(addr);
    setLabel(addr.label);
    setCustomLabel(addr.customLabel || '');
    setRecipientName(addr.recipientName || '');
    setHouseBuilding(addr.houseBuilding);
    setStreetArea(addr.streetArea);
    setLandmark(addr.landmark || '');
    setCity(addr.city);
    setStateName(addr.state || '');
    setPinCode(addr.pinCode);
    setLatitude(addr.latitude);
    setLongitude(addr.longitude);
    setCoordSource(addr.coordSource);
    setFormError(null);
    setFormOpen(true);
  };

  const handleDetectGps = async () => {
    setGpsStatus('Detecting GPS location…');
    const coords = await locationService.getCurrentLocation(true);
    if (!coords) {
      setGpsStatus(
        'Location permission denied or GPS unavailable. You can enter your address manually.'
      );
      return;
    }
    const lat = Number(coords.latitude.toFixed(7));
    const lng = Number(coords.longitude.toFixed(7));
    setLatitude(lat);
    setLongitude(lng);
    setCoordSource('GPS');
    try {
      const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
      if (geo?.[0]) {
        const g = geo[0];
        if (!streetArea && (g.street || g.district || g.subregion)) {
          setStreetArea([g.street, g.district].filter(Boolean).join(', '));
        }
        if (!city && g.city) setCity(g.city);
        if (!stateName && g.region) setStateName(g.region);
        if (!pinCode && g.postalCode && /^[1-9]\d{5}$/.test(g.postalCode)) {
          setPinCode(g.postalCode);
        }
      }
      setGpsStatus('GPS location captured. Tap + Add or edit to save details.');
    } catch {
      setGpsStatus('GPS coordinates captured. Complete house, street, and PIN manually.');
    }
  };

  const handleGeocodeSearch = async () => {
    if (!searchText.trim()) return;
    setGpsStatus('Searching address via device geocoder…');
    try {
      const res = await Location.geocodeAsync(searchText.trim());
      if (res?.[0]) {
        setLatitude(Number(res[0].latitude.toFixed(7)));
        setLongitude(Number(res[0].longitude.toFixed(7)));
        setCoordSource('GEOCODE');
        setGpsStatus('Pin updated from search. Verify full address and PIN before saving.');
      } else {
        setGpsStatus('No coordinates found for that search. Enter your address manually.');
      }
    } catch {
      setGpsStatus('Device geocoder unavailable. Enter your address manually.');
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanPin = pinCode.replace(/\s+/g, '');
      if (houseBuilding.trim().length < 2) throw new Error('House / building details are required.');
      if (streetArea.trim().length < 2) throw new Error('Street / area is required.');
      if (city.trim().length < 2) throw new Error('City / town is required.');
      if (!/^[1-9]\d{5}$/.test(cleanPin)) throw new Error('Enter a valid 6-digit Indian PIN code.');

      const payload = {
        label,
        customLabel: label === 'OTHER' ? customLabel.trim() || null : null,
        recipientName: recipientName.trim() || null,
        houseBuilding: houseBuilding.trim(),
        streetArea: streetArea.trim(),
        landmark: landmark.trim() || null,
        city: city.trim(),
        state: stateName.trim() || null,
        pinCode: cleanPin,
        latitude,
        longitude,
        coordSource,
      };
      return editing
        ? buyerApi.updateAddress(editing.id, payload)
        : buyerApi.createAddress(payload);
    },
    onSuccess: (saved) => {
      invalidate();
      if (saved?.id) setSelectedAddressId(saved.id);
      setFormOpen(false);
    },
    onError: (err: any) => setFormError(err?.message || 'Unable to save address.'),
  });

  const selectMutation = useMutation({
    mutationFn: (id: string) => buyerApi.selectAddress(id),
    onSuccess: () => {
      invalidate();
      if (router.canGoBack()) router.back();
      else router.replace('/(buyer)' as any);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => buyerApi.deleteAddress(id),
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
    },
  });

  const confirmDelete = (addr: BuyerAddress) => {
    Alert.alert('Delete Address', `Remove "${getAddressShortTag(addr.label, addr.customLabel)}" address?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(addr.id) },
    ]);
  };

  const handleUseAddress = () => {
    if (selectedAddressId) {
      selectMutation.mutate(selectedAddressId);
    } else {
      openAdd();
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <BuyerScreenHeader
        title="+ Add Address"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(buyer)' as any))}
        rightElement={
          <Pressable onPress={openAdd} style={styles.headerAddBtn} accessibilityRole="button">
            <Text style={styles.headerAddText}>Manual Entry</Text>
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
            onSubmitEditing={handleGeocodeSearch}
            returnKeyType="search"
          />
          <Pressable onPress={handleGeocodeSearch} style={styles.searchFindBtn}>
            <Text style={styles.searchFindText}>Find</Text>
          </Pressable>
        </View>

        {/* Map Area: Real Google Maps JS when key configured; honest blocker state otherwise */}
        {mapsApiKey ? (
          <View style={styles.mapFrame}>
            <BuyerAddressMap
              latitude={latitude ?? DEFAULT_BUYER_MAP_COORDS.latitude}
              longitude={longitude ?? DEFAULT_BUYER_MAP_COORDS.longitude}
              googleMapsApiKey={mapsApiKey}
              onPinChange={handlePinChange}
            />
            <View style={styles.mapTooltipPill} pointerEvents="none">
              <Text style={styles.mapTooltipText}>Drag to update location</Text>
            </View>
            <Pressable
              onPress={handleDetectGps}
              style={styles.gpsFab}
              accessibilityRole="button"
              accessibilityLabel="Detect GPS location"
            >
              <BuyerGpsTargetIcon size={19} color={BUYER_COLORS.forest} />
            </Pressable>
          </View>
        ) : (
          <View style={styles.mapBlockerCard} {...pinPanResponder.panHandlers}>
            <View style={styles.mapBlockerTopRow}>
              <View style={styles.mapBlockerBadge}>
                <Text style={styles.mapBlockerBadgeText}>Map Provider Required</Text>
              </View>
              <Pressable onPress={handleDetectGps} style={styles.gpsInlineBtn}>
                <BuyerGpsTargetIcon size={15} color={BUYER_COLORS.forest} />
                <Text style={styles.gpsInlineText}>Detect GPS</Text>
              </Pressable>
            </View>

            <View style={styles.mapBlockerCenter}>
              <BuyerLocationPinIcon size={28} color={BUYER_COLORS.forest} focused />
              <Text style={styles.mapBlockerTitle}>Interactive street map unavailable</Text>
              <Text style={styles.mapBlockerDesc}>
                Configure EXPO_PUBLIC_GOOGLE_MAPS_API_KEY in apps/dfarm-customer-app/.env to load Google Maps street tiles. Drag here to adjust coordinates or use Detect GPS & manual entry.
              </Text>
              <View style={styles.coordChip}>
                <Text style={styles.coordChipText}>
                  {latitude !== null && longitude !== null
                    ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)} (${coordSource || 'PIN'})`
                    : 'No GPS coordinates pinned yet'}
                </Text>
              </View>
            </View>
          </View>
        )}

        {gpsStatus ? <Text style={styles.gpsStatusText}>{gpsStatus}</Text> : null}

        {/* Saved Addresses List */}
        <View style={styles.listSection}>
          {addressesQuery.isLoading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={BUYER_COLORS.forest} />
            </View>
          ) : addresses.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No saved addresses yet</Text>
              <Text style={styles.emptyDesc}>
                Add Home, Office, or another delivery address to check seller delivery coverage.
              </Text>
              <Pressable onPress={openAdd} style={styles.emptyAddBtn}>
                <Text style={styles.emptyAddText}>+ Add New Address</Text>
              </Pressable>
            </View>
          ) : (
            addresses.map((addr) => {
              const selected = selectedAddressId === addr.id;
              return (
                <Pressable
                  key={addr.id}
                  onPress={() => {
                    setSelectedAddressId(addr.id);
                    if (addr.latitude !== null && addr.longitude !== null) {
                      setLatitude(addr.latitude);
                      setLongitude(addr.longitude);
                      setCoordSource(addr.coordSource);
                    }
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
                        {selected || addr.label === 'HOME' ? (
                          <View style={styles.tagPill}>
                            <Text style={styles.tagPillText}>
                              {getAddressShortTag(addr.label, addr.customLabel)}
                            </Text>
                          </View>
                        ) : null}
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
                    {addr.landmark ? (
                      <Text style={styles.addrSub}>Landmark: {addr.landmark}</Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })
          )}
        </View>

        <Text style={styles.neutralFoot}>
          Delivery availability will be confirmed at checkout based on your PIN code.
        </Text>
      </ScrollView>

      {/* Bottom Primary Action */}
      <View style={styles.bottomBar}>
        <Pressable
          disabled={selectMutation.isPending}
          onPress={handleUseAddress}
          style={[styles.primaryBtn, selectMutation.isPending && styles.disabledBtn]}
          accessibilityRole="button"
          accessibilityLabel={addresses.length > 0 ? 'Use This Address' : 'Add Delivery Address'}
        >
          <Text style={styles.primaryBtnText}>
            {selectMutation.isPending
              ? 'Selecting…'
              : addresses.length > 0
                ? 'Use This Address'
                : 'Add Delivery Address'}
          </Text>
        </Pressable>
      </View>

      {/* Manual Add / Edit Address Modal */}
      <Modal
        visible={formOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setFormOpen(false)}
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

              <Text style={styles.fieldLabel}>Address Label</Text>
              <View style={styles.labelChips}>
                {LABELS.map((l) => (
                  <Pressable
                    key={l}
                    onPress={() => setLabel(l)}
                    style={[styles.labelChip, label === l && styles.labelChipActive]}
                  >
                    <Text style={[styles.labelChipText, label === l && styles.labelChipTextActive]}>
                      {l === 'HOME' ? 'Home' : l === 'WORK' ? 'Work' : 'Other'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {label === 'OTHER' ? (
                <>
                  <Text style={styles.fieldLabel}>Custom Label</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g., Shop, Hostel"
                    placeholderTextColor={BUYER_COLORS.muted}
                    value={customLabel}
                    onChangeText={setCustomLabel}
                  />
                </>
              ) : null}

              <Text style={styles.fieldLabel}>Recipient Name (Optional)</Text>
              <TextInput
                style={styles.input}
                value={recipientName}
                onChangeText={setRecipientName}
                placeholder="Recipient full name"
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <Text style={styles.fieldLabel}>House / Flat / Building *</Text>
              <TextInput
                style={styles.input}
                value={houseBuilding}
                onChangeText={setHouseBuilding}
                placeholder="e.g., 123, Shahu Apartments"
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <Text style={styles.fieldLabel}>Street / Area *</Text>
              <TextInput
                style={styles.input}
                value={streetArea}
                onChangeText={setStreetArea}
                placeholder="e.g., Shahu Nagar"
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <Text style={styles.fieldLabel}>Landmark (Optional)</Text>
              <TextInput
                style={styles.input}
                value={landmark}
                onChangeText={setLandmark}
                placeholder="Near temple, school, etc."
                placeholderTextColor={BUYER_COLORS.muted}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.fieldLabel}>City / Town *</Text>
                  <TextInput
                    style={styles.input}
                    value={city}
                    onChangeText={setCity}
                    placeholder="Kolhapur"
                    placeholderTextColor={BUYER_COLORS.muted}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.fieldLabel}>PIN Code *</Text>
                  <TextInput
                    style={styles.input}
                    value={pinCode}
                    onChangeText={setPinCode}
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
                value={stateName}
                onChangeText={setStateName}
                placeholder="Maharashtra"
                placeholderTextColor={BUYER_COLORS.muted}
              />
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable onPress={() => setFormOpen(false)} style={styles.cancelBtn}>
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
    height: 232,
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
    gap: 5,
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
  coordChip: {
    marginTop: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: BUYER_RADIUS.pill,
    borderWidth: 1,
    borderColor: BUYER_COLORS.line,
  },
  coordChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
  },
  gpsStatusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: BUYER_COLORS.forest,
    paddingHorizontal: 2,
  },
  listSection: {
    gap: 10,
  },
  center: {
    paddingVertical: 28,
    alignItems: 'center',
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
  addrSub: {
    fontSize: 11,
    color: BUYER_COLORS.muted,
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
    maxHeight: '88%',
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
