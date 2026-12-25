# 接線與安裝：光接收測試

## 零件（本次只用這些）
ESP32-S3 開發板、RGB LED 模組、KY-018 光敏模組、麵包板、杜邦線、吸管（黑色或外面纏黑膠帶最好）。

## 接線（接線時先拔掉 USB）

| 模組腳位 | 接到 ESP32-S3 |
|---|---|
| RGB R | GPIO 5 |
| RGB G | GPIO 6 |
| RGB B | GPIO 7 |
| RGB 共同腳（標 `-` 或 `GND`） | GND |
| KY-018 `S` | GPIO 4 |
| KY-018 中間腳（VCC） | 3V3 |
| KY-018 `-` | GND |

- 腳位順序以模組上印的字為準。
- RGB 模組上**沒有電阻**的話，R、G、B 三條線各串一顆 220Ω（330Ω、1kΩ 也可，越大越暗）。
- 光敏接 **3V3**，不要接 5V（ADC 腳位不能超過 3.3V）。
- 共同腳若標 `+`：改接 3V3，程式裡 `COMMON_ANODE` 改成 `true`。

## 擺法
```
 [RGB 燈] ----- 約 10 cm ----- (====吸管====)[光敏]
```
吸管套住光敏、另一端對準燈。先從 10 cm 開始，成功後再拉遠。

## 燒錄設定
1. 這台電腦已裝好 Arduino IDE、esp32 核心 3.3.12。換新電腦時，在 IDE 的 Boards Manager 裝 **esp32 by Espressif Systems** 即可，不需要其他函式庫。
2. Tools → Board 選 **ESP32S3 Dev Module**，選對 Port。
3. 板子有兩個 USB 孔時：插標 `USB` 的孔要把 Tools → **USB CDC On Boot** 設 Enabled；插 `UART`／`COM` 孔則維持 Disabled。
4. 開啟 `firmware/light_test/light_test.ino`，上傳，開 Serial Monitor，速率 115200。
5. 上傳失敗：按住 BOOT → 按一下 RESET → 放開 BOOT，再上傳。

## 測試步驟
1. 輸入 `c`：出現「可以測試」才繼續。
2. 輸入 `t`：約 2～3 分鐘，目標 **20 次至少 18 次 OK**。
3. 不要重新校正，把吸管轉開對別處，輸入 `a`：目標全部 FAIL。
4. 把 Serial Monitor 的結果複製到 `docs/test-log.md`，拍一張接線照片。

## 失敗時
| 現象 | 處理 |
|---|---|
| 燈不亮 | 查 GND、電阻、`COMMON_ANODE` |
| 讀值一直不變（用 `m` 看） | 查 S 是否接 GPIO 4、VCC 是否 3V3 |
| 差距太小 | 距離縮短、吸管套緊、關掉直射燈光 |
| 常收錯 | 把程式裡 `UNIT_MS` 改 300 再測 |

---

# 完整接線：正式韌體

光接收測試通過後再接其他零件。接線時拔掉 USB 與舵機電源。

主控板插上麵包板後只有左側（USB 朝下時的左邊，3V3、RST、4、5…那排）露出一排孔，所以全部訊號都用左側腳位。擺放與走線看 [擺放與接線圖](build/擺放與接線圖.png)、[麵包板接線特寫](build/麵包板接線特寫.png)。

使用 830 孔長麵包板：主控板插在一端，USB 朝板外。有些長板的電源軌中間是斷開的，所以 3V3、GND 的線都插在主控板那半段。

| 零件 | 腳位 | 接到 |
|---|---|---|
| KY-018 光敏 | S／VCC／- | GPIO 4 ／3V3／GND |
| SG90 舵機 | 橘（訊號） | GPIO 18 |
| SG90 舵機 | 紅／棕 | **外部 5V**／外部電源 GND |
| RGB LED | R、G、B／共同腳 | GPIO 5、6、7（沒有電阻時各串 220Ω）／GND |
| OLED | SDA | GPIO 8 |
| OLED | SCL | GPIO 9 |
| OLED | VCC／GND | 3V3／GND |
| KY-012 蜂鳴器 | S／中間腳／- | GPIO 10 ／3V3／GND |
| DHT11 | S 或 DATA | GPIO 11 |
| DHT11 | VCC／GND | 3V3／GND |

- **外部 5V 的 GND 一定要接到 ESP32 的 GND**，否則舵機會亂動；外部 5V 的正極不要接到 3V3。
- 光敏和吸管固定在舵機轉盤上；求救燈放在左右 70 度以內、約 10 公分處，不要正對中央，否則一開始就會被發現。
- 舵機第一次收到指令時會快速轉到正中央，手先離開。

## 設定 Wi-Fi

1. 產生設定檔，會自動填好主控板 token 和這台電腦的位址：

```powershell
.venv\Scripts\python -m tools.make_secrets
```

2. 打開 `firmware/rescue_device/secrets.h`，自己填 `WIFI_SSID`、`WIFI_PASS`。必須是 **2.4GHz**，而且和筆電同一個網路。這個檔案不會提交。
3. 換 Wi-Fi 或熱點後，電腦位址會變：再執行一次上面的指令（Wi-Fi 要自己改），重新上傳。
4. 上傳 `firmware/rescue_device/rescue_device.ino`，啟動後端，**不要開模擬主控板**。

## 確認順序

| 看到 | 意思 |
|---|---|
| OLED `NO WIFI` | 名稱、密碼錯，或熱點是 5GHz |
| OLED `WIFI OK / NO SERVER` | 後端沒開、位址變了、防火牆擋住，或 token 不對（Serial 會寫 HTTP 403） |
| OLED `RESCUE BEACON / READY` | 可以在筆電按開始搜救 |

## 自檢失敗

| 項目 | 處理 |
|---|---|
| OLED 找不到螢幕 | 查 SDA、SCL 是否接反；畫面有但雜訊，可能是 SH1106 晶片，跟我說 |
| 溫濕度讀不到 | 查 GPIO 11、VCC、三支腳的順序；長麵包板要確認 VCC、GND 電源軌有接通 |
| 亮暗差太小 | 關掉直射燈光、縮短距離、吸管套緊 |
| 左右相反 | 求救燈放右邊（站在轉台後面、看向吸管指的方向），筆電首頁「設定」按「自動校正」；結果存在板子裡，重開也有效 |
| 轉到底有聲音 | `ANGLE_LIMIT` 改小 |

## 沒有舵機時先測其他零件

`config.h` 的 `SERVO_INSTALLED` 設 `false`：
- 不輸出舵機訊號；方位是假的，求救燈當作固定在 30 度，畫面照樣可以按 A／D 找。
- 吸管要**一直對準求救燈**。燈、光敏、OLED、蜂鳴器、DHT11、Wi-Fi、手機都是真的。
- 紀錄會標「模擬」，不能當成完整硬體的證據。
- 舵機修好後改回 `true` 重新燒錄，再測下面的項目。
