// 網路：在另一個核心跑，連線卡住也不會影響燈、舵機與停止保護
#pragma once
#include <WiFi.h>
#include <esp_transport.h>
#include <esp_transport_tcp.h>
#include <esp_transport_ws.h>
#include "config.h"
#include "secrets.h"

const int SERVER_PORT = 8000;
const int MAX_MESSAGE = 1500;

struct Incoming { uint32_t session; char* text; };

QueueHandle_t inbox, outbox;
volatile bool online = false;
volatile uint32_t session = 0;     // 每次連上加一；舊連線留下的指令不執行

// 主迴圈呼叫：排進佇列，由網路工作送出
void sendMessage(const char* type, const char* payload, const char* id = nullptr) {
  static uint32_t counter = 0;
  static const uint32_t boot = esp_random();
  if (!online) return;
  char made[24];
  if (!id) {
    snprintf(made, sizeof made, "d%08lx%lu", (unsigned long)boot, (unsigned long)++counter);
    id = made;
  }
  size_t size = strlen(type) + strlen(payload) + strlen(id) + 40;
  char* text = (char*)malloc(size);
  if (!text) return;
  snprintf(text, size, "{\"type\":\"%s\",\"id\":\"%s\",\"payload\":%s}", type, id, payload);
  if (xQueueSend(outbox, &text, 0) != pdTRUE) {
    Serial.printf("送出佇列已滿，丟掉 %s\n", type);
    free(text);
  }
}

// 函式庫會就地改寫 text 做遮罩，所以一定要在 RAM，不可傳字串常數（會當機重開）
bool writeText(esp_transport_handle_t ws, char* text) {
  int length = strlen(text);
  auto opcode = (ws_transport_opcodes_t)(WS_TRANSPORT_OPCODES_TEXT | WS_TRANSPORT_OPCODES_FIN);
  return esp_transport_ws_send_raw(ws, opcode, text, length, 1000) == length;
}

// 讀一則完整訊息；回傳 false 表示連線已斷
bool readText(esp_transport_handle_t ws) {
  static char buffer[MAX_MESSAGE + 1];
  int got = esp_transport_read(ws, buffer, MAX_MESSAGE, 1000);
  if (got < 0) return false;
  int opcode = esp_transport_ws_get_read_opcode(ws) & 0x0f;
  if (opcode == WS_TRANSPORT_OPCODES_CLOSE) return false;
  if (got == 0 || opcode != WS_TRANSPORT_OPCODES_TEXT) return true;
  int total = esp_transport_ws_get_read_payload_len(ws);
  if (total > MAX_MESSAGE) return false;
  while (got < total) {
    int more = esp_transport_read(ws, buffer + got, total - got, 1000);
    if (more <= 0) return false;
    got += more;
  }
  buffer[got] = 0;
  Incoming message = {session, strdup(buffer)};
  if (message.text && xQueueSend(inbox, &message, 0) != pdTRUE) free(message.text);
  return true;
}

// 一直連不上時掃描一次，看得到同名網路嗎（ESP32 只看得到 2.4GHz）
void scanOnce() {
  WiFi.disconnect();
  vTaskDelay(pdMS_TO_TICKS(300));
  int count = WiFi.scanNetworks();
  int same = 0;
  for (int i = 0; i < count; i++) {
    if (!WiFi.SSID(i).equalsIgnoreCase(WIFI_SSID)) continue;
    same++;
    Serial.printf("看到 %s：頻道 %d，訊號 %d，加密 %d\n", WiFi.SSID(i).c_str(), (int)WiFi.channel(i), (int)WiFi.RSSI(i), (int)WiFi.encryptionType(i));
  }
  Serial.printf("附近 2.4GHz 網路 %d 個，同名 %d 個\n", count, same);
  WiFi.scanDelete();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}

void networkTask(void*) {
  esp_transport_handle_t ws = esp_transport_ws_init(esp_transport_tcp_init());
  esp_transport_ws_set_path(ws, SERVO_INSTALLED ? "/ws/device" : "/ws/device?sim=1");
  esp_transport_ws_set_headers(ws, "Authorization: Bearer " DEVICE_TOKEN "\r\n");
  bool scanned = false;
  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      if (!scanned && millis() > 10000) { scanned = true; scanOnce(); }
      vTaskDelay(pdMS_TO_TICKS(300));
      continue;
    }
    if (esp_transport_connect(ws, SERVER_HOST, SERVER_PORT, 3000) < 0) {
      int status = esp_transport_ws_get_upgrade_request_status(ws);
      Serial.printf("連不上後端 %s:%d（HTTP %d）\n", SERVER_HOST, SERVER_PORT, status);
      esp_transport_close(ws);
      // 403 是 token 錯誤；間隔拉長，避免被後端鎖住
      vTaskDelay(pdMS_TO_TICKS(status == 403 ? 15000 : 1500));
      continue;
    }
    char* text;
    while (xQueueReceive(outbox, &text, 0) == pdTRUE) free(text);
    session = session + 1;
    online = true;
    Serial.println("已連上後端");
    unsigned long beat = 0;
    bool alive = true;
    while (alive && WiFi.status() == WL_CONNECTED) {
      int ready = esp_transport_poll_read(ws, 5);
      if (ready < 0) break;
      if (ready > 0) alive = readText(ws);
      while (alive && xQueueReceive(outbox, &text, 0) == pdTRUE) {
        alive = writeText(ws, text);
        free(text);
      }
      if (alive && millis() - beat >= 1000) {
        beat = millis();
        char heartbeat[] = "{\"type\":\"hb\"}";
        alive = writeText(ws, heartbeat);
      }
    }
    online = false;
    esp_transport_close(ws);
    Serial.println("與後端斷線");
    vTaskDelay(pdMS_TO_TICKS(1000));
  }
}

void networkStart() {
  inbox = xQueueCreate(24, sizeof(Incoming));
  outbox = xQueueCreate(48, sizeof(char*));
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.onEvent([](arduino_event_id_t, arduino_event_info_t info) {
    int reason = info.wifi_sta_disconnected.reason;   // 15、202、204 多半是密碼錯；201 是找不到網路
    Serial.printf("Wi-Fi 未連上，原因 %d %s\n", reason, WiFi.disconnectReasonName((wifi_err_reason_t)reason));
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  WiFi.onEvent([](arduino_event_id_t, arduino_event_info_t) {
    Serial.printf("Wi-Fi 已連上，IP %s\n", WiFi.localIP().toString().c_str());
  }, ARDUINO_EVENT_WIFI_STA_GOT_IP);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  xTaskCreatePinnedToCore(networkTask, "network", 8192, nullptr, 2, nullptr, 0);
}
