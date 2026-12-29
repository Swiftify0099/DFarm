/*
  DFarm EKOMILK KAM98-2A — One-Time Offline USB NVS Provisioning Sketch

  PURPOSE:
    Securely provisions the per-device 256-bit execution-ticket key into the
    ESP32 NVS `dfarm-sec` Preferences namespace over USB Serial ONLY (115200 baud).

  SECURITY INVARIANTS:
    - NO BLE, NO Wi-Fi, NO AnalyzerSerial (GPIO16/17) access.
    - ZERO hardcoded keys or default secrets.
    - NEVER echoes or prints the secret key back over Serial.
    - NEVER touches `dfarm-ekm` (`seqBase`, `calSeq`), preserving replay counters.
    - Verifies `SHA-256(keyBytes)[0..3]` (uppercase hex) equals `keyId` before writing.
    - Refuses to overwrite an existing key on `PROV_SET|...`; explicit `PROV_ROTATE|...` required.
    - After provisioning succeeds, reflash the production `dfarm-ekomilk-kam98.ino`
      firmware WITHOUT erasing flash/NVS. Production firmware opens `dfarm-sec` read-only.

  USB Serial Line Protocol (115200 baud, LF terminated):
    PROV_INFO
      -> PROV_READY|<bridgeDeviceId>|<keyId|NONE>|<orgSet:0|1>|<ctrSet:0|1>
    PROV_VERIFY
      -> PROV_VERIFIED|<bridgeDeviceId>|<keyId>|<org>|<ctr>
         or PROV_MISSING|<bridgeDeviceId>|NO_KEY
         or PROV_ERR|<bridgeDeviceId>|KEY_ID_INTEGRITY_MISMATCH
    PROV_SET|<keyHex64>|<keyId8>|<orgUuid>|<ctrUuid>
      -> PROV_OK|<bridgeDeviceId>|<keyId8>|<orgUuid>|<ctrUuid>
         (fails with ALREADY_PROVISIONED if dfarm-sec already has a key)
    PROV_ROTATE|<keyHex64>|<keyId8>|<orgUuid>|<ctrUuid>
      -> PROV_OK|<bridgeDeviceId>|<keyId8>|<orgUuid>|<ctrUuid>
    PROV_CLEAR
      -> PROV_CLEARED|<bridgeDeviceId>
*/

#include <Arduino.h>
#include <Preferences.h>
#if __has_include(<mbedtls/sha256.h>)
#define DFARM_PROV_USE_PSA 0
#include <mbedtls/platform_util.h>
#include <mbedtls/sha256.h>
#elif __has_include(<psa/crypto.h>)
#define DFARM_PROV_USE_PSA 1
#include <psa/crypto.h>
#include <mbedtls/platform_util.h>
#else
#error "Missing SHA-256 implementation (<mbedtls/sha256.h> or <psa/crypto.h>)."
#endif
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static constexpr uint32_t USB_BAUD = 115200;
static constexpr size_t MAX_LINE_BYTES = 260;
static constexpr size_t KEY_BYTES = 32;
static constexpr size_t KEY_HEX_LEN = 64;
static constexpr size_t KEY_ID_LEN = 8;
static constexpr size_t MAX_ID_LEN = 64;

static char bridgeDeviceId[40] = {0};
static char lineBuf[MAX_LINE_BYTES + 4] = {0};
static size_t lineLen = 0;
static bool lineOverflowed = false;

static void initBridgeDeviceId() {
  const uint64_t mac = ESP.getEfuseMac();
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

static int hexVal(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

static bool hexToBytesStrict(const char* hex, size_t hexLen, uint8_t* out, size_t expectedBytes) {
  if (hex == nullptr || hexLen != expectedBytes * 2U) return false;
  for (size_t i = 0; i < expectedBytes; ++i) {
    const int hi = hexVal(hex[i * 2U]);
    const int lo = hexVal(hex[i * 2U + 1U]);
    if (hi < 0 || lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return true;
}

static bool isAllZero(const uint8_t* data, size_t len) {
  uint8_t acc = 0;
  for (size_t i = 0; i < len; ++i) acc |= data[i];
  return acc == 0;
}

static bool isValidUuid(const char* s, size_t len) {
  if (len != 36U) return false;
  for (size_t i = 0; i < 36U; ++i) {
    if (i == 8U || i == 13U || i == 18U || i == 23U) {
      if (s[i] != '-') return false;
    } else if (hexVal(s[i]) < 0) {
      return false;
    }
  }
  return true;
}

static bool deriveKeyId(const uint8_t keyBytes[KEY_BYTES], char outKeyId[KEY_ID_LEN + 1]) {
  uint8_t digest[32] = {0};
  bool ok = false;
#if DFARM_PROV_USE_PSA
  if (psa_crypto_init() == PSA_SUCCESS) {
    size_t outLen = 0;
    if (psa_hash_compute(PSA_ALG_SHA_256, keyBytes, KEY_BYTES, digest, sizeof(digest), &outLen) == PSA_SUCCESS &&
        outLen == 32U) {
      ok = true;
    }
  }
#else
  if (mbedtls_sha256(keyBytes, KEY_BYTES, digest, 0) == 0) {
    ok = true;
  }
#endif
  if (!ok) {
    mbedtls_platform_zeroize(digest, sizeof(digest));
    return false;
  }
  snprintf(
    outKeyId,
    KEY_ID_LEN + 1U,
    "%02X%02X%02X%02X",
    static_cast<unsigned>(digest[0]),
    static_cast<unsigned>(digest[1]),
    static_cast<unsigned>(digest[2]),
    static_cast<unsigned>(digest[3])
  );
  mbedtls_platform_zeroize(digest, sizeof(digest));
  return true;
}

static void handleInfo() {
  Preferences prefs;
  String keyId = "";
  bool orgSet = false;
  bool ctrSet = false;
  size_t keyLen = 0;
  if (prefs.begin("dfarm-sec", true)) {
    keyLen = prefs.getBytesLength("key");
    keyId = prefs.getString("keyId", "");
    orgSet = prefs.getString("org", "").length() > 0;
    ctrSet = prefs.getString("ctr", "").length() > 0;
    prefs.end();
  }
  const char* reportedId = (keyLen == KEY_BYTES && keyId.length() == KEY_ID_LEN) ? keyId.c_str() : "NONE";
  Serial.printf("PROV_READY|%s|%s|%d|%d\n", bridgeDeviceId, reportedId, orgSet ? 1 : 0, ctrSet ? 1 : 0);
}

static void handleVerify() {
  Preferences prefs;
  if (!prefs.begin("dfarm-sec", true)) {
    Serial.printf("PROV_MISSING|%s|NO_NAMESPACE\n", bridgeDeviceId);
    return;
  }
  const size_t keyLen = prefs.getBytesLength("key");
  String keyIdStr = prefs.getString("keyId", "");
  String orgStr = prefs.getString("org", "");
  String ctrStr = prefs.getString("ctr", "");
  if (keyLen != KEY_BYTES || keyIdStr.length() != KEY_ID_LEN || orgStr.length() == 0 || ctrStr.length() == 0) {
    prefs.end();
    Serial.printf("PROV_MISSING|%s|INCOMPLETE_NVS\n", bridgeDeviceId);
    return;
  }
  uint8_t keyBuf[KEY_BYTES] = {0};
  const size_t readLen = prefs.getBytes("key", keyBuf, sizeof(keyBuf));
  prefs.end();

  char derived[KEY_ID_LEN + 1] = {0};
  const bool ok =
    readLen == KEY_BYTES &&
    !isAllZero(keyBuf, KEY_BYTES) &&
    deriveKeyId(keyBuf, derived) &&
    strcasecmp(keyIdStr.c_str(), derived) == 0;
  mbedtls_platform_zeroize(keyBuf, sizeof(keyBuf));

  if (!ok) {
    Serial.printf("PROV_ERR|%s|KEY_ID_INTEGRITY_MISMATCH\n", bridgeDeviceId);
    return;
  }
  Serial.printf("PROV_VERIFIED|%s|%s|%s|%s\n", bridgeDeviceId, derived, orgStr.c_str(), ctrStr.c_str());
}

static void handleSetOrRotate(const char* args, bool allowOverwrite) {
  // Expected: <keyHex64>|<keyId8>|<orgUuid>|<ctrUuid>
  const char* s1 = strchr(args, '|');
  if (s1 == nullptr) {
    Serial.printf("PROV_ERR|%s|MALFORMED_ARGS\n", bridgeDeviceId);
    return;
  }
  const char* s2 = strchr(s1 + 1, '|');
  if (s2 == nullptr) {
    Serial.printf("PROV_ERR|%s|MALFORMED_ARGS\n", bridgeDeviceId);
    return;
  }
  const char* s3 = strchr(s2 + 1, '|');
  if (s3 == nullptr || strchr(s3 + 1, '|') != nullptr) {
    Serial.printf("PROV_ERR|%s|MALFORMED_ARGS\n", bridgeDeviceId);
    return;
  }

  const size_t keyHexLen = static_cast<size_t>(s1 - args);
  const size_t keyIdLen = static_cast<size_t>(s2 - (s1 + 1));
  const size_t orgLen = static_cast<size_t>(s3 - (s2 + 1));
  const size_t ctrLen = strlen(s3 + 1);

  if (keyHexLen != KEY_HEX_LEN || keyIdLen != KEY_ID_LEN || !isValidUuid(s2 + 1, orgLen) || !isValidUuid(s3 + 1, ctrLen)) {
    Serial.printf("PROV_ERR|%s|INVALID_FIELD_FORMAT\n", bridgeDeviceId);
    return;
  }

  uint8_t keyBytes[KEY_BYTES] = {0};
  if (!hexToBytesStrict(args, keyHexLen, keyBytes, KEY_BYTES) || isAllZero(keyBytes, KEY_BYTES)) {
    mbedtls_platform_zeroize(keyBytes, sizeof(keyBytes));
    Serial.printf("PROV_ERR|%s|INVALID_KEY_HEX\n", bridgeDeviceId);
    return;
  }

  char providedKeyId[KEY_ID_LEN + 1] = {0};
  for (size_t i = 0; i < KEY_ID_LEN; ++i) {
    char c = s1[1 + i];
    if (c >= 'a' && c <= 'f') c = static_cast<char>(c - 'a' + 'A');
    providedKeyId[i] = c;
  }
  providedKeyId[KEY_ID_LEN] = '\0';

  char derivedKeyId[KEY_ID_LEN + 1] = {0};
  if (!deriveKeyId(keyBytes, derivedKeyId) || strcmp(providedKeyId, derivedKeyId) != 0) {
    mbedtls_platform_zeroize(keyBytes, sizeof(keyBytes));
    Serial.printf("PROV_ERR|%s|KEY_ID_MISMATCH\n", bridgeDeviceId);
    return;
  }

  char orgUuid[MAX_ID_LEN + 1] = {0};
  char ctrUuid[MAX_ID_LEN + 1] = {0};
  memcpy(orgUuid, s2 + 1, orgLen);
  orgUuid[orgLen] = '\0';
  memcpy(ctrUuid, s3 + 1, ctrLen);
  ctrUuid[ctrLen] = '\0';

  Preferences prefs;
  if (!prefs.begin("dfarm-sec", false)) {
    mbedtls_platform_zeroize(keyBytes, sizeof(keyBytes));
    Serial.printf("PROV_ERR|%s|NVS_OPEN_FAILED\n", bridgeDeviceId);
    return;
  }

  const size_t existingLen = prefs.getBytesLength("key");
  if (existingLen > 0 && !allowOverwrite) {
    prefs.end();
    mbedtls_platform_zeroize(keyBytes, sizeof(keyBytes));
    Serial.printf("PROV_ERR|%s|ALREADY_PROVISIONED\n", bridgeDeviceId);
    return;
  }

  const size_t written = prefs.putBytes("key", keyBytes, KEY_BYTES);
  const size_t wId = prefs.putString("keyId", derivedKeyId);
  const size_t wOrg = prefs.putString("org", orgUuid);
  const size_t wCtr = prefs.putString("ctr", ctrUuid);
  prefs.end();
  mbedtls_platform_zeroize(keyBytes, sizeof(keyBytes));

  if (written != KEY_BYTES || wId == 0 || wOrg == 0 || wCtr == 0) {
    Serial.printf("PROV_ERR|%s|NVS_WRITE_FAILED\n", bridgeDeviceId);
    return;
  }

  Serial.printf("PROV_OK|%s|%s|%s|%s\n", bridgeDeviceId, derivedKeyId, orgUuid, ctrUuid);
  Serial.println(F("NOTE: Reflash production dfarm-ekomilk-kam98.ino WITHOUT erasing flash/NVS."));
}

static void handleClear() {
  Preferences prefs;
  if (prefs.begin("dfarm-sec", false)) {
    prefs.clear();
    prefs.end();
  }
  Serial.printf("PROV_CLEARED|%s\n", bridgeDeviceId);
}

static void processLine(char* line) {
  if (strcmp(line, "PROV_INFO") == 0) {
    handleInfo();
  } else if (strcmp(line, "PROV_VERIFY") == 0) {
    handleVerify();
  } else if (strncmp(line, "PROV_SET|", 9) == 0) {
    handleSetOrRotate(line + 9, false);
  } else if (strncmp(line, "PROV_ROTATE|", 12) == 0) {
    handleSetOrRotate(line + 12, true);
  } else if (strcmp(line, "PROV_CLEAR") == 0) {
    handleClear();
  } else if (line[0] != '\0') {
    Serial.printf("PROV_ERR|%s|UNKNOWN_COMMAND\n", bridgeDeviceId);
  }
}

void setup() {
  Serial.begin(USB_BAUD);
  delay(300);
  initBridgeDeviceId();
  Serial.printf("DFARM_NVS_PROVISIONER_READY|%s\n", bridgeDeviceId);
  Serial.println(F("USB-only NVS provisioner (dfarm-sec). No BLE/Wi-Fi/RS232. Keys are never echoed."));
}

void loop() {
  while (Serial.available() > 0) {
    const int ch = Serial.read();
    if (ch < 0) break;
    if (ch == '\r') continue;
    if (ch == '\n') {
      if (!lineOverflowed) {
        lineBuf[lineLen] = '\0';
        processLine(lineBuf);
      } else {
        Serial.printf("PROV_ERR|%s|LINE_OVERFLOW\n", bridgeDeviceId);
      }
      mbedtls_platform_zeroize(lineBuf, sizeof(lineBuf));
      lineLen = 0;
      lineOverflowed = false;
      continue;
    }
    if (lineLen < MAX_LINE_BYTES) {
      lineBuf[lineLen++] = static_cast<char>(ch);
    } else {
      lineOverflowed = true;
    }
  }
  delay(2);
}
