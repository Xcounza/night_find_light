"""模擬主控板：沒有硬體時代替 ESP32-S3，用同樣的訊息格式與後端溝通。

執行：.venv\\Scripts\\python -m tools.sim_device --bearing 30
情境：--block 秒數（收訊中遮住光敏）、--humidity 90（起霧）、--fail oled|dht|light
"""
import argparse
import asyncio
import json
import math
import random
import time
import uuid

BEAM = 8.0          # 光敏看得到的左右角度
SPEED = 30.0        # 舵機每秒轉動角度
HEARTBEAT_LIMIT = 2.0


class SimDevice:
    """不含網路的裝置行為：receive 收指令，step 推進時間，兩者都回傳要送出的訊息。"""

    def __init__(self, bearing=30.0, humidity=60.0, fail=None, reversed=False):
        self.reversed, self.direction_at = reversed, None      # 馬達裝反：找到的燈會在另一邊
        self.bearing, self.humidity, self.fail = bearing, humidity, fail
        self.angle, self.turning, self.goal = 0.0, 0, None
        self.led, self.pattern, self.index, self.left = False, None, 0, 0.0
        self.seen, self.since = False, 0.0
        self.check_at = self.lock_at = None
        self.now, self.last_beat, self.next_env, self.next_angle = 0.0, 0.0, 0.0, 0.0
        self.blocked = False
        self.oled, self.screens, self.buzzes, self.stops = [], [], [], 0

    def message(self, kind, payload, message_id=None):
        return {"type": kind, "id": message_id or uuid.uuid4().hex, "ts": time.time(), "payload": payload}

    def halt(self):
        self.led, self.pattern, self.turning, self.goal, self.check_at, self.lock_at = False, None, 0, None, None, None
        self.direction_at = None
        self.stops += 1

    def receive(self, message):
        kind, payload = message["type"], message["payload"]
        self.last_beat = self.now
        if kind == "hb":
            return []
        if kind == "stop":
            self.halt()
        elif kind == "turn":
            self.turning, self.goal = payload["dir"], None
        elif kind == "aim":
            self.turning, self.goal = 0, payload["deg"]
        elif kind == "light":
            self.pattern, self.led = None, payload["on"]
        elif kind == "signal":
            self.pattern, self.index, self.left, self.led = payload["pattern"], 0, payload["pattern"][0] / 1000, False
        elif kind == "lock":
            self.turning, self.lock_at = 0, self.now + .8
        elif kind == "selfcheck":
            self.check_at = self.now + 2.0
        elif kind == "direction":
            self.direction_at = self.now + 2.0
        elif kind == "oled":
            self.oled = payload["lines"]
            self.screens.append(payload)
        elif kind == "buzz":
            self.buzzes.append(payload["pattern"])
        else:
            return [self.message("ack", {"ok": False, "text": "unknown"}, message["id"])]
        return [self.message("ack", {"ok": True}, message["id"])]

    def step(self, dt):
        out = []
        self.now += dt
        if self.now - self.last_beat > HEARTBEAT_LIMIT and (self.led or self.pattern or self.turning or self.goal is not None):
            self.halt()
        if self.turning:
            self.angle = max(-90.0, min(90.0, self.angle + self.turning * SPEED * dt))
        if self.goal is not None:
            gap = self.goal - self.angle
            self.angle += max(-SPEED * dt, min(SPEED * dt, gap))
            if abs(gap) < .01:
                self.goal = None
        if self.pattern:
            self.left -= dt
            while self.left <= 0:
                self.index = (self.index + 1) % len(self.pattern)
                if self.index == 0 and len(self.pattern) > 1:
                    self.index = 1          # 重複時不再等開頭的暗
                self.led = self.index % 2 == 1
                self.left += self.pattern[self.index] / 1000
        seen = self.led and not self.blocked and abs(self.angle - self.bearing) < BEAM
        if seen != self.seen:
            out.append(self.message("light", {"on": seen, "ms": round((self.now - self.since) * 1000)}))
            self.seen, self.since = seen, self.now
        if self.lock_at and self.now >= self.lock_at:
            self.lock_at = None
            if seen:
                self.angle = self.bearing
                out.append(self.message("locked", {"deg": self.bearing}))
        if self.check_at and self.now >= self.check_at:
            self.check_at = None
            self.angle = 0.0            # 自檢掃描完轉回正中央
            out.append(self.message("check", {
                name: {"ok": self.fail != name, "detail": "模擬故障" if self.fail == name else ""}
                for name in ("oled", "dht", "light")}))
        if self.direction_at and self.now >= self.direction_at:
            self.direction_at, self.angle = None, 0.0
            lamp_failed = self.fail == "light"
            changed, self.reversed = self.reversed and not lamp_failed, self.reversed and lamp_failed
            out.append(self.message("direction", {
                "ok": not lamp_failed, "changed": changed, "deg": abs(self.bearing), "detail": "模擬故障" if lamp_failed else ""}))
        if self.now >= self.next_angle:
            self.next_angle = self.now + .05
            out.append(self.message("angle", {"deg": round(self.angle, 1)}))
        if self.now >= self.next_env:
            self.next_env = self.now + 5
            out.append(self.message("env", {
                "temperature": round(21 + math.sin(self.now / 60) + random.random() * .2, 1), "humidity": self.humidity}))
        return out


async def run(args):
    import websockets
    from server.app import device_token
    async with websockets.connect(f"ws://127.0.0.1:{args.port}/ws/device?sim=1",
                                  additional_headers={"Authorization": f"Bearer {device_token()}"}) as ws:
        device = SimDevice(args.bearing, args.humidity, args.fail)
        print(f"模擬主控板已連線，求救燈在 {args.bearing} 度")

        async def listen():
            async for text in ws:
                message = json.loads(text)
                if message["type"] not in ("hb",):
                    print("收到", message["type"], message["payload"])
                if message["type"] == "signal" and args.block:
                    asyncio.get_running_loop().call_later(3, block)
                for reply in device.receive(message):
                    await ws.send(json.dumps(reply))

        def block():
            if args.block:
                seconds, args.block = args.block, 0
                device.blocked = True
                print("光敏被遮住")
                asyncio.get_running_loop().call_later(seconds, unblock)

        def unblock():
            device.blocked = False
            print("光敏恢復")

        listener = asyncio.create_task(listen())
        last = time.perf_counter()
        while not listener.done():
            await asyncio.sleep(.01)
            now = time.perf_counter()
            for message in device.step(now - last):
                await ws.send(json.dumps(message))
            last = now
        print("連線結束")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--bearing", type=float, default=30)
    parser.add_argument("--humidity", type=float, default=60)
    parser.add_argument("--fail", choices=["oled", "dht", "light"])
    parser.add_argument("--block", type=float, default=0)
    asyncio.run(run(parser.parse_args()))
