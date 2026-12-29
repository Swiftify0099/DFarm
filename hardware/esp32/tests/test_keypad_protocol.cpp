#include <cassert>
#include <cstdio>
#include <cstring>
#include "../dfarm-ekomilk-kam98/keypad_protocol.h"

using namespace dfarm_keypad;

static DecryptedCalTicket makeSampleTicket(uint32_t seq, const char* prof, const char* param, char dir, uint32_t pts) {
  DecryptedCalTicket t{};
  t.version = 1U;
  t.ticketSeq = seq;
  strncpy(t.orgId, "org-1", sizeof(t.orgId) - 1U);
  strncpy(t.centerId, "ctr-1", sizeof(t.centerId) - 1U);
  strncpy(t.deviceId, "DFARM-ESP32-TEST", sizeof(t.deviceId) - 1U);
  strncpy(t.profileId, prof, sizeof(t.profileId) - 1U);
  strncpy(t.parameterId, param, sizeof(t.parameterId) - 1U);
  t.direction = dir;
  t.points = pts;
  strncpy(t.passcodes[0], "111", sizeof(t.passcodes[0]) - 1U);
  strncpy(t.passcodes[1], "222", sizeof(t.passcodes[1]) - 1U);
  strncpy(t.passcodes[2], "333", sizeof(t.passcodes[2]) - 1U);
  t.valid = true;
  return t;
}

static bool testPasscodeEncoder(const char* passcode, uint8_t /*slot*/, KeypadKey* outKeys, size_t maxKeys, size_t* outCount) {
  if (passcode == nullptr || maxKeys < 2U) return false;
  outKeys[0] = KeypadKey::UP;
  outKeys[1] = KeypadKey::OK;
  *outCount = 2U;
  return true;
}

int main() {
  // 1. Production table MUST remain empty and return nullptr.
  assert(findVerifiedOemSequence("EKOMILK_ULTRA_KAM98_2A_UNVERIFIED", "ANY") == nullptr);
  assert(findVerifiedOemSequence("TEST_PROFILE", "TEST_PARAM") == nullptr);

  // 2. Unverified profile rejected.
  OemSequenceStep sampleSteps[] = {
    {OemStepKind::PRESS_KEY, KeypadKey::MODE, KeypadKey::NONE, KeypadKey::NONE, 0U, 50U, "ENTERING_MENU"},
    {OemStepKind::ENTER_PASSCODE_SLOT, KeypadKey::NONE, KeypadKey::NONE, KeypadKey::NONE, 1U, 20U, "ENTERING_PASSCODE_1"},
    {OemStepKind::APPLY_DIRECTION_POINTS, KeypadKey::NONE, KeypadKey::UP, KeypadKey::DOWN, 0U, 20U, "APPLYING_ADJUSTMENT"},
    {OemStepKind::WAIT_LCD_CONFIRMATION, KeypadKey::NONE, KeypadKey::NONE, KeypadKey::NONE, 0U, 0U, "CONFIRMING_FINAL_VALUE"},
  };
  VerifiedOemSequence unverifiedTable[] = {
    {"TEST_PROF", "TEST_PARAM", false, true, 250U, 1U, 5U, sampleSteps, 4U},
  };
  OemSequenceExecutor exec;
  const char* failStage = nullptr;
  const char* failReason = nullptr;
  DecryptedCalTicket t = makeSampleTicket(10U, "TEST_PROF", "TEST_PARAM", '+', 2U);
  assert(!exec.start(t, findVerifiedOemSequence("TEST_PROF", "TEST_PARAM", unverifiedTable, 1U), 100U, testPasscodeEncoder, &failStage, &failReason));
  assert(strcmp(failReason, "HARDWARE_SEQUENCE_NOT_VERIFIED") == 0);

  // 3. Unknown parameter rejected.
  VerifiedOemSequence verifiedTable[] = {
    {"TEST_PROF", "TEST_PARAM", true, true, 250U, 1U, 5U, sampleSteps, 4U},
  };
  assert(findVerifiedOemSequence("TEST_PROF", "UNKNOWN", verifiedTable, 1U) == nullptr);
  assert(!exec.start(t, nullptr, 100U, testPasscodeEncoder, &failStage, &failReason));
  assert(strcmp(failReason, "HARDWARE_SEQUENCE_NOT_VERIFIED") == 0);

  // 4. Empty sequence definition rejected.
  VerifiedOemSequence emptyTable[] = {
    {"TEST_PROF", "TEST_PARAM", true, true, 250U, 1U, 5U, nullptr, 0U},
  };
  assert(!exec.start(t, &emptyTable[0], 100U, testPasscodeEncoder, &failStage, &failReason));
  assert(strcmp(failReason, "SEQUENCE_DEFINITION_EMPTY") == 0);

  // 5. Passcode entry step refused when encoder callback is nullptr (never guesses digits).
  assert(!exec.start(t, &verifiedTable[0], 100U, nullptr, &failStage, &failReason));
  assert(strcmp(failReason, "PASSCODE_ENTRY_UNVERIFIED") == 0);

  // 6. Verified sequence executes all steps and completes ONLY after genuine LCD confirmation.
  uint32_t now = 1000U;
  assert(exec.start(t, &verifiedTable[0], now, testPasscodeEncoder, &failStage, &failReason));
  OemExecEvent ev = exec.poll(now);
  assert(ev.kind == OemExecEventKind::STAGE && strcmp(ev.stage, "SEQUENCE_STARTED") == 0);

  // Expected pulses: MODE (1) + passcode (2) + UP*2 (2) = 5 pulses
  int pulseCount = 0;
  int keyCompletedStages = 0;
  for (int guard = 0; guard < 50; ++guard) {
    now += 100U;
    ev = exec.poll(now);
    if (ev.kind == OemExecEventKind::PULSE_KEY) {
      ++pulseCount;
      exec.onKeypadActionResult(10U, true, now + 250U);
      now += 250U;
    } else if (ev.kind == OemExecEventKind::STAGE && strcmp(ev.stage, "KEYPAD_ACTION_COMPLETED") == 0) {
      ++keyCompletedStages;
    } else if (ev.kind == OemExecEventKind::NEED_LCD_CONFIRM) {
      break;
    } else {
      assert(ev.kind == OemExecEventKind::NONE);
    }
  }
  assert(pulseCount == 5);
  assert(keyCompletedStages == 5);
  assert(ev.kind == OemExecEventKind::NEED_LCD_CONFIRM);

  // Feed genuine LCD confirmation
  exec.onLcdConfirmation(10U, "4.70", now + 200U);
  ev = exec.poll(now + 200U);
  assert(ev.kind == OemExecEventKind::STAGE && strcmp(ev.stage, "LCD_CONFIRMATION_RECEIVED") == 0);
  ev = exec.poll(now + 210U);
  assert(ev.kind == OemExecEventKind::COMPLETED);
  assert(strcmp(ev.confirmedValueRaw, "4.70") == 0);
  assert(ev.keyCommandCount == 5U);

  // 7. Missing LCD confirmation fails closed (never reports success!).
  now = 5000U;
  assert(exec.start(t, &verifiedTable[0], now, testPasscodeEncoder, &failStage, &failReason));
  for (int guard = 0; guard < 50; ++guard) {
    now += 100U;
    ev = exec.poll(now);
    if (ev.kind == OemExecEventKind::PULSE_KEY) {
      exec.onKeypadActionResult(10U, true, now + 250U);
      now += 250U;
    } else if (ev.kind == OemExecEventKind::NEED_LCD_CONFIRM) {
      break;
    }
  }
  assert(ev.kind == OemExecEventKind::NEED_LCD_CONFIRM);
  exec.onLcdConfirmation(10U, nullptr, now + 50U);
  ev = exec.poll(now + 50U);
  assert(ev.kind == OemExecEventKind::FAILED);
  assert(strcmp(ev.detail, "LCD_CONFIRMATION_MISSING") == 0);

  // 8. Keypad action failure stops execution immediately.
  now = 9000U;
  assert(exec.start(t, &verifiedTable[0], now, testPasscodeEncoder, &failStage, &failReason));
  ev = exec.poll(now);
  assert(ev.kind == OemExecEventKind::STAGE);
  ev = exec.poll(now + 10U);
  assert(ev.kind == OemExecEventKind::PULSE_KEY);
  exec.onKeypadActionResult(10U, false, now + 20U, "GPIO_FAULT");
  ev = exec.poll(now + 20U);
  assert(ev.kind == OemExecEventKind::FAILED);
  assert(strcmp(ev.detail, "GPIO_FAULT") == 0);
  assert(!exec.isActive());

  // 9. Sequence without LCD confirmation capability never reports COMPLETED.
  VerifiedOemSequence noLcdTable[] = {
    {"TEST_PROF", "TEST_PARAM", true, false, 250U, 1U, 5U, sampleSteps, 1U},
  };
  now = 12000U;
  assert(exec.start(t, &noLcdTable[0], now, testPasscodeEncoder, &failStage, &failReason));
  ev = exec.poll(now); // STARTED
  ev = exec.poll(now + 10U); // PULSE MODE
  assert(ev.kind == OemExecEventKind::PULSE_KEY);
  exec.onKeypadActionResult(10U, true, now + 260U);
  ev = exec.poll(now + 260U); // KEYPAD_ACTION_COMPLETED
  ev = exec.poll(now + 400U); // After settle -> no LCD confirmation -> FAILED!
  assert(ev.kind == OemExecEventKind::FAILED);
  assert(strcmp(ev.detail, "LCD_CONFIRMATION_MISSING") == 0);

  // 10. CAL_ABORT detector works cleanly.
  uint32_t abortSeq = 0U;
  assert(isCalAbortWire("CAL_ABORT|42\n", 13U, &abortSeq));
  assert(abortSeq == 42U);
  assert(isCalAbortWire("CAL_ABORT|0", 11U, &abortSeq));
  assert(abortSeq == 0U);
  assert(!isCalAbortWire("CAL_COMMIT|1", 12U, &abortSeq));

  // 11. Zero byte helper.
  uint8_t zeros[32] = {0};
  assert(isAllZeroBytes(zeros, 32U));
  zeros[15] = 1U;
  assert(!isAllZeroBytes(zeros, 32U));

  std::puts("OK: all keypad_protocol.h executor & gate tests passed");
  return 0;
}
