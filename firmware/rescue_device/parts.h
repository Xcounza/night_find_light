// 會動、會亮、會響的零件，以及溫濕度；全部不用 delay 等待
#pragma once
#include "config.h"
#include "oled.h"

// ---------- 求救燈 ----------
const int MAX_PATTERN = 80;
int pattern[MAX_PATTERN], patternLength = 0, patternIndex = 0;
unsigned long patternNext = 0;
bool lampOn = false;

void lampWrite(bool on) {
  lampOn = on;
  for (int pin : PIN_RGB) digitalWrite(pin, on != COMMON_ANODE ? HIGH : LOW);
}
void lampSet(bool on) {
  patternLength = 0;
  lampWrite(on);
}
// pattern 已填好：從滅開始，滅亮交替
void lampPlay(int length) {
  patternLength = length;
  patternIndex = 0;
  patternNext = millis() + pattern[0];
  lampWrite(false);
}
void lampUpdate(unsigned long now) {
  while (patternLength && (long)(now - patternNext) >= 0) {
    if (++patternIndex >= patternLength) patternIndex = 1;   // 重複時跳過開頭的暗
    lampWrite(patternIndex % 2 == 1);
    patternNext += pattern[patternIndex];
  }
}

// ---------- 舵機 ----------
// SG90 不會回報位置，angle 是「命令到的角度」
float angle = 0, angleGoal = 0, servoSpeed = TURN_SPEED;
bool servoPowered = false, servoReversed = SERVO_REVERSED;
unsigned long servoMovedAt = 0;

// 不送訊號：寬度設 0，硬體會先送完目前這個脈衝。
// 不可直接 ledcDetach：切到一半的脈衝變短，舵機會當成別的角度而突然跑開
void servoOff() {
  if (servoPowered) ledcWrite(PIN_SERVO, 0);
  servoPowered = false;
}
void servoStart() {
  pinMode(PIN_SERVO, OUTPUT);
  digitalWrite(PIN_SERVO, LOW);
  if (SERVO_INSTALLED && ledcAttach(PIN_SERVO, 50, 14)) ledcWrite(PIN_SERVO, 0);
}
void servoGo(float goal, float speed) {
  angleGoal = constrain(goal, -ANGLE_LIMIT, ANGLE_LIMIT);
  servoSpeed = speed;
}
void servoStop() {
  angleGoal = angle;
  servoOff();
}
bool servoArrived() { return angle == angleGoal; }

void servoUpdate(unsigned long now, float seconds) {
  if (angle != angleGoal) {
    float step = servoSpeed * seconds, gap = angleGoal - angle;
    angle = fabsf(gap) <= step ? angleGoal : angle + (gap > 0 ? step : -step);
    servoMovedAt = now;
    if (!SERVO_INSTALLED) return;
    servoPowered = true;
    float us = SERVO_CENTER_US + (servoReversed ? -angle : angle) * SERVO_US_PER_DEG;
    ledcWrite(PIN_SERVO, (uint32_t)(us * 16384 / 20000));
  } else if (servoPowered && now - servoMovedAt > 500) {
    servoOff();   // 到位後斷訊號，避免抖動影響光感測
  }
}

// ---------- 蜂鳴器：響、停、響、停…（毫秒） ----------
const int BUZZ_TEST[] = {600, 0}, BUZZ_FOUND[] = {120, 100, 120, 100, 120, 0}, BUZZ_REPLY[] = {450, 200, 450, 0};
const int* buzz = nullptr;
bool buzzOn = false;
unsigned long buzzNext = 0;

void buzzerStop() {
  buzz = nullptr;
  buzzOn = false;
  digitalWrite(PIN_BUZZER, LOW);
}
void buzzerPlay(const int* rhythm) {
  buzz = rhythm;
  buzzOn = true;
  buzzNext = millis() + *buzz;
  digitalWrite(PIN_BUZZER, HIGH);
}
void buzzerUpdate(unsigned long now) {
  if (!buzz || (long)(now - buzzNext) < 0) return;
  if (*++buzz == 0) { buzzerStop(); return; }
  buzzOn = !buzzOn;
  digitalWrite(PIN_BUZZER, buzzOn ? HIGH : LOW);
  buzzNext = now + *buzz;
}

// ---------- DHT11 ----------
float temperature = 0, humidity = 0;
bool dhtGood = false, dhtWaiting = false;
unsigned long dhtAt = 0;

// 等腳位離開 level；回傳等了幾微秒，太久回傳 -1
int dhtWait(int level) {
  unsigned long start = micros();
  while (digitalRead(PIN_DHT) == level)
    if (micros() - start > 120) return -1;
  return micros() - start;
}
bool dhtRead() {
  uint8_t data[5] = {};
  bool ok = true;
  noInterrupts();          // 約 4 毫秒，量脈衝長度不能被打斷
  pinMode(PIN_DHT, INPUT_PULLUP);
  delayMicroseconds(5);    // 等線路回到高電位
  ok = dhtWait(HIGH) >= 0 && dhtWait(LOW) >= 0 && dhtWait(HIGH) >= 0;
  for (int i = 0; ok && i < 40; i++) {
    int low = dhtWait(LOW), high = low < 0 ? -1 : dhtWait(HIGH);
    ok = high >= 0;
    data[i / 8] = data[i / 8] << 1 | (high > 48);   // 約 27 微秒是 0、70 微秒是 1
  }
  interrupts();
  if (!ok || (uint8_t)(data[0] + data[1] + data[2] + data[3]) != data[4]) return false;
  humidity = data[0] + data[1] * .1f;
  temperature = (data[2] + (data[3] & 0x7f) * .1f) * (data[3] & 0x80 ? -1 : 1);
  return humidity > 0 && humidity <= 100;
}
// 先拉低 20 毫秒再讀；讀完一次回傳 true，結果在 dhtGood
bool dhtUpdate(unsigned long now, unsigned long interval) {
  if (!dhtWaiting && now - dhtAt >= interval) {
    pinMode(PIN_DHT, OUTPUT);
    digitalWrite(PIN_DHT, LOW);
    dhtWaiting = true;
    dhtAt = now;
  } else if (dhtWaiting && now - dhtAt >= 20) {
    dhtWaiting = false;
    dhtGood = dhtRead();
    return true;
  }
  return false;
}

void partsStart() {
  for (int pin : PIN_RGB) pinMode(pin, OUTPUT);
  lampSet(false);
  pinMode(PIN_BUZZER, OUTPUT);
  buzzerStop();
  servoStart();
  pinMode(PIN_DHT, INPUT_PULLUP);
  Wire.begin(PIN_SDA, PIN_SCL, 400000);
}
