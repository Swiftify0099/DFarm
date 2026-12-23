#pragma once
/*
  DFarm EKOMILK Ultra / MILKANA KAM98-2A — Pure Keypad BLE Command Protocol Header

  Completely decoupled from RS232 AnalyzerSerial (GPIO16 RX / GPIO17 TX unused).
  Contains zero Arduino/BLE dependencies so it can be unit-tested on host compilers
  as well as compiled inside dfarm-ekomilk-kam98.ino on ESP32-WROOM-32.

  Command wire format (BLE NUS RX):
    KEY|<commandId>|<keyName>
  Valid keyName values and physical GPIO mapping:
    MODE -> GPIO25
    UP   -> GPIO26
    DOWN -> GPIO27
    OK   -> GPIO32
  Active-HIGH pulse duration: 250 ms (non-blocking millis() state machine)
  ACK wire payload (inside Esp32BridgeEnvelopeV1 msgType="DIAGNOSTICS"):
    KEY_ACK|<commandId>|<keyName>|PULSED
  Rejection wire payload (inside Esp32BridgeEnvelopeV1 msgType="DIAGNOSTICS"):
    KEY_ERR|<commandId|0>|<keyName|NONE>|<REASON>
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

static constexpr uint32_t PULSE_DURATION_MS = 250U;
static constexpr size_t MAX_COMMAND_BYTES = 32U;
static constexpr size_t RECENT_ID_RING_SIZE = 16U;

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

  // Strip at most trailing \r or \n delimiters; reject embedded control characters.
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

  // Must start with exact prefix "KEY|"
  if (len < 6U || strncmp(raw, "KEY|", 4) != 0) {
    out.error = ParseError::MALFORMED;
    return out;
  }

  // Locate second '|' delimiter
  const char* idStart = raw + 4;
  size_t idLen = 0;
  while ((4U + idLen) < len && idStart[idLen] != '|') {
    ++idLen;
  }
  if (idLen == 0U || (4U + idLen) >= len) {
    out.error = ParseError::MALFORMED;
    return out;
  }
  if (idLen > 10U || idStart[0] == '0') {
    out.error = ParseError::INVALID_ID;
    return out;
  }

  uint64_t parsedId = 0;
  for (size_t i = 0; i < idLen; ++i) {
    const char ch = idStart[i];
    if (ch < '0' || ch > '9') {
      out.error = ParseError::INVALID_ID;
      return out;
    }
    parsedId = parsedId * 10ULL + static_cast<uint64_t>(ch - '0');
    if (parsedId > 0xFFFFFFFFULL) {
      out.error = ParseError::INVALID_ID;
      return out;
    }
  }
  if (parsedId == 0ULL) {
    out.error = ParseError::INVALID_ID;
    return out;
  }
  out.commandId = static_cast<uint32_t>(parsedId);

  const char* keyStart = idStart + idLen + 1U;
  const size_t keyLen = len - (4U + idLen + 1U);
  if (keyLen == 0U) {
    out.error = ParseError::INVALID_KEY;
    return out;
  }

  // Reject any extra '|' delimiters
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

  /**
   * Attempts to begin a pulse. Caller drives the returned gpioPin HIGH when ParseError::NONE.
   */
  ParseError beginPulse(uint32_t commandId, KeypadKey key, uint32_t nowMs, int* outPin) {
    if (pulsing) {
      return ParseError::BUSY;
    }
    const int pin = keyToGpio(key);
    if (pin < 0) {
      return ParseError::INVALID_KEY;
    }
    if (isDuplicateOrReplay(commandId)) {
      return ParseError::DUPLICATE_OR_REPLAY;
    }
    recordAcceptedId(commandId);
    pulsing = true;
    activeCommandId = commandId;
    activeKey = key;
    activePin = pin;
    pulseStartedAtMs = nowMs;
    if (outPin != nullptr) {
      *outPin = pin;
    }
    return ParseError::NONE;
  }

  /**
   * Polled every loop() iteration. Overflow-safe elapsed time check.
   * When ready == true, caller must drive all keypad pins LOW and emit KEY_ACK.
   */
  CompletionEvent poll(uint32_t nowMs) {
    CompletionEvent ev{false, 0U, KeypadKey::NONE, -1};
    if (!pulsing) {
      return ev;
    }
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

  /**
   * Safe reset path: drops any active pulse state while retaining replay protection IDs.
   * Caller must drive all keypad GPIOs LOW immediately.
   */
  void abortPulse() {
    pulsing = false;
    activeCommandId = 0U;
    activeKey = KeypadKey::NONE;
    activePin = -1;
    pulseStartedAtMs = 0U;
  }
};

}  // namespace dfarm_keypad
