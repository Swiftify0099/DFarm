# DFarm Phase 23.5 — Android End-to-End QA Report

- **Date**: `2027-01-02`
- **Overall Android Runtime Status**: **`NOT VERIFIED`**

## Environment Check

| Check | Result |
|---|---|
| Physical Android devices (`adb devices -l`) | **0 attached** |
| Local AVD present | `Pixel_9_Pro_XL_API_Baklava` (`emulator.exe` exists) |
| Host free RAM | **0.66 GB / 7.35 GB total** — emulator boot NOT started to prevent host crash/thrashing |
| Running Metro bundler | Node PID `22416` (`expo start`) listening on port `8081`, started `2027-01-02 10:23:51` (after `.env` updated at `10:21:31`) |
| Existing debug APK | `apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk` (`2027-01-01 14:26:55`, 321.8 MB) — contains `[:expo-dom-webview]` & `expo.modules.location:58.0.22` |
| Existing release APK | `apps/dfarm-customer-app/android/app/build/outputs/apk/release/app-release.apk` (`2026-12-27 19:54:51`, 160.3 MB) — **STALE** (predates `BuyerAddressMap.native.tsx` and Phase 23.5 fixes; rebuild required before release QA) |
| Staging PostgreSQL 17 | **BLOCKED** — Docker Desktop engine not running; no local `psql`; live Supabase untouched |

## Checklist (Android Runtime Verification)

- Map screen rendering on Android WebView: **`NOT VERIFIED`**
- Map search, click, marker drag on device: **`NOT VERIFIED`**
- Device GPS location permission prompt & reverse geocoding: **`NOT VERIFIED`**
- Saved address persistence across Android app restart: **`NOT VERIFIED`**
- Authenticated checkout screen, Place Order request & correlation ID capture: **`NOT VERIFIED`**
- Order confirmation screen & My Orders entry on Android: **`NOT VERIFIED`**

## Exact Next Steps for Operator on Device / Emulator

1. Connect an Android device (or free ≥ 4 GB RAM and boot `Pixel_9_Pro_XL_API_Baklava`).
2. Restart Metro with clean cache so updated JS + `.env` load reliably:
   `npm --prefix apps/dfarm-customer-app run start:clear`
3. Install/launch `app-debug.apk` (no native rebuild required for debug because `@expo/dom-webview` is already linked in `app-debug.apk`).
4. Point the Customer App build at an **isolated staging backend** with Migrations `089` (control plane) & `090` (tenant DB) applied, `buyer_seller_delivery_policies` enabled for the synthetic dairy PIN with `cod_enabled = true`, and a synthetic `MILK_BUYER` account.
5. Capture screenshots/logs (redacted) for: Map load, Search → Reverse Geocode, Tap/Drag pin, Second Address (verify no leaked coordinates), Save & restart, Checkout (address load, quote, COD Place Order), Order Confirmation, and My Orders.
