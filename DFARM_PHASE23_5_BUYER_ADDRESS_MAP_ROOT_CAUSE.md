# DFarm Phase 23.5 — Buyer Address Map Root Cause Analysis

- **Date**: `2027-01-02`
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`**; live Android WebView rendering **`NOT VERIFIED`** (0 ADB devices; host free RAM 0.66 GB).

## Checklist Audit (Items A–P from Phase 23.5 Section 7)

| Check | Finding | Status |
|---|---|---|
| A. `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in local `.env` | **SET** in `apps/dfarm-customer-app/.env` (length 39, starts with `AIza`, no quotes, `.gitignore`d). Timestamp `2027-01-02 10:21:31`. **Never printed or committed.** | `SOURCE VERIFIED` |
| B. Metro environment freshness | Running Metro (`expo start`, PID `22416`) started at `2027-01-02 10:23:51` (after `.env` update at `10:21:31`). | `RUNTIME VERIFIED` (process timestamps) |
| C. `.env.example` / EAS documentation | Previously **missing** `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=`. **FIXED** with placeholder + platform restriction guidance. | `SOURCE VERIFIED` |
| D. Native platform resolution | `BuyerAddressMap.native.tsx` resolves on Android/iOS; `BuyerAddressMap.tsx` resolves on Web. | `SOURCE VERIFIED` |
| E. `@expo/dom-webview` direct declaration | Previously **missing** from `apps/dfarm-customer-app/package.json` (only hoisted transitively at `58.0.2`, matching `scripts/sdk-matrices/sdk-58.json`). **FIXED**: added `"@expo/dom-webview": "~58.0.2"`. | `SOURCE VERIFIED` |
| F. `CachedDomWebView` native linking | Manifest merger log confirms `MERGED from [:expo-dom-webview]` in `app-debug.apk` (`2027-01-01 14:26:55`). Note: `app-release.apk` (`2026-12-27`) **predates** `BuyerAddressMap.native.tsx` and MUST be rebuilt for release testing! | `SOURCE VERIFIED` |
| G. Generated HTML written to cache | `File(Paths.cache, 'dfarm-buyer-address-map.html')` with `create({ overwrite: true })` and `write(html)`. | `SOURCE VERIFIED` |
| H. WebView loading local HTML | `DomWebView.kt` enables `javaScriptEnabled = true`, `allowFileAccess = true`, `allowFileAccessFromFileURLs = true`, and loads `source.uri` (`file://...`). **Limitation**: `DomWebView.kt` does not set `domStorageEnabled` or forward `onReceivedError` / `onConsoleMessage`; mitigated in JS with 12s init timeout + `onerror` + `gm_authFailure` + Retry Map button. | `SOURCE VERIFIED` |
| I. Google Maps JS API probe | HTTP GET probe to `maps.googleapis.com/maps/api/js` (no key logged) returned **HTTP `200` (325,212 bytes)** with **no** `RefererNotAllowedMapError` / `InvalidKeyMapError` / `ApiNotActivatedMapError` / `BillingNotEnabledMapError` token. `geocode/json` returned `status: "OK"` with no referer. **Note**: in-browser/WebView tile auth still requires Android runtime check (`NOT VERIFIED`). | `RUNTIME VERIFIED` (HTTP probe only) |
| J. API key restriction compatibility | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is currently **identical** to root `VITE_GOOGLE_MAPS_API_KEY` (boolean comparison only; no values printed). See `DFARM_PHASE23_5_MAP_PROVIDER_AND_ANDROID_CONFIG.md` for key separation & restriction rules. | `SOURCE VERIFIED` |
| K. `file://` origin vs HTTP referrer restriction | If the key is later restricted by HTTP referrer (`https://...`), `file://` inside `@expo/dom-webview` sends no HTTP referrer and will trigger `gm_authFailure`! Documented explicitly; do NOT disable restrictions — use a dedicated Android SDK key + native renderer when hardening production keys. | `SOURCE VERIFIED` |
| L. Android manifest permissions | `INTERNET`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` are all present in merged debug manifest. | `SOURCE VERIFIED` |
| M. Map layout/height | `mapFrame` has fixed `height: 240`, `BuyerAddressMap` container has `flex: 1, minHeight: 200`. | `SOURCE VERIFIED` |
| N–O. Bridge messaging & `onPinChange` | `parseBuyerMapMessage` validates `ready`, `pinChange`, `error`; `pinChange` updates coords + triggers debounced reverse geocoding. | `TEST VERIFIED` |
| P. Reload coordinate preservation | `latestCoordsRef` + `latestShowMarkerRef` preserve latest coordinates across WebView ready/reload/retry. | `SOURCE VERIFIED` |

## Additional Functional Root Causes Found & Fixed in `addresses.tsx`

1. **`openAdd()` leaked previous address coordinates** (`latitude`, `longitude`, `coordSource`, `searchText`, `gpsStatus` were never reset). **FIXED** via `createInitialAddressDraft()`.
2. **Pin click / marker drag never reverse-geocoded**. **FIXED** with debounced (`400ms`), sequence-guarded `runReverseGeocode()`.
3. **Search never reverse-geocoded** (only updated lat/lng). **FIXED** via `handleGeocodeSearch()` calling `runReverseGeocode()`.
4. **No stale-response protection** for concurrent GPS/search/pin lookups. **FIXED** via `createSequenceGuard()` + `withTimeout(10000)`.
5. **Default Pune coordinates misused as selectable pin** (`pinPanResponder` fallback started from `DEFAULT_BUYER_MAP_COORDS`, and marker always showed at Pune even before user selection). **FIXED**: removed `pinPanResponder`, added `showMarker={mapHasMarker}` so Pune is ONLY an unpinned visual camera center until GPS/search/tap/drag selects a real location, and never saved on submit.
6. **No `addressesQuery.isError` handling** (showed `"No saved addresses yet"` when `GET /buyer/addresses` failed). **FIXED** with explicit classified error card + `Sign In Again` / `Retry`.
7. **No Retry button or loading spinner on map errors**. **FIXED** in both `BuyerAddressMap.native.tsx` and `BuyerAddressMap.tsx`, plus `gm_authFailure` handling added to web `BuyerAddressMap.tsx`.
