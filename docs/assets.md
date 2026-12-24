# 外部素材與函式庫（報告參考資料用）

下載日期：2026-12-23；直升機、人物、標題字體為 2026-12-24；其餘值勤室素材與手寫字體為 2026-12-25

| 放置位置（web/） | 內容 | 來源 | 授權 |
|---|---|---|---|
| `vendor/three.min.js` | Three.js r128 | cdnjs.cloudflare.com/ajax/libs/three.js/r128/ | MIT |
| `vendor/GLTFLoader.js` | Three.js 0.128.0 模型讀取器 | cdn.jsdelivr.net/npm/three@0.128.0/ | MIT |
| `assets/weathered_planks/` | 橫樑、桌腳木紋 1k | https://polyhaven.com/a/weathered_planks | CC0 |
| `assets/vintage_oil_lamp/` | 油燈模型 1k | https://polyhaven.com/a/vintage_oil_lamp | CC0 |
| `assets/distressed_painted_planks/` | 牆板、窗框、天花板材質 1k | https://polyhaven.com/a/distressed_painted_planks | CC0 |
| `assets/wood_floor_worn/` | 地板材質 1k | https://polyhaven.com/a/wood_floor_worn | CC0 |
| `assets/old_bed_frame/` | 鐵床架模型 1k | https://polyhaven.com/a/old_bed_frame | CC0 |
| `assets/small_wooden_table_01/` | 值勤桌模型 1k | https://polyhaven.com/a/small_wooden_table_01 | CC0 |
| `assets/painted_wooden_chair_01/` | 椅子模型 1k | https://polyhaven.com/a/painted_wooden_chair_01 | CC0 |
| `assets/painted_wooden_cabinet/` | 櫃子模型 1k | https://polyhaven.com/a/painted_wooden_cabinet | CC0 |
| `assets/vintage_binocular/` | 望遠鏡模型 1k | https://polyhaven.com/a/vintage_binocular | CC0 |
| `assets/wooden_crate_01/` | 木箱模型 1k | https://polyhaven.com/a/wooden_crate_01 | CC0 |
| `assets/Lantern_01/` | 煤油燈模型 1k | https://polyhaven.com/a/Lantern_01 | CC0 |
| `assets/wooden_axe_02/` | 斧頭模型 1k | https://polyhaven.com/a/wooden_axe_02 | CC0 |
| `assets/brass_pan_01/` | 銅鍋模型 1k | https://polyhaven.com/a/brass_pan_01 | CC0 |
| `assets/rescue_helicopter/` | 救援直升機模型，作者 blueskinrulez（材質顏色由程式更換） | https://opengameart.org/node/82169 | CC-BY 4.0 |
| `assets/adventurer/` | 隊員與受困者模型 Adventurer，作者 Quaternius（材質顏色由程式更換） | https://poly.pizza/m/5EGWBMpuXq | CC0 |
| `assets/fonts/mountain-serif.woff2` | 標題字體，由 Noto Serif TC 裁切成只含本專題用字、粗細 600 | https://github.com/google/fonts/tree/main/ofl/notoseriftc | OFL 1.1 |
| `assets/fonts/mountain-hand.woff2` | 手寫字體，由霞鶩文楷 TC（LXGW WenKai TC）裁切成只含本專題用字 | https://github.com/google/fonts/tree/main/ofl/lxgwwenkaitc | OFL 1.1 |

值勤室結構、電話、方位儀、探照燈、高塔、柴爐、床墊毛毯、溫濕度文字、方位牌、日誌、派遣棋子、路標、山景、筆記本、密碼卡與鉛筆、介面圖示、旋翼與腳步聲為本專題以程式產生。

## 執行方式
素材需透過本機伺服器載入（直接雙擊 `index.html` 只會看到替代畫面）。在專案根目錄執行：

```
python -m http.server 8765 --bind 127.0.0.1 --directory web
```
再開啟 http://127.0.0.1:8765
