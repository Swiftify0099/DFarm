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

inline bool isAllZeroBytes(const uint8_t* buf, size_t len) {
  if (buf == nullptr || len == 0U) return true;
  uint8_t acc = 0U;
  for (size_t i = 0; i < len; ++i) {
    acc |= buf[i];
  }
  return acc == 0U;
}

inline void normalizeHexUpper(const char* src, char* dst, size_t len) {
  for (size_t i = 0; i < len; ++i) {
    char c = src[i];
    if (c >= 'a' && c <= 'f') c = static_cast<char>(c - 'a' + 'A');
    dst[i] = c;
  }
  dst[len] = '\0';
}

inline bool isCalAbortWire(const char* raw, size_t rawLen, uint32_t* outSeq) {
  if (raw == nullptr || rawLen < 11U) return false;
  size_t len = rawLen;
  while (len > 0U && (raw[len - 1U] == '\n' || raw[len - 1U] == '\r')) {
    --len;
  }
  if (len < 11U || strncmp(raw, "CAL_ABORT|", 10) != 0) return false;
  uint32_t seq = 0U;
  if (!parseStrictUint32(raw + 10, len - 10U, &seq, true)) return false;
  if (outSeq != nullptr) *outSeq = seq;
  return true;
}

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
 * Verified OEM calibration sequence definition & non-blocking executor.
 * Production table (`VERIFIED_OEM_SEQUENCES`) is intentionally EMPTY until physical
 * bench verification is recorded for the exact EKOMILK Ultra / MILKANA KAM98-2A
 * PCB revision and OEM firmware version.
 */
enum class OemStepKind : uint8_t {
  PRESS_KEY = 0,
  ENTER_PASSCODE_SLOT = 1,
  APPLY_DIRECTION_POINTS = 2,
  WAIT_LCD_CONFIRMATION = 3,
};

struct OemSequenceStep {
  OemStepKind kind;
  KeypadKey key;
  KeypadKey incKey;
  KeypadKey decKey;
  uint8_t passcodeSlot;  // 1..3 for ENTER_PASSCODE_SLOT
  uint32_t settleDelayMs;
  const char* stageName;
};

struct VerifiedOemSequence {
  const char* profileId;
  const char* parameterId;
  bool physicallyVerified;
  bool supportsLcdConfirmation;
  uint32_t pulseDurationMs;
  uint32_t minPoints;
  uint32_t maxPoints;
  const OemSequenceStep* steps;
  size_t stepCount;
};

static constexpr const VerifiedOemSequence* VERIFIED_OEM_SEQUENCES = nullptr;
static constexpr size_t VERIFIED_OEM_SEQUENCE_COUNT = 0U;

inline const VerifiedOemSequence* findVerifiedOemSequence(
  const char* profileId,
  const char* parameterId,
  const VerifiedOemSequence* table = VERIFIED_OEM_SEQUENCES,
  size_t tableCount = VERIFIED_OEM_SEQUENCE_COUNT
) {
  if (
    profileId == nullptr || profileId[0] == '\0' ||
    parameterId == nullptr || parameterId[0] == '\0' ||
    table == nullptr || tableCount == 0U
  ) {
    // HARDWARE_SEQUENCE_NOT_VERIFIED: Do NOT invent menu sequences, delays, or passcode order.
    return nullptr;
  }
  for (size_t i = 0U; i < tableCount; ++i) {
    const VerifiedOemSequence& entry = table[i];
    if (
      entry.profileId != nullptr &&
      entry.parameterId != nullptr &&
      strcmp(entry.profileId, profileId) == 0 &&
      strcmp(entry.parameterId, parameterId) == 0
    ) {
      return &entry;
    }
  }
  return nullptr;
}

typedef bool (*OemPasscodeEncoderFn)(
  const char* passcode,
  uint8_t slot,
  KeypadKey* outKeys,
  size_t maxKeys,
  size_t* outCount
);

static constexpr size_t MAX_EXPANDED_OEM_ACTIONS = 128U;
static constexpr uint32_t OEM_LCD_CONFIRM_TIMEOUT_MS = 10000U;
static constexpr uint32_t OEM_PULSE_ACK_TIMEOUT_MS = 3000U;

enum class OemExecEventKind : uint8_t {
  NONE = 0,
  STAGE = 1,
  PULSE_KEY = 2,
  NEED_LCD_CONFIRM = 3,
  COMPLETED = 4,
  FAILED = 5,
};

struct OemExecEvent {
  OemExecEventKind kind = OemExecEventKind::NONE;
  uint32_t ticketSeq = 0U;
  KeypadKey key = KeypadKey::NONE;
  uint32_t pulseDurationMs = PULSE_DURATION_MS;
  const char* stage = "IDLE";
  const char* detail = "OK";
  char confirmedValueRaw[33] = {0};
  uint32_t keyCommandCount = 0U;
};

enum class OemExecPhase : uint8_t {
  IDLE = 0,
  EMIT_STARTED = 1,
  DISPATCH_NEXT = 2,
  WAIT_PULSE_ACK = 3,
  EMIT_KEY_DONE_STAGE = 4,
  WAIT_SETTLE = 5,
  EMIT_NEED_LCD = 6,
  WAIT_LCD_CONFIRM = 7,
  EMIT_LCD_STAGE = 8,
  EMIT_COMPLETED = 9,
  EMIT_FAILED = 10,
};

struct OemExpandedAction {
  KeypadKey key = KeypadKey::NONE;
  uint32_t settleDelayMs = 0U;
  const char* stageName = "APPLYING_ADJUSTMENT";
};

/**
 * Pure non-blocking state machine executing ONLY a physically verified OEM sequence.
 *
 * Safety invariants:
 * - Rejects nullptr, unverified profiles, empty step tables, unknown parameters, and out-of-range points.
 * - Never guesses passcode digit-entry encoding (requires explicit verified callback).
 * - Immediately halts on keypad action failure and wipes buffered passcode data.
 * - Never reports COMPLETED without genuine LCD/value confirmation evidence.
 */
struct OemSequenceExecutor {
  OemExecPhase phase = OemExecPhase::IDLE;
  uint32_t ticketSeq = 0U;
  uint32_t pulseDurationMs = PULSE_DURATION_MS;
  bool supportsLcdConfirmation = false;
  bool lcdStepReached = false;
  bool lcdConfirmed = false;
  char confirmedValueRaw[33] = {0};
  OemExpandedAction actions[MAX_EXPANDED_OEM_ACTIONS] = {};
  size_t actionCount = 0U;
  size_t actionIndex = 0U;
  uint32_t keyCommandCount = 0U;
  uint32_t phaseStartedAtMs = 0U;
  uint32_t activeSettleMs = 0U;
  const char* failStage = "NAVIGATING_PARAMETER";
  const char* failReason = "HARDWARE_SEQUENCE_NOT_VERIFIED";
  const char* lastStageName = "IDLE";

  bool isActive() const {
    return phase != OemExecPhase::IDLE;
  }

  void reset() {
    secureZeroize(confirmedValueRaw, sizeof(confirmedValueRaw));
    secureZeroize(actions, sizeof(actions));
    phase = OemExecPhase::IDLE;
    ticketSeq = 0U;
    pulseDurationMs = PULSE_DURATION_MS;
    supportsLcdConfirmation = false;
    lcdStepReached = false;
    lcdConfirmed = false;
    actionCount = 0U;
    actionIndex = 0U;
    keyCommandCount = 0U;
    phaseStartedAtMs = 0U;
    activeSettleMs = 0U;
    failStage = "NAVIGATING_PARAMETER";
    failReason = "HARDWARE_SEQUENCE_NOT_VERIFIED";
    lastStageName = "IDLE";
  }

  bool start(
    const DecryptedCalTicket& ticket,
    const VerifiedOemSequence* seqDef,
    uint32_t nowMs,
    OemPasscodeEncoderFn encodePasscodeFn = nullptr,
    const char** outFailStage = nullptr,
    const char** outFailReason = nullptr
  ) {
    reset();
    auto failStart = [&](const char* st, const char* rsn) -> bool {
      if (outFailStage != nullptr) *outFailStage = st;
      if (outFailReason != nullptr) *outFailReason = rsn;
      return false;
    };

    if (!ticket.valid || ticket.ticketSeq == 0U) {
      return failStart("AWAITING_DEVICE_AUTH", "TICKET_FORMAT_INVALID");
    }
    if (seqDef == nullptr || !seqDef->physicallyVerified) {
      return failStart("NAVIGATING_PARAMETER", "HARDWARE_SEQUENCE_NOT_VERIFIED");
    }
    if (
      seqDef->profileId == nullptr ||
      seqDef->parameterId == nullptr ||
      strcmp(ticket.profileId, seqDef->profileId) != 0 ||
      strcmp(ticket.parameterId, seqDef->parameterId) != 0
    ) {
      return failStart("NAVIGATING_PARAMETER", "UNKNOWN_PARAMETER_OR_PROFILE");
    }
    if (seqDef->steps == nullptr || seqDef->stepCount == 0U) {
      return failStart("NAVIGATING_PARAMETER", "SEQUENCE_DEFINITION_EMPTY");
    }
    if (ticket.direction != '+' && ticket.direction != '-') {
      return failStart("APPLYING_ADJUSTMENT", "INVALID_DIRECTION");
    }
    if (ticket.points < seqDef->minPoints || ticket.points > seqDef->maxPoints) {
      return failStart("APPLYING_ADJUSTMENT", "POINTS_OUT_OF_RANGE");
    }
    if (seqDef->pulseDurationMs < 50U || seqDef->pulseDurationMs > 2000U) {
      return failStart("NAVIGATING_PARAMETER", "INVALID_PULSE_DURATION");
    }

    size_t outIdx = 0U;
    bool hasLcdStep = false;

    for (size_t i = 0U; i < seqDef->stepCount; ++i) {
      const OemSequenceStep& st = seqDef->steps[i];
      const char* stName = (st.stageName != nullptr && st.stageName[0] != '\0')
        ? st.stageName
        : "NAVIGATING_PARAMETER";

      switch (st.kind) {
        case OemStepKind::PRESS_KEY: {
          if (keyToGpio(st.key) < 0 || outIdx >= MAX_EXPANDED_OEM_ACTIONS) {
            reset();
            return failStart(stName, "SEQUENCE_STEP_INVALID");
          }
          actions[outIdx++] = OemExpandedAction{st.key, st.settleDelayMs, stName};
          break;
        }
        case OemStepKind::ENTER_PASSCODE_SLOT: {
          if (encodePasscodeFn == nullptr || st.passcodeSlot < 1U || st.passcodeSlot > 3U) {
            reset();
            return failStart(stName, "PASSCODE_ENTRY_UNVERIFIED");
          }
          KeypadKey encKeys[32] = {};
          size_t encCount = 0U;
          const bool ok = encodePasscodeFn(
            ticket.passcodes[st.passcodeSlot - 1U],
            st.passcodeSlot,
            encKeys,
            32U,
            &encCount
          );
          if (!ok || encCount == 0U || (outIdx + encCount) > MAX_EXPANDED_OEM_ACTIONS) {
            secureZeroize(encKeys, sizeof(encKeys));
            reset();
            return failStart(stName, "PASSCODE_ENCODE_FAILED");
          }
          for (size_t k = 0U; k < encCount; ++k) {
            if (keyToGpio(encKeys[k]) < 0) {
              secureZeroize(encKeys, sizeof(encKeys));
              reset();
              return failStart(stName, "PASSCODE_KEY_INVALID");
            }
            actions[outIdx++] = OemExpandedAction{encKeys[k], st.settleDelayMs, stName};
          }
          secureZeroize(encKeys, sizeof(encKeys));
          break;
        }
        case OemStepKind::APPLY_DIRECTION_POINTS: {
          const KeypadKey dirKey = (ticket.direction == '+') ? st.incKey : st.decKey;
          if (keyToGpio(dirKey) < 0 || (outIdx + ticket.points) > MAX_EXPANDED_OEM_ACTIONS) {
            reset();
            return failStart(stName, "DIRECTION_STEP_INVALID");
          }
          for (uint32_t pt = 0U; pt < ticket.points; ++pt) {
            actions[outIdx++] = OemExpandedAction{dirKey, st.settleDelayMs, stName};
          }
          break;
        }
        case OemStepKind::WAIT_LCD_CONFIRMATION: {
          hasLcdStep = true;
          break;
        }
        default: {
          reset();
          return failStart(stName, "SEQUENCE_STEP_UNKNOWN");
        }
      }
    }

    if (outIdx == 0U && !hasLcdStep) {
      reset();
      return failStart("NAVIGATING_PARAMETER", "SEQUENCE_DEFINITION_EMPTY");
    }

    ticketSeq = ticket.ticketSeq;
    pulseDurationMs = seqDef->pulseDurationMs;
    supportsLcdConfirmation = seqDef->supportsLcdConfirmation || hasLcdStep;
    actionCount = outIdx;
    actionIndex = 0U;
    keyCommandCount = 0U;
    lcdStepReached = false;
    lcdConfirmed = false;
    phaseStartedAtMs = nowMs;
    phase = OemExecPhase::EMIT_STARTED;
    return true;
  }

  void onKeypadActionResult(uint32_t seq, bool ok, uint32_t nowMs, const char* reason = "KEYPAD_ACTION_FAILED") {
    if (phase != OemExecPhase::WAIT_PULSE_ACK || seq != ticketSeq) return;
    if (!ok) {
      failStage = lastStageName;
      failReason = (reason != nullptr && reason[0] != '\0') ? reason : "KEYPAD_ACTION_FAILED";
      phase = OemExecPhase::EMIT_FAILED;
      return;
    }
    ++keyCommandCount;
    phaseStartedAtMs = nowMs;
    phase = OemExecPhase::EMIT_KEY_DONE_STAGE;
  }

  void onLcdConfirmation(uint32_t seq, const char* valueRaw, uint32_t nowMs) {
    if (phase != OemExecPhase::WAIT_LCD_CONFIRM || seq != ticketSeq) return;
    if (valueRaw == nullptr || valueRaw[0] == '\0' || strcmp(valueRaw, "UNVERIFIED") == 0) {
      failStage = "CONFIRMING_FINAL_VALUE";
      failReason = "LCD_CONFIRMATION_MISSING";
      phase = OemExecPhase::EMIT_FAILED;
      return;
    }
    strncpy(confirmedValueRaw, valueRaw, sizeof(confirmedValueRaw) - 1U);
    confirmedValueRaw[sizeof(confirmedValueRaw) - 1U] = '\0';
    lcdConfirmed = true;
    phaseStartedAtMs = nowMs;
    phase = OemExecPhase::EMIT_LCD_STAGE;
  }

  OemExecEvent poll(uint32_t nowMs) {
    OemExecEvent ev{};
    ev.ticketSeq = ticketSeq;
    ev.keyCommandCount = keyCommandCount;
    ev.pulseDurationMs = pulseDurationMs;

    switch (phase) {
      case OemExecPhase::IDLE:
        return ev;

      case OemExecPhase::EMIT_STARTED:
        ev.kind = OemExecEventKind::STAGE;
        ev.stage = "SEQUENCE_STARTED";
        ev.detail = "OK";
        phaseStartedAtMs = nowMs;
        phase = OemExecPhase::DISPATCH_NEXT;
        return ev;

      case OemExecPhase::DISPATCH_NEXT:
        if (actionIndex < actionCount) {
          const OemExpandedAction& act = actions[actionIndex];
          lastStageName = act.stageName;
          activeSettleMs = act.settleDelayMs;
          ev.kind = OemExecEventKind::PULSE_KEY;
          ev.key = act.key;
          ev.stage = act.stageName;
          ev.detail = keyToName(act.key);
          phaseStartedAtMs = nowMs;
          phase = OemExecPhase::WAIT_PULSE_ACK;
          return ev;
        }
        if (!supportsLcdConfirmation) {
          failStage = "CONFIRMING_FINAL_VALUE";
          failReason = "LCD_CONFIRMATION_MISSING";
          phase = OemExecPhase::EMIT_FAILED;
          return poll(nowMs);
        }
        lcdStepReached = true;
        phaseStartedAtMs = nowMs;
        phase = OemExecPhase::EMIT_NEED_LCD;
        return poll(nowMs);

      case OemExecPhase::WAIT_PULSE_ACK:
        if (static_cast<uint32_t>(nowMs - phaseStartedAtMs) >= OEM_PULSE_ACK_TIMEOUT_MS) {
          failStage = lastStageName;
          failReason = "KEYPAD_ACTION_TIMEOUT";
          phase = OemExecPhase::EMIT_FAILED;
          return poll(nowMs);
        }
        return ev;

      case OemExecPhase::EMIT_KEY_DONE_STAGE:
        ev.kind = OemExecEventKind::STAGE;
        ev.stage = "KEYPAD_ACTION_COMPLETED";
        ev.detail = keyToName(actions[actionIndex].key);
        ++actionIndex;
        phaseStartedAtMs = nowMs;
        phase = (activeSettleMs > 0U) ? OemExecPhase::WAIT_SETTLE : OemExecPhase::DISPATCH_NEXT;
        return ev;

      case OemExecPhase::WAIT_SETTLE:
        if (static_cast<uint32_t>(nowMs - phaseStartedAtMs) >= activeSettleMs) {
          phase = OemExecPhase::DISPATCH_NEXT;
          return poll(nowMs);
        }
        return ev;

      case OemExecPhase::EMIT_NEED_LCD:
        ev.kind = OemExecEventKind::NEED_LCD_CONFIRM;
        ev.stage = "WAITING_MACHINE_ACCEPTANCE";
        ev.detail = "LCD_WAIT";
        phaseStartedAtMs = nowMs;
        phase = OemExecPhase::WAIT_LCD_CONFIRM;
        return ev;

      case OemExecPhase::WAIT_LCD_CONFIRM:
        if (static_cast<uint32_t>(nowMs - phaseStartedAtMs) >= OEM_LCD_CONFIRM_TIMEOUT_MS) {
          failStage = "CONFIRMING_FINAL_VALUE";
          failReason = "LCD_CONFIRMATION_MISSING";
          phase = OemExecPhase::EMIT_FAILED;
          return poll(nowMs);
        }
        return ev;

      case OemExecPhase::EMIT_LCD_STAGE:
        ev.kind = OemExecEventKind::STAGE;
        ev.stage = "LCD_CONFIRMATION_RECEIVED";
        ev.detail = confirmedValueRaw;
        phase = OemExecPhase::EMIT_COMPLETED;
        return ev;

      case OemExecPhase::EMIT_COMPLETED:
        if (!lcdConfirmed || confirmedValueRaw[0] == '\0') {
          failStage = "CONFIRMING_FINAL_VALUE";
          failReason = "LCD_CONFIRMATION_MISSING";
          phase = OemExecPhase::EMIT_FAILED;
          return poll(nowMs);
        }
        ev.kind = OemExecEventKind::COMPLETED;
        ev.stage = "COMPLETED";
        ev.detail = "OK";
        strncpy(ev.confirmedValueRaw, confirmedValueRaw, sizeof(ev.confirmedValueRaw) - 1U);
        ev.confirmedValueRaw[sizeof(ev.confirmedValueRaw) - 1U] = '\0';
        ev.keyCommandCount = keyCommandCount;
        reset();
        return ev;

      case OemExecPhase::EMIT_FAILED:
        ev.kind = OemExecEventKind::FAILED;
        ev.stage = failStage;
        ev.detail = failReason;
        ev.keyCommandCount = keyCommandCount;
        reset();
        return ev;

      default:
        reset();
        return ev;
    }
  }
};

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
