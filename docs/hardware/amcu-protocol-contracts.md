# AMCU & Peripheral Hardware Protocol Contracts (D5.1 / D6)

> **Source of truth:** [amcuAdapter.ts](file:///packages/shared-types/src/hardware/amcuAdapter.ts), [ekomilkDecoder.ts](file:///packages/shared-types/src/hardware/ekomilkDecoder.ts), [esp32Bridge.ts](file:///packages/shared-types/src/hardware/esp32Bridge.ts), [scaleAdapter.ts](file:///packages/shared-types/src/hardware/scaleAdapter.ts), [rfidAdapter.ts](file:///packages/shared-types/src/hardware/rfidAdapter.ts), [thermalPrinter.ts](file:///packages/shared-types/src/hardware/thermalPrinter.ts)

## 1. Safety & Honest Verification Rules

1. **Zero Invented OEM Binary Protocols or Baud Rates:** Neither `@dfarm/shared-types` nor `apps/dfarm-collection-app` assumes unverified baud rates (e.g., unverified legacy `19200` default removed) or proprietary binary frames.
2. **Preserve `KG` vs `LITERS`:** Scale frames carrying `KG` vs `L`/`LTR`/`LITERS` preserve their exact physical unit and fail closed if mismatched against the center's `center_settings.weight_measurement_unit`. Automatic specific-gravity conversion is prohibited.
3. **Preserve Genuine Added Water Only:** `addedWaterPercentage` is preserved verbatim from genuine analyzer frames (`WATER=...`) and kept `null` when absent. It is never synthesized from CLR/SNF.
4. **Physical Verification Status:** Every adapter and diagnostic snapshot marks `verifiedOnPhysicalHardware: false` until commissioning tests run against attached hardware.

---

## 2. Commissioning & Vendor Protocol Documentation Template

Complete this table per site before switching an AMCU profile out of documented ASCII / synthetic simulation:

| Hardware Component | Model / Firmware | Transport Chain | Serial Settings (Baud / Data / Parity / Stop) | Sample Raw Frame Capture (ASCII / Hex) | Checksum Algorithm | Physical Sign-Off Date & Technician |
|---|---|---|---|---|---|---|
| Milk Analyzer | _e.g. EKOMILK Ultra_ | `RS232 -> MAX3232 -> ESP32 -> BLE NUS` | `_Pending OEM/Site Verification_` | `_Pending capture_` | `_None / NMEA XOR / CRC16_` | `_Not tested_` |
| Weighing Scale | _Pending_ | `RS232 / USB / BLE` | `_Pending_` | `_Pending capture_` | `_N/A_` | `_Not tested_` |
| RFID Reader | _Pending_ | `USB HID / UART / NFC` | `_N/A (HID) or Baud_` | `_Masked sample_` | `_N/A_` | `_Not tested_` |
| Thermal Printer | _58mm / 80mm ESC/POS_ | `BT SPP / USB` | `_N/A_` | `_ESC/POS self-test_` | `_N/A_` | `_Not tested_` |

---

## 3. Required Physical Hardware Artifacts Currently Unavailable

1. EKOMILK analyzer unit + OEM RS232 output manual / site serial frame capture (including exact baud rate, parity, stop bits, and binary vs ASCII format).
2. MAX3232 RS232-to-TTL level converter + ESP32 microcontroller flashed and tested over Nordic UART Service (`6e400001-b5a3-f393-e0a9-e50e24dcca9e`).
3. Physical digital weighing scale, 125kHz/13.56MHz RFID reader, and ESC/POS Bluetooth/USB thermal printer.
