# DFarm EKOMILK KAM98-2A — ESP32 BLE NUS Bridge Firmware

- **Firmware Version:** `dfarm-ekomilk-kam98-ble-1.2.0`
- **Capabilities:** `KAM98_RX_RO,KEYPAD_GPIO_25_26_27_32,CAL_TICKET_V1_MBEDTLS_GCM` (`keypad-v2-250ms-ticket-gated`)
- **Target Board:** Original `ESP32-WROOM-32 DevKit` (Bluedroid BLE capable)
- **Analyzer:** EKOMILK Ultra / MILKANA KAM98-2A (`2400 8N1`, read-only)
- **Level Shifter:** HW-044 MAX3232 (RS232 DB9 to 3.3V TTL)
- **Transport:** Bluetooth Low Energy GATT — Nordic UART Service (NUS)
- **Envelope:** `Esp32BridgeEnvelopeV1` (newline-delimited JSON with CRC-16/CCITT-FALSE)

> **Safety Notice:** Analyzer UART is strictly **read-only**. This firmware never writes bytes to `GPIO17` / `Serial2` and never sends calibration or EEPROM commands over RS232. Keypad GPIO control is completely isolated on `GPIO25`, `GPIO26`, `GPIO27`, and `GPIO32`. Do NOT connect RS232 DB9 pins directly to ESP32 GPIOs — always pass through the MAX3232 module.

## 1. Exact Wiring (HW-044 MAX3232 & Keypad → ESP32-WROOM-32)

| MAX3232 Pin | ESP32-WROOM-32 Pin | Direction / Notes |
| --- | --- | --- |
| `VCC` | `3V3` | 3.3V power (matches ESP32 logic level) |
| `GND` | `GND` | Common ground |
| `RXD` | `GPIO16` (`RX2`) | TTL data from analyzer → ESP32 |
| `TXD` | `GPIO17` (`TX2`) | Reserved / NOT written (strictly read-only) |

| Keypad Button | ESP32-WROOM-32 Pin | Behavior |
| --- | --- | --- |
| `MODE` | `GPIO25` | Active HIGH 250 ms pulse, auto-LOW |
| `UP` | `GPIO26` | Active HIGH 250 ms pulse, auto-LOW |
| `DOWN` | `GPIO27` | Active HIGH 250 ms pulse, auto-LOW |
| `OK` | `GPIO32` | Active HIGH 250 ms pulse, auto-LOW |

## 2. Nordic UART Service (BLE GATT) UUIDs

| Role | UUID | Properties |
| --- | --- | --- |
| Service (advertised) | `6e400001-b5a3-f393-e0a9-e50e24dcca9e` | Primary service |
| RX Characteristic | `6e400002-b5a3-f393-e0a9-e50e24dcca9e` | `WRITE`, `WRITE_NR` (`KEY\|<commandId>\|<keyName>` only) |
| TX Characteristic | `6e400003-b5a3-f393-e0a9-e50e24dcca9e` | `NOTIFY` + CCCD `0x2902` (`BLEPermission::None` on ESP32 4.x) |

### Keypad Control Wire Contract
- Command on RX: `KEY|<commandId>|<keyName>` where `<commandId>` is a strictly increasing uint32 (`1..4294967295`) and `<keyName>` is `MODE`, `UP`, `DOWN`, or `OK`.
- ACK on TX (`msgType: "DIAGNOSTICS"`): `KEY_ACK|<commandId>|<keyName>|PULSED` (CRC-16/CCITT-FALSE protected).
- Rejection on TX (`msgType: "DIAGNOSTICS"`): `KEY_ERR|<commandId|0>|<keyName|NONE>|<REASON>` (`MALFORMED`, `INVALID_ID`, `INVALID_KEY`, `BUSY`, `DUPLICATE_OR_REPLAY`, `OVERFLOW`).
- Only one pulse may execute at a time using a non-blocking `millis()` state machine in `loop()` (`keypad_protocol.h`). All keypad pins are forced `LOW` on boot and disconnect.
- No OEM passcodes or automatic calibration menu sequences are embedded in firmware.

### Authenticated Execution-Ticket Protocol (`CAL_TICKET_V1_MBEDTLS_GCM`)
- No shared default key exists anywhere in firmware or backend.
- Each ESP32 bridge requires offline one-time provisioning into NVS namespace `dfarm-sec`:
  - `key`: 32-byte unique CSPRNG key (`deviceKeyHex` from `POST /devices/:id/calibration/ticket-key/provision`)
  - `keyId`: 8 uppercase hex chars (SHA-256 fingerprint prefix)
  - `org`: bound organization UUID
  - `ctr`: bound collection center UUID
- Commands on RX: `CAL_NONCE`, `CAL_BEGIN|<seq>|<len>|<crc16>`, `CAL_DATA|<seq>|<offset>|<chunk>`, `CAL_COMMIT|<seq>`, `CAL_ABORT|<seq>`.
- Nonces are 128-bit hardware CSPRNG (`esp_fill_random`), single-use, with 60s monotonic `millis()` expiry (no RTC/NTP needed).
- Tickets decrypt via mbedTLS/PSA AES-256-GCM with AAD `DFARM_CAL_V1|<bridgeDeviceId>|<org>|<ctr>|<seq>|<keyId>|<nonceHex>`, check monotonic `calSeq` persisted in `dfarm-ekm`, zero all plaintext buffers with `mbedtls_platform_zeroize`, and validate NVS `keyId == SHA-256(key)[0..3]` at boot.
- Execution stages emitted on TX (`DIAGNOSTICS`): `TICKET_RECEIVED`, `AUTH_PASSED`, `PROFILE_VERIFIED`, `SEQUENCE_STARTED`, `KEYPAD_ACTION_COMPLETED`, `LCD_CONFIRMATION_RECEIVED` (when physical readback exists), `CAL_DONE` (only with verified confirmation), or `CAL_ERR`.
- `CAL_ABORT|<seq>` uses a fast-path interrupt flag so an operator can abort even during an active pulse or sequence.
- Production `VERIFIED_OEM_SEQUENCES` remains empty until physical bench verification populates it; `OemSequenceExecutor` fails closed with `HARDWARE_SEQUENCE_NOT_VERIFIED` / `LCD_CONFIRMATION_MISSING` and never simulates success.
- `CAL_NONCE` advertises `CAL_TICKET_V1,CAL_TICKET_V1_MBEDTLS_GCM`.
- Pulse duration stays `250 ms`; reconcile against `550 ms` on the actual isolated keypad driver hardware before changing.

### Offline One-Time USB Provisioning Workflow (`dfarm-sec`)
1. Generate a unique per-device key via the authorized Dairy Admin API (`POST /api/v1/devices/:id/calibration/ticket-key/provision`) or Diagnostics / Expert Tools UI. Record `keyId`, `organizationId`, and `centerId` (never commit or log `deviceKeyHex`).
2. Flash the dedicated USB-only companion sketch `hardware/esp32/dfarm-ekomilk-kam98-provision/dfarm-ekomilk-kam98-provision.ino` (no BLE/Wi-Fi/RS232 access; does not touch `dfarm-ekm` replay counters).
3. Run the offline Python CLI (`pyserial` required for live USB writes; `--dry-run` works with stdlib only):
   ```bash
   python hardware/esp32/dfarm-ekomilk-kam98/provision_ticket_key.py --mode set --port COM5 --key-id <KEY_ID> --org <ORG_UUID> --ctr <CENTER_UUID> --expected-device-id <DFARM-ESP32-...>
   ```
   The tool prompts silently for `deviceKeyHex` via `getpass` (passing `--key` on the command line is forbidden).
4. Verify stored metadata without reading back the key:
   ```bash
   python hardware/esp32/dfarm-ekomilk-kam98/provision_ticket_key.py --mode verify --port COM5 --key-id <KEY_ID>
   ```
5. Reflash the production `hardware/esp32/dfarm-ekomilk-kam98/dfarm-ekomilk-kam98.ino` firmware **without erasing flash/NVS**.
6. In Dairy Admin → Devices → EKOMILK Calibration, connect BLE and run **Verify Device Key (CAL_NONCE)** to confirm `DEVICE_KEY_VERIFIED`.

- Advertised device name: `DDFarm-EKOMILK`
- Notifications are automatically chunked to `clamp(peerMTU - 3, 20, 180)` bytes with 15 ms pacing so long JSON envelopes survive default 23-byte ATT MTUs cleanly.
- Advertising restarts automatically after disconnect.

## 3. Bridge Envelope Protocol (`Esp32BridgeEnvelopeV1`)

Each line terminated by `\n` contains one JSON envelope:

```json
{"v":1,"msgType":"RAW_SERIAL_FRAME","bridgeDeviceId":"DFARM-ESP32-AABBCCDDEEFF","sourceHardware":"EKOMILK_RS232_MAX3232","sequence":1001,"sentAtMs":42500,"firmwareVersion":"dfarm-ekomilk-kam98-ble-1.0.0","baudRate":2400,"encoding":"UTF8_ASCII","payload":"04500960331800000000000004728","crc16Ccitt":"XXXX"}
```

- `crc16Ccitt` is **CRC-16/CCITT-FALSE** (`poly=0x1021`, `init=0xFFFF`) encoded as 4 uppercase hex characters over:
  ```text
  v|msgType|bridgeDeviceId|sourceHardware|sequence|sentAtMs|encoding|payload
  ```
- `bridgeDeviceId` is derived deterministically from the ESP32 EFuse MAC (`DFARM-ESP32-XXXXXXXXXXXX`) and printed at boot. To override it at compile time, pass `-DDFARM_BRIDGE_DEVICE_ID="YOUR_ID"`.
- `sequence` persists its boot base in NVS (`Preferences` namespace `dfarm-ekm`), advancing by `+1000` on every reboot to preserve strict replay protection across power cycles.
- Zero-SNF frames (e.g., water diagnostics) are forwarded verbatim; biological suitability checks happen in DFarm's shared decoder and collection validation layers.
- Identical consecutive frames are throttled to at most **2 confirmation sends** (1500 ms apart) so the shared DFarm decoder achieves `CONSECUTIVE_MATCH` stability without flooding BLE.

## 4. Optional Classic SPP Debug Mode & Client Testing

`DFARM_ENABLE_CLASSIC_SPP_DEBUG` defaults to `0` (disabled). BLE NUS (`DDFarm-EKOMILK`) is the canonical production transport for DFarm Android, DFarm Collection Web, and nRF Connect. Dual-mode Classic SPP + BLE increases heap/IRAM consumption and may destabilize Bluedroid. Only define `#define DFARM_ENABLE_CLASSIC_SPP_DEBUG 1` temporarily for bench testing with Android Serial Bluetooth Terminal:

- **Serial Bluetooth Terminal (Classic SPP):** Pair in Android Bluetooth settings with `DDFarm-EKOMILK-SPP` (Classic SPP RFCOMM, NOT BLE GATT), then connect inside Serial Bluetooth Terminal → **Bluetooth Classic**. Expect newline-terminated `Esp32BridgeEnvelopeV1` JSON lines (`HEARTBEAT` every 15s, `RAW_SERIAL_FRAME` on valid 29-digit frames). Classic SPP is read-only telemetry output.
- **Serial Bluetooth Terminal (BLE NUS mode):** Inside Serial Bluetooth Terminal → **Bluetooth LE**, scan for `DDFarm-EKOMILK` (Nordic UART Service `6e400001-b5a3-f393-e0a9-e50e24dcca9e`, TX notify `6e400003-...`, RX write `6e400002-...`).
- **nRF Connect (BLE GATT Diagnostics):** Connect to `DDFarm-EKOMILK`, discover services, expand `6e400001-b5a3-f393-e0a9-e50e24dcca9e`, and enable **Notifications** on TX (`6e400003-b5a3-f393-e0a9-e50e24dcca9e`). **TX is Notify-only (not Read)** — do not attempt a characteristic Read to verify BLE health. Observe `HEARTBEAT` and `RAW_SERIAL_FRAME` notifications. Only send approved `KEY|<commandId>|<MODE|UP|DOWN|OK>` commands to RX (`6e400002-...`).
- **Sequential Multi-Client Handoff:** This firmware tracks a single active BLE central connection state (`bleClientConnected`, `activePeerMtu`). Always disconnect the current BLE central (Android / nRF Connect / Chrome) and wait for re-advertising before connecting the next client.

## 5. Arduino IDE 2.x Build & Flash Instructions

1. Install **Arduino IDE 2.x** and add the Espressif ESP32 board package via Boards Manager (`esp32 by Espressif Systems`).
2. Open `hardware/esp32/dfarm-ekomilk-kam98/dfarm-ekomilk-kam98.ino`.
3. Select **Board:** `ESP32 Dev Module` (original ESP32-WROOM-32, not S2/S3/C3).
4. Recommended settings:
   - Upload Speed: `921600` (or `115200` if flaky USB cable)
   - Partition Scheme: `Default 4MB with spiffs` (or `Huge APP` if temporarily enabling Classic SPP debug)
   - Core Debug Level: `None`
5. Click **Verify / Upload**, then open Serial Monitor at **115200 baud**.
6. Record the printed `Bridge Device ID` (e.g., `DFARM-ESP32-...`).

## 6. Device Registration (Trust Requirement)

DFarm **never** allows an unregistered ESP32 reading to be applied to a financial milk collection transaction. After flashing:

1. Register the printed `Bridge Device ID` with the authorized dairy and center via `POST /api/v1/devices/register` (using a `DAIRY_OWNER`, `DAIRY_ADMIN`, or `CENTER_MANAGER` session).
2. Unregistered devices may still show a read-only CRC-verified diagnostic preview labeled `UNREGISTERED_DEVICE`.
3. Revoked devices are immediately blocked by both backend and client trust checks.

## 7. Hardware Bench Verification Procedure

1. Power ESP32 via USB and confirm boot banner at `115200` baud prints `Bridge Device ID`, `Firmware Version`, and `BLE NUS advertising started`.
2. Run a milk sample test on EKOMILK KAM98-2A. Verify Serial Monitor prints `TX ENVELOPE:` with `"msgType":"RAW_SERIAL_FRAME"` and the exact 29-digit `"payload"`.
3. Run a water diagnostic test. Confirm the ESP32 forwards the 29-digit frame verbatim (including zeros) and DFarm marks it unsuitable for normal milk collection.
4. Pair from **DFarm Customer Android App** → Staff Milk Collection → Connect Milk Analyzer. Confirm live values match the EKOMILK LCD.
5. Disconnect Android, then connect from **DFarm Collection Web App** (Chrome/Edge over HTTPS or `localhost`) → MeasurementPanel → Connect ESP32 / Milk Analyzer. Confirm identical values match the LCD. (Note: a single ESP32 peripheral normally accepts one active BLE GATT central connection at a time.)
6. Test disconnect/reconnect: unplug power or turn off Bluetooth briefly, verify app shows `DISCONNECTED` / `RECONNECTING`, reconnect, confirm fresh readings resume cleanly.
