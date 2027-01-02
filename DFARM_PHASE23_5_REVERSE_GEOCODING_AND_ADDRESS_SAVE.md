# DFarm Phase 23.5 — Reverse Geocoding & Address Save Architecture

- **Date**: `2027-01-02`
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`** (`buyer-map-config.test.ts` + backend `phase23-5-address-checkout-integration.test.mjs`).

## New Pure Helper Module

`apps/dfarm-customer-app/src/features/buyer/addressGeocoding.ts`

Key responsibilities:
1. **`createInitialAddressDraft()`**: Resets ALL fields including `latitude: null`, `longitude: null`, `coordSource: null`, `hasSelectedLocation: false`, `searchText: ''`, `addressPreview: null`, `reverseGeocodeStatus: 'IDLE'`, and `autoFilledFields`. Prevents previous address coordinates from leaking into new addresses.
2. **`createEditAddressDraft(addr)`**: Restores exact saved coordinates & `coordSource` verbatim (and sets `hasSelectedLocation` only when both coordinates are valid finite numbers).
3. **`parseExpoReverseGeocodeResult(raw)`**: Extracts only real non-empty fields returned by `expo-location` (`street`, `district`, `name` excluding Plus Codes/coordinates, `city`/`subregion`, `region`, and valid 6-digit Indian `postalCode`). **Never fabricates** house/flat number, building name, street, landmark, city, state, or PIN code.
4. **`applyReverseGeocodeToDraft(current, parsed)`**:
   - Preserves manual `houseBuilding`, `landmark`, `recipientName`, `label`, `customLabel`.
   - Updates `streetArea`, `city`, `stateName`, `pinCode` whenever returned by the provider.
   - Clears **stale previously auto-filled** fields (e.g., old PIN code `416001`) if a new pin returns partial data without a PIN, preventing silent city/PIN mismatch.
   - Marks `SUCCESS`, `PARTIAL` (listing exact missing fields), or `EMPTY`.
5. **`createSequenceGuard()` & `withTimeout(promise, 10000)`**: Monotonic request IDs discard out-of-order reverse-geocode/search/GPS responses; 10s timeout prevents infinite spinners.
6. **`classifyGeocodingError(err)`**: Maps timeout, network/unavailable (`E_GEOCODER_UNAVAILABLE`), quota (`OVER_QUERY_LIMIT`), and permission denied to clear user actions.
7. **`buildAddressPayloadFromDraft(draft)`**: Validates required fields + 6-digit Indian PIN; sends `latitude`/`longitude`/`coordSource` ONLY when `hasSelectedLocation === true` (never substitutes Pune defaults).

## End-to-End Flows in `addresses.tsx`

- **Search**: `Search` → `Location.geocodeAsync` (`10s` timeout + sequence guard) → `coordSource = 'GEOCODE'` → `runReverseGeocode()` → updates preview + structured fields → customer taps `Use This Location` → verifies/edits house/flat & PIN → `Save Address`.
- **Map Tap / Marker Drag**: `onPinChange` → `coordSource = 'PIN_ADJUST'` → `400ms` debounced sequence-guarded `runReverseGeocode()` → updates preview + structured fields → `Use This Location` → customer confirms → `Save Address`.
- **Detect GPS**: Explicit foreground permission via `locationService.getCurrentLocation(true)` → if denied/off shows honest fallback guidance → if granted sets `coordSource = 'GPS'` → `runReverseGeocode()`.
- **Add Second Address**: `openAdd()` calls `createInitialAddressDraft()`; badge displays `"No location pinned yet"`. Picking a new map pin updates ONLY `draft`, never the previously selected saved address.
- **Edit Address**: `openEdit(addr)` restores exact saved coords. Editing text only preserves unchanged coords & `coordSource`. Moving the pin updates coords & `coordSource` to `'PIN_ADJUST'`.
- **Delete Address**: Removes via `DELETE /buyer/addresses/:id`, clears `selectedAddressId` if deleted, invalidates `['buyerAddresses']` and `['buyerCheckoutQuote']`.
