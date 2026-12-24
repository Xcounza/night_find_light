# 外部素材與函式庫（報告參考資料用）

下載日期：2026-12-23

| 放置位置（web/） | 內容 | 來源 | 授權 |
|---|---|---|---|
| `vendor/three.min.js` | Three.js r128 | cdnjs.cloudflare.com/ajax/libs/three.js/r128/ | MIT |
| `vendor/GLTFLoader.js` | Three.js 0.128.0 模型讀取器 | cdn.jsdelivr.net/npm/three@0.128.0/ | MIT |
| `assets/weathered_planks/` | 牆面材質 1k | https://polyhaven.com/a/weathered_planks | CC0 |
| `assets/plank_flooring_02/` | 地板材質 1k | https://polyhaven.com/a/plank_flooring_02 | CC0 |
| `assets/WoodenTable_01/` | 桌子模型 1k | https://polyhaven.com/a/WoodenTable_01 | CC0 |
| `assets/WoodenChair_01/` | 椅子模型 1k | https://polyhaven.com/a/WoodenChair_01 | CC0 |
| `assets/vintage_oil_lamp/` | 油燈模型 1k | https://polyhaven.com/a/vintage_oil_lamp | CC0 |

值勤室結構、電話、方位儀、探照燈、瞭望台、山景、筆記本與鉛筆為本專題以程式產生。

## 執行方式
素材需透過本機伺服器載入（直接雙擊 `index.html` 只會看到替代畫面）。在專案根目錄執行：

```
python -m http.server 8765 --bind 127.0.0.1 --directory web
```
再開啟 http://127.0.0.1:8765
