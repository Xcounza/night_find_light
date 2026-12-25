// 夜山尋光：主控板韌體
// 板子：ESP32S3 Dev Module；不需要外部函式庫
// 後端決定流程；這裡只執行指令、量測並回報。通訊格式見 docs/protocol.md
#include <cJSON.h>
#include "config.h"
#include "net.h"
#include "parts.h"
#include "eye.h"

enum Job { NONE, SELF_CHECK, LOCK };
Job job = NONE;
int step = 0;
unsigned long stepAt = 0;
int lampLevel = 0;                      // 燈亮時的平均讀值
int bestValue = 0;
float bestAngle = 0, lockFrom = 0;
bool checkOled = false, checkLight = false;
char lightDetail[80] = "";
bool findSide = false, sideFlipped = false;   // 方向校正：燈放右邊，掃描後判斷左右有沒有相反
unsigned long lastHeard = 0;

void nextStep() { step++; stepAt = millis(); }
void startJob(Job which) { job = which; step = 0; stepAt = millis(); }

// ---------- 安全停止 ----------
void halt(const char* why) {
  if (!lampOn && !patternLength && servoArrived() && !servoPowered && !buzz && job == NONE) return;
  Serial.printf("停止：%s\n", why);
  job = NONE;
  lampSet(false);
  servoStop();
  buzzerStop();
}

void sendLight(bool on, unsigned long ms) {
  char payload[48];
  snprintf(payload, sizeof payload, "{\"on\":%s,\"ms\":%lu}", on ? "true" : "false", min(ms, 3600000UL));
  sendMessage("light", payload);
}

// ---------- 自檢 ----------
// 全程燈只亮一次：先關燈掃一遍記環境光，再開燈掃回來，差最多的方向就是求救燈
void selfCheckUpdate(unsigned long now) {
  unsigned long waited = now - stepAt;
  switch (step) {
    case 0:
      if (lit) sendLight(false, now - litSince);
      eyeReset(now);
      buzzerStop();
      lampSet(false);
      oledReady = false;                // 強制重新初始化，換過線也能恢復
      checkOled = oledShow("SELF CHECK", "PLEASE WAIT");
      dhtGood = false;
      for (int i = 0; i < BINS; i++) ambient[i] = glow[i] = -1;
      servoGo(-ANGLE_LIMIT, SCAN_SPEED);
      nextStep();
      break;
    case 1:
      if (!servoArrived()) stepAt = now;
      else if (waited > 400) { servoGo(ANGLE_LIMIT, SCAN_SPEED); nextStep(); }
      break;
    case 2:
      ambient[binOf(angle)] = eyeValue;
      if (servoArrived()) { lampSet(true); nextStep(); }
      break;
    case 3:
      if (waited > 400) { servoGo(-ANGLE_LIMIT, SCAN_SPEED); nextStep(); }
      break;
    case 4:
      glow[binOf(angle)] = eyeValue;
      if (servoArrived()) {
        int best = 0;
        bestAngle = 0;
        for (int i = 0; i < BINS; i++) {
          if (ambient[i] < 0) ambient[i] = i ? ambient[i - 1] : eyeValue;
          if (glow[i] >= 0 && abs(glow[i] - ambient[i]) > best) {
            best = abs(glow[i] - ambient[i]);
            bestAngle = i - ANGLE_LIMIT;
          }
        }
        servoGo(bestAngle, SCAN_SPEED);
        nextStep();
      }
      break;
    case 5:                             // 對準後量燈亮
      if (!servoArrived()) stepAt = now;
      else if (waited < 500) averageStart();
      else if (waited > 750) { lampLevel = average(); lampSet(false); nextStep(); }
      break;
    case 6:                             // 再量燈滅
      if (waited < 500) averageStart();
      else if (waited > 750) {
        int off = average(), diff = abs(lampLevel - off);
        checkLight = diff >= MIN_DIFF;
        lightDetail[0] = 0;
        if (findSide && checkLight && fabsf(bestAngle) < 10) {
          checkLight = false;
          strcpy(lightDetail, "燈太靠近中央，請往右放");
        } else if (findSide && checkLight && bestAngle < 0) {
          flipDirection();
          bestAngle = -bestAngle;
          sideFlipped = true;
        }
        if (checkLight) { haveProfile = true; eyeCalibrate(off, lampLevel, bestAngle); }
        else if (!lightDetail[0]) snprintf(lightDetail, sizeof lightDetail, "亮暗差 %d，太亮或沒照到燈", diff);
        Serial.printf("光檢查：方向 %.0f 度，燈滅 %d，燈亮 %d\n", bestAngle, off, lampLevel);
        servoGo(0, SCAN_SPEED);
        nextStep();
      }
      break;
    case 7:                             // 轉回正中央才回報
      if (!servoArrived() || waited < 300) break;
      eyeReset(now);
      job = NONE;
      char payload[260];
      if (findSide) {
        snprintf(payload, sizeof payload, "{\"ok\":%s,\"changed\":%s,\"deg\":%.0f,\"detail\":\"%s\"}",
                 checkLight ? "true" : "false", sideFlipped ? "true" : "false", bestAngle, lightDetail);
        sendMessage("direction", payload);
        break;
      }
      snprintf(payload, sizeof payload,
               "{\"oled\":{\"ok\":%s,\"detail\":\"%s\"},\"dht\":{\"ok\":%s,\"detail\":\"%s\"},\"light\":{\"ok\":%s,\"detail\":\"%s\"}}",
               checkOled ? "true" : "false", checkOled ? "" : "找不到螢幕", dhtGood ? "true" : "false",
               dhtGood ? "" : "讀不到數值", checkLight ? "true" : "false", lightDetail);
      sendMessage("check", payload);
      break;
  }
}

// ---------- 鎖定 ----------
// 在附近細掃找最亮處，再關燈一次確認那真的是求救燈（不是窗戶或日光燈）
void lockUpdate(unsigned long now) {
  unsigned long waited = now - stepAt;
  int direction = onLevel > offLevel ? 1 : -1;
  switch (step) {
    case 0:
      lampSet(true);
      lockFrom = angle;
      bestValue = INT_MIN;
      servoGo(lockFrom - 12, LOCK_SPEED * 2);
      nextStep();
      break;
    case 1:
      if (!servoArrived()) stepAt = now;
      else if (waited > 150) { servoGo(lockFrom + 12, LOCK_SPEED); nextStep(); }
      break;
    case 2:
      if (eyeValue * direction > bestValue) { bestValue = eyeValue * direction; bestAngle = angle; }
      if (servoArrived()) { servoGo(bestAngle, LOCK_SPEED * 2); nextStep(); }
      break;
    case 3:
      if (!servoArrived()) stepAt = now;
      else if (waited < 300) averageStart();
      else if (waited > 450) { lampLevel = average(); lampSet(false); nextStep(); }
      break;
    case 4:
      if (waited < 400) averageStart();
      else if (waited > 550) {
        int off = average();
        job = NONE;
        lampSet(true);
        if ((lampLevel - off) * direction < max(MIN_DIFF, abs(onLevel - offLevel) * 2 / 5)) {
          Serial.println("鎖定失敗：最亮處不是求救燈");   // 不回報，後端逾時後會重新搜尋
          break;
        }
        eyeCalibrate(off, lampLevel, bestAngle);
        char payload[32];
        snprintf(payload, sizeof payload, "{\"deg\":%.1f}", bestAngle);
        sendMessage("locked", payload);
      }
      break;
  }
}

// ---------- 指令 ----------
const char* text(const cJSON* payload, const char* name) {
  const char* value = cJSON_GetStringValue(cJSON_GetObjectItem(payload, name));
  return value ? value : "";
}

// 完成回傳 nullptr，否則回傳錯誤原因
const char* loadPattern(const cJSON* list) {
  int count = cJSON_GetArraySize(list);
  if (count < 3 || count > MAX_PATTERN || count % 2 == 0) return "bad pattern";
  int loaded[MAX_PATTERN], i = 0;
  const cJSON* item;
  cJSON_ArrayForEach(item, list) {
    if (!cJSON_IsNumber(item) || item->valueint < 0 || item->valueint > 10000) return "bad pattern";
    loaded[i++] = item->valueint;
  }
  for (i = 1; i < count; i += 2)
    if (loaded[i] + loaded[i + 1] < MIN_FLASH_MS) return "flash too fast";
  memcpy(pattern, loaded, count * sizeof(int));
  lampPlay(count);
  return nullptr;
}

const char* execute(const char* type, const cJSON* payload) {
  if (!strcmp(type, "stop")) { halt("後端要求"); return nullptr; }
  if (!strcmp(type, "oled")) {
    const cJSON* lines = cJSON_GetObjectItem(payload, "lines");
    const char* first = cJSON_GetStringValue(cJSON_GetArrayItem(lines, 0));
    const char* second = cJSON_GetStringValue(cJSON_GetArrayItem(lines, 1));
    first = first ? first : "";
    second = second ? second : "";
    bool shown = cJSON_IsTrue(cJSON_GetObjectItem(payload, "keys"))
                   ? keysShow(first, second, cJSON_IsTrue(cJSON_GetObjectItem(payload, "fresh")))
                   : oledShow(first, second);
    return shown ? nullptr : "oled not found";
  }
  if (!strcmp(type, "buzz")) {
    const char* name = text(payload, "pattern");
    const int* rhythm = !strcmp(name, "test") ? BUZZ_TEST : !strcmp(name, "found") ? BUZZ_FOUND
                      : !strcmp(name, "reply") ? BUZZ_REPLY : nullptr;
    if (!rhythm) return "bad buzz";
    buzzerPlay(rhythm);
    return nullptr;
  }
  if (!strcmp(type, "selfcheck")) { findSide = false; startJob(SELF_CHECK); return nullptr; }
  if (!strcmp(type, "direction")) {
    if (!SERVO_INSTALLED) return "no servo";
    findSide = true;
    sideFlipped = false;
    startJob(SELF_CHECK);
    return nullptr;
  }
  if (!strcmp(type, "lock")) {
    if (!calibrated) return "not calibrated";
    startJob(LOCK);
    return nullptr;
  }
  if (!strcmp(type, "turn")) {
    const cJSON* dir = cJSON_GetObjectItem(payload, "dir");
    if (!cJSON_IsNumber(dir)) return "bad direction";
    int direction = dir->valueint;
    job = NONE;
    servoGo(direction ? (direction > 0 ? ANGLE_LIMIT : -ANGLE_LIMIT) : angle, TURN_SPEED);
    return nullptr;
  }
  if (!strcmp(type, "aim")) {
    const cJSON* deg = cJSON_GetObjectItem(payload, "deg");
    if (!cJSON_IsNumber(deg)) return "bad angle";
    job = NONE;
    servoGo(deg->valuedouble, TURN_SPEED);
    return nullptr;
  }
  if (!strcmp(type, "light")) {
    job = NONE;
    lampSet(cJSON_IsTrue(cJSON_GetObjectItem(payload, "on")));
    return nullptr;
  }
  if (!strcmp(type, "signal")) {
    job = NONE;
    return loadPattern(cJSON_GetObjectItem(payload, "pattern"));
  }
  return "unknown command";
}

void handleMessage(const char* raw) {
  cJSON* message = cJSON_Parse(raw);
  const char* type = text(message, "type");
  if (*type && strcmp(type, "hb")) {
    const char* error = execute(type, cJSON_GetObjectItem(message, "payload"));
    if (error) Serial.printf("指令 %s 失敗：%s\n", type, error);
    char payload[80];
    if (error) snprintf(payload, sizeof payload, "{\"ok\":false,\"text\":\"%s\"}", error);
    else strcpy(payload, "{\"ok\":true}");
    sendMessage("ack", payload, text(message, "id"));
  }
  cJSON_Delete(message);
}

// ---------- 主程式 ----------
void setup() {
  partsStart();                         // 先確定燈滅、馬達停、不出聲
  Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxTimeoutMs(0);             // 沒開序列埠視窗時不等待
#endif
  eyeStart();
  delay(300);
  Serial.printf("舵機：%s\n", SERVO_INSTALLED ? "啟用" : "未安裝（測試模式）");
  Serial.printf("OLED：%s\n", oledShow("STARTING", "") ? "找到" : "找不到");
  networkStart();
  enableLoopWDT();                      // 主迴圈卡死時自動重開，重開後燈滅、馬達停
}

void loop() {
  static unsigned long last = millis(), sampled = 0, angleSent = 0, drawn = 0;
  static float reported = 999;
  static int shown = -1;
  unsigned long now = millis();
  float seconds = min(now - last, 50UL) / 1000.0f;   // 偶爾被網路或螢幕卡住時，舵機不可一次補跑一大段
  last = now;

  // 要在處理訊息之前，否則會蓋掉後端剛送來的畫面
  int status = online ? 2 : WiFi.status() == WL_CONNECTED ? 1 : 0;
  if (status != shown) {
    shown = status;
    if (status == 0) oledShow("NO WIFI", WIFI_SSID);
    else if (status == 1) oledShow("WIFI OK", "NO SERVER");
    else oledShow("CONNECTED", "READY");
  }

  Incoming message;
  while (xQueueReceive(inbox, &message, 0) == pdTRUE) {
    if (online && message.session == session) {
      lastHeard = now;
      handleMessage(message.text);
    }
    free(message.text);
  }
  if (!online) halt("沒有連線");
  else if (now - lastHeard > HEARTBEAT_LIMIT_MS) halt("超過 2 秒沒收到後端訊息");

  lampUpdate(now);
  servoUpdate(now, seconds);
  buzzerUpdate(now);
  oledUpdate();

  if (now - sampled >= SAMPLE_MS) {
    sampled = now;
    eyeSample();
    if (job == SELF_CHECK) selfCheckUpdate(now);
    else {
      if (job == LOCK) lockUpdate(now);
      unsigned long ended;
      if (eyeUpdate(now, angle, ended)) {
        sendLight(lit, ended);
        if (keysOn) keysEdge(lit, ended);
      }
    }
  }

  if (keysOn && now - drawn >= KEYS_MS) {
    drawn = now;
    keysDraw(lit, now - litSince);
  }

  // 自檢時多讀幾次溫濕度，平常每 5 秒回報
  if (dhtUpdate(now, job == SELF_CHECK && !dhtGood ? 1500 : 5000)) {
    if (dhtGood) {
      char payload[64];
      snprintf(payload, sizeof payload, "{\"temperature\":%.1f,\"humidity\":%.1f}", temperature, humidity);
      sendMessage("env", payload);
    } else Serial.println("DHT11 讀取失敗");
    if (dhtGood && !online) Serial.printf("DHT11：%.1f 度，濕度 %.0f%%；光敏 %d\n", temperature, humidity, eyeValue);
  }

  if (!online) reported = 999;
  else if (now - angleSent >= 50 && angle != reported) {
    angleSent = now;
    reported = angle;
    char payload[32];
    snprintf(payload, sizeof payload, "{\"deg\":%.1f}", angle);
    sendMessage("angle", payload);
  }
  delay(1);
}
