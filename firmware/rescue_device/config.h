// 腳位與可調整的數值
#pragma once
#include <Arduino.h>

const int PIN_LDR = 4;                  // KY-018 的 S（接 3V3，不可接 5V）
const int PIN_SERVO = 18;               // 舵機訊號線（電源另接 5V，GND 要共用）
const int PIN_RGB[3] = {5, 6, 7};       // R, G, B
const int PIN_SDA = 8, PIN_SCL = 9;     // OLED
const int PIN_BUZZER = 10;              // KY-012 有源蜂鳴器
const int PIN_DHT = 11;

const bool COMMON_ANODE = false;        // 燈的亮滅相反時改成 true
const bool SERVO_REVERSED = true;       // 預設方向；在筆電「設定」校正後，以存在板子裡的結果為準

// 無舵機測試模式：設 false 時不輸出舵機訊號，方位是假的（求救燈固定在 TEST_BEARING），
// 吸管要一直對準燈；其他零件照常動作，任務紀錄標為「模擬」。正式展示前必須改回 true
const bool SERVO_INSTALLED = true;
const float TEST_BEARING = 30, TEST_BEAM = 8;

const float ANGLE_LIMIT = 70;           // 左右最多轉幾度；舵機到底會叫時調小
const int SERVO_CENTER_US = 1500;       // 正中央的脈寬
const float SERVO_US_PER_DEG = 10.0;    // 每度的脈寬；實際角度不準時調整
const float TURN_SPEED = 30, SCAN_SPEED = 45, LOCK_SPEED = 20;   // 度／秒

const int MIN_DIFF = 600;               // 燈亮與燈滅至少要差這麼多；實測對準 1784、偏開漏光 260
const unsigned long SAMPLE_MS = 5;
const unsigned long STABLE_MS = 30;     // 亮滅要穩定這麼久才算數

const int DASH_MIN_MS = 400;            // 亮這麼久就算劃；這兩個時間要和後端相同
const int LETTER_GAP_MS = 900;          // 暗這麼久就算一個字母打完
const unsigned long KEYS_MS = 50;       // 求救機的橫條多久重畫一次

const unsigned long HEARTBEAT_LIMIT_MS = 2000;  // 這麼久沒收到後端訊息就自己停
const int MIN_FLASH_MS = 334;           // 一次亮加滅的最短時間（每秒不超過 3 閃）
