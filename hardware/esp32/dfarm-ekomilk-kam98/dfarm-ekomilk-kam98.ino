/*
  DFarm Phase 9 — EKOMILK Ultra / MILKANA KAM98-2A BLE NUS Bridge Firmware
  Target Hardware:
    - Original ESP32-WROOM-32 DevKit (Arduino-ESP32 core, Bluedroid BLE)
    - HW-044 MAX3232 RS232-to-TTL converter (3.3V supply)
    - EKOMILK Ultra / MILKANA KAM98-2A (DB9 RS232, 2400 8N1, read-only)

  Wiring (HW-044 MAX3232 TTL side -> ESP32-WROOM-32):
    MAX3232 VCC -> ESP32 3V3
    MAX3232 GND -> ESP32 GND
    MAX3232 RXD -> ESP32 GPIO16 (RX2)
    MAX3232 TXD -> ESP32 GPIO17 (TX2)   [NOT WRITTEN — read-only phase]

  Separate Keypad GPIO Outputs (active HIGH, 250ms non-blocking pulse, auto-LOW):
    MODE -> ESP32 GPIO25
    UP   -> ESP32 GPIO26
    DOWN -> ESP32 GPIO27
    OK   -> ESP32 GPIO32
    NOTE: Pulse duration remains 250ms pending physical bench reconciliation
          against the isolated keypad driver interface.

  READ-ONLY ANALYZER UART SAFETY GUARANTEE:
    This firmware NEVER transmits any bytes to the physical EKOMILK analyzer
    over AnalyzerSerial (GPIO17 / Serial2). Calibration, EEPROM writes, and
    undocumented OEM serial commands are strictly prohibited. The BLE RX
    keypad channel ONLY drives the four isolated keypad GPIOs above.

  Canonical Transport (Nordic UART Service BLE GATT):
    Service UUID : 6e400001-b5a3-f393-e0a9-e50e24dcca9e
    RX Char UUID : 6e400002-b5a3-f393-e0a9-e50e24dcca9e  (Write / Write NR)
    TX Char UUID : 6e400003-b5a3-f393-e0a9-e50e24dcca9e  (Notify + CCCD 0x2902)

  Bridge Envelope Contract (Esp32BridgeEnvelopeV1, newline-terminated NDJSON):
    CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) over:
      v|msgType|bridgeDeviceId|sourceHardware|sequence|sentAtMs|encoding|payload
    For analyzer frames:
      msgType        = "RAW_SERIAL_FRAME"
      sourceHardware = "EKOMILK_RS232_MAX3232"
      encoding       = "UTF8_ASCII"
      payload        = exact 29 ASCII digits captured between '(' and ')'

  NOTE ON WATER DIAGNOSTIC SAMPLES:
    Zero-SNF diagnostic readings (e.g., water tests) are NOT rejected by this
    bridge. Exact 29 ASCII digits are forwarded verbatim so the shared DFarm
    decoder preserves measured zeros and lets collection rules gate transactions.

  OPTIONAL CLASSIC SPP DEBUG MODE:
    BLE NUS is the canonical production transport for both DFarm Android and
    DFarm Collection Web. Dual-mode Classic SPP + BLE uses extra heap/IRAM and
    can be unstable on tight builds; leave DFARM_ENABLE_CLASSIC_SPP_DEBUG=0
    for production. Set to 1 ONLY for bench Serial Bluetooth Terminal debugging.
*/

#include <Arduino.h>
#include <Preferences.h>
#include <esp_system.h>
#if __has_include(<mbedtls/gcm.h>)
#define DFARM_USE_PSA_CRYPTO 0
#include <mbedtls/gcm.h>
#include <mbedtls/platform_util.h>
#include <mbedtls/sha256.h>
#elif __has_include(<psa/crypto.h>)
#define DFARM_USE_PSA_CRYPTO 1
#include <psa/crypto.h>
#include <mbedtls/platform_util.h>
#else
#error "Missing AES-256-GCM implementation (<mbedtls/gcm.h> or <psa/crypto.h>)."
#endif
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "keypad_protocol.h"

#if __has_include(<BLE2902.h>)
#define DFARM_BLE_LEGACY_API 1
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#else
#define DFARM_BLE_LEGACY_API 0
#include <BLE.h>
#endif

#ifndef DFARM_ENABLE_CLASSIC_SPP_DEBUG
#define DFARM_ENABLE_CLASSIC_SPP_DEBUG 0
#endif

#if DFARM_ENABLE_CLASSIC_SPP_DEBUG
#if !defined(CONFIG_BT_ENABLED) || !defined(CONFIG_BLUEDROID_ENABLED) || !defined(CONFIG_BT_SPP_ENABLED)
#error "Classic SPP debug requires original ESP32-WROOM-32 with Bluedroid SPP enabled."
#endif
#include <BluetoothSerial.h>
#endif

// ---------------- Firmware & Bridge Identity ----------------
static constexpr char FIRMWARE_VERSION[] = "dfarm-ekomilk-kam98-ble-1.2.0";
static constexpr char FIRMWARE_CAPABILITIES[] = "KAM98_RX_RO,KEYPAD_GPIO_25_26_27_32,CAL_TICKET_V1_MBEDTLS_GCM";
static constexpr char FIRMWARE_KEYPAD_BUILD[] = "keypad-v2-250ms-ticket-gated";
static constexpr char BLE_DEVICE_NAME[] = "DDFarm-EKOMILK";
static constexpr char CLASSIC_SPP_DEVICE_NAME[] = "DDFarm-EKOMILK-SPP";
static constexpr char SOURCE_HARDWARE[] = "EKOMILK_RS232_MAX3232";
static constexpr char ENCODING_ASCII[] = "UTF8_ASCII";

// Optional override: define DFARM_BRIDGE_DEVICE_ID at compile time to pin a custom ID.
// Otherwise a stable unique ID is derived from the ESP32 base EFuse MAC address.
#ifdef DFARM_BRIDGE_DEVICE_ID
static constexpr char CONFIGURED_BRIDGE_DEVICE_ID[] = DFARM_BRIDGE_DEVICE_ID;
#else
static constexpr char CONFIGURED_BRIDGE_DEVICE_ID[] = "";
#endif

// ---------------- Nordic UART Service (NUS) UUIDs ----------------
static constexpr char NUS_SERVICE_UUID[] = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
static constexpr char NUS_RX_CHAR_UUID[] = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
static constexpr char NUS_TX_CHAR_UUID[] = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

// ---------------- Hardware Serial Configuration ----------------
static constexpr int ANALYZER_RX_PIN = 16;  // ESP32 RX2 <- MAX3232 RXD
static constexpr int ANALYZER_TX_PIN = 17;  // ESP32 TX2 (unused — read-only)
static constexpr uint32_t ANALYZER_BAUD = 2400;
static constexpr uint32_t USB_DEBUG_BAUD = 115200;

// ---------------- Captured KAM98-2A Frame Configuration ----------------
static constexpr size_t KAM98_PAYLOAD_LENGTH = 29;
static constexpr size_t FRAME_BUFFER_SIZE = 48;
static constexpr uint32_t FRAME_TIMEOUT_MS = 3000;
static constexpr uint32_t HEARTBEAT_INTERVAL_MS = 15000;
static constexpr uint32_t DUPLICATE_CONFIRM_INTERVAL_MS = 1500;
static constexpr uint8_t MAX_CONFIRMATIONS_PER_IDENTICAL_FRAME = 2;
static constexpr uint32_t SEQ_PERSIST_STEP = 1000;
static constexpr size_t BLE_MIN_CHUNK_BYTES = 20;
static constexpr size_t BLE_MAX_CHUNK_BYTES = 180;
static constexpr uint32_t BLE_CHUNK_DELAY_MS = 15;

// ---------------- Runtime State ----------------
static HardwareSerial AnalyzerSerial(2);
static Preferences seqPrefs;
#if DFARM_ENABLE_CLASSIC_SPP_DEBUG
static BluetoothSerial SerialBT;
#endif

#if DFARM_BLE_LEGACY_API
static BLEServer* bleServer = nullptr;
static BLECharacteristic* txCharacteristic = nullptr;
static BLECharacteristic* rxCharacteristic = nullptr;
#else
static BLEServer bleServer;
static BLECharacteristic txCharacteristic;
static BLECharacteristic rxCharacteristic;
static volatile uint16_t activePeerMtu = 23;
#endif

static volatile bool bleClientConnected = false;
static volatile uint16_t activeConnId = 0;
static volatile bool shouldRestartAdvertising = false;
static volatile bool clientJustConnected = false;

static char bridgeDeviceId[40] = {0};
static uint32_t sequenceCounter = 0;
static uint32_t lastHeartbeatAtMs = 0;

static char frameBuffer[FRAME_BUFFER_SIZE];
static size_t frameLength = 0;
static bool collectingFrame = false;
static bool frameOverflowed = false;
static uint32_t lastFrameByteAtMs = 0;

static char lastForwardedPayload[KAM98_PAYLOAD_LENGTH + 1] = {0};
static uint32_t lastForwardedAtMs = 0;
static uint8_t identicalForwardCount = 0;

static uint32_t totalBytesReceived = 0;
static uint32_t validFramesReceived = 0;
static uint32_t rejectedFramesCount = 0;
static uint32_t envelopesSentCount = 0;

// ---------------- Isolated Keypad GPIO & Authenticated Ticket Runtime State ----------------
static portMUX_TYPE keypadMux = portMUX_INITIALIZER_UNLOCKED;
static dfarm_keypad::KeypadControllerState keypadController;
static char keypadRxStaging[dfarm_keypad::MAX_CAL_FRAME_BYTES + 4] = {0};
static size_t keypadRxStagingLen = 0;
static bool keypadRxPending = false;
static bool keypadRxOverflowed = false;
static bool keypadRxBusyDrop = false;
static volatile bool calAbortRequested = false;
static volatile uint32_t calAbortSeq = 0U;
static uint32_t keypadAckSentCount = 0;
static uint32_t keypadRejectedCount = 0;
static uint32_t lastKeypadErrEmitAtMs = 0;
static constexpr uint32_t KEYPAD_ERR_THROTTLE_MS = 200;

// Device-specific execution-ticket security material loaded from NVS `dfarm-sec`.
// ZERO hardcoded default keys. Automatic execution stays rejected unless explicitly provisioned.
static bool hasDeviceTicketKey = false;
static uint8_t deviceTicketKey[32] = {0};
static char deviceTicketKeyId[dfarm_keypad::TICKET_KEY_ID_LEN + 1] = {0};
static char boundOrganizationId[dfarm_keypad::MAX_ID_FIELD_LEN + 1] = {0};
static char boundCenterId[dfarm_keypad::MAX_ID_FIELD_LEN + 1] = {0};
static uint32_t lastAcceptedCalSeq = 0;
static dfarm_keypad::CalibNonceState activeCalNonce;
static dfarm_keypad::TicketReassembler calReassembler;
static dfarm_keypad::OemSequenceExecutor oemExecutor;
static bool autoPulseActive = false;
static int autoPulsePin = -1;
static uint32_t autoPulseTicketSeq = 0U;
static uint32_t autoPulseStartedAtMs = 0U;
static uint32_t autoPulseDurationMs = dfarm_keypad::PULSE_DURATION_MS;

static void forceAllKeypadPinsLow() {
  digitalWrite(dfarm_keypad::GPIO_MODE, LOW);
  digitalWrite(dfarm_keypad::GPIO_UP, LOW);
  digitalWrite(dfarm_keypad::GPIO_DOWN, LOW);
  digitalWrite(dfarm_keypad::GPIO_OK, LOW);
}

static void initKeypadGpiosSafeLow() {
  // Drive output latch LOW before enabling OUTPUT direction to prevent boot glitches.
  forceAllKeypadPinsLow();
  pinMode(dfarm_keypad::GPIO_MODE, OUTPUT);
  pinMode(dfarm_keypad::GPIO_UP, OUTPUT);
  pinMode(dfarm_keypad::GPIO_DOWN, OUTPUT);
  pinMode(dfarm_keypad::GPIO_OK, OUTPUT);
  forceAllKeypadPinsLow();
}

static void safeResetKeypadState() {
  portENTER_CRITICAL(&keypadMux);
  keypadRxPending = false;
  keypadRxOverflowed = false;
  keypadRxBusyDrop = false;
  calAbortRequested = false;
  calAbortSeq = 0U;
  keypadRxStagingLen = 0;
  dfarm_keypad::secureZeroize(keypadRxStaging, sizeof(keypadRxStaging));
  portEXIT_CRITICAL(&keypadMux);
  activeCalNonce.clear();
  calReassembler.reset();
  oemExecutor.reset();
  autoPulseActive = false;
  autoPulsePin = -1;
  autoPulseTicketSeq = 0U;
  autoPulseStartedAtMs = 0U;
  keypadController.abortPulse();
  forceAllKeypadPinsLow();
}

static bool computeKeyIdFromBytes(const uint8_t keyBytes[32], char outKeyId[dfarm_keypad::TICKET_KEY_ID_LEN + 1]) {
  uint8_t digest[32] = {0};
  bool ok = false;
#if DFARM_USE_PSA_CRYPTO
  if (psa_crypto_init() == PSA_SUCCESS) {
    size_t digestLen = 0;
    if (psa_hash_compute(PSA_ALG_SHA_256, keyBytes, 32U, digest, sizeof(digest), &digestLen) == PSA_SUCCESS &&
        digestLen == 32U) {
      ok = true;
    }
  }
#else
  if (mbedtls_sha256(keyBytes, 32U, digest, 0) == 0) {
    ok = true;
  }
#endif
  if (!ok) {
    mbedtls_platform_zeroize(digest, sizeof(digest));
    return false;
  }
  snprintf(
    outKeyId,
    dfarm_keypad::TICKET_KEY_ID_LEN + 1U,
    "%02X%02X%02X%02X",
    static_cast<unsigned>(digest[0]),
    static_cast<unsigned>(digest[1]),
    static_cast<unsigned>(digest[2]),
    static_cast<unsigned>(digest[3])
  );
  mbedtls_platform_zeroize(digest, sizeof(digest));
  return true;
}

static void loadDeviceTicketSecurityFromNvs() {
  hasDeviceTicketKey = false;
  mbedtls_platform_zeroize(deviceTicketKey, sizeof(deviceTicketKey));
  deviceTicketKeyId[0] = '\0';
  boundOrganizationId[0] = '\0';
  boundCenterId[0] = '\0';

  if (seqPrefs.begin("dfarm-ekm", true)) {
    lastAcceptedCalSeq = seqPrefs.getULong("calSeq", 0);
    seqPrefs.end();
  }

  Preferences secPrefs;
  if (!secPrefs.begin("dfarm-sec", true)) {
    return;
  }
  const size_t keyLen = secPrefs.getBytesLength("key");
  String keyIdStr = secPrefs.getString("keyId", "");
  String orgStr = secPrefs.getString("org", "");
  String ctrStr = secPrefs.getString("ctr", "");
  if (
    keyLen == sizeof(deviceTicketKey) &&
    keyIdStr.length() == dfarm_keypad::TICKET_KEY_ID_LEN &&
    dfarm_keypad::isValidHexString(keyIdStr.c_str(), dfarm_keypad::TICKET_KEY_ID_LEN) &&
    orgStr.length() > 0 && orgStr.length() <= dfarm_keypad::MAX_ID_FIELD_LEN &&
    ctrStr.length() > 0 && ctrStr.length() <= dfarm_keypad::MAX_ID_FIELD_LEN
  ) {
    uint8_t candidateKey[32] = {0};
    const size_t readLen = secPrefs.getBytes("key", candidateKey, sizeof(candidateKey));
    char normalizedKeyId[dfarm_keypad::TICKET_KEY_ID_LEN + 1] = {0};
    char derivedKeyId[dfarm_keypad::TICKET_KEY_ID_LEN + 1] = {0};
    dfarm_keypad::normalizeHexUpper(keyIdStr.c_str(), normalizedKeyId, dfarm_keypad::TICKET_KEY_ID_LEN);

    const bool keyIntegrityOk =
      readLen == sizeof(candidateKey) &&
      !dfarm_keypad::isAllZeroBytes(candidateKey, sizeof(candidateKey)) &&
      computeKeyIdFromBytes(candidateKey, derivedKeyId) &&
      strcmp(normalizedKeyId, derivedKeyId) == 0;

    if (keyIntegrityOk) {
      memcpy(deviceTicketKey, candidateKey, sizeof(deviceTicketKey));
      memcpy(deviceTicketKeyId, normalizedKeyId, sizeof(deviceTicketKeyId));
      strncpy(boundOrganizationId, orgStr.c_str(), dfarm_keypad::MAX_ID_FIELD_LEN);
      boundOrganizationId[dfarm_keypad::MAX_ID_FIELD_LEN] = '\0';
      strncpy(boundCenterId, ctrStr.c_str(), dfarm_keypad::MAX_ID_FIELD_LEN);
      boundCenterId[dfarm_keypad::MAX_ID_FIELD_LEN] = '\0';
      hasDeviceTicketKey = true;
    } else {
      Serial.println(F("WARNING: NVS dfarm-sec key failed integrity/keyId SHA-256 verification; refusing to trust."));
    }
    mbedtls_platform_zeroize(candidateKey, sizeof(candidateKey));
  }
  secPrefs.end();
}

static void persistLastCalSeq(uint32_t seq) {
  lastAcceptedCalSeq = seq;
  if (seqPrefs.begin("dfarm-ekm", false)) {
    seqPrefs.putULong("calSeq", seq);
    seqPrefs.end();
  }
}

static void emitCalStage(uint32_t ticketSeq, const char* stage, const char* detail) {
  char payload[128];
  const int n = dfarm_keypad::formatCalStagePayload(payload, sizeof(payload), ticketSeq, stage, detail);
  if (n > 0 && static_cast<size_t>(n) < sizeof(payload)) {
    Serial.printf("CAL STAGE: %s\n", payload);
    publishEnvelope("DIAGNOSTICS", payload);
  }
}

static void emitCalDone(uint32_t ticketSeq, const char* confirmedVal, uint32_t cmdCount) {
  char payload[128];
  const int n = dfarm_keypad::formatCalDonePayload(payload, sizeof(payload), ticketSeq, confirmedVal, cmdCount);
  if (n > 0 && static_cast<size_t>(n) < sizeof(payload)) {
    Serial.printf("CAL DONE: %s\n", payload);
    publishEnvelope("DIAGNOSTICS", payload);
  }
}

static void emitCalError(uint32_t ticketSeq, const char* stage, const char* reason) {
  char payload[128];
  const int n = dfarm_keypad::formatCalErrPayload(payload, sizeof(payload), ticketSeq, stage, reason);
  if (n > 0 && static_cast<size_t>(n) < sizeof(payload)) {
    Serial.printf("CAL ERR: %s\n", payload);
    publishEnvelope("DIAGNOSTICS", payload);
  }
}

static void processCalCommit(uint32_t commitSeq) {
  forceAllKeypadPinsLow();
  if (oemExecutor.isActive() || autoPulseActive || keypadController.pulsing) {
    calReassembler.reset();
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "BUSY");
    return;
  }
  emitCalStage(commitSeq, "TICKET_RECEIVED", "OK");

  char nonceHex[dfarm_keypad::TICKET_NONCE_HEX_LEN + 1] = {0};
  const bool nonceValid = activeCalNonce.consume(millis(), nonceHex);

  if (!nonceValid) {
    calReassembler.reset();
    mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "NONCE_EXPIRED_OR_MISSING");
    return;
  }
  if (!hasDeviceTicketKey) {
    calReassembler.reset();
    mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "TICKET_KEY_NOT_PROVISIONED");
    return;
  }
  if (commitSeq <= lastAcceptedCalSeq) {
    calReassembler.reset();
    mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "DUPLICATE_OR_REPLAY");
    return;
  }
  if (!calReassembler.verifyComplete(commitSeq)) {
    calReassembler.reset();
    mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
    emitCalError(commitSeq, "TRANSFERRING_TICKET", "TICKET_CRC_OR_LENGTH_INVALID");
    return;
  }

  dfarm_keypad::ParsedCalEnvelope env = dfarm_keypad::parseCalTicketEnvelope(
    calReassembler.buffer,
    calReassembler.receivedLen
  );
  calReassembler.reset();

  if (!env.valid || env.ticketSeq != commitSeq) {
    env.wipe();
    mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "TICKET_FORMAT_INVALID");
    return;
  }
  if (strcmp(env.keyId, deviceTicketKeyId) != 0) {
    env.wipe();
    mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "TICKET_KEY_ID_MISMATCH");
    return;
  }

  char aad[256] = {0};
  const int aadLen = dfarm_keypad::buildCalibAad(
    aad,
    sizeof(aad),
    bridgeDeviceId,
    boundOrganizationId,
    boundCenterId,
    commitSeq,
    deviceTicketKeyId,
    nonceHex
  );
  mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
  if (aadLen <= 0 || static_cast<size_t>(aadLen) >= sizeof(aad)) {
    env.wipe();
    mbedtls_platform_zeroize(aad, sizeof(aad));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "TICKET_AAD_OVERFLOW");
    return;
  }

  uint8_t plainBuf[dfarm_keypad::MAX_TICKET_CIPHER_BYTES + 1] = {0};
  int gcmRes = -1;
#if DFARM_USE_PSA_CRYPTO
  // ESP32 Arduino 4.x uses TF-PSA-Crypto (PSA AEAD expects ciphertext || 16-byte tag concatenated).
  if (psa_crypto_init() == PSA_SUCCESS) {
    psa_key_attributes_t attrs = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_usage_flags(&attrs, PSA_KEY_USAGE_DECRYPT);
    psa_set_key_algorithm(&attrs, PSA_ALG_GCM);
    psa_set_key_type(&attrs, PSA_KEY_TYPE_AES);
    psa_set_key_bits(&attrs, 256);
    mbedtls_svc_key_id_t keyHandle = MBEDTLS_SVC_KEY_ID_INIT;
    if (psa_import_key(&attrs, deviceTicketKey, sizeof(deviceTicketKey), &keyHandle) == PSA_SUCCESS) {
      uint8_t ctAndTag[dfarm_keypad::MAX_TICKET_CIPHER_BYTES + dfarm_keypad::TICKET_TAG_BYTES] = {0};
      memcpy(ctAndTag, env.ciphertext, env.cipherLen);
      memcpy(ctAndTag + env.cipherLen, env.tag, dfarm_keypad::TICKET_TAG_BYTES);
      size_t outPlainLen = 0;
      const psa_status_t st = psa_aead_decrypt(
        keyHandle,
        PSA_ALG_GCM,
        env.iv,
        dfarm_keypad::TICKET_IV_BYTES,
        reinterpret_cast<const uint8_t*>(aad),
        static_cast<size_t>(aadLen),
        ctAndTag,
        env.cipherLen + dfarm_keypad::TICKET_TAG_BYTES,
        plainBuf,
        dfarm_keypad::MAX_TICKET_CIPHER_BYTES,
        &outPlainLen
      );
      mbedtls_platform_zeroize(ctAndTag, sizeof(ctAndTag));
      psa_destroy_key(keyHandle);
      if (st == PSA_SUCCESS && outPlainLen == env.cipherLen) {
        gcmRes = 0;
      }
    }
    psa_reset_key_attributes(&attrs);
  }
#else
  mbedtls_gcm_context gcm;
  mbedtls_gcm_init(&gcm);
  gcmRes = mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, deviceTicketKey, 256);
  if (gcmRes == 0) {
    gcmRes = mbedtls_gcm_auth_decrypt(
      &gcm,
      env.cipherLen,
      env.iv,
      dfarm_keypad::TICKET_IV_BYTES,
      reinterpret_cast<const uint8_t*>(aad),
      static_cast<size_t>(aadLen),
      env.tag,
      dfarm_keypad::TICKET_TAG_BYTES,
      env.ciphertext,
      plainBuf
    );
  }
  mbedtls_gcm_free(&gcm);
#endif
  mbedtls_platform_zeroize(aad, sizeof(aad));
  env.wipe();

  if (gcmRes != 0) {
    mbedtls_platform_zeroize(plainBuf, sizeof(plainBuf));
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "TICKET_AUTH_DECRYPT_FAILED");
    return;
  }
  plainBuf[env.cipherLen < sizeof(plainBuf) ? env.cipherLen : (sizeof(plainBuf) - 1)] = '\0';

  dfarm_keypad::DecryptedCalTicket ticket = dfarm_keypad::parseDecryptedTicketJson(
    reinterpret_cast<const char*>(plainBuf)
  );
  // Plaintext JSON buffer zeroed immediately after parsing.
  mbedtls_platform_zeroize(plainBuf, sizeof(plainBuf));

  if (
    !ticket.valid ||
    ticket.ticketSeq != commitSeq ||
    strcmp(ticket.orgId, boundOrganizationId) != 0 ||
    strcmp(ticket.centerId, boundCenterId) != 0 ||
    strcmp(ticket.deviceId, bridgeDeviceId) != 0
  ) {
    ticket.wipe();
    emitCalError(commitSeq, "AWAITING_DEVICE_AUTH", "TICKET_SCOPE_MISMATCH");
    return;
  }

  // Persist monotonic sequence to prevent replay across reboots.
  persistLastCalSeq(commitSeq);
  emitCalStage(commitSeq, "AUTH_PASSED", "OK");

  // HARDWARE_SEQUENCE_NOT_VERIFIED gate:
  // Refuse automatic keypad execution until physical bench verification populates
  // the verified OEM sequence table in firmware.
  const dfarm_keypad::VerifiedOemSequence* seqDef = dfarm_keypad::findVerifiedOemSequence(
    ticket.profileId,
    ticket.parameterId
  );
  if (seqDef == nullptr || !seqDef->physicallyVerified) {
    ticket.wipe();
    forceAllKeypadPinsLow();
    emitCalError(commitSeq, "NAVIGATING_PARAMETER", "HARDWARE_SEQUENCE_NOT_VERIFIED");
    return;
  }

  emitCalStage(commitSeq, "PROFILE_VERIFIED", seqDef->profileId);

  const char* startFailStage = "NAVIGATING_PARAMETER";
  const char* startFailReason = "HARDWARE_SEQUENCE_NOT_VERIFIED";
  // No verified passcode digit-entry encoding exists yet; pass nullptr so ENTER_PASSCODE_SLOT
  // fails closed with PASSCODE_ENTRY_UNVERIFIED instead of guessing button presses.
  const bool started = oemExecutor.start(
    ticket,
    seqDef,
    millis(),
    nullptr,
    &startFailStage,
    &startFailReason
  );

  // Wipe passcodes immediately after sequence expansion / rejection.
  ticket.wipe();

  if (!started) {
    forceAllKeypadPinsLow();
    emitCalError(commitSeq, startFailStage, startFailReason);
    return;
  }
}

static void pollOemSequenceExecutor() {
  const uint32_t nowMs = millis();

  if (autoPulseActive) {
    if (static_cast<uint32_t>(nowMs - autoPulseStartedAtMs) >= autoPulseDurationMs) {
      if (autoPulsePin >= 0) {
        digitalWrite(autoPulsePin, LOW);
      }
      forceAllKeypadPinsLow();
      const uint32_t finishedSeq = autoPulseTicketSeq;
      autoPulseActive = false;
      autoPulsePin = -1;
      autoPulseTicketSeq = 0U;
      autoPulseStartedAtMs = 0U;
      oemExecutor.onKeypadActionResult(finishedSeq, true, nowMs);
    }
    return;
  }

  if (!oemExecutor.isActive()) return;

  const dfarm_keypad::OemExecEvent ev = oemExecutor.poll(nowMs);
  switch (ev.kind) {
    case dfarm_keypad::OemExecEventKind::NONE:
      break;
    case dfarm_keypad::OemExecEventKind::STAGE:
      emitCalStage(ev.ticketSeq, ev.stage, ev.detail);
      break;
    case dfarm_keypad::OemExecEventKind::PULSE_KEY: {
      const int pin = dfarm_keypad::keyToGpio(ev.key);
      if (pin < 0) {
        forceAllKeypadPinsLow();
        oemExecutor.onKeypadActionResult(ev.ticketSeq, false, nowMs, "INVALID_GPIO_KEY");
        break;
      }
      forceAllKeypadPinsLow();
      digitalWrite(pin, HIGH);
      autoPulseActive = true;
      autoPulsePin = pin;
      autoPulseTicketSeq = ev.ticketSeq;
      autoPulseStartedAtMs = nowMs;
      autoPulseDurationMs = ev.pulseDurationMs;
      break;
    }
    case dfarm_keypad::OemExecEventKind::NEED_LCD_CONFIRM:
      // No physical analyzer LCD readback is available on this hardware revision (UART GPIO17 is read-only).
      // Fail closed rather than fabricating calibration success.
      oemExecutor.onLcdConfirmation(ev.ticketSeq, nullptr, nowMs);
      break;
    case dfarm_keypad::OemExecEventKind::COMPLETED:
      forceAllKeypadPinsLow();
      emitCalDone(ev.ticketSeq, ev.confirmedValueRaw, ev.keyCommandCount);
      break;
    case dfarm_keypad::OemExecEventKind::FAILED:
      forceAllKeypadPinsLow();
      emitCalError(ev.ticketSeq, ev.stage, ev.detail);
      break;
  }
}

static void handleCalWireCommand(const char* cmd, size_t len) {
  const dfarm_keypad::ParsedCalWire parsed = dfarm_keypad::parseCalWireCommand(cmd, len);
  if (!parsed.valid) {
    emitCalError(0U, "TRANSFERRING_TICKET", "MALFORMED_CAL_FRAME");
    return;
  }

  switch (parsed.type) {
    case dfarm_keypad::CalWireType::CAL_NONCE: {
      uint8_t rnd[16] = {0};
      esp_fill_random(rnd, sizeof(rnd));
      char nonceHex[dfarm_keypad::TICKET_NONCE_HEX_LEN + 1] = {0};
      for (size_t i = 0; i < sizeof(rnd); ++i) {
        snprintf(nonceHex + i * 2U, 3U, "%02X", static_cast<unsigned>(rnd[i]));
      }
      mbedtls_platform_zeroize(rnd, sizeof(rnd));
      activeCalNonce.set(nonceHex, millis());
      char payload[160];
      const int n = dfarm_keypad::formatCalNoncePayload(
        payload,
        sizeof(payload),
        nonceHex,
        lastAcceptedCalSeq,
        hasDeviceTicketKey ? deviceTicketKeyId : "NONE",
        "CAL_TICKET_V1,CAL_TICKET_V1_MBEDTLS_GCM"
      );
      mbedtls_platform_zeroize(nonceHex, sizeof(nonceHex));
      if (n > 0 && static_cast<size_t>(n) < sizeof(payload)) {
        publishEnvelope("DIAGNOSTICS", payload);
      }
      break;
    }
    case dfarm_keypad::CalWireType::CAL_ABORT: {
      safeResetKeypadState();
      emitCalError(parsed.ticketSeq, "ABORTED", "ABORTED_BY_OPERATOR");
      break;
    }
    case dfarm_keypad::CalWireType::CAL_BEGIN: {
      if (!calReassembler.begin(parsed.ticketSeq, parsed.totalLen, parsed.expectedCrc)) {
        emitCalError(parsed.ticketSeq, "TRANSFERRING_TICKET", "TICKET_BEGIN_INVALID");
      }
      break;
    }
    case dfarm_keypad::CalWireType::CAL_DATA: {
      if (!calReassembler.append(parsed.ticketSeq, parsed.offset, parsed.chunk, parsed.chunkLen)) {
        emitCalError(parsed.ticketSeq, "TRANSFERRING_TICKET", "TICKET_DATA_INVALID");
      }
      break;
    }
    case dfarm_keypad::CalWireType::CAL_COMMIT: {
      processCalCommit(parsed.ticketSeq);
      break;
    }
    default:
      emitCalError(0U, "TRANSFERRING_TICKET", "UNSUPPORTED_CAL_FRAME");
      break;
  }
}

// Called from BLE RX callback context: NO delay(), NO GPIO writes, NO AnalyzerSerial access.
static void enqueueKeypadRxBytes(const uint8_t* data, size_t len) {
  if (data == nullptr || len == 0) return;
  uint32_t abortSeq = 0U;
  if (dfarm_keypad::isCalAbortWire(reinterpret_cast<const char*>(data), len, &abortSeq)) {
    portENTER_CRITICAL(&keypadMux);
    calAbortRequested = true;
    calAbortSeq = abortSeq;
    portEXIT_CRITICAL(&keypadMux);
    return;
  }
  portENTER_CRITICAL(&keypadMux);
  if (keypadRxPending || keypadController.pulsing || autoPulseActive || oemExecutor.isActive()) {
    keypadRxBusyDrop = true;
    portEXIT_CRITICAL(&keypadMux);
    return;
  }
  if (len > dfarm_keypad::MAX_CAL_FRAME_BYTES + 2) {
    keypadRxOverflowed = true;
    keypadRxPending = true;
    keypadRxStagingLen = 0;
    keypadRxStaging[0] = '\0';
    portEXIT_CRITICAL(&keypadMux);
    return;
  }
  memcpy(keypadRxStaging, data, len);
  keypadRxStagingLen = len;
  keypadRxStaging[len] = '\0';
  keypadRxOverflowed = false;
  keypadRxPending = true;
  portEXIT_CRITICAL(&keypadMux);
}

// ---------------- Helpers ----------------
static void initBridgeDeviceId() {
  if (CONFIGURED_BRIDGE_DEVICE_ID[0] != '\0') {
    strncpy(bridgeDeviceId, CONFIGURED_BRIDGE_DEVICE_ID, sizeof(bridgeDeviceId) - 1);
    bridgeDeviceId[sizeof(bridgeDeviceId) - 1] = '\0';
    return;
  }
  const uint64_t mac = ESP.getEfuseMac();
  // Format stable per-chip identifier matching standard 48-bit MAC hex ordering
  snprintf(
    bridgeDeviceId,
    sizeof(bridgeDeviceId),
    "DFARM-ESP32-%02X%02X%02X%02X%02X%02X",
    static_cast<unsigned>((mac >> 0) & 0xFF),
    static_cast<unsigned>((mac >> 8) & 0xFF),
    static_cast<unsigned>((mac >> 16) & 0xFF),
    static_cast<unsigned>((mac >> 24) & 0xFF),
    static_cast<unsigned>((mac >> 32) & 0xFF),
    static_cast<unsigned>((mac >> 40) & 0xFF)
  );
}

static void initMonotonicSequenceCounter() {
  // Advance base by SEQ_PERSIST_STEP each boot so sequence remains strictly monotonic
  // across ESP32 power cycles without wearing flash on every frame.
  if (seqPrefs.begin("dfarm-ekm", false)) {
    const uint32_t storedBase = seqPrefs.getULong("seqBase", 0);
    const uint32_t nextBase = storedBase + SEQ_PERSIST_STEP;
    seqPrefs.putULong("seqBase", nextBase);
    seqPrefs.end();
    sequenceCounter = storedBase;
  } else {
    sequenceCounter = 0;
  }
}

static uint32_t nextSequence() {
  ++sequenceCounter;
  return sequenceCounter;
}

static bool isAllAsciiDigits(const char* value, size_t len) {
  for (size_t i = 0; i < len; ++i) {
    if (value[i] < '0' || value[i] > '9') return false;
  }
  return true;
}

/**
 * Exact CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF).
 * Matches @dfarm/shared-types computeCrc16Ccitt() bit-for-bit.
 */
static uint16_t computeCrc16CcittFalse(const char* data, size_t len) {
  uint16_t crc = 0xFFFFU;
  for (size_t i = 0; i < len; ++i) {
    crc ^= static_cast<uint16_t>(static_cast<uint8_t>(data[i])) << 8;
    for (uint8_t bit = 0; bit < 8; ++bit) {
      if ((crc & 0x8000U) != 0U) {
        crc = static_cast<uint16_t>((crc << 1) ^ 0x1021U);
      } else {
        crc = static_cast<uint16_t>(crc << 1);
      }
    }
  }
  return crc;
}

static size_t resolveSafeBleChunkSize() {
#if DFARM_BLE_LEGACY_API
  if (!bleServer || !bleClientConnected) return BLE_MIN_CHUNK_BYTES;
  const uint16_t peerMtu = bleServer->getPeerMTU(activeConnId);
#else
  if (!bleClientConnected) return BLE_MIN_CHUNK_BYTES;
  const uint16_t peerMtu = activePeerMtu;
#endif
  if (peerMtu <= 23) return BLE_MIN_CHUNK_BYTES;
  const size_t usable = static_cast<size_t>(peerMtu - 3);
  if (usable < BLE_MIN_CHUNK_BYTES) return BLE_MIN_CHUNK_BYTES;
  if (usable > BLE_MAX_CHUNK_BYTES) return BLE_MAX_CHUNK_BYTES;
  return usable;
}

static void sendBleNotificationChunked(const char* text, size_t len) {
#if DFARM_BLE_LEGACY_API
  if (!bleClientConnected || !txCharacteristic || len == 0) return;
#else
  if (!bleClientConnected || !txCharacteristic || len == 0 || txCharacteristic.getSubscribedCount() == 0) return;
#endif

  const size_t chunkSize = resolveSafeBleChunkSize();
  size_t offset = 0;
  while (offset < len && bleClientConnected) {
    size_t remaining = len - offset;
    size_t sendLen = remaining > chunkSize ? chunkSize : remaining;
#if DFARM_BLE_LEGACY_API
    txCharacteristic->setValue(
      reinterpret_cast<uint8_t*>(const_cast<char*>(text + offset)),
      sendLen
    );
    txCharacteristic->notify();
#else
    txCharacteristic.setValue(
      reinterpret_cast<const uint8_t*>(text + offset),
      sendLen
    );
    txCharacteristic.notify();
#endif
    offset += sendLen;
    if (offset < len) {
      delay(BLE_CHUNK_DELAY_MS);
    }
  }
}

static void publishEnvelope(const char* msgType, const char* payload) {
  const uint32_t seq = nextSequence();
  const unsigned long sentAtMs = millis();

  // Canonical CRC input matches buildCanonicalBridgeCrcInput() in esp32Bridge.ts:
  // v|msgType|bridgeDeviceId|sourceHardware|sequence|sentAtMs|encoding|payload
  char crcInput[256];
  const int crcInputLen = snprintf(
    crcInput,
    sizeof(crcInput),
    "1|%s|%s|%s|%lu|%lu|%s|%s",
    msgType,
    bridgeDeviceId,
    SOURCE_HARDWARE,
    static_cast<unsigned long>(seq),
    sentAtMs,
    ENCODING_ASCII,
    payload
  );
  if (crcInputLen <= 0 || static_cast<size_t>(crcInputLen) >= sizeof(crcInput)) {
    Serial.println(F("ERROR: Canonical CRC input buffer overflow; envelope dropped."));
    return;
  }

  const uint16_t crc = computeCrc16CcittFalse(crcInput, static_cast<size_t>(crcInputLen));

  // Newline-terminated Esp32BridgeEnvelopeV1 JSON frame (pure ASCII, no alteration of payload)
  char json[480];
  const int jsonLen = snprintf(
    json,
    sizeof(json),
    "{\"v\":1,\"msgType\":\"%s\",\"bridgeDeviceId\":\"%s\","
    "\"sourceHardware\":\"%s\",\"sequence\":%lu,\"sentAtMs\":%lu,"
    "\"firmwareVersion\":\"%s\",\"baudRate\":%lu,\"encoding\":\"%s\","
    "\"payload\":\"%s\",\"crc16Ccitt\":\"%04X\"}\n",
    msgType,
    bridgeDeviceId,
    SOURCE_HARDWARE,
    static_cast<unsigned long>(seq),
    sentAtMs,
    FIRMWARE_VERSION,
    static_cast<unsigned long>(ANALYZER_BAUD),
    ENCODING_ASCII,
    payload,
    static_cast<unsigned>(crc)
  );
  if (jsonLen <= 0 || static_cast<size_t>(jsonLen) >= sizeof(json)) {
    Serial.println(F("ERROR: JSON envelope buffer overflow; envelope dropped."));
    return;
  }

  Serial.print(F("TX ENVELOPE: "));
  Serial.print(json);

#if DFARM_ENABLE_CLASSIC_SPP_DEBUG
  if (SerialBT.hasClient()) {
    SerialBT.print(json);
  }
#endif

  if (bleClientConnected) {
    sendBleNotificationChunked(json, static_cast<size_t>(jsonLen));
    ++envelopesSentCount;
  }
}

static void handleCompletedAnalyzerFrame() {
  frameBuffer[frameLength] = '\0';

  if (frameOverflowed || frameLength != KAM98_PAYLOAD_LENGTH) {
    ++rejectedFramesCount;
    Serial.printf(
      "REJECTED FRAME (invalid length=%u, expected=%u): (%s)\n",
      static_cast<unsigned>(frameLength),
      static_cast<unsigned>(KAM98_PAYLOAD_LENGTH),
      frameBuffer
    );
    return;
  }

  if (!isAllAsciiDigits(frameBuffer, KAM98_PAYLOAD_LENGTH)) {
    ++rejectedFramesCount;
    Serial.printf("REJECTED FRAME (non-digit payload): (%s)\n", frameBuffer);
    return;
  }

  ++validFramesReceived;
  const uint32_t nowMs = millis();
  const bool sameAsLast = (strcmp(frameBuffer, lastForwardedPayload) == 0);

  if (sameAsLast) {
    // Allow up to 2 spaced confirmation sends so the shared decoder reaches
    // CONSECUTIVE_MATCH stability (count=2) without flooding BLE notifications.
    if (identicalForwardCount >= MAX_CONFIRMATIONS_PER_IDENTICAL_FRAME) {
      return;
    }
    if ((nowMs - lastForwardedAtMs) < DUPLICATE_CONFIRM_INTERVAL_MS) {
      return;
    }
    ++identicalForwardCount;
  } else {
    strncpy(lastForwardedPayload, frameBuffer, KAM98_PAYLOAD_LENGTH);
    lastForwardedPayload[KAM98_PAYLOAD_LENGTH] = '\0';
    identicalForwardCount = 1;
  }

  lastForwardedAtMs = nowMs;
  publishEnvelope("RAW_SERIAL_FRAME", frameBuffer);
}

static void pollAnalyzerUart() {
  while (AnalyzerSerial.available() > 0) {
    const int incoming = AnalyzerSerial.read();
    if (incoming < 0) break;

    ++totalBytesReceived;
    const char ch = static_cast<char>(incoming);
    lastFrameByteAtMs = millis();

    if (ch == '(') {
      collectingFrame = true;
      frameOverflowed = false;
      frameLength = 0;
      frameBuffer[0] = '\0';
      continue;
    }

    if (!collectingFrame) {
      continue;
    }

    if (ch == ')') {
      collectingFrame = false;
      handleCompletedAnalyzerFrame();
      frameLength = 0;
      frameOverflowed = false;
      continue;
    }

    if (frameLength < FRAME_BUFFER_SIZE - 1) {
      frameBuffer[frameLength++] = ch;
    } else {
      frameOverflowed = true;
    }
  }

  if (collectingFrame && (millis() - lastFrameByteAtMs > FRAME_TIMEOUT_MS)) {
    ++rejectedFramesCount;
    Serial.println(F("WARNING: Incomplete KAM98-2A frame timed out; discarded."));
    collectingFrame = false;
    frameOverflowed = false;
    frameLength = 0;
  }
}

static void emitKeypadErrorThrottled(
  uint32_t commandId,
  dfarm_keypad::KeypadKey key,
  dfarm_keypad::ParseError err
) {
  ++keypadRejectedCount;
  const uint32_t nowMs = millis();
  if ((nowMs - lastKeypadErrEmitAtMs) < KEYPAD_ERR_THROTTLE_MS) {
    return;
  }
  lastKeypadErrEmitAtMs = nowMs;
  char errPayload[96];
  const int n = dfarm_keypad::formatErrorPayload(errPayload, sizeof(errPayload), commandId, key, err);
  if (n > 0 && static_cast<size_t>(n) < sizeof(errPayload)) {
    Serial.printf("KEYPAD REJECT: %s\n", errPayload);
    publishEnvelope("DIAGNOSTICS", errPayload);
  }
}

static void pollKeypadController() {
  // 0. Fast-path operator abort takes precedence over active pulse or sequence execution.
  bool doAbort = false;
  uint32_t abortTicketSeq = 0U;
  portENTER_CRITICAL(&keypadMux);
  if (calAbortRequested) {
    doAbort = true;
    abortTicketSeq = calAbortSeq;
    calAbortRequested = false;
    calAbortSeq = 0U;
  }
  portEXIT_CRITICAL(&keypadMux);
  if (doAbort) {
    safeResetKeypadState();
    emitCalError(abortTicketSeq, "ABORTED", "ABORTED_BY_OPERATOR");
    return;
  }

  const uint32_t nowMs = millis();

  // 1. Check active manual pulse completion (non-blocking overflow-safe millis() subtraction).
  const dfarm_keypad::CompletionEvent completed = keypadController.poll(nowMs);
  if (completed.ready) {
    digitalWrite(completed.gpioPin, LOW);
    forceAllKeypadPinsLow();
    ++keypadAckSentCount;
    char ackPayload[64];
    const int n = dfarm_keypad::formatAckPayload(
      ackPayload,
      sizeof(ackPayload),
      completed.commandId,
      completed.key
    );
    if (n > 0 && static_cast<size_t>(n) < sizeof(ackPayload)) {
      Serial.printf("KEYPAD ACK: %s (GPIO%d -> LOW)\n", ackPayload, completed.gpioPin);
      publishEnvelope("DIAGNOSTICS", ackPayload);
    }
  }

  // 2. Check if any command was rejected as busy in the BLE RX callback.
  bool hadBusyDrop = false;
  portENTER_CRITICAL(&keypadMux);
  if (keypadRxBusyDrop) {
    hadBusyDrop = true;
    keypadRxBusyDrop = false;
  }
  portEXIT_CRITICAL(&keypadMux);
  if (hadBusyDrop) {
    emitKeypadErrorThrottled(0U, dfarm_keypad::KeypadKey::NONE, dfarm_keypad::ParseError::BUSY);
  }

  // 3. Dequeue one staged RX command (if any) without blocking BLE callbacks.
  bool hasPending = false;
  bool overflowed = false;
  char localCmd[dfarm_keypad::MAX_CAL_FRAME_BYTES + 4] = {0};
  size_t localLen = 0;

  portENTER_CRITICAL(&keypadMux);
  if (keypadRxPending) {
    hasPending = true;
    overflowed = keypadRxOverflowed;
    localLen = keypadRxStagingLen;
    if (!overflowed && localLen > 0) {
      memcpy(localCmd, keypadRxStaging, localLen);
      localCmd[localLen] = '\0';
    }
    keypadRxPending = false;
    keypadRxOverflowed = false;
    keypadRxStagingLen = 0;
    dfarm_keypad::secureZeroize(keypadRxStaging, sizeof(keypadRxStaging));
  }
  portEXIT_CRITICAL(&keypadMux);

  if (!hasPending) return;

  if (overflowed) {
    emitKeypadErrorThrottled(0U, dfarm_keypad::KeypadKey::NONE, dfarm_keypad::ParseError::OVERFLOW_CMD);
    dfarm_keypad::secureZeroize(localCmd, sizeof(localCmd));
    return;
  }

  if (dfarm_keypad::isCalWirePrefix(localCmd, localLen)) {
    handleCalWireCommand(localCmd, localLen);
    dfarm_keypad::secureZeroize(localCmd, sizeof(localCmd));
    return;
  }

  if (oemExecutor.isActive() || autoPulseActive) {
    emitKeypadErrorThrottled(0U, dfarm_keypad::KeypadKey::NONE, dfarm_keypad::ParseError::BUSY);
    dfarm_keypad::secureZeroize(localCmd, sizeof(localCmd));
    return;
  }

  const dfarm_keypad::ParsedCommand parsed = dfarm_keypad::parseCommand(localCmd, localLen);
  dfarm_keypad::secureZeroize(localCmd, sizeof(localCmd));
  if (parsed.error != dfarm_keypad::ParseError::NONE) {
    emitKeypadErrorThrottled(parsed.commandId, parsed.key, parsed.error);
    return;
  }

  int targetPin = -1;
  const dfarm_keypad::ParseError startErr = keypadController.beginPulse(
    parsed.commandId,
    parsed.key,
    millis(),
    &targetPin
  );
  if (startErr != dfarm_keypad::ParseError::NONE || targetPin < 0) {
    emitKeypadErrorThrottled(parsed.commandId, parsed.key, startErr);
    return;
  }

  // Ensure all other keypad pins stay LOW before driving the selected GPIO HIGH.
  forceAllKeypadPinsLow();
  digitalWrite(targetPin, HIGH);
  Serial.printf(
    "KEYPAD PULSE START: id=%lu key=%s GPIO%d=HIGH (%lums)\n",
    static_cast<unsigned long>(parsed.commandId),
    dfarm_keypad::keyToName(parsed.key),
    targetPin,
    static_cast<unsigned long>(dfarm_keypad::PULSE_DURATION_MS)
  );
}

// ---------------- BLE Callbacks & Init ----------------
#if DFARM_BLE_LEGACY_API
class DfarmBleServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* server) override {
    bleClientConnected = true;
    activeConnId = server->getConnId();
    clientJustConnected = true;
    Serial.printf("BLE client connected (connId=%u).\n", static_cast<unsigned>(activeConnId));
  }

  void onDisconnect(BLEServer* /*server*/) override {
    bleClientConnected = false;
    shouldRestartAdvertising = true;
    safeResetKeypadState();
    Serial.println(F("BLE client disconnected; keypad reset LOW, scheduling re-advertising."));
  }
};

class DfarmBleRxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    // STRICT ISOLATION: Never forward BLE RX bytes to AnalyzerSerial (GPIO17).
    // Only validated KEY|<commandId>|<keyName> commands trigger keypad GPIOs in loop().
    const size_t len = pCharacteristic->getLength();
    const uint8_t* data = pCharacteristic->getData();
    if (len == 0 || data == nullptr) return;
    enqueueKeypadRxBytes(data, len);
  }
};

static void initBleNus() {
  BLEDevice::init(BLE_DEVICE_NAME);
  BLEDevice::setMTU(247);

  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new DfarmBleServerCallbacks());

  BLEService* nusService = bleServer->createService(NUS_SERVICE_UUID);

  txCharacteristic = nusService->createCharacteristic(
    NUS_TX_CHAR_UUID,
    BLECharacteristic::PROPERTY_NOTIFY
  );
  txCharacteristic->addDescriptor(new BLE2902());

  rxCharacteristic = nusService->createCharacteristic(
    NUS_RX_CHAR_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  rxCharacteristic->setCallbacks(new DfarmBleRxCallbacks());

  nusService->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(NUS_SERVICE_UUID);
  advertising->setScanResponse(true);
  advertising->setMinPreferred(0x06);  // iOS/Android connection parameter hint
  advertising->setMinPreferred(0x12);
  BLEDevice::startAdvertising();

  Serial.printf("BLE NUS advertising started (legacy core API). Name=%s Service=%s\n",
                BLE_DEVICE_NAME, NUS_SERVICE_UUID);
}

static void restartBleAdvertising() {
  BLEDevice::startAdvertising();
}
#else
static void initBleNus() {
  BTStatus initStatus = BLE.begin(BLE_DEVICE_NAME);
  if (!initStatus) {
    Serial.printf("ERROR: BLE.begin failed (%s)\n", initStatus.toString());
    return;
  }
  BLE.setMTU(247);

  bleServer = BLE.createServer();
  if (!bleServer) {
    Serial.println(F("ERROR: BLE.createServer failed."));
    return;
  }

  bleServer.onConnect([](BLEServer& /*s*/, const BLEConnInfo& conn) {
    bleClientConnected = true;
    activePeerMtu = conn.getMTU();
    clientJustConnected = true;
    Serial.printf("BLE client connected: %s (MTU %u)\n",
                  conn.getAddress().toString().c_str(),
                  static_cast<unsigned>(activePeerMtu));
  });

  bleServer.onMtuChanged([](BLEServer& /*s*/, const BLEConnInfo& /*conn*/, uint16_t mtu) {
    activePeerMtu = mtu;
    Serial.printf("BLE MTU updated: %u\n", static_cast<unsigned>(mtu));
  });

  bleServer.onDisconnect([](BLEServer& /*s*/, const BLEConnInfo& /*conn*/, uint8_t reason) {
    bleClientConnected = false;
    activePeerMtu = 23;
    shouldRestartAdvertising = true;
    safeResetKeypadState();
    Serial.printf("BLE client disconnected (reason=0x%02X); keypad reset LOW, scheduling re-advertising.\n", reason);
  });

  BLEService nusService = bleServer.createService(BLEUUID(NUS_SERVICE_UUID));
  if (!nusService) {
    Serial.println(F("ERROR: Failed creating Nordic UART service."));
    return;
  }

  // ESP32 Arduino 4.x validates properties strictly: ReadOpen requires BLEProperty::Read,
  // so a Notify-only characteristic MUST use BLEPermission::None (CCCD 0x2902 is auto-attached).
  txCharacteristic = nusService.createCharacteristic(
    BLEUUID(NUS_TX_CHAR_UUID),
    BLEProperty::Notify,
    BLEPermission::None
  );
  if (!txCharacteristic) {
    Serial.println(F("ERROR: Failed creating Nordic UART TX characteristic (6e400003)."));
    return;
  }

  rxCharacteristic = nusService.createCharacteristic(
    BLEUUID(NUS_RX_CHAR_UUID),
    BLEProperty::Write | BLEProperty::WriteNR,
    BLEPermission::WriteOpen
  );
  if (!rxCharacteristic) {
    Serial.println(F("ERROR: Failed creating Nordic UART RX characteristic (6e400002)."));
    return;
  }
  rxCharacteristic.onWrite([](BLECharacteristic& chr, const BLEConnInfo& /*conn*/) {
    // STRICT ISOLATION: Never forward BLE RX bytes to AnalyzerSerial (GPIO17).
    // Only validated KEY|<commandId>|<keyName> commands trigger keypad GPIOs in loop().
    size_t len = 0;
    const uint8_t* data = chr.getValue(&len);
    if (len == 0 || data == nullptr) return;
    enqueueKeypadRxBytes(data, len);
  });

  BTStatus startStatus = bleServer.start();
  if (!startStatus) {
    Serial.printf("ERROR: BLE server.start failed (%s)\n", startStatus.toString());
    return;
  }

  BLEAdvertising adv = BLE.getAdvertising();
  adv.addServiceUUID(BLEUUID(NUS_SERVICE_UUID));
  adv.setScanResponse(true);
  BTStatus advStatus = adv.start();
  if (!advStatus) {
    Serial.printf("ERROR: BLE advertising.start failed (%s)\n", advStatus.toString());
    return;
  }

  Serial.printf("BLE NUS TX ready: %s\n", NUS_TX_CHAR_UUID);
  Serial.printf("BLE NUS RX ready: %s\n", NUS_RX_CHAR_UUID);
  Serial.printf("BLE NUS advertising started (ESP32 4.x API). Name=%s Service=%s\n",
                BLE_DEVICE_NAME, NUS_SERVICE_UUID);
}

static void restartBleAdvertising() {
  BLE.startAdvertising();
}
#endif

void setup() {
  // Force every keypad output LOW immediately on boot before serial/BLE init.
  initKeypadGpiosSafeLow();
  safeResetKeypadState();

  Serial.begin(USB_DEBUG_BAUD);
  delay(400);

  initBridgeDeviceId();
  initMonotonicSequenceCounter();
  loadDeviceTicketSecurityFromNvs();

  Serial.println();
  Serial.println(F("================================================="));
  Serial.println(F("DFarm EKOMILK KAM98-2A BLE NUS Bridge Firmware"));
  Serial.printf("Firmware Version : %s\n", FIRMWARE_VERSION);
  Serial.printf("Capabilities     : %s\n", FIRMWARE_CAPABILITIES);
  Serial.printf("Keypad Build     : %s\n", FIRMWARE_KEYPAD_BUILD);
  Serial.printf("Ticket Key       : %s%s\n",
                hasDeviceTicketKey ? "PROVISIONED keyId=" : "NOT_PROVISIONED",
                hasDeviceTicketKey ? deviceTicketKeyId : "");
  Serial.printf("Bridge Device ID : %s\n", bridgeDeviceId);
  Serial.printf("Source Hardware  : %s\n", SOURCE_HARDWARE);
  Serial.printf("Analyzer UART2   : 2400 8N1 (RX=GPIO%d, TX=GPIO%d READ-ONLY)\n",
                ANALYZER_RX_PIN, ANALYZER_TX_PIN);
  Serial.printf("Keypad GPIOs     : MODE=%d UP=%d DOWN=%d OK=%d (ACTIVE HIGH %lums, auto-LOW)\n",
                dfarm_keypad::GPIO_MODE,
                dfarm_keypad::GPIO_UP,
                dfarm_keypad::GPIO_DOWN,
                dfarm_keypad::GPIO_OK,
                static_cast<unsigned long>(dfarm_keypad::PULSE_DURATION_MS));
  Serial.printf("Initial Sequence : %lu\n", static_cast<unsigned long>(sequenceCounter));
  Serial.println(F("UART Calibration : DISABLED (GPIO17 strictly read-only)"));
  Serial.println(F("================================================="));

  // Preserve verified analyzer UART configuration (2400 8N1 on GPIO16/17).
  // No bytes are ever written to AnalyzerSerial.
  AnalyzerSerial.begin(ANALYZER_BAUD, SERIAL_8N1, ANALYZER_RX_PIN, ANALYZER_TX_PIN);

#if DFARM_ENABLE_CLASSIC_SPP_DEBUG
  Serial.println(F("WARNING: Classic SPP debug enabled (dual-mode memory intensive)."));
  Serial.printf("Classic SPP Name : %s\n", CLASSIC_SPP_DEVICE_NAME);
  SerialBT.begin(CLASSIC_SPP_DEVICE_NAME);
#endif

  initBleNus();
  lastHeartbeatAtMs = millis();
  Serial.println(F("Ready. Waiting for EKOMILK '(' + 29 digits + ')' frames & KEY|<id>|<key> commands..."));
}

void loop() {
  pollAnalyzerUart();
  pollKeypadController();
  pollOemSequenceExecutor();

  if (shouldRestartAdvertising && !bleClientConnected) {
    safeResetKeypadState();
    delay(150);
    restartBleAdvertising();
    shouldRestartAdvertising = false;
    Serial.println(F("BLE advertising restarted."));
  }

  if (clientJustConnected && bleClientConnected) {
#if DFARM_BLE_LEGACY_API
    clientJustConnected = false;
    identicalForwardCount = 0;
    lastHeartbeatAtMs = millis();
    publishEnvelope("HEARTBEAT", "OK");
    publishEnvelope("DIAGNOSTICS", "CAP|KAM98_RX_RO,KEYPAD_GPIO_25_26_27_32,CAL_TICKET_V1_MBEDTLS_GCM|keypad-v2-250ms-ticket-gated");
#else
    // Wait until the BLE central finishes subscribing to TX CCCD before sending heartbeat.
    if (txCharacteristic && txCharacteristic.getSubscribedCount() > 0) {
      clientJustConnected = false;
      identicalForwardCount = 0;
      lastHeartbeatAtMs = millis();
      publishEnvelope("HEARTBEAT", "OK");
      publishEnvelope("DIAGNOSTICS", "CAP|KAM98_RX_RO,KEYPAD_GPIO_25_26_27_32,CAL_TICKET_V1_MBEDTLS_GCM|keypad-v2-250ms-ticket-gated");
    }
#endif
  }

  const uint32_t nowMs = millis();
  if ((nowMs - lastHeartbeatAtMs) >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatAtMs = nowMs;
    Serial.printf(
      "STATUS | bytes=%lu valid=%lu rejected=%lu ble=%s sent=%lu seq=%lu keyAck=%lu keyRej=%lu\n",
      static_cast<unsigned long>(totalBytesReceived),
      static_cast<unsigned long>(validFramesReceived),
      static_cast<unsigned long>(rejectedFramesCount),
      bleClientConnected ? "CONNECTED" : "ADVERTISING",
      static_cast<unsigned long>(envelopesSentCount),
      static_cast<unsigned long>(sequenceCounter),
      static_cast<unsigned long>(keypadAckSentCount),
      static_cast<unsigned long>(keypadRejectedCount)
    );
    if (bleClientConnected) {
      publishEnvelope("HEARTBEAT", "OK");
    }
  }

  delay(2);
}
