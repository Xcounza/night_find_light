import pytest

from server.morse import MORSE, UNIT_MS, Receiver, encode


def receive(pattern, gap=450):
    receiver, text = Receiver(gap), ""
    for i, ms in enumerate(pattern):
        if i % 2:
            receiver.light_ended(ms)
        else:
            text += receiver.dark(ms) or ""
    return text


@pytest.mark.parametrize("word", ["HELP", "SOS", "ET", "QUARTZ", *MORSE])
def test_round_trip(word):
    assert receive(encode(word)) == word


def test_tolerates_sensor_jitter():
    assert receive([ms + (60 if i % 2 else -60) for i, ms in enumerate(encode("WATER"))]) == "WATER"


def test_never_faster_than_three_flashes_per_second():
    pattern = encode("HIS")
    periods = [pattern[i] + pattern[i + 1] for i in range(1, len(pattern) - 1, 2)]
    assert min(periods) >= 334 and UNIT_MS * 2 >= 334


def test_unknown_code_is_question_mark():
    receiver = Receiver(450)
    for _ in range(6):
        receiver.light_ended(200)
    assert receiver.dark(600) == "?"
