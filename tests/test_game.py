import pytest

from server.game import RECEIVED_TIMEOUT, RESCUE_ARRIVE


def test_full_easy_mission(rig):
    r = rig()
    r.to_dispatch(word="HELP")
    letters = [m["letter"] for m in r.got("console", "rx") if "letter" in m]
    assert "".join(letters) == "HELP"
    r.say("console", "dispatch", unit="heli")
    assert r.game.state == "rescue"
    r.run(RESCUE_ARRIVE + .1)
    r.say("phone", "received")
    assert r.game.state == "done"
    row = r.db.missions()[0]
    assert (row["result"], row["word"], row["unit"], row["wrong"]) == ("completed", "HELP", "heli", 0)
    r.run(1)
    assert r.device.buzzes == ["test", "found", "reply"]
    assert not r.device.led and r.device.pattern is None


def test_console_never_sees_answer_before_done(rig):
    r = rig()
    r.to_receiving(hard=True, word="COLD")
    r.until("decoding")
    assert "COLD" not in str(r.inbox["console"])
    assert not r.got("console", "rx")           # 困難模式不提供抄寫結果


def test_hard_victim_keys_by_hand(rig):
    r = rig()
    r.to_receiving(victim_hard=True)
    r.say("phone", "key", on=False)
    r.run(1)
    word = r.game.word
    assert r.got("phone", "state")[-1]["word"] == word
    from server.morse import MORSE
    for letter in word:
        for symbol in MORSE[letter]:
            r.say("phone", "key", on=True)
            r.run(.25 if symbol == "." else .7)
            r.say("phone", "key", on=False)
            r.run(.3)
        r.run(1)
    assert r.game.captured == word and r.game.state == "decoding"


def test_hard_victim_gets_word_only_after_found(rig):
    r = rig()
    r.to_search(victim_hard=True)
    r.run(1)
    assert all(state["word"] is None for state in r.got("phone", "state"))


def test_wrong_answer_restarts_capture(rig):
    r = rig()
    r.to_receiving(word="HELP")
    r.until("decoding")
    r.say("console", "answer", text="HOLD")
    assert r.got("console", "graded")[-1] == {"ok": False}
    assert r.game.state == "receiving" and r.game.wrong == 1
    r.until("decoding")
    r.say("console", "answer", text="HELP")
    assert r.game.state == "dispatch"


def test_duplicate_message_runs_once(rig):
    r = rig()
    r.to_receiving(word="HELP")
    r.until("decoding")
    for _ in range(3):
        r.say("console", "answer", message_id="same", text="HOLD")
    assert r.game.wrong == 1


def test_fog_blocks_helicopter_only(rig):
    r = rig(humidity=90)
    r.to_dispatch()
    r.say("console", "dispatch", unit="heli")
    assert r.game.state == "dispatch" and r.got("console", "refused") == [{"reason": "fog"}]
    r.say("console", "dispatch", unit="team")
    assert r.game.state == "rescue"


@pytest.mark.parametrize("role", ["console", "phone"])
def test_stop_and_resume(rig, role):
    r = rig()
    r.to_receiving()
    r.run(3)
    r.say(role, "stop")
    r.run(.1)
    assert r.game.state == "paused" and not r.device.led and r.device.pattern is None
    r.say("console", "resume")
    r.until("decoding")
    assert r.game.captured == r.game.word


@pytest.mark.parametrize("role", ["phone", "device"])
def test_disconnect_pauses_and_needs_reconnect(rig, role):
    r = rig()
    r.to_receiving()
    r.linked = role != "device"
    r.game.set_online(role, False)
    assert (r.game.state, r.game.reason) == ("paused", "lost_" + role)
    r.say("console", "resume")
    assert r.game.state == "paused"
    r.linked = True
    r.game.set_online(role, True)
    r.say("console", "resume")
    r.until("decoding")


def test_blocked_sensor_is_reported_then_recovers(rig):
    r = rig()
    r.to_receiving()
    r.run(3)
    r.device.blocked = True
    r.run(8)
    assert any(n.get("kind") == "signal_lost" for n in r.got("console", "note"))
    r.device.blocked = False
    r.until("decoding")
    assert r.game.captured == r.game.word


def test_short_block_never_gives_wrong_word_as_ok(rig):
    r = rig()
    r.to_receiving(word="HURT")
    r.run(2.6)
    r.device.blocked = True
    r.run(1)
    r.device.blocked = False
    r.until("decoding")
    assert r.game.captured == "HURT"
    assert [row["ok"] for row in r.db.rows("SELECT ok FROM attempts ORDER BY id")] == [0, 1]


def test_command_timeout_pauses(rig):
    r = rig()
    r.to_search()
    r.run(1)
    r.linked = False
    r.say("console", "turn", dir=1)
    r.run(2.5)
    assert r.game.reason == "device_timeout"
    assert r.db.rows("SELECT status FROM commands WHERE name='turn'") == [{"status": "timeout"}]


def test_device_stops_itself_without_heartbeat(rig):
    r = rig()
    r.to_found()
    r.device.led, r.device.turning = True, 1
    r.device.last_beat = r.device.now
    for _ in range(210):
        r.device.step(.01)
    assert not r.device.led and r.device.turning == 0


@pytest.mark.parametrize("part", ["oled", "dht", "light"])
def test_failed_part_blocks_start(rig, part):
    r = rig(fail=part)
    r.say("console", "new_mission")
    r.say("phone", "ready", word="HELP")
    r.say("console", "start_check")
    r.run(3)
    assert r.game.checks[part]["status"] == "fail"
    r.say("console", "heard", ok=True)
    assert r.game.state == "check"
    r.device.fail = None
    r.say("console", "start_check")
    r.run(3)
    r.say("console", "heard", ok=True)
    assert r.game.state == "search"


def test_roles_cannot_use_each_others_actions(rig):
    r = rig()
    r.to_dispatch()
    for role, kind in [("phone", "dispatch"), ("phone", "answer"), ("console", "received"), ("console", "locked"),
                       ("phone", "resume"), ("phone", "word_for_phone"), ("phone", "__class__")]:
        r.say(role, kind, unit="team", text="HELP")
        assert r.game.state == "dispatch"
        assert r.inbox[role][-1]["type"] == "error"


@pytest.mark.parametrize("word", ["", "A", "TOOLONGG", "hi", "A1", "HE LP", None, 5, ["HELP"]])
def test_bad_words_rejected(rig, word):
    r = rig()
    r.say("phone", "ready", word=word)
    assert r.game.phone_ready is None


@pytest.mark.parametrize("payload", [{"deg": "x"}, {"deg": 400}, {"deg": True}, {"deg": float("nan")}, {}])
def test_bad_device_numbers_rejected(rig, payload):
    r = rig()
    r.game.handle("device", {"type": "angle", "id": "x1", "payload": payload})
    assert r.game.angle == 0


def test_manual_flash_rate_is_limited(rig):
    r = rig()
    r.to_receiving(victim_hard=True)
    r.say("phone", "key", on=True)
    r.run(.05)
    r.say("phone", "key", on=False)
    r.run(.05)
    r.say("phone", "key", on=True)
    assert not r.game.key_on


def test_two_missions_in_a_row(rig):
    r = rig()
    for word in ("HELP", "FIRE"):
        r.to_dispatch(word=word)
        r.say("console", "dispatch", unit="team")
        r.run(RESCUE_ARRIVE + .1)
        r.say("phone", "received")
        assert r.game.state == "done"
        r.say("console", "end")
        assert r.game.state == "idle"
    assert [row["word"] for row in r.db.missions()] == ["FIRE", "HELP"]


def test_release_is_never_an_error(rig):
    r = rig()
    r.to_found(victim_hard=True)
    for kind in ("key", "whistle"):
        r.say("phone", kind, on=False)
    assert not r.got("phone", "error") and not r.game.key_on


def test_resume_after_board_reboot_aims_again(rig):
    r = rig(bearing=80)
    r.to_receiving()
    r.linked = False
    r.game.set_online("device", False)
    r.to_device.clear()
    r.device.halt()
    r.device.angle = 0
    r.linked = True
    r.game.set_online("device", True)
    r.say("console", "resume")
    r.until("decoding")
    assert r.game.captured == r.game.word


@pytest.mark.parametrize("simulated", [True, False])
def test_cancelled_before_check_keeps_simulated_label(rig, simulated):
    r = rig()
    r.game.simulated = simulated
    r.say("console", "new_mission")
    r.say("console", "end")
    row = r.db.missions()[0]
    assert (row["result"], row["simulated"]) == ("cancelled", int(simulated))


# ---------- 搜尋：受困者自己打燈，連續照到 3 秒才算找到 ----------
@pytest.mark.parametrize("victim_hard", [False, True])
def test_search_starts_dark_and_silent(rig, victim_hard):
    r = rig()
    r.to_search(victim_hard=victim_hard)
    r.run(2)
    assert not r.device.led and r.device.pattern is None


@pytest.mark.parametrize("victim_hard", [False, True])
def test_found_only_after_three_seconds(rig, victim_hard):
    r = rig()
    r.to_light(victim_hard=victim_hard)
    r.run(2.9)
    assert r.game.state == "search"
    r.run(.2)
    assert r.game.state == "found"


def test_releasing_torch_restarts_the_count(rig):
    r = rig()
    r.to_light()
    r.run(2.5)
    r.say("phone", "key", on=False)
    r.run(.5)
    assert not r.device.led
    r.say("phone", "key", on=True)
    r.run(2.5)
    assert r.game.state == "search"
    r.run(.7)
    assert r.game.state == "found"


def test_sweeping_past_the_light_is_not_found(rig):
    r = rig()
    r.to_search()
    r.say("phone", "key", on=True)
    r.say("console", "turn", dir=1)
    r.run(4)
    names = [row["name"] for row in r.db.rows("SELECT name FROM events ORDER BY id")]
    assert "light_seen" in names and "light_lost" in names
    assert r.game.state == "search"


def test_other_light_is_not_the_victim(rig):
    r = rig()
    r.to_search()
    r.run(.1)
    r.device.angle, r.device.led = r.device.bearing, True      # 別人的燈：受困者沒有按
    r.run(4)
    assert r.game.light_on and r.game.state == "search"


def test_easy_victim_can_release_after_capture_starts(rig):
    r = rig()
    r.to_receiving()
    r.say("phone", "key", on=False)
    assert not r.got("phone", "error")
    r.until("decoding")


@pytest.mark.parametrize("humidity, state", [(79.9, "rescue"), (80, "dispatch"), (80.1, "dispatch")])
def test_fog_boundary(rig, humidity, state):
    """門檻 80：剛好 80 就算起霧，直升機不能起飛。"""
    r = rig(humidity=humidity)
    r.to_dispatch()
    r.run(6)
    r.say("console", "dispatch", unit="heli")
    assert r.game.state == state


# ---------- 救援動畫兩端共用同一個時鐘 ----------
def to_rescue(r, unit="team"):
    r.to_dispatch(word="HELP")
    assert "rescue" not in r.got("phone", "state")[-1]
    r.say("console", "dispatch", unit=unit)
    assert r.game.state == "rescue"


def test_both_ends_get_the_same_rescue_clock(rig):
    r = rig()
    to_rescue(r)
    r.run(5)
    r.game.broadcast()
    console, phone = (r.got(role, "state")[-1]["rescue"] for role in ("console", "phone"))
    assert console == phone and phone["ms"] == pytest.approx(5000, abs=150) and phone["running"]


def test_received_is_rejected_until_help_arrives(rig):
    r = rig()
    to_rescue(r)
    r.run(RESCUE_ARRIVE - 1)
    r.say("phone", "received")
    assert r.game.state == "rescue" and r.got("phone", "error")[-1]["text"] == "救援還沒抵達"
    r.run(1.2)
    r.say("phone", "received")
    assert r.game.state == "done"


def test_pause_freezes_rescue_clock_and_deadline(rig):
    r = rig()
    to_rescue(r)
    r.run(6)
    r.say("console", "stop")
    r.run(RECEIVED_TIMEOUT * 2)
    paused = r.got("phone", "state")[-1]["rescue"]
    assert not paused["running"] and paused["ms"] == pytest.approx(6000, abs=150)
    r.say("console", "resume")
    r.run(1)
    assert r.game.state == "rescue" and r.game.rescue_time == pytest.approx(7, abs=.2)


def test_no_reply_ends_mission_after_deadline(rig):
    r = rig()
    to_rescue(r)
    r.run(RESCUE_ARRIVE + RECEIVED_TIMEOUT - 1)
    assert r.game.state == "rescue"
    r.run(2)
    assert r.game.state == "done" and r.db.missions()[0]["result"] == "completed_no_reply"


def test_report_has_phases_and_excludes_pause(rig):
    r = rig()
    to_rescue(r)
    r.say("phone", "stop")
    r.run(30)
    r.say("console", "resume")
    r.run(RESCUE_ARRIVE + .1)
    assert all("report" not in state for role in ("console", "phone") for state in r.got(role, "state"))
    r.say("phone", "received")
    console, phone = (r.got(role, "state")[-1]["report"] for role in ("console", "phone"))
    assert console == phone and console["word"] == "HELP"
    phases = console["phases"]
    assert {"search", "receiving", "rescue"} <= set(phases)
    assert phases["rescue"] == pytest.approx(RESCUE_ARRIVE, abs=.3)
    assert sum(phases.values()) == pytest.approx(console["seconds"] - 30, abs=1.5)
