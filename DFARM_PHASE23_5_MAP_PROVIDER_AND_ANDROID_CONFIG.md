# DFarm Phase 23.5 — Map Provider & Android Configuration

- **Date**: `2027-01-02`
- **Expo SDK**: `~58.0.0` (React Native `0.88.1`, React `19.3.0`, `newArchEnabled=true`, `hermesEnabled=true`)

## Platform Strategy

| Platform | Component | Provider / Renderer | Config Dependency |
|---|---|---|---|
| **Android / iOS** | `apps/dfarm-customer-app/src/components/buyer/BuyerAddressMap.native.tsx` | `@expo/dom-webview` (`~58.0.2`, explicitly declared in `package.json`) loading Google Maps JavaScript API | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (already compiled into `app-debug.apk` from `2027-01-01 14:26:55`; **must rebuild `app-release.apk`** since existing release APK is from `2026-12-27`) |
| **Web** | `apps/dfarm-customer-app/src/components/buyer/BuyerAddressMap.tsx` | Google Maps JavaScript API (`maps.googleapis.com/maps/api/js`) | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` |

SDK 58 matrix verification (`scripts/sdk-matrices/sdk-58.json`):
- `@expo/dom-webview`: `"~58.0.2"` (matches installed `58.0.2`)
- `expo-location`: `"~58.0.22"` (matches installed `58.0.22`)
- `expo-file-system`: `"~58.0.13"` (installed `58.0.18`)
- Optional future native migration candidates (NOT installed in Phase 23.5 to avoid unrequested native dependency churn without a separate Android SDK key): `react-native-maps: "1.29.11"`, `expo-maps: "~58.0.11"`.

## API Key Security & Restriction Guidance

- `.gitignore` ignores `apps/dfarm-customer-app/.env`, root `.env`, and `services/backend/.env`.
- `apps/dfarm-customer-app/.env.example` now includes placeholder `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=` with restriction comments.
- **No real API keys were printed, logged, or committed.**
- **Current finding (security hardening recommendation)**: `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is currently identical to root `VITE_GOOGLE_MAPS_API_KEY` and responds `200`/`OK` without an HTTP referrer header. Before production rollout:
  1. **Web JavaScript key**: Create/use a dedicated key restricted by HTTP referrer (`https://dfarm-customer...`, `http://localhost:*` for dev) and limited to **Maps JavaScript API**.
  2. **Android native key**: When migrating from `@expo/dom-webview` to `react-native-maps` / `expo-maps`, create a **separate** Android key restricted by package name `com.dfarm.customer` + release/debug SHA-1 signing certificate and limited to **Maps SDK for Android**.
  3. **Do NOT disable key restrictions** on a shared unrestricted server key inside client builds.

## Android Manifest & Build Notes

- `apps/dfarm-customer-app/android/app/src/main/AndroidManifest.xml` already declares:
  - `android.permission.INTERNET`
  - `android.permission.ACCESS_FINE_LOCATION`
  - `android.permission.ACCESS_COARSE_LOCATION`
- Merged debug manifest includes `[:expo-dom-webview]` and `expo.modules.location:58.0.22`.
- `app.config.ts` sets `package: 'com.dfarm.customer'` and disables `usesCleartextTraffic` in production builds (`!isProduction`).
- Existing `app-debug.apk` (`2027-01-01 14:26:55`) already contains `@expo/dom-webview`, so JS updates load via Metro (`npx expo start -c`).
- Existing `app-release.apk` (`2026-12-27 19:54:51`) is **stale** (predates `BuyerAddressMap.native.tsx` and Phase 23.5 fixes) and must be rebuilt with `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` present in the build environment before distribution.
