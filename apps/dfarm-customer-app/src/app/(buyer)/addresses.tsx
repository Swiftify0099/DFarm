import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  PanResponder,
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
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { useAuth } from '../../features/auth/useAuth';
import { locationService } from '../../services/location-service';
import { buyerApi, type BuyerAddress } from '../../features/buyer/buyerApi';
import BuyerAddressMap from '../../components/buyer/BuyerAddressMap.dom';
import {
  DEFAULT_BUYER_MAP_COORDS,
  getBuyerGoogleMapsApiKey,
} from '../../features/buyer/mapConfig';

const LABELS = ['HOME', 'WORK', 'OTHER'] as const;

export default function BuyerAddressesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();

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

  const pinBaseRef = useRef<{ lat: number; lng: number }>({ lat: 18.5204, lng: 73.8567 });
  const pinPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        pinBaseRef.current = {
          lat: latitude ?? 18.5204,
          lng: longitude ?? 73.8567,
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

  const addressesQuery = useQuery({
    queryKey: ['buyerAddresses', session?.dairyId, session?.customerId],
    queryFn: () => buyerApi.listAddresses(),
    enabled: Boolean(session?.token),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['buyerAddresses'] });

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
    setSearchText('');
    setLatitude(null);
    setLongitude(null);
    setCoordSource(null);
    setGpsStatus(null);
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
    setGpsStatus(null);
    setFormError(null);
    setFormOpen(true);
  };

  const handleDetectGps = async () => {
    setGpsStatus('Detecting GPS location...');
    const coords = await locationService.getCurrentLocation(true);
    if (!coords) {
      setGpsStatus('Location permission denied or GPS unavailable. You can enter your address manually.');
      return;
    }
    setLatitude(Number(coords.latitude.toFixed(7)));
    setLongitude(Number(coords.longitude.toFixed(7)));
    setCoordSource('GPS');
    try {
      const geo = await Location.reverseGeocodeAsync({
        latitude: coords.latitude,
        longitude: coords.longitude,
      });
      if (geo?.[0]) {
        const g = geo[0];
        if (!streetArea && (g.street || g.district || g.subregion)) {
          setStreetArea([g.street, g.district].filter(Boolean).join(', '));
        }
        if (!city && g.city) setCity(g.city);
        if (!stateName && g.region) setStateName(g.region);
        if (!pinCode && g.postalCode && /^[1-9]\d{5}$/.test(g.postalCode)) setPinCode(g.postalCode);
      }
      setGpsStatus('GPS location captured. You can fine-tune coordinates below.');
    } catch {
      setGpsStatus('GPS coordinates captured (address lookup unavailable; complete fields manually).');
    }
  };

  const handleGeocodeSearch = async () => {
    if (!searchText.trim()) return;
    setGpsStatus('Searching address via device geocoder...');
    try {
      const res = await Location.geocodeAsync(searchText.trim());
      if (res?.[0]) {
        setLatitude(Number(res[0].latitude.toFixed(7)));
        setLongitude(Number(res[0].longitude.toFixed(7)));
        setCoordSource('GEOCODE');
        setGpsStatus('Approximate pin updated from search. Verify house/street/PIN manually.');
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
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
    },
    onError: (err: any) => setFormError(err?.message || 'Unable to save address.'),
  });

  const selectMutation = useMutation({
    mutationFn: (id: string) => buyerApi.selectAddress(id),
    onSuccess: () => invalidate(),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => buyerApi.deleteAddress(id),
    onSuccess: () => invalidate(),
  });

  const confirmDelete = (addr: BuyerAddress) => {
    Alert.alert('Delete Address', `Remove "${addr.label}" address?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(addr.id) },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <Text style={styles.title}>Saved Addresses</Text>
        <ClayButton title="+ Add" variant="primary" size="sm" onPress={openAdd} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.neutralNotice}>
          <Text style={styles.neutralText}>
            Delivery availability will be confirmed at checkout. Saving an address does not guarantee delivery coverage.
          </Text>
        </View>

        {addressesQuery.isLoading ? (
          <ActivityIndicator size="large" color={DFARM_COLORS.forest} style={{ marginTop: 24 }} />
        ) : (addressesQuery.data || []).length === 0 ? (
          <ClayCard variant="inset" style={styles.emptyCard}>
            <Text style={styles.sectionTitle}>No saved addresses yet</Text>
            <Text style={styles.muted}>Add Home, Work, or another delivery location.</Text>
            <ClayButton title="Add Delivery Address" variant="primary" size="md" onPress={openAdd} />
          </ClayCard>
        ) : (
          (addressesQuery.data || []).map((addr) => (
            <ClayCard key={addr.id} variant="raised" style={styles.addrCard}>
              <View style={styles.rowBetween}>
                <View style={styles.badgeRow}>
                  <ClayBadge label={addr.label === 'OTHER' && addr.customLabel ? addr.customLabel : addr.label} variant="forest" />
                  {addr.isDefault ? <ClayBadge label="Selected" variant="brass" /> : null}
                </View>
                {addr.latitude !== null && addr.longitude !== null ? (
                  <Text style={styles.tinyMuted}>
                    {addr.latitude.toFixed(4)}, {addr.longitude.toFixed(4)}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.addrText}>{addr.formattedAddress}</Text>
              <Text style={styles.tinyMuted}>{addr.deliveryEligibilityNote}</Text>
              <View style={styles.actions}>
                {!addr.isDefault ? (
                  <Pressable style={styles.actionPill} onPress={() => selectMutation.mutate(addr.id)}>
                    <Text style={styles.actionText}>Use Address</Text>
                  </Pressable>
                ) : null}
                <Pressable style={styles.actionPill} onPress={() => openEdit(addr)}>
                  <Text style={styles.actionText}>Edit</Text>
                </Pressable>
                <Pressable style={styles.actionPill} onPress={() => confirmDelete(addr)}>
                  <Text style={[styles.actionText, { color: DFARM_COLORS.error }]}>Delete</Text>
                </Pressable>
              </View>
            </ClayCard>
          ))
        )}
      </ScrollView>

      {/* Add / Edit Address Modal */}
      <Modal visible={formOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalCard}>
            <Text style={styles.modalTitle}>{editing ? 'Edit Address' : 'Add Delivery Address'}</Text>

            <View style={styles.chipRow}>
              <ClayButton title="Detect GPS" variant="secondary" size="sm" onPress={handleDetectGps} />
            </View>

            <View style={styles.searchRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Search area / landmark..."
                placeholderTextColor={DFARM_COLORS.muted}
                value={searchText}
                onChangeText={setSearchText}
              />
              <Pressable style={styles.actionPill} onPress={handleGeocodeSearch}>
                <Text style={styles.actionText}>Find</Text>
              </Pressable>
            </View>

            {/* Interactive Street Map with Draggable Pin (when EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is configured) */}
            {getBuyerGoogleMapsApiKey() ? (
              <View style={styles.mapFrame}>
                <BuyerAddressMap
                  latitude={latitude ?? DEFAULT_BUYER_MAP_COORDS.latitude}
                  longitude={longitude ?? DEFAULT_BUYER_MAP_COORDS.longitude}
                  googleMapsApiKey={getBuyerGoogleMapsApiKey()}
                  onPinChange={(coords) => {
                    setLatitude(coords.latitude);
                    setLongitude(coords.longitude);
                    setCoordSource('PIN_ADJUST');
                  }}
                />
              </View>
            ) : (
              <View style={styles.pinPad} {...pinPanResponder.panHandlers}>
                <Text style={styles.pinIcon}>📍</Text>
                <Text style={styles.pinTitle}>Drag to adjust pin coordinates</Text>
                <Text style={styles.tinyMuted}>
                  {latitude !== null && longitude !== null
                    ? `Lat ${latitude.toFixed(5)}, Lng ${longitude.toFixed(5)} (${coordSource})`
                    : 'No coordinates selected yet — tap Detect GPS or drag'}
                </Text>
                <Text style={styles.tinyMuted}>
                  Real street-map tiles require setting EXPO_PUBLIC_GOOGLE_MAPS_API_KEY in the Customer Mobile environment. GPS and manual address entry remain available.
                </Text>
              </View>
            )}
            {getBuyerGoogleMapsApiKey() && latitude !== null && longitude !== null ? (
              <Text style={styles.tinyMuted}>
                Pinned: Lat {latitude.toFixed(5)}, Lng {longitude.toFixed(5)} ({coordSource || 'PIN_ADJUST'}) — drag marker or tap map to adjust
              </Text>
            ) : null}

            {gpsStatus ? <Text style={styles.gpsNote}>{gpsStatus}</Text> : null}
            {formError ? <Text style={styles.errText}>{formError}</Text> : null}

            <Text style={styles.label}>Address Label</Text>
            <View style={styles.chipRow}>
              {LABELS.map((l) => (
                <Pressable
                  key={l}
                  onPress={() => setLabel(l)}
                  style={[styles.chip, label === l && styles.chipActive]}
                >
                  <Text style={[styles.chipText, label === l && styles.chipTextActive]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {label === 'OTHER' ? (
              <TextInput
                style={styles.input}
                placeholder="Custom label (e.g., Shop)"
                value={customLabel}
                onChangeText={setCustomLabel}
              />
            ) : null}

            <Text style={styles.label}>Recipient Name (Optional)</Text>
            <TextInput style={styles.input} value={recipientName} onChangeText={setRecipientName} />

            <Text style={styles.label}>House / Flat / Building *</Text>
            <TextInput style={styles.input} value={houseBuilding} onChangeText={setHouseBuilding} />

            <Text style={styles.label}>Street / Area *</Text>
            <TextInput style={styles.input} value={streetArea} onChangeText={setStreetArea} />

            <Text style={styles.label}>Landmark (Optional)</Text>
            <TextInput style={styles.input} value={landmark} onChangeText={setLandmark} />

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>City / Town *</Text>
                <TextInput style={styles.input} value={city} onChangeText={setCity} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>PIN Code *</Text>
                <TextInput
                  style={styles.input}
                  value={pinCode}
                  onChangeText={setPinCode}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              </View>
            </View>

            <Text style={styles.label}>State (Optional)</Text>
            <TextInput style={styles.input} value={stateName} onChangeText={setStateName} />

            <View style={styles.modalActions}>
              <ClayButton title="Cancel" variant="secondary" size="sm" onPress={() => setFormOpen(false)} />
              <ClayButton
                title={saveMutation.isPending ? 'Saving...' : 'Save Address'}
                variant="primary"
                size="sm"
                onPress={() => {
                  setFormError(null);
                  saveMutation.mutate();
                }}
              />
            </View>
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: DFARM_COLORS.ivory },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: DFARM_COLORS.paper,
    borderBottomWidth: 1,
    borderBottomColor: DFARM_COLORS.line,
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  backText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.forest },
  title: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.forest },
  content: { padding: 14, paddingBottom: 110, gap: 12 },
  neutralNotice: {
    padding: 10,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.brassPale,
    borderWidth: 1,
    borderColor: DFARM_COLORS.brassBorder,
  },
  neutralText: { fontSize: 12, fontWeight: '600', color: DFARM_COLORS.brassInk },
  emptyCard: { padding: 18, alignItems: 'center', gap: 10 },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  muted: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, textAlign: 'center' },
  tinyMuted: { fontSize: 11, color: DFARM_COLORS.muted, textAlign: 'center' },
  addrCard: { padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgeRow: { flexDirection: 'row', gap: 6 },
  addrText: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '700', color: DFARM_COLORS.ink },
  actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  actionPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
    justifyContent: 'center',
  },
  actionText: { fontSize: 11, fontWeight: '800', color: DFARM_COLORS.forest },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(28,44,37,0.45)', justifyContent: 'center', padding: 14 },
  modalCard: { backgroundColor: DFARM_COLORS.paper, borderRadius: DFARM_RADIUS.lg, padding: 16, gap: 8 },
  modalTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  mapFrame: {
    height: 220,
    borderRadius: DFARM_RADIUS.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  pinPad: {
    height: 110,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: DFARM_COLORS.evergreen,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    gap: 2,
  },
  pinIcon: { fontSize: 22 },
  pinTitle: { fontSize: 12, fontWeight: '800', color: DFARM_COLORS.forest },
  gpsNote: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.forest },
  errText: { fontSize: 12, fontWeight: '700', color: DFARM_COLORS.error },
  label: { fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  input: {
    backgroundColor: DFARM_COLORS.ivory,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: DFARM_COLORS.ink,
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  chipActive: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.forest },
  chipText: { fontSize: 11, fontWeight: '800', color: DFARM_COLORS.ink },
  chipTextActive: { color: '#FFFFFF' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
});
