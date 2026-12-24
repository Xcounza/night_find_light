# 通訊格式

三條 WebSocket，訊息都是 JSON：`{"type", "id", "mission", "ts", "payload"}`。主控板沒有時鐘，不送 `mission` 與 `ts`，時間由後端記錄。同一個 `id` 重送只執行一次。

| 端點 | 誰能連 |
|---|---|
| `/ws/console` | 只限這台電腦（IP、Host、Origin 都檢查） |
| `/ws/phone` | 第一則訊息送 `{"code"}` 或重連用的 `{"session"}`；一分鐘內錯 5 次就鎖住 |
| `/ws/device` | 標頭 `Authorization: Bearer <token>` |

關閉代碼：4000 被新連線取代、4401 身分錯誤、4403 非本機、4408 沒心跳、4409 已有手機、4429 錯誤太多次。

## 狀態

`idle → pairing → check → search → found → receiving → decoding → dispatch → rescue → done`；`check` 到 `rescue` 之間隨時可能進入 `paused`。

- 暫停原因：任一方按停止、任一方斷線、指令 2 秒沒確認、主控板回報錯誤。
- 繼續：手機與主控板都在線上才可以；收訊中的任務會先轉回鎖定方位，再從頭收一次。

## 主控台 → 後端

`new_mission{hard,fog_threshold}`、`start_check`、`heard{ok}`、`turn{dir:-1|0|1}`、`open_book`、`answer{text}`、`dispatch{unit:heli|team}`、`stop`、`resume`、`end`

後端 → 主控台：`state`、`angle`、`light`、`capture`、`rx{symbol|letter}`（只有簡易模式）、`graded`、`refused`、`whistle`、`note`、`error`。單字在任務完成前不會送給主控台；簡易模式會送出由光訊號收到的字母。

## 搜尋與找到的判定

兩種難度在搜尋時都由受困者按住手電筒打燈（`key{on}`），系統不自動閃。「受困者按著」而且「光敏看到亮」**連續 3 秒**才進入 `found`；放開、轉走或被遮住就重新計時。只有別的光源、受困者沒按，不算找到。

## 救援同步

派遣成功後，`state` 對兩端都帶 `rescue{ms,call_ms,arrive_ms,running}`：`ms` 是派遣後經過的毫秒數，兩端的動畫位置只由它算出。0～4 秒通話，4～14 秒接近，14 秒抵達；暫停時停錶，繼續後接著走。

- 抵達前送來的 `received` 會被拒絕；抵達後 60 秒沒按，自動結束並記為 `completed_no_reply`。
- `done` 時兩端都收到 `report{word,seconds,wrong,unit,bearing,simulated,phases}`；`phases` 是各階段秒數，不含暫停。

## 手機 → 後端

`ready{hard,word}`、`key{on}`、`whistle{on}`、`again`、`received`、`stop`、`history`

後端 → 手機：`paired{session}`、`state`、`light`、`sent{text}`、`note`、`history`、`error`

## 後端 → 主控板（指令，都要回 `ack`）

| 指令 | 動作 |
|---|---|
| `stop` | 熄燈、停舵機、靜音 |
| `selfcheck` | 檢查 OLED、DHT11、掃描找光；完成後**轉回 0 度**並回 `check` |
| `turn{dir}` | 持續左轉／右轉，0 停止 |
| `aim{deg}` | 轉到指定角度 |
| `lock` | 在左右 12 度內細掃找最亮處，關燈一次確認是求救燈後回 `locked{deg}`；不是就不回，後端 8 秒後重新搜尋 |
| `light{on}` | 求救燈固定亮／滅，並取消閃爍 |
| `signal{pattern}` | 毫秒清單，從滅開始滅亮交替；重複時跳過第一段 |
| `buzz{pattern:test\|found\|reply}`、`oled{lines}` | 聲音、文字 |

`hb` 每 0.5 秒一次，不用回 `ack`；主控板 2 秒沒收到任何訊息就自行停止。

## 主控板 → 後端

- `ack{ok,text}`：`id` 與指令相同
- `hb`：每秒一次；主控板 3 秒、手機 6 秒沒有任何訊息視為斷線
- `angle{deg}`：轉動時約每 50 毫秒一次。SG90 不回報位置，這是**命令到的角度**；韌體限制在 ±70 度
- `light{on,ms}`：光敏亮滅改變時送；`ms` 是**剛結束的狀態**維持多久，由主控板量測
- `env{temperature,humidity}`：每 5 秒
- `check{oled,dht,light}`：各為 `{ok,detail}`；環境過亮時 `light` 回報失敗
- `locked{deg}`

## 摩斯時間

點亮 200 毫秒、劃亮 600 毫秒、符號間暗 200 毫秒、字母間暗 600 毫秒。接收時亮 400 毫秒以上算劃；字母分界：自動閃 450 毫秒、手動 900 毫秒。
