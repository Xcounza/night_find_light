import itertools
import random

import pytest

from server.db import Database
from server.game import Game
from tools.sim_device import SimDevice


class Rig:
    """把 Game 與模擬裝置接在一起，用假時鐘快轉；注意這裡沒有真實硬體。"""

    def __init__(self, **device):
        self.now, self.inbox, self.ids = 100.0, {"console": [], "phone": []}, itertools.count()
        self.device, self.linked, self.beats = SimDevice(**device), True, True
        self.db = Database(":memory:")
        self.to_device = []
        self.game = Game(self.db, self.deliver, clock=lambda: self.now, rng=random.Random(1))
        for role in ("console", "phone", "device"):
            self.game.set_online(role, True)

    def deliver(self, role, kind, payload, message_id, mission):
        message = {"type": kind, "id": message_id, "payload": payload}
        (self.to_device if role == "device" else self.inbox[role]).append(message)

    def say(self, role, kind, message_id=None, **payload):
        self.game.handle(role, {"type": kind, "id": message_id or f"t{next(self.ids)}", "payload": payload})

    def run(self, seconds, until=None):
        for _ in range(round(seconds * 100)):
            self.now += .01
            if self.linked:
                queue, self.to_device = self.to_device, []
                if self.beats:
                    self.device.last_beat = self.device.now
                replies = [reply for message in queue for reply in self.device.receive(message)]
                for message in replies + self.device.step(.01):
                    self.game.handle("device", message)
            self.game.tick()
            if until and until():
                return True
        return until is None

    def until(self, state, seconds=60):
        assert self.run(seconds, lambda: self.game.state == state), f"停在 {self.game.state}"

    def got(self, role, kind):
        return [m["payload"] for m in self.inbox[role] if m["type"] == kind]

    def to_search(self, hard=False, victim_hard=False, word="HELP"):
        self.say("console", "new_mission", hard=hard)
        self.say("phone", "ready", hard=victim_hard, word=None if victim_hard else word)
        self.say("console", "start_check")
        assert self.run(5, lambda: self.game.checks["buzzer"]["status"] == "ask")
        self.say("console", "heard", ok=True)
        assert self.game.state == "search"

    def to_light(self, **options):
        """受困者按住手電筒，搜救員轉到看得到光的地方停下。"""
        self.to_search(**options)
        self.say("phone", "key", on=True)
        self.say("console", "turn", dir=1 if self.device.bearing > 0 else -1)
        assert self.run(10, lambda: self.game.light_on)
        self.say("console", "turn", dir=0)

    def to_found(self, **options):
        self.to_light(**options)
        self.until("found", 5)
        assert self.run(5, lambda: self.game.bearing is not None)

    def to_receiving(self, **options):
        self.to_found(**options)
        self.say("console", "open_book")
        assert self.game.state == "receiving"

    def to_dispatch(self, **options):
        self.to_receiving(**options)
        self.until("decoding")
        self.say("console", "answer", text=self.game.word)
        assert self.game.state == "dispatch"


@pytest.fixture
def rig():
    return Rig


