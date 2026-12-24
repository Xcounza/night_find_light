"""任務流程。只負責規則：收到誰的什麼訊息、現在能不能做、要通知誰。

網路層呼叫 handle / set_online / tick；本類別用 send(role, type, payload, id) 送出訊息。
正確答案只存在這裡與資料庫，任務完成前不會送給主控台。
"""
import logging
import random
import re
import time
import uuid
from collections import deque

from .morse import MORSE, Receiver, encode

log = logging.getLogger("rescue")

WORDS = ["HELP", "HURT", "LOST", "COLD", "FIRE", "WATER"]
WORD_RULE = re.compile(r"[A-Z]{2,6}")
ACK_TIMEOUT = 2.0
CHECK_TIMEOUT = 25.0
LOCK_TIMEOUT = 8.0
SIGNAL_LOST = 6.0         # 收訊中這麼久沒看到光，視為訊號中斷
RECEIVED_TIMEOUT = 60.0   # 救援抵達後，受困者沒按「收到」時自動結束
RESCUE_CALL = 4.0         # 派遣後先講完電話，兩端才一起開始播救援
RESCUE_ARRIVE = 14.0      # 派遣後這麼久救援抵達，受困者才能按「收到」
MIN_FLASH_PERIOD = 0.34   # 手動打燈也不超過每秒 3 閃
SPOT_TIME = 3.0           # 探照燈要連續照到亮著的求救燈這麼久，才算找到
RUNNING = ("check", "search", "found", "receiving", "decoding", "dispatch", "rescue")
REASONS = ("stop_console", "stop_phone", "lost_console", "lost_phone", "lost_device", "device_timeout", "device_error")
CHECKS = ("phone", "board", "oled", "dht", "light", "buzzer")


class Rejected(Exception):
    """要求不合規則；訊息會顯示給送出的人。"""


def number(value, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise Rejected("數值不正確")
    return value


class Game:
    def __init__(self, db, send, clock=time.monotonic, rng=random):
        self.db, self._send, self.clock, self.rng = db, send, clock, rng
        self.online = {"console": False, "phone": False, "device": False}
        self.seen_ids = {role: deque(maxlen=300) for role in self.online}
        self.pending = {}          # 指令 ID -> (名稱, 送出時間)
        self.fog_threshold = 80
        self.simulated = False     # 目前連線的是模擬主控板；任務紀錄會標示
        self.env = None
        self.angle = 0.0
        self.phone_ready = None    # {"hard": bool, "word": str | None}
        self.state = "idle"
        self._clear_mission()

    # ---------- 共用 ----------
    def _clear_mission(self):
        self.mission = None
        self.hard = False
        self.word = None
        self.checks = {}
        self.check_deadline = None
        self.previous = None
        self.reason = None
        self.bearing = None
        self.lock_deadline = None
        self.captured = ""
        self.receiver = None
        self.capture_open = False
        self.light_on = False
        self.light_since = self.clock()
        self.signal_warned = False
        self.unit = None
        self.wrong = 0
        self.started = None
        self.seconds = None
        self.rescue_before = 0.0      # 暫停前已播的救援秒數
        self.rescue_since = None      # 目前這段從何時開始；暫停時為 None
        self.phases = {}              # 各階段花的秒數，不含暫停
        self.last_tick = self.clock()
        self.last_key = -10.0
        self.key_on = False

    @property
    def fog(self):
        return bool(self.env and self.env["humidity"] >= self.fog_threshold)

    @property
    def victim_hard(self):
        return bool(self.phone_ready and self.phone_ready["hard"])

    @property
    def rescue_time(self):
        """派遣後經過的秒數，暫停時不走。兩端的救援動畫都以它為準。"""
        return self.rescue_before + (self.clock() - self.rescue_since if self.rescue_since is not None else 0)

    def event(self, source, name, **detail):
        self.db.event(self.mission, source, name, **detail)
        log.info("mission=%s source=%s event=%s %s", self.mission, source, name, detail)

    def send(self, role, kind, payload=None, message_id=None):
        if self.online[role]:
            self._send(role, kind, payload or {}, message_id or uuid.uuid4().hex, self.mission)

    def command(self, name, **payload):
        """送指令給裝置並等待確認；沒有在期限內確認會在 tick 判定逾時。"""
        command_id = uuid.uuid4().hex
        online = self.online["device"]
        self.db.insert("commands", id=command_id, mission_id=self.mission, ts=time.time(), name=name,
                       status="sent" if online else "offline")
        if online:
            self.pending[command_id] = (name, self.clock())
            self.send("device", name, payload, command_id)

    def snapshot(self, role):
        view = {
            "state": self.state, "mission": self.mission, "reason": self.reason, "online": dict(self.online),
            "ready": self.phone_ready is not None, "fog": self.fog, "env": self.env, "unit": self.unit,
            "found": self.bearing is not None, "spot_seconds": SPOT_TIME,
        }
        if self.unit and self.state != "done":
            view["rescue"] = {"ms": round(self.rescue_time * 1000), "call_ms": round(RESCUE_CALL * 1000),
                              "arrive_ms": round(RESCUE_ARRIVE * 1000), "running": self.rescue_since is not None}
        if self.state == "done":
            view["report"] = {"word": self.word, "seconds": self.seconds, "wrong": self.wrong, "unit": self.unit,
                              "bearing": self.bearing, "simulated": self.simulated,
                              "phases": {k: round(v, 1) for k, v in self.phases.items()}}
        if role == "console":
            view |= {
                "hard": self.hard, "victim_hard": self.victim_hard, "checks": self.checks, "bearing": self.bearing,
                "angle": self.angle, "length": len(self.word) if self.word else None, "wrong": self.wrong,
                "previous": self.previous, "fog_threshold": self.fog_threshold, "simulated": self.simulated,
            }
        elif role == "phone":
            view |= {"hard": self.victim_hard, "word": self._word_for_phone(), "sent": self.captured,
                     "seconds": self.seconds}
        return view

    def _word_for_phone(self):
        """困難模式被發現後才公布單字。"""
        if self.victim_hard:
            return self.word if self.bearing is not None else None
        return self.phone_ready["word"] if self.phone_ready else self.word

    def broadcast(self):
        for role in ("console", "phone"):
            self.send(role, "state", self.snapshot(role))

    def go(self, state):
        self.event("server", "state", before=self.state, after=state)
        self.state = state
        self.broadcast()

    def need(self, *states):
        if self.state not in states:
            raise Rejected("現在不能做這個動作")

    # ---------- 網路層呼叫 ----------
    def set_online(self, role, online, detail=""):
        if self.online[role] == online:
            return
        self.online[role] = online
        if role == "device" and online and self.simulated and self.mission:
            self.db.update("missions", self.mission, simulated=1)
        self.event(role, "connected" if online else "disconnected", detail=detail)
        if online:
            self.seen_ids[role].clear()
            if role == "device":
                self.pending.clear()
                self.light_on = False      # 主控板可能重開過，舊的亮滅不算
                if self.state not in RUNNING:
                    self.command("stop")
        else:
            if role == "device":
                self.pending.clear()
            if role == "phone" and self.state in ("idle", "pairing", "done"):
                self.phone_ready = None
            self.pause("lost_" + role)
        self.broadcast()

    def handle(self, role, message):
        """處理一則訊息；同一 ID 重送只會執行一次。"""
        kind, message_id = message.get("type"), message.get("id")
        payload = message.get("payload") or {}
        if not isinstance(kind, str) or not isinstance(message_id, str) or len(message_id) > 64 or not isinstance(payload, dict):
            self.send(role, "error", {"text": "訊息格式錯誤"})
            return
        if message_id in self.seen_ids[role]:
            self.event(role, "duplicate", type=kind[:20])
            return
        action = getattr(self, f"_{role}_{kind}", None) if re.fullmatch(r"[a-z_]{1,20}", kind) else None
        try:
            if action is None:
                raise Rejected("沒有權限或沒有這個動作")
            if kind != "ack":
                self.seen_ids[role].append(message_id)
            action(payload, message_id) if kind == "ack" else action(payload)
        except Rejected as error:
            self.event(role, "rejected", type=kind[:20], text=str(error))
            self.send(role, "error", {"text": str(error), "type": kind[:20]})

    def tick(self):
        now = self.clock()
        if self.started is not None and self.state in RUNNING:
            phase = "search" if self.state == "found" else self.state
            self.phases[phase] = self.phases.get(phase, 0) + now - self.last_tick
        self.last_tick = now
        for command_id, (name, sent) in list(self.pending.items()):
            if now - sent > ACK_TIMEOUT:
                del self.pending[command_id]
                self.db.update("commands", command_id, status="timeout")
                self.event("server", "command_timeout", command=name, id=command_id)
                self.pause("device_timeout")
        if self.state == "check" and self.check_deadline and now > self.check_deadline:
            self.check_deadline = None
            for name in ("board", "oled", "dht", "light"):
                if self.checks[name]["status"] == "run":
                    self.checks[name] = {"status": "fail", "detail": "沒有在時間內回報"}
            self.event("server", "check_timeout")
            self.broadcast()
        if self.state == "search" and self.light_on and self.key_on \
                and now - max(self.light_since, self.last_key) >= SPOT_TIME:
            self.lock_deadline = now + LOCK_TIMEOUT
            self.go("found")
            self.command("light", on=True)      # 對準期間由系統保持亮，受困者可以放開
            self.command("lock")
        if self.state == "found" and self.lock_deadline and now > self.lock_deadline:
            self.lock_deadline = None
            self.event("server", "lock_failed")
            self.send("console", "note", {"text": "光點不見了，重新尋找"})
            self._start_search()
        if self.state == "receiving":
            dark_ms = 0 if self.light_on else (now - self.light_since) * 1000
            self._letter_done(self.receiver.dark(dark_ms))
            if self.state == "receiving" and not self.signal_warned and not self.victim_hard \
                    and now - self.light_since > SIGNAL_LOST:
                self.signal_warned = True
                self.event("server", "signal_lost", light=self.light_on)
                for role in ("console", "phone"):
                    self.send(role, "note", {"text": "訊號中斷：光感測被遮住或沒對準求救燈", "kind": "signal_lost"})
        if self.state == "rescue" and self.rescue_time > RESCUE_ARRIVE + RECEIVED_TIMEOUT:
            self._finish("completed_no_reply")

    # ---------- 停止與恢復 ----------
    def pause(self, reason):
        if self.state not in RUNNING:
            return
        assert reason in REASONS
        self.previous, self.reason = self.state, reason
        self.rescue_before, self.rescue_since = self.rescue_time, None
        self.key_on = False
        self.command("stop")
        self.go("paused")

    def _resume(self):
        self.need("paused")
        missing = [name for role, name in (("phone", "手機"), ("device", "主控板")) if not self.online[role]]
        if missing:
            raise Rejected("、".join(missing) + "還沒連上，不能繼續")
        back, self.previous, self.reason = self.previous, None, None
        self.event("server", "resumed", to=back)
        if back == "check":
            self.checks = {}
            self.go("pairing")
        elif back in ("search", "found"):
            self._start_search()
        elif back in ("receiving", "decoding"):
            self.command("aim", deg=self.bearing)      # 主控板可能重開過，先轉回鎖定的方位
            self.state = "receiving"
            self._begin_capture(4000)
            self.broadcast()
        else:
            if back == "rescue":
                self.rescue_since = self.clock()
            self.go(back)

    def _finish(self, result):
        self.seconds = round(self.clock() - self.started) if self.started is not None else None
        self.db.update("missions", self.mission, ended=time.time(), result=result, seconds=self.seconds,
                       wrong=self.wrong, unit=self.unit, bearing=self.bearing, word=self.word)
        self.rescue_since = None
        self.command("stop")
        self.go("done" if result.startswith("completed") else "idle")

    # ---------- 主控台 ----------
    def _console_new_mission(self, payload):
        self.need("idle", "done")
        fog = number(payload.get("fog_threshold", self.fog_threshold), 30, 100)
        if self.state == "done":
            self.phone_ready = None
        self._clear_mission()
        self.fog_threshold = fog
        self.hard = payload.get("hard") is True
        self.mission = self.db.insert("missions", started=time.time(), rescuer_hard=int(self.hard),
                                      simulated=int(self.simulated and self.online["device"]))
        self.go("pairing")

    def _console_start_check(self, payload):
        self.need("pairing", "check")
        if not self.online["phone"] or not self.phone_ready:
            raise Rejected("手機還沒準備好")
        if not self.online["device"]:
            raise Rejected("主控板還沒連線")
        if self.state == "check" and self.check_deadline:
            raise Rejected("正在檢查")
        self.checks = {name: {"status": "run", "detail": ""} for name in CHECKS}
        self.checks["phone"] = {"status": "ok", "detail": ""}
        self.checks["buzzer"] = {"status": "wait", "detail": ""}
        self.check_deadline = self.clock() + CHECK_TIMEOUT
        self.command("selfcheck")
        self.go("check")

    def _console_heard(self, payload):
        self.need("check")
        if self.checks["buzzer"]["status"] != "ask":
            raise Rejected("還沒檢查到蜂鳴器")
        if payload.get("ok") is not True:
            self.checks["buzzer"] = {"status": "fail", "detail": "沒聽到聲音，請檢查接線"}
            self.event("console", "buzzer_failed")
            self.broadcast()
            return
        self.checks["buzzer"] = {"status": "ok", "detail": ""}
        self.word = self.phone_ready["word"] or self.rng.choice(WORDS)
        self.db.update("missions", self.mission, victim_hard=int(self.victim_hard), word=self.word)
        self.started = self.clock()
        self._start_search()

    def _console_turn(self, payload):
        self.need("search")
        direction = payload.get("dir")
        if direction not in (-1, 0, 1):
            raise Rejected("方向不正確")
        self.command("turn", dir=direction)

    def _console_open_book(self, payload):
        if self.state in ("receiving", "decoding"):
            return
        self.need("found")
        if self.bearing is None:
            raise Rejected("還在對準光點")
        self.state = "receiving"
        self.event("server", "state", before="found", after="receiving")
        self._begin_capture(2000)
        self.broadcast()

    def _console_answer(self, payload):
        self.need("receiving", "decoding")
        text = payload.get("text")
        if not isinstance(text, str) or not WORD_RULE.fullmatch(text):
            raise Rejected("答案必須是 2 到 6 個英文字母")
        ok = text == self.word
        self.db.insert("attempts", mission_id=self.mission, ts=time.time(), kind="answer", text=text, ok=int(ok))
        self.event("console", "answer", text=text, ok=ok)
        self.send("console", "graded", {"ok": ok})
        if ok:
            self.command("light", on=False)
            self.command("oled", lines=["MESSAGE READ", "CALLING HELP..."])
            self.go("dispatch")
        else:
            self.wrong += 1
            self.state = "receiving"
            self._begin_capture(3500)
            self.broadcast()

    def _console_dispatch(self, payload):
        self.need("dispatch")
        unit = payload.get("unit")
        if unit not in ("heli", "team"):
            raise Rejected("沒有這個支援單位")
        if unit == "heli" and self.fog:
            self.event("server", "heli_refused", humidity=self.env["humidity"])
            self.send("console", "refused", {"reason": "fog"})
            return
        self.unit = unit
        self.command("oled", lines=["HELP IS COMING", "HELICOPTER" if unit == "heli" else "GROUND TEAM"])
        self.command("buzz", pattern="reply")
        self.rescue_since = self.clock()
        self.go("rescue")

    def _console_stop(self, payload):
        self.need(*RUNNING)
        self.pause("stop_console")

    def _console_resume(self, payload):
        self._resume()

    def _console_end(self, payload):
        self.need("pairing", "paused", "done", "check")
        if self.state == "done":
            self.phone_ready = None
            self.go("idle")
            return
        self._finish("cancelled")
        self.phone_ready = None
        self._clear_mission()
        self.broadcast()

    # ---------- 手機 ----------
    def _phone_ready(self, payload):
        self.need("idle", "pairing", "done")
        if self.state == "done":
            raise Rejected("等搜救員結束上一次任務")
        hard, word = payload.get("hard") is True, None
        if not hard:
            word = payload.get("word")
            if not isinstance(word, str) or not WORD_RULE.fullmatch(word):
                raise Rejected("請輸入 2 到 6 個英文字母")
        self.phone_ready = {"hard": hard, "word": word}
        self.event("phone", "ready", hard=hard)
        self.broadcast()

    def _phone_key(self, payload):
        """手電筒按住／放開。搜尋時兩種難度都自己控制；簡易模式抄寫中由系統自動閃，不接受手動。"""
        on = payload.get("on") is True
        manual = self.state == "search" or (self.victim_hard and self.state in ("receiving", "decoding"))
        if not on and not manual:
            self.key_on = False      # 放開永遠允許；燈已由流程控制
            return
        self.need("search", "receiving", "decoding")
        if not manual:
            raise Rejected("訊號會自動重複發送")
        if on == self.key_on:
            return
        now = self.clock()
        if on and now - self.last_key < MIN_FLASH_PERIOD:
            raise Rejected("閃太快了，放慢一點")
        if on:
            self.last_key = now
        self.key_on = on
        self.command("light", on=on)

    def _phone_whistle(self, payload):
        on = payload.get("on") is True
        if on:
            self.need("search", "found", "receiving", "decoding")
            self.event("phone", "whistle")
        self.send("console", "whistle", {"on": on})

    def _phone_again(self, payload):
        self.need("receiving", "decoding")
        if not self.victim_hard:
            raise Rejected("訊號會自動重複發送")
        self.state = "receiving"
        self.event("phone", "again")
        self._begin_capture(0)
        self.broadcast()

    def _phone_received(self, payload):
        self.need("rescue")
        if self.rescue_time < RESCUE_ARRIVE:
            raise Rejected("救援還沒抵達")
        self.event("phone", "received")
        self._finish("completed")

    def _phone_history(self, payload):
        rows = [{key: row[key] for key in ("id", "started", "result", "word", "unit", "seconds", "wrong")}
                for row in self.db.missions(10)]
        self.send("phone", "history", {"rows": rows})

    def _phone_stop(self, payload):
        self.need(*RUNNING)
        self.pause("stop_phone")

    # ---------- 裝置 ----------
    def _device_ack(self, payload, message_id):
        name, sent = self.pending.pop(message_id, (None, None))
        if name is None:
            return
        ok = payload.get("ok") is not False
        self.db.update("commands", message_id, status="ok" if ok else "error", latency_ms=round((self.clock() - sent) * 1000, 1))
        if not ok:
            self.event("device", "command_error", command=name, text=str(payload.get("text", ""))[:80])
            self.pause("device_error")

    def _device_env(self, payload):
        temperature = number(payload.get("temperature"), -40, 80)
        humidity = number(payload.get("humidity"), 0, 100)
        self.env = {"temperature": temperature, "humidity": humidity}
        self.db.insert("env_readings", mission_id=self.mission, ts=time.time(), temperature=temperature,
                       humidity=humidity, fog=int(self.fog))
        self.broadcast()

    def _device_angle(self, payload):
        self.angle = number(payload.get("deg"), -90, 90)
        self.send("console", "angle", {"deg": self.angle})

    def _device_check(self, payload):
        self.need("check")
        self.check_deadline = None
        self.checks["board"] = {"status": "ok", "detail": ""}
        for name in ("oled", "dht", "light"):
            result = payload.get(name)
            result = result if isinstance(result, dict) else {}
            ok = result.get("ok") is True
            self.checks[name] = {"status": "ok" if ok else "fail", "detail": str(result.get("detail", ""))[:60]}
        failed = [name for name in ("oled", "dht", "light") if self.checks[name]["status"] == "fail"]
        self.event("device", "check", failed=failed)
        if not failed:
            self.checks["buzzer"] = {"status": "ask", "detail": ""}
            self.command("buzz", pattern="test")
        self.broadcast()

    def _device_light(self, payload):
        """光敏亮滅變化；ms 是剛結束的那個狀態維持多久（由裝置量測，不受網路延遲影響）。"""
        on, ms = payload.get("on") is True, number(payload.get("ms"), 0, 3_600_000)
        self.light_on, self.light_since = on, self.clock()
        for role in ("console", "phone"):
            self.send(role, "light", {"on": on})
        if self.state == "search":
            self.event("device", "light_seen" if on else "light_lost", **({} if on else {"ms": ms}))
        elif self.state == "receiving":
            if self.signal_warned:
                self.event("server", "signal_back")
                self._begin_capture(2000)
                return
            if on:
                self._letter_done(self.receiver.dark(ms))
            elif ms <= 5000 and self.capture_open:
                symbol = self.receiver.light_ended(ms)
                if not self.hard:
                    self.send("console", "rx", {"symbol": symbol})
            if on:
                self.capture_open = True

    def _device_locked(self, payload):
        self.need("found")
        self.bearing = number(payload.get("deg"), -90, 90)
        self.lock_deadline = None
        self.event("device", "locked", deg=self.bearing)
        self.command("light", on=False)
        self.command("buzz", pattern="found")
        self.command("oled", lines=["YOU ARE FOUND!", "KEEP SIGNALING"])
        self.broadcast()

    # ---------- 光訊號 ----------
    def _send_signal(self, lead_ms):
        self.command("signal", pattern=encode(self.word, lead_ms))

    def _start_search(self):
        self.bearing = None
        self.lock_deadline = None
        self.key_on = False
        self.command("oled", lines=["USE YOUR TORCH", "NOT FOUND YET"])
        self.command("light", on=False)
        self.go("search")

    def _begin_capture(self, lead_ms):
        """重新開始收一個單字；簡易模式同時讓求救燈從頭閃。"""
        self.receiver = Receiver(900 if self.victim_hard else 450)
        self.captured = ""
        self.capture_open = False     # 要先看到一次完整的「滅→亮」才開始算
        self.signal_warned = False
        self.light_since = self.clock()
        self.key_on = False
        self.send("console", "capture", {"length": len(self.word)})
        if self.victim_hard:
            self.command("light", on=False)
        else:
            self._send_signal(lead_ms)

    def _letter_done(self, letter):
        if letter is None:
            return
        self.captured += letter
        if not self.hard:
            self.send("console", "rx", {"letter": letter})
        self.command("oled", lines=["SENT: " + self.captured, "KEEP SIGNALING"])
        self.send("phone", "sent", {"text": self.captured})
        if len(self.captured) < len(self.word):
            return
        ok = self.captured == self.word
        self.db.insert("attempts", mission_id=self.mission, ts=time.time(), kind="light", text=self.captured, ok=int(ok))
        self.event("server", "light_word", received=self.captured, expected=self.word, ok=ok)
        if ok or self.victim_hard:
            self.go("decoding")
        else:
            self.send("console", "note", {"text": "收到的燈號不完整，重新接收"})
            self._begin_capture(3000)


assert all(letter in MORSE for word in WORDS for letter in word)
