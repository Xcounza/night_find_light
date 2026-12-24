// 光接收門檻測試：RGB 閃摩斯密碼 -> 光敏接收 -> 解碼 -> 比對
// 板子：ESP32S3 Dev Module；序列埠監控視窗 115200
//
// 指令（輸入一個字母後按 Enter）
//   c  校正（燈滅 / 燈亮各讀一次）
//   t  正式測試 20 次（目標：至少 18 次正確）
//   a  偏開測試 5 次（沿用上次校正，目標：全部收不到）
//   m  即時顯示光敏讀值 10 秒

const int PIN_LDR = 1;                 // KY-018 的 S
const int PIN_RGB[3] = {5, 6, 7};      // R, G, B
const bool COMMON_ANODE = false;       // 若燈的亮滅相反，改成 true

const unsigned long UNIT_MS = 200;     // 一個點的長度（每秒約 2.5 閃）
const unsigned long SAMPLE_MS = 5;
const unsigned long STABLE_MS = 30;    // 狀態需穩定這麼久才算數
const int MIN_DIFF = 200;              // 亮滅讀值至少要差這麼多

const char* MORSE[26] = {
  ".-", "-...", "-.-.", "-..", ".", "..-.", "--.", "....", "..", ".---",
  "-.-", ".-..", "--", "-.", "---", ".--.", "--.-", ".-.", "...", "-",
  "..-", "...-", ".--", "-..-", "-.--", "--.."};

int offLevel = 0, onLevel = 0;
bool calibrated = false;

void led(bool on) {
  for (int i = 0; i < 3; i++) digitalWrite(PIN_RGB[i], (on != COMMON_ANODE) ? HIGH : LOW);
}

int readAverage(int ms) {
  long sum = 0;
  int n = 0;
  unsigned long start = millis();
  while (millis() - start < (unsigned long)ms) {
    sum += analogRead(PIN_LDR);
    n++;
    delay(SAMPLE_MS);
  }
  return sum / n;
}

void calibrate() {
  led(false);
  delay(800);
  offLevel = readAverage(500);
  led(true);
  delay(800);
  onLevel = readAverage(500);
  led(false);
  calibrated = abs(onLevel - offLevel) >= MIN_DIFF;
  Serial.printf("校正：燈滅=%d 燈亮=%d 差距=%d -> %s\n", offLevel, onLevel,
                abs(onLevel - offLevel),
                calibrated ? "可以測試" : "差距太小（靠近一點、套吸管、遮環境光）");
}

// 讀值超過中點（含遲滯）才視為亮；亮時讀值變大或變小都適用
bool isLit(int value, bool current) {
  int diff = onLevel - offLevel;
  float ratio = (float)(value - offLevel) / diff;
  if (current) return ratio > 0.4f;
  return ratio > 0.6f;
}

// 接收端狀態
bool rxState, rxCandidate;
unsigned long rxSince, rxCandidateSince;
String rxSymbol, rxWord;

void flushLetter() {
  if (rxSymbol.length() == 0) return;
  char letter = '?';
  for (int i = 0; i < 26; i++)
    if (rxSymbol == MORSE[i]) letter = 'A' + i;
  rxWord += letter;
  rxSymbol = "";
}

void rxReset() {
  rxState = false;
  rxCandidate = false;
  rxSince = rxCandidateSince = millis();
  rxSymbol = "";
  rxWord = "";
}

void rxPoll() {
  unsigned long now = millis();
  bool raw = isLit(analogRead(PIN_LDR), rxState);
  if (raw != rxCandidate) {
    rxCandidate = raw;
    rxCandidateSince = now;
  }
  if (rxCandidate != rxState && now - rxCandidateSince >= STABLE_MS) {
    unsigned long duration = rxCandidateSince - rxSince;
    if (rxState) rxSymbol += (duration < 2 * UNIT_MS) ? '.' : '-';  // 亮結束
    else if (duration > 2 * UNIT_MS) flushLetter();                  // 長暗結束
    rxState = rxCandidate;
    rxSince = rxCandidateSince;
  }
}

// 傳送時持續接收
void hold(bool on, unsigned long ms) {
  led(on);
  unsigned long start = millis();
  while (millis() - start < ms) {
    rxPoll();
    delay(SAMPLE_MS);
  }
}

String sendAndReceive(const String& word) {
  rxReset();
  hold(false, 3 * UNIT_MS);
  for (unsigned int c = 0; c < word.length(); c++) {
    const char* code = MORSE[word[c] - 'A'];
    for (int i = 0; code[i]; i++) {
      hold(true, code[i] == '.' ? UNIT_MS : 3 * UNIT_MS);
      hold(false, UNIT_MS);
    }
    hold(false, 2 * UNIT_MS);  // 字母間共 3 單位
  }
  hold(false, 4 * UNIT_MS);
  flushLetter();
  return rxWord;
}

void runTrials(int count, const char* label) {
  if (!calibrated) {
    Serial.println("請先輸入 c 完成校正");
    return;
  }
  int correct = 0;
  Serial.println("type,no,sent,received,result");
  for (int n = 1; n <= count; n++) {
    String word = "";
    for (int i = 0; i < 3; i++) word += (char)('A' + random(26));
    String got = sendAndReceive(word);
    bool ok = got == word;
    if (ok) correct++;
    Serial.printf("%s,%d,%s,%s,%s\n", label, n, word.c_str(), got.c_str(), ok ? "OK" : "FAIL");
  }
  Serial.printf("結果：%d / %d 正確\n", correct, count);
}

void monitor() {
  unsigned long start = millis();
  led(true);
  while (millis() - start < 10000) {
    Serial.println(analogRead(PIN_LDR));
    delay(200);
  }
  led(false);
}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 3; i++) pinMode(PIN_RGB[i], OUTPUT);
  led(false);
  randomSeed(esp_random());
  delay(1500);
  Serial.println("光接收測試：c=校正  t=測試20次  a=偏開5次  m=看讀值");
}

void loop() {
  if (!Serial.available()) return;
  char cmd = Serial.read();
  if (cmd == 'c') calibrate();
  else if (cmd == 't') runTrials(20, "aim");
  else if (cmd == 'a') runTrials(5, "away");
  else if (cmd == 'm') monitor();
}
