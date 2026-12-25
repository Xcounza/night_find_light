# 夜山尋光

山區夜間搜救模擬器：筆電是搜救員，手機是受困者，ESP32-S3 用真實的光傳遞摩斯密碼。

## 在新電腦上執行（Windows，Python 3.13）

```powershell
python -m venv .venv
```
```powershell
.venv\Scripts\python -m pip install -r server\requirements.txt
```
```powershell
.venv\Scripts\python -m server.app
```

1. 筆電用瀏覽器開 `http://localhost:8000`（只能在這台電腦開主控台）。
2. 手機連同一個 Wi-Fi／熱點，掃畫面上的 QR code。連不上時，允許 Windows 防火牆的 Python「私人網路」連線。
3. 手機螢幕關閉會斷線並暫停任務，展示前把自動鎖定時間調長。

沒有主控板時，另開一個終端機執行模擬主控板（紀錄會標示「模擬」，**不能當成硬體測試證據**）：

```powershell
.venv\Scripts\python -m tools.sim_device --bearing 30
```

其他選項：`--humidity 90` 起霧、`--block 4` 收訊時遮光 4 秒、`--fail oled` 自檢故障。

## 主控板

接線、Wi-Fi 設定與燒錄步驟見 [docs/wiring.md](docs/wiring.md)。先跑 `firmware/light_test`，通過後再燒 `firmware/rescue_device`。第一次編譯會連整個 ESP32 核心一起編，要好幾分鐘。

## 測試

```powershell
.venv\Scripts\python -m pytest
```

## 資料夾

| 位置 | 內容 |
|---|---|
| `server/` | `app.py` 網路與權限、`game.py` 任務規則、`morse.py` 編解碼、`db.py` SQLite |
| `web/` | `index.html` 搜救員、`phone.html` 受困者 |
| `firmware/` | ESP32-S3 程式 |
| `tools/` | 模擬主控板 |
| `tests/` | 自動測試 |
| `docs/` | [材料清單](docs/bom.md)、[接線](docs/wiring.md)、[通訊格式](docs/protocol.md)、[決定](docs/decisions.md)、[測試紀錄](docs/test-log.md)、[測試分析](docs/analysis.md)、[素材來源](docs/assets.md) |

`config.local.json`（主控板 token，第一次執行自動產生）與 `data/`（資料庫）不提交。
