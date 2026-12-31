# DFarm Customer Mobile App — Network, TLS & BLE Security Report (Prompt 4)

| Control | Evidence | Status | Finding ID |
|---|---|---|---|
| Production HTTPS enforcement | `app.config.ts:19` sets `usesCleartextTraffic: !isProduction`; confirmed absent (`false`) in `app-release.apk` | **`STATICALLY VERIFIED`** | — |
| Staging guard against live Render prod URL | `api-client.ts:80` blocks `dfarm-backend.onrender.com` when `isStaging` | `SOURCE VERIFIED` | — |
| Certificate validation / trust-all check | `0` `rejectUnauthorized`, `0` custom trust-all managers / hostname verifiers | `STATICALLY VERIFIED` | — |
| Certificate pinning | Not configured (no documented product requirement) | **`INFORMATIONAL` (`SEC-019`)** | **`SEC-019`** |
| Token in URL query params | Auth uses `Authorization: Bearer` header; Web SSE uses short-lived ticket endpoint (`POST /*/events/ticket`) | `SOURCE VERIFIED` | — |
| Raw `fetch()` bypassing `apiClient` | `LegalPrivacyDeletionViews.tsx:150,169,205` calls `fetch()` directly without unified timeout/correlation/staging guard | **`FAIL` (`SEC-012`, `MEDIUM`)** | **`SEC-012`** |
| BLE GATT keypad command allowlist | `DfarmHardwareTransportModule.kt` restricts RX writes strictly to regex `^KEY\|[1-9][0-9]{0,9}\|(MODE\|UP\|DOWN\|OK)$`; CRC-16 ESP32 bridge trust | `SOURCE VERIFIED` | — |
| BLE offline command without server audit | `EkomilkCalibrationSection.tsx` fires BLE keypad pulse while offline & skips audit upload | **`FAIL` (`SEC-018`, `LOW`)** | **`SEC-018`** |
| Active MITM / TLS downgrade runtime test | Not run against live production traffic | **`BLOCKED`** (safety rule) | — |
