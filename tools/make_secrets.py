"""建立或更新韌體用的 secrets.h（不提交）：填入 token 與這台電腦的區網位址，Wi-Fi 由使用者自己填。

執行：.venv\\Scripts\\python -m tools.make_secrets
"""
import re

from server.app import ROOT, device_token, lan_ip

FOLDER = ROOT / "firmware" / "rescue_device"


def fill(text, values):
    for name, value in values.items():
        text, count = re.subn(rf'(#define {name} )".*"', lambda m: f'{m[1]}"{value}"', text)
        if count != 1:
            raise SystemExit(f"secrets.h 裡找不到 {name}")
    return text


def main():
    target = FOLDER / "secrets.h"
    source = target if target.exists() else FOLDER / "secrets.example.h"
    host = lan_ip()
    target.write_text(fill(source.read_text(encoding="utf-8"), {"SERVER_HOST": host, "DEVICE_TOKEN": device_token()}),
                      encoding="utf-8")
    print(f"已更新 {target}\n後端位址：{host}")
    if source != target:
        print("請打開 secrets.h，填入 WIFI_SSID 與 WIFI_PASS")


if __name__ == "__main__":
    main()
