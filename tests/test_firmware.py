"""不需要硬體的檢查：韌體原始碼與後端、文件是否一致。不能代替實機測試。"""
import re
from pathlib import Path

import server.game as game
from server.game import CHECKS
from server.morse import DASH_MIN_MS, encode
from tools.make_secrets import fill

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / "firmware" / "rescue_device"
SOURCE = "\n".join(p.read_text(encoding="utf-8") for p in sorted(FOLDER.glob("*.*")) if p.name != "secrets.h")
BACKEND = Path(game.__file__).read_text(encoding="utf-8")


def constant(name):
    return float(re.search(rf"{name} = (\d+)", SOURCE)[1])


def test_firmware_handles_every_backend_command():
    sent = set(re.findall(r'self\.command\("(\w+)"', BACKEND))
    handled = set(re.findall(r'!strcmp\(type, "(\w+)"\)', SOURCE))
    assert sent and sent <= handled


def test_backend_accepts_every_firmware_message():
    sent = set(re.findall(r'sendMessage\("(\w+)"', SOURCE))
    assert {"ack", "check", "light", "locked", "angle", "env", "direction"} == sent
    assert all(hasattr(game.Game, f"_device_{kind}") for kind in sent)


def test_firmware_reports_every_automatic_check():
    for part in set(CHECKS) - {"phone", "board", "buzzer"}:
        assert f'\\"{part}\\":{{' in SOURCE


def test_patterns_pass_firmware_limits():
    for word in ("QQQQQQ", "HHHHHH", "EEEEEE"):
        pattern = encode(word, 4000)
        assert 3 <= len(pattern) <= constant("MAX_PATTERN") and len(pattern) % 2 == 1
        assert all(0 <= ms <= 10000 for ms in pattern)
        assert all(pattern[i] + pattern[i + 1] >= constant("MIN_FLASH_MS") for i in range(1, len(pattern), 2))


def test_live_keys_use_backend_timing():
    assert constant("DASH_MIN_MS") == DASH_MIN_MS
    assert constant("LETTER_GAP_MS") == game.HAND_GAP_MS


def test_wiring_document_matches_pins():
    wiring = (ROOT / "docs" / "wiring.md").read_text(encoding="utf-8")
    for name in ("PIN_LDR", "PIN_SERVO", "PIN_SDA", "PIN_SCL", "PIN_BUZZER", "PIN_DHT"):
        assert f"GPIO {constant(name):.0f} " in wiring, name


def test_secrets_helper_keeps_wifi():
    text = '#define WIFI_PASS "keep"\n#define SERVER_HOST "old"\n#define DEVICE_TOKEN "old"\n'
    assert fill(text, {"SERVER_HOST": "10.0.0.2", "DEVICE_TOKEN": "new"}) == \
        '#define WIFI_PASS "keep"\n#define SERVER_HOST "10.0.0.2"\n#define DEVICE_TOKEN "new"\n'
