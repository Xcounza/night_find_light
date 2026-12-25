// 舵機單獨測試：不連 Wi-Fi，不需要後端
// 開機不會動。按一下板子上的 BOOT 鍵做一段；轉動中再按一下立刻停止
// 第 1 段：轉到正中央　第 2 段：左右各 20 度　第 3 段：左右各 70 度
// 藍燈：等待　綠燈：轉動中　紅燈：被按停　開機時長響一聲
#include <Arduino.h>

const int PIN_SERVO = 18;
const int PIN_RGB[3] = {5, 6, 7};      // R, G, B
const int PIN_BUZZER = 10;
const int PIN_BUTTON = 0;              // 板子上的 BOOT 鍵
const float US_PER_DEG = 10.0;         // 與正式韌體相同：1500 微秒是正中央

float angle = 0;
int stage = 0;

void lamp(int color) {                 // 0 紅、1 綠、2 藍
  for (int i = 0; i < 3; i++) digitalWrite(PIN_RGB[i], i == color ? HIGH : LOW);
}
void beep(int ms) {
  digitalWrite(PIN_BUZZER, HIGH); delay(ms);
  digitalWrite(PIN_BUZZER, LOW); delay(200);
}
void servoOff() {
  ledcDetach(PIN_SERVO);
  pinMode(PIN_SERVO, OUTPUT);
  digitalWrite(PIN_SERVO, LOW);
}
void servoWrite() { ledcWrite(PIN_SERVO, (uint32_t)((1500 + angle * US_PER_DEG) * 16384 / 20000)); }
bool pressed() { return digitalRead(PIN_BUTTON) == LOW; }
void waitRelease() { while (pressed()) delay(10); delay(50); }

// 等待時也能按停；被按停回傳 false
bool hold(int ms) {
  for (int i = 0; i < ms; i += 10) {
    if (pressed()) return false;
    delay(10);
  }
  return true;
}
bool moveTo(float goal) {              // 每秒 30 度
  while (angle != goal) {
    float gap = goal - angle;
    angle = fabsf(gap) <= 0.6f ? goal : angle + (gap > 0 ? 0.6f : -0.6f);
    servoWrite();
    if (!hold(20)) return false;
  }
  return hold(700);
}

void setup() {
  pinMode(PIN_SERVO, OUTPUT);
  digitalWrite(PIN_SERVO, LOW);
  for (int pin : PIN_RGB) pinMode(pin, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  Serial.begin(115200);
  lamp(2);
  beep(800);
  Serial.printf("舵機測試待命，重開原因 %d；按 BOOT 開始第 1 段\n", (int)esp_reset_reason());
}

void loop() {
  if (!pressed()) { delay(10); return; }
  waitRelease();
  stage = stage % 3 + 1;
  Serial.printf("第 %d 段開始\n", stage);
  for (int i = 0; i < stage; i++) beep(120);
  delay(1000);                         // 手離開
  lamp(1);
  angle = 0;
  bool ok = ledcAttach(PIN_SERVO, 50, 14);
  if (ok) {
    servoWrite();                      // 不知道原本停在哪，會直接轉到正中央
    ok = hold(1200);
    float range = stage == 2 ? 20 : 70;
    if (ok && stage > 1) ok = moveTo(-range) && moveTo(range) && moveTo(0);
  }
  servoOff();
  lamp(ok ? 2 : 0);
  Serial.printf("第 %d 段%s\n", stage, ok ? "完成" : "停止");
  if (!ok) { stage = 0; waitRelease(); }
}
