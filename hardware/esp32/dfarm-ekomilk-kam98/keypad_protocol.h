#pragma once
/*
  DFarm EKOMILK Ultra / MILKANA KAM98-2A — Pure Keypad & Calibration Ticket Protocol Header

  Completely decoupled from RS232 AnalyzerSerial (GPIO16 RX / GPIO17 TX unused).
  Contains zero Arduino/BLE/mbedTLS dependencies so it can be unit-tested on host
  compilers as well as compiled inside dfarm-ekomilk-kam98.ino on ESP32-WROOM-32.

  Manual diagnostics wire format (BLE NUS RX — optional Diagnostics/Expert use only):
    KEY|<commandId>|<keyName>
  Valid keyName values and physical GPIO mapping:
    MODE -> GPIO25
    UP   -> GPIO26
    DOWN -> GPIO27
    OK   -> GPIO32
  Active-HIGH pulse duration: 250 ms (non-blocking millis() state machine).
  NOTE: Reconcile 250 ms vs 550 ms on physical bench test against the actual
  isolated keypad driver interface BEFORE modifying PULSE_DURATION_MS.

  Authenticated execution ticket wire format (BLE NUS RX — framed for ATT MTU safety):
    CAL_NONCE
    CAL_BEGIN|<ticketSeq>|<totalLen>|<crc16Hex4>
    CAL_DATA|<ticketSeq>|<offset>|<chunk>
    CAL_COMMIT|<ticketSeq>
    CAL_ABORT|<ticketSeq>
  Reassembled payload format (AES-256-GCM encrypted with unique per-device 256-bit key):
    CAL|<ticketSeq>|<keyId8>|<ivHex24>|<tagHex32>|<cipherHex>
  AAD bound to GCM authentication tag:
    DFARM_CAL_V1|<bridgeDeviceId>|<orgId>|<centerId>|<ticketSeq>|<keyId8>|<nonceHex32>

  Zero shared default keys. Passcodes are never persisted in NVS and never printed.
*/

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace dfarm_keypad {

static constexpr int GPIO_MODE = 25;
static constexpr int GPIO_UP = 26;
static constexpr int GPIO_DOWN = 27;
static constexpr int GPIO_OK = 32;

// Keep verified repository pulse width (250ms). Do NOT change to 550ms without physical bench test.
static constexpr uint32_t PULSE_DURATION_MS = 250U;
static constexpr size_t MAX_COMMAND_BYTES = 32U;
static constexpr size_t RECENT_ID_RING_SIZE = 16U;

// Authenticated ticket protocol bounds
static constexpr size_t MAX_CAL_FRAME_BYTES = 240U;
static constexpr size_t MAX_TICKET_WIRE_BYTES = 1024U;
static constexpr size_t MAX_TICKET_CIPHER_BYTES = 440U;
static constexpr size_t TICKET_NONCE_HEX_LEN = 32U;
static constexpr size_t TICKET_KEY_ID_LEN = 8U;
static constexpr size_t TICKET_IV_BYTES = 12U;
static constexpr size_t TICKET_TAG_BYTES = 16U;
static constexpr uint32_t TICKET_NONCE_TTL_MS = 60000U;
static constexpr size_t MAX_PASSCODE_LEN = 32U;
static constexpr size_t MAX_ID_FIELD_LEN = 64U;

inline void secureZeroize(void* ptr, size_t len) {
  if (ptr == nullptr || len == 0U) return;
  volatile uint8_t* p = static_cast<volatile uint8_t*>(ptr);
  for (size_t i = 0; i < len; ++i) {
    p[i] = 0U;
  }
}

inline uint16_t computeCrc16CcittFalse(const char* data, size_t len) {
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

inline int hexVal(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

inline bool isValidHexString(const char* s, size_t len) {
  if (s == nullptr || len == 0U) return false;
  for (size_t i = 0; i < len; ++i) {
    if (hexVal(s[i]) < 0) return false;
  }
  return true;
}

inline bool hexToBytes(const char* hex, size_t hexLen, uint8_t* out, size_t maxOut, size_t* outLen) {
  if (hex == nullptr || out == nullptr || (hexLen % 2U) != 0U) return false;
  const size_t bytesNeeded = hexLen / 2U;
  if (bytesNeeded > maxOut) return false;
  for (size_t i = 0; i < bytesNeeded; ++i) {
    const int hi = hexVal(hex[i * 2U]);
    const int lo = hexVal(hex[i * 2U + 1U]);
    if (hi < 0 || lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  if (outLen != nullptr) *outLen = bytesNeeded;
  return true;
}

inline bool parseStrictUint32(const char* s, size_t len, uint32_t* out, bool allowZero) {
  if (s == nullptr || len == 0U || len > 10U || out == nullptr) return false;
  if (len > 1U && s[0] == '0') return false;
  uint64_t val = 0ULL;
  for (size_t i = 0; i < len; ++i) {
    if (s[i] < '0' || s[i] > '9') return false;
    val = val * 10ULL + static_cast<uint64_t>(s[i] - '0');
    if (val > 0xFFFFFFFFULL) return false;
  }
  if (!allowZero && val == 0ULL) return false;
  *out = static_cast<uint32_t>(val);
  return true;
}

enum class KeypadKey : uint8_t {
  NONE = 0,
  MODE = 1,
  UP = 2,
  DOWN = 3,
  OK = 4,
};

enum class ParseError : uint8_t {
  NONE = 0,
  OVERFLOW_CMD = 1,
  MALFORMED = 2,
  INVALID_ID = 3,
  INVALID_KEY = 4,
  BUSY = 5,
  DUPLICATE_OR_REPLAY = 6,
};

inline const char* keyToName(KeypadKey key) {
  switch (key) {
    case KeypadKey::MODE: return "MODE";
    case KeypadKey::UP: return "UP";
    case KeypadKey::DOWN: return "DOWN";
    case KeypadKey::OK: return "OK";
    default: return "NONE";
  }
}

inline int keyToGpio(KeypadKey key) {
  switch (key) {
    case KeypadKey::MODE: return GPIO_MODE;
    case KeypadKey::UP: return GPIO_UP;
    case KeypadKey::DOWN: return GPIO_DOWN;
    case KeypadKey::OK: return GPIO_OK;
    default: return -1;
  }
}

inline const char* errorToCode(ParseError err) {
  switch (err) {
    case ParseError::OVERFLOW_CMD: return "OVERFLOW";
    case ParseError::MALFORMED: return "MALFORMED";
    case ParseError::INVALID_ID: return "INVALID_ID";
    case ParseError::INVALID_KEY: return "INVALID_KEY";
    case ParseError::BUSY: return "BUSY";
    case ParseError::DUPLICATE_OR_REPLAY: return "DUPLICATE_OR_REPLAY";
    default: return "NONE";
  }
}

struct ParsedCommand {
  uint32_t commandId;
  KeypadKey key;
  ParseError error;
};

/**
 * Strictly parses `KEY|<commandId>|<keyName>` (with optional trailing CR/LF stripped).
 * Rejects leading zeros, negative signs, extra delimiters, non-ASCII, and unknown keys.
 */
inline ParsedCommand parseCommand(const char* raw, size_t rawLen) {
  ParsedCommand out{0U, KeypadKey::NONE, ParseError::MALFORMED};
  if (raw == nullptr || rawLen == 0U) {
    out.error = ParseError::MALFORMED;
    return out;
  }

  size_t len = rawLen;
  while (len > 0U && (raw[len - 1U] == '\n' || raw[len - 1U] == '\r')) {
    --len;
  }
  if (len == 0U) {
    out.error = ParseError::MALFORMED;
    return out;
  }
  if (len > MAX_COMMAND_BYTES) {
    out.error = ParseError::OVERFLOW_CMD;
    return out;
  }

  for (size_t i = 0; i < len; ++i) {
    const unsigned char c = static_cast<unsigned char>(raw[i]);
    if (c < 0x20U || c > 0x7EU) {
      out.error = ParseError::MALFORMED;
      return out;
    }
  }

  if (len < 6U || strncmp(raw, "KEY|", 4) != 0) {
    out.error = ParseError::MALFORMED;
    return out;
  }

  const char* idStart = raw + 4;
  size_t idLen = 0;
  while ((4U + idLen) < len && idStart[idLen] != '|') {
    ++idLen;
  }
  if (idLen == 0U || (4U + idLen) >= len) {
    out.error = ParseError::MALFORMED;
    return out;
  }
  uint32_t parsedId = 0U;
  if (!parseStrictUint32(idStart, idLen, &parsedId, false)) {
    out.error = ParseError::INVALID_ID;
    return out;
  }
  out.commandId = parsedId;

  const char* keyStart = idStart + idLen + 1U;
  const size_t keyLen = len - (4U + idLen + 1U);
  if (keyLen == 0U) {
    out.error = ParseError::INVALID_KEY;
    return out;
  }
  for (size_t i = 0; i < keyLen; ++i) {
    if (keyStart[i] == '|') {
      out.error = ParseError::MALFORMED;
      return out;
    }
  }

  if (keyLen == 4U && strncmp(keyStart, "MODE", 4) == 0) {
    out.key = KeypadKey::MODE;
  } else if (keyLen == 2U && strncmp(keyStart, "UP", 2) == 0) {
    out.key = KeypadKey::UP;
  } else if (keyLen == 4U && strncmp(keyStart, "DOWN", 4) == 0) {
    out.key = KeypadKey::DOWN;
  } else if (keyLen == 2U && strncmp(keyStart, "OK", 2) == 0) {
    out.key = KeypadKey::OK;
  } else {
    out.error = ParseError::INVALID_KEY;
    return out;
  }

  out.error = ParseError::NONE;
  return out;
}

inline int formatAckPayload(char* buf, size_t bufSize, uint32_t commandId, KeypadKey key) {
  return snprintf(buf, bufSize, "KEY_ACK|%lu|%s|PULSED",
                  static_cast<unsigned long>(commandId), keyToName(key));
}

inline int formatErrorPayload(char* buf, size_t bufSize, uint32_t commandId, KeypadKey key, ParseError err) {
  return snprintf(buf, bufSize, "KEY_ERR|%lu|%s|%s",
                  static_cast<unsigned long>(commandId), keyToName(key), errorToCode(err));
}

struct CompletionEvent {
  bool ready;
  uint32_t commandId;
  KeypadKey key;
  int gpioPin;
};

/**
 * Non-blocking millis()-driven keypad pulse controller with replay/duplicate protection.
 * Strictly serialized: only ONE GPIO output may be active at any instant.
 */
struct KeypadControllerState {
  bool pulsing = false;
  uint32_t activeCommandId = 0U;
  KeypadKey activeKey = KeypadKey::NONE;
  int activePin = -1;
  uint32_t pulseStartedAtMs = 0U;

  uint32_t highestAcceptedId = 0U;
  uint32_t recentIds[RECENT_ID_RING_SIZE] = {0};
  size_t recentIdx = 0U;

  bool isDuplicateOrReplay(uint32_t commandId) const {
    if (commandId == 0U) return true;
    if (commandId <= highestAcceptedId) return true;
    for (size_t i = 0; i < RECENT_ID_RING_SIZE; ++i) {
      if (recentIds[i] == commandId) return true;
    }
    return false;
  }

  void recordAcceptedId(uint32_t commandId) {
    if (commandId > highestAcceptedId) {
      highestAcceptedId = commandId;
    }
    recentIds[recentIdx] = commandId;
    recentIdx = (recentIdx + 1U) % RECENT_ID_RING_SIZE;
  }

  ParseError beginPulse(uint32_t commandId, KeypadKey key, uint32_t nowMs, int* outPin) {
    if (pulsing) return ParseError::BUSY;
    const int pin = keyToGpio(key);
    if (pin < 0) return ParseError::INVALID_KEY;
    if (isDuplicateOrReplay(commandId)) return ParseError::DUPLICATE_OR_REPLAY;
    recordAcceptedId(commandId);
    pulsing = true;
    activeCommandId = commandId;
    activeKey = key;
    activePin = pin;
    pulseStartedAtMs = nowMs;
    if (outPin != nullptr) *outPin = pin;
    return ParseError::NONE;
  }

  CompletionEvent poll(uint32_t nowMs) {
    CompletionEvent ev{false, 0U, KeypadKey::NONE, -1};
    if (!pulsing) return ev;
    if (static_cast<uint32_t>(nowMs - pulseStartedAtMs) >= PULSE_DURATION_MS) {
      ev.ready = true;
      ev.commandId = activeCommandId;
      ev.key = activeKey;
      ev.gpioPin = activePin;
      pulsing = false;
      activeCommandId = 0U;
      activeKey = KeypadKey::NONE;
      activePin = -1;
      pulseStartedAtMs = 0U;
    }
    return ev;
  }

  void abortPulse() {
    pulsing = false;
    activeCommandId = 0U;
    activeKey = KeypadKey::NONE;
    activePin = -1;
    pulseStartedAtMs = 0U;
  }
};

// ============================================================================
// Authenticated Calibration Ticket Wire Protocol & State Machine
// ============================================================================

enum class CalWireType : uint8_t {
  NONE = 0,
  CAL_NONCE = 1,
  CAL_BEGIN = 2,
  CAL_DATA = 3,
  CAL_COMMIT = 4,
  CAL_ABORT = 5,
};

struct ParsedCalWire {
  CalWireType type = CalWireType::NONE;
  uint32_t ticketSeq = 0U;
  size_t totalLen = 0U;
  uint16_t expectedCrc = 0U;
  size_t offset = 0U;
  const char* chunk = nullptr;
  size_t chunkLen = 0U;
  bool valid = false;
};

inline bool isCalWirePrefix(const char* raw, size_t len) {
  return raw != nullptr && len >= 4U && strncmp(raw, "CAL_", 4) == 0;
}

inline ParsedCalWire parseCalWireCommand(const char* raw, size_t rawLen) {
  ParsedCalWire out{};
  if (raw == nullptr || rawLen == 0U) return out;
  size_t len = rawLen;
  while (len > 0U && (raw[len - 1U] == '\n' || raw[len - 1U] == '\r')) {
    --len;
  }
  if (len == 0U || len > MAX_CAL_FRAME_BYTES) return out;
  for (size_t i = 0; i < len; ++i) {
    const unsigned char c = static_cast<unsigned char>(raw[i]);
    if (c < 0x20U || c > 0x7EU) return out;
  }

  if (len == 9U && strncmp(raw, "CAL_NONCE", 9) == 0) {
    out.type = CalWireType::CAL_NONCE;
    out.valid = true;
    return out;
  }

  if (len >= 11U && strncmp(raw, "CAL_ABORT|", 10) == 0) {
    uint32_t seq = 0U;
    if (!parseStrictUint32(raw + 10, len - 10U, &seq, true)) return out;
    out.type = CalWireType::CAL_ABORT;
    out.ticketSeq = seq;
    out.valid = true;
    return out;
  }

  if (len >= 12U && strncmp(raw, "CAL_COMMIT|", 11) == 0) {
    uint32_t seq = 0U;
    if (!parseStrictUint32(raw + 11, len - 11U, &seq, false)) return out;
    out.type = CalWireType::CAL_COMMIT;
    out.ticketSeq = seq;
    out.valid = true;
    return out;
  }

  if (len >= 16U && strncmp(raw, "CAL_BEGIN|", 10) == 0) {
    const char* p = raw + 10;
    const size_t rem = len - 10U;
    const char* sep1 = static_cast<const char*>(memchr(p, '|', rem));
    if (sep1 == nullptr) return out;
    const size_t seqLen = static_cast<size_t>(sep1 - p);
    uint32_t seq = 0U;
    if (!parseStrictUint32(p, seqLen, &seq, false)) return out;

    const char* p2 = sep1 + 1;
    const size_t rem2 = len - static_cast<size_t>(p2 - raw);
    const char* sep2 = static_cast<const char*>(memchr(p2, '|', rem2));
    if (sep2 == nullptr) return out;
    uint32_t tot = 0U;
    if (!parseStrictUint32(p2, static_cast<size_t>(sep2 - p2), &tot, false)) return out;
    if (tot > MAX_TICKET_WIRE_BYTES) return out;

    const char* crcStr = sep2 + 1;
    const size_t crcLen = len - static_cast<size_t>(crcStr - raw);
    if (crcLen != 4U || !isValidHexString(crcStr, 4U)) return out;
    uint8_t crcBytes[2] = {0};
    if (!hexToBytes(crcStr, 4U, crcBytes, 2U, nullptr)) return out;

    out.type = CalWireType::CAL_BEGIN;
    out.ticketSeq = seq;
    out.totalLen = tot;
    out.expectedCrc = static_cast<uint16_t>((crcBytes[0] << 8) | crcBytes[1]);
    out.valid = true;
    return out;
  }

  if (len >= 14U && strncmp(raw, "CAL_DATA|", 9) == 0) {
    const char* p = raw + 9;
    const size_t rem = len - 9U;
    const char* sep1 = static_cast<const char*>(memchr(p, '|', rem));
    if (sep1 == nullptr) return out;
    uint32_t seq = 0U;
    if (!parseStrictUint32(p, static_cast<size_t>(sep1 - p), &seq, false)) return out;

    const char* p2 = sep1 + 1;
    const size_t rem2 = len - static_cast<size_t>(p2 - raw);
    const char* sep2 = static_cast<const char*>(memchr(p2, '|', rem2));
    if (sep2 == nullptr) return out;
    uint32_t off = 0U;
    if (!parseStrictUint32(p2, static_cast<size_t>(sep2 - p2), &off, true)) return out;

    const char* chunk = sep2 + 1;
    const size_t chunkLen = len - static_cast<size_t>(chunk - raw);
    if (chunkLen == 0U || (static_cast<size_t>(off) + chunkLen) > MAX_TICKET_WIRE_BYTES) return out;

    out.type = CalWireType::CAL_DATA;
    out.ticketSeq = seq;
    out.offset = off;
    out.chunk = chunk;
    out.chunkLen = chunkLen;
    out.valid = true;
    return out;
  }

  return out;
}

struct CalibNonceState {
  bool active = false;
  char nonceHex[TICKET_NONCE_HEX_LEN + 1] = {0};
  uint32_t createdAtMs = 0U;

  void set(const char* hex32, uint32_t nowMs) {
    if (hex32 == nullptr || strlen(hex32) != TICKET_NONCE_HEX_LEN) return;
    memcpy(nonceHex, hex32, TICKET_NONCE_HEX_LEN);
    nonceHex[TICKET_NONCE_HEX_LEN] = '\0';
    createdAtMs = nowMs;
    active = true;
  }

  void clear() {
    secureZeroize(nonceHex, sizeof(nonceHex));
    createdAtMs = 0U;
    active = false;
  }

  // Single-use & overflow-safe TTL check (works offline without RTC/NTP).
  bool consume(uint32_t nowMs, char outHex32[TICKET_NONCE_HEX_LEN + 1]) {
    if (!active) return false;
    const uint32_t elapsed = static_cast<uint32_t>(nowMs - createdAtMs);
    if (elapsed > TICKET_NONCE_TTL_MS) {
      clear();
      return false;
    }
    memcpy(outHex32, nonceHex, TICKET_NONCE_HEX_LEN + 1U);
    clear();
    return true;
  }
};

struct TicketReassembler {
  bool active = false;
  uint32_t ticketSeq = 0U;
  size_t expectedLen = 0U;
  size_t receivedLen = 0U;
  uint16_t expectedCrc = 0U;
  char buffer[MAX_TICKET_WIRE_BYTES + 1] = {0};

  void reset() {
    secureZeroize(buffer, sizeof(buffer));
    active = false;
    ticketSeq = 0U;
    expectedLen = 0U;
    receivedLen = 0U;
    expectedCrc = 0U;
  }

  bool begin(uint32_t seq, size_t totalLen, uint16_t crc) {
    reset();
    if (seq == 0U || totalLen == 0U || totalLen > MAX_TICKET_WIRE_BYTES) return false;
    active = true;
    ticketSeq = seq;
    expectedLen = totalLen;
    receivedLen = 0U;
    expectedCrc = crc;
    return true;
  }

  bool append(uint32_t seq, size_t offset, const char* chunk, size_t chunkLen) {
    if (!active || seq != ticketSeq || offset != receivedLen || chunk == nullptr || chunkLen == 0U) {
      reset();
      return false;
    }
    if (receivedLen + chunkLen > expectedLen || receivedLen + chunkLen > MAX_TICKET_WIRE_BYTES) {
      reset();
      return false;
    }
    memcpy(buffer + receivedLen, chunk, chunkLen);
    receivedLen += chunkLen;
    buffer[receivedLen] = '\0';
    return true;
  }

  bool verifyComplete(uint32_t seq) const {
    if (!active || seq != ticketSeq || receivedLen != expectedLen) return false;
    return computeCrc16CcittFalse(buffer, receivedLen) == expectedCrc;
  }
};

struct ParsedCalEnvelope {
  uint32_t ticketSeq = 0U;
  char keyId[TICKET_KEY_ID_LEN + 1] = {0};
  uint8_t iv[TICKET_IV_BYTES] = {0};
  uint8_t tag[TICKET_TAG_BYTES] = {0};
  uint8_t ciphertext[MAX_TICKET_CIPHER_BYTES] = {0};
  size_t cipherLen = 0U;
  bool valid = false;

  void wipe() {
    secureZeroize(iv, sizeof(iv));
    secureZeroize(tag, sizeof(tag));
    secureZeroize(ciphertext, sizeof(ciphertext));
    cipherLen = 0U;
    valid = false;
  }
};

inline ParsedCalEnvelope parseCalTicketEnvelope(const char* wire, size_t wireLen) {
  ParsedCalEnvelope out{};
  if (wire == nullptr || wireLen < 68U || wireLen > MAX_TICKET_WIRE_BYTES) return out;
  if (strncmp(wire, "CAL|", 4) != 0) return out;

  const char* p = wire + 4;
  const char* end = wire + wireLen;
  const char* s1 = static_cast<const char*>(memchr(p, '|', static_cast<size_t>(end - p)));
  if (s1 == nullptr) return out;
  if (!parseStrictUint32(p, static_cast<size_t>(s1 - p), &out.ticketSeq, false)) return out;

  p = s1 + 1;
  const char* s2 = static_cast<const char*>(memchr(p, '|', static_cast<size_t>(end - p)));
  if (s2 == nullptr || static_cast<size_t>(s2 - p) != TICKET_KEY_ID_LEN) return out;
  if (!isValidHexString(p, TICKET_KEY_ID_LEN)) return out;
  for (size_t i = 0; i < TICKET_KEY_ID_LEN; ++i) {
    char c = p[i];
    if (c >= 'a' && c <= 'f') c = static_cast<char>(c - 'a' + 'A');
    out.keyId[i] = c;
  }
  out.keyId[TICKET_KEY_ID_LEN] = '\0';

  p = s2 + 1;
  const char* s3 = static_cast<const char*>(memchr(p, '|', static_cast<size_t>(end - p)));
  if (s3 == nullptr || static_cast<size_t>(s3 - p) != TICKET_IV_BYTES * 2U) return out;
  if (!hexToBytes(p, TICKET_IV_BYTES * 2U, out.iv, TICKET_IV_BYTES, nullptr)) return out;

  p = s3 + 1;
  const char* s4 = static_cast<const char*>(memchr(p, '|', static_cast<size_t>(end - p)));
  if (s4 == nullptr || static_cast<size_t>(s4 - p) != TICKET_TAG_BYTES * 2U) return out;
  if (!hexToBytes(p, TICKET_TAG_BYTES * 2U, out.tag, TICKET_TAG_BYTES, nullptr)) return out;

  p = s4 + 1;
  const size_t ctHexLen = static_cast<size_t>(end - p);
  if (ctHexLen == 0U || (ctHexLen % 2U) != 0U) return out;
  if (!hexToBytes(p, ctHexLen, out.ciphertext, MAX_TICKET_CIPHER_BYTES, &out.cipherLen)) {
    out.wipe();
    return out;
  }
  out.valid = true;
  return out;
}

inline int buildCalibAad(
  char* buf,
  size_t bufSize,
  const char* bridgeDeviceId,
  const char* orgId,
  const char* centerId,
  uint32_t ticketSeq,
  const char* keyId,
  const char* nonceHex
) {
  return snprintf(
    buf,
    bufSize,
    "DFARM_CAL_V1|%s|%s|%s|%lu|%s|%s",
    bridgeDeviceId,
    orgId,
    centerId,
    static_cast<unsigned long>(ticketSeq),
    keyId,
    nonceHex
  );
}

struct DecryptedCalTicket {
  uint32_t version = 0U;
  uint32_t ticketSeq = 0U;
  char orgId[MAX_ID_FIELD_LEN + 1] = {0};
  char centerId[MAX_ID_FIELD_LEN + 1] = {0};
  char deviceId[MAX_ID_FIELD_LEN + 1] = {0};
  char profileId[MAX_ID_FIELD_LEN + 1] = {0};
  char parameterId[MAX_ID_FIELD_LEN + 1] = {0};
  char direction = '\0';
  uint32_t points = 0U;
  char passcodes[3][MAX_PASSCODE_LEN + 1] = {{0}, {0}, {0}};
  bool valid = false;

  void wipe() {
    secureZeroize(passcodes, sizeof(passcodes));
    secureZeroize(this, sizeof(*this));
  }
};

inline bool extractJsonString(const char* json, const char* key, char* out, size_t outSize) {
  char needle[40];
  const int n = snprintf(needle, sizeof(needle), "\"%s\":\"", key);
  if (n <= 0 || static_cast<size_t>(n) >= sizeof(needle)) return false;
  const char* found = strstr(json, needle);
  if (found == nullptr) return false;
  const char* start = found + n;
  size_t i = 0;
  while (start[i] != '\0' && start[i] != '"') {
    if (start[i] == '\\' || static_cast<unsigned char>(start[i]) < 0x20U || i + 1U >= outSize) {
      return false;
    }
    out[i] = start[i];
    ++i;
  }
  if (start[i] != '"' || i == 0U) return false;
  out[i] = '\0';
  return true;
}

inline bool extractJsonUint(const char* json, const char* key, uint32_t* out) {
  char needle[40];
  const int n = snprintf(needle, sizeof(needle), "\"%s\":", key);
  if (n <= 0 || static_cast<size_t>(n) >= sizeof(needle)) return false;
  const char* found = strstr(json, needle);
  if (found == nullptr) return false;
  const char* start = found + n;
  size_t len = 0;
  while (start[len] >= '0' && start[len] <= '9') {
    ++len;
  }
  return parseStrictUint32(start, len, out, false);
}

inline bool extractPasscodesArray(const char* json, char out[3][MAX_PASSCODE_LEN + 1]) {
  const char* found = strstr(json, "\"p\":[");
  if (found == nullptr) return false;
  const char* cur = found + 5;
  for (int slot = 0; slot < 3; ++slot) {
    if (*cur != '"') return false;
    ++cur;
    size_t i = 0;
    while (*cur != '\0' && *cur != '"') {
      if (*cur == '\\' || static_cast<unsigned char>(*cur) < 0x20U || i >= MAX_PASSCODE_LEN) {
        secureZeroize(out, 3U * (MAX_PASSCODE_LEN + 1U));
        return false;
      }
      out[slot][i++] = *cur++;
    }
    if (*cur != '"' || i == 0U) {
      secureZeroize(out, 3U * (MAX_PASSCODE_LEN + 1U));
      return false;
    }
    out[slot][i] = '\0';
    ++cur;
    if (slot < 2) {
      if (*cur != ',') {
        secureZeroize(out, 3U * (MAX_PASSCODE_LEN + 1U));
        return false;
      }
      ++cur;
    }
  }
  return *cur == ']';
}

inline DecryptedCalTicket parseDecryptedTicketJson(const char* json) {
  DecryptedCalTicket out{};
  if (json == nullptr) return out;
  char dirBuf[4] = {0};
  const bool ok =
    extractJsonUint(json, "v", &out.version) &&
    out.version == 1U &&
    extractJsonUint(json, "seq", &out.ticketSeq) &&
    extractJsonString(json, "org", out.orgId, sizeof(out.orgId)) &&
    extractJsonString(json, "ctr", out.centerId, sizeof(out.centerId)) &&
    extractJsonString(json, "dev", out.deviceId, sizeof(out.deviceId)) &&
    extractJsonString(json, "prof", out.profileId, sizeof(out.profileId)) &&
    extractJsonString(json, "param", out.parameterId, sizeof(out.parameterId)) &&
    extractJsonString(json, "dir", dirBuf, sizeof(dirBuf)) &&
    (dirBuf[0] == '+' || dirBuf[0] == '-') && dirBuf[1] == '\0' &&
    extractJsonUint(json, "pts", &out.points) &&
    extractPasscodesArray(json, out.passcodes);
  if (!ok) {
    out.wipe();
    return out;
  }
  out.direction = dirBuf[0];
  out.valid = true;
  return out;
}

/**
 * Verified OEM calibration sequence entry.
 * Production table is intentionally EMPTY until physical bench verification
 * is recorded for the exact EKOMILK Ultra / MILKANA KAM98-2A hardware & firmware.
 */
struct VerifiedOemSequence {
  const char* profileId;
  const char* parameterId;
  bool physicallyVerified;
};

inline const VerifiedOemSequence* findVerifiedOemSequence(const char* /*profileId*/, const char* /*parameterId*/) {
  // HARDWARE_SEQUENCE_NOT_VERIFIED: Do NOT invent menu sequences, delays, or passcode order.
  return nullptr;
}

inline int formatCalNoncePayload(
  char* buf,
  size_t bufSize,
  const char* nonceHex32,
  uint32_t lastCalSeq,
  const char* keyIdOrNone,
  const char* capabilities
) {
  return snprintf(
    buf,
    bufSize,
    "CAL_NONCE|%s|%lu|%s|%s",
    nonceHex32,
    static_cast<unsigned long>(lastCalSeq),
    (keyIdOrNone != nullptr && keyIdOrNone[0] != '\0') ? keyIdOrNone : "NONE",
    capabilities != nullptr ? capabilities : ""
  );
}

inline int formatCalStagePayload(char* buf, size_t bufSize, uint32_t ticketSeq, const char* stage, const char* detail) {
  return snprintf(
    buf,
    bufSize,
    "CAL_STAGE|%lu|%s|%s",
    static_cast<unsigned long>(ticketSeq),
    stage,
    detail != nullptr ? detail : "OK"
  );
}

inline int formatCalDonePayload(char* buf, size_t bufSize, uint32_t ticketSeq, const char* confirmedVal, uint32_t cmdCount) {
  return snprintf(
    buf,
    bufSize,
    "CAL_DONE|%lu|%s|%lu",
    static_cast<unsigned long>(ticketSeq),
    (confirmedVal != nullptr && confirmedVal[0] != '\0') ? confirmedVal : "UNVERIFIED",
    static_cast<unsigned long>(cmdCount)
  );
}

inline int formatCalErrPayload(char* buf, size_t bufSize, uint32_t ticketSeq, const char* stage, const char* reason) {
  return snprintf(
    buf,
    bufSize,
    "CAL_ERR|%lu|%s|%s",
    static_cast<unsigned long>(ticketSeq),
    stage,
    reason
  );
}

}  // namespace dfarm_keypad
