// 光感測：判斷「看到求救燈」與每次亮滅多久
#pragma once
#include <Preferences.h>
#include <utility>
#include "config.h"
#include "parts.h"

const int BINS = 2 * (int)ANGLE_LIMIT + 1;     // 每度一格
int ambient[BINS];            // 自檢時燈滅的讀值，每個方向的環境光不同
int glow[BINS];               // 自檢時燈亮的讀值
bool haveProfile = false, calibrated = false;
int offLevel = 0, onLevel = 0;
float lampAngle = 0;          // 求救燈所在角度

int eyeValue = 0;
bool lit = false, candidate = false;
unsigned long litSince = 0, candidateSince = 0;
long sum = 0;
int samples = 0;
Preferences store;

int binOf(float a) { return constrain((int)lroundf(a) + (int)ANGLE_LIMIT, 0, BINS - 1); }

void eyeSample() {
  int total = 0;
  for (int i = 0; i < 4; i++) total += analogRead(PIN_LDR);
  eyeValue = total / 4;
  if (!SERVO_INSTALLED) {        // 假裝轉開時看不到燈：改用最近一次燈滅的讀值
    static int dark = eyeValue;
    static unsigned long lampOnAt = 0;
    if (lampOn) lampOnAt = millis();
    else if (millis() - lampOnAt > 300) dark = eyeValue;
    if (fabsf(angle - TEST_BEARING) > TEST_BEAM) eyeValue = dark;
  }
  sum += eyeValue;
  samples++;
}
void averageStart() { sum = 0; samples = 0; }
int average() { return samples ? sum / samples : eyeValue; }

// 對準求救燈時用精準校正；其他方向用自檢記下的環境光
int offAt(float a) {
  return haveProfile && fabsf(a - lampAngle) > 3 ? ambient[binOf(a)] : offLevel;
}

void eyeCalibrate(int off, int on, float at) {
  offLevel = off; onLevel = on; lampAngle = at; calibrated = true;
  int saved[2] = {off, on};
  store.putBytes("levels", saved, sizeof saved);
  store.putFloat("angle", at);
}
// 左右對調：舵機實際位置不變，只把角度的正負號與各方向的環境光反過來
void flipDirection() {
  servoReversed = !servoReversed;
  angle = -angle;
  angleGoal = -angleGoal;
  for (int i = 0; i < BINS / 2; i++) std::swap(ambient[i], ambient[BINS - 1 - i]);
  store.putBool("reversed", servoReversed);
}
// 主控板中途重開時沿用上次校正
void eyeStart() {
  store.begin("eye");
  servoReversed = store.getBool("reversed", SERVO_REVERSED);
  int saved[2];
  if (store.getBytes("levels", saved, sizeof saved) == sizeof saved && abs(saved[1] - saved[0]) >= MIN_DIFF) {
    offLevel = saved[0]; onLevel = saved[1];
    lampAngle = store.getFloat("angle", 0);
    calibrated = true;
  }
}

void eyeReset(unsigned long now) {
  lit = candidate = false;
  litSince = candidateSince = now;
}

// 亮滅改變時回傳 true；ended 是剛結束的狀態維持多久
bool eyeUpdate(unsigned long now, float a, unsigned long& ended) {
  if (!calibrated) return false;
  // 換算成 0（燈滅）到 1（燈亮）；亮時讀值變大或變小都適用
  float ratio = (float)(eyeValue - offAt(a)) / (onLevel - offLevel);
  bool raw = ratio > (lit ? .4f : .6f);
  if (raw != candidate) { candidate = raw; candidateSince = now; }
  if (candidate == lit || now - candidateSince < STABLE_MS) return false;
  ended = candidateSince - litSince;
  lit = candidate;
  litSince = candidateSince;
  return true;
}
