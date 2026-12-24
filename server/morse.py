"""摩斯碼編碼與接收解碼（純函式，不碰網路與資料庫）。"""

UNIT_MS = 200            # 一個點的長度；點亮 200 + 滅 200 = 每秒最多 2.5 閃
DASH_MIN_MS = 400        # 亮超過 2 單位視為劃

MORSE = {
    "A": ".-", "B": "-...", "C": "-.-.", "D": "-..", "E": ".", "F": "..-.", "G": "--.", "H": "....", "I": "..",
    "J": ".---", "K": "-.-", "L": ".-..", "M": "--", "N": "-.", "O": "---", "P": ".--.", "Q": "--.-", "R": ".-.",
    "S": "...", "T": "-", "U": "..-", "V": "...-", "W": ".--", "X": "-..-", "Y": "-.--", "Z": "--..",
}
LETTERS = {code: letter for letter, code in MORSE.items()}


def encode(word, lead_ms=1000, tail_ms=2000):
    """回傳毫秒清單，從「滅」開始、滅亮交替：[滅, 亮, 滅, 亮, ..., 滅]。"""
    pattern = [lead_ms]
    for letter in word:
        for symbol in MORSE[letter]:
            pattern += [UNIT_MS if symbol == "." else 3 * UNIT_MS, UNIT_MS]
        pattern[-1] = 3 * UNIT_MS
    pattern[-1] = tail_ms
    return pattern


class Receiver:
    """把光敏回報的亮滅長度轉成點劃與字母。"""

    def __init__(self, letter_gap_ms):
        self.letter_gap_ms = letter_gap_ms
        self.code = ""

    def light_ended(self, ms):
        symbol = "-" if ms >= DASH_MIN_MS else "."
        self.code += symbol
        return symbol

    def dark(self, ms):
        """目前已經暗了 ms 毫秒；夠久就結束一個字母，認不得的回傳 '?'。"""
        if not self.code or ms < self.letter_gap_ms:
            return None
        letter = LETTERS.get(self.code, "?")
        self.code = ""
        return letter
