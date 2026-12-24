"""網路層：提供網頁、檢查身分、把 WebSocket 訊息交給 Game。

執行：.venv\\Scripts\\python -m server.app
"""
import asyncio
import contextlib
import json
import logging
import mimetypes
import os
import secrets
import socket
import time
from pathlib import Path
from urllib.parse import urlparse

import segno
import uvicorn
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from .db import Database
from .game import Game

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
CONFIG = ROOT / "config.local.json"
LOCAL = {"127.0.0.1", "::1"}
MAX_MESSAGE = 4096
SILENCE_LIMIT = {"device": 3.0, "phone": 6.0}   # 這麼久沒有任何訊息就視為斷線
MAX_FAILS, FAIL_WINDOW = 5, 60.0
log = logging.getLogger("rescue")

# 有些 Windows 的登錄檔把 .js 設成 text/plain，瀏覽器會拒絕執行
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")


def device_token():
    """主控板用的 token：第一次執行自動產生，存在不提交的 config.local.json。"""
    if CONFIG.exists():
        return json.loads(CONFIG.read_text(encoding="utf-8"))["device_token"]
    token = secrets.token_urlsafe(18)
    CONFIG.write_text(json.dumps({"device_token": token}, indent=2), encoding="utf-8")
    return token


def lan_ip():
    """本機在區網的位址；UDP connect 只查路由，不會送出封包。"""
    with contextlib.suppress(OSError), socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    return "127.0.0.1"


class Link:
    """一條連線；訊息排隊由單一工作送出，順序不會亂。"""

    def __init__(self, ws):
        self.ws, self.queue, self.last_seen = ws, asyncio.Queue(maxsize=500), time.monotonic()

    async def writer(self):
        while True:
            await self.ws.send_text(await self.queue.get())


class Hub:
    def __init__(self, db_path, token):
        self.db = Database(db_path)
        self.db.close_unfinished()
        self.links = {}
        self.token = token
        self.code = f"{secrets.randbelow(1_000_000):06d}"
        self.session = None                    # 目前配對手機的身分，重連時用
        self.fails = {}
        self.game = Game(self.db, self.send)

    def send(self, role, kind, payload, message_id, mission):
        link = self.links.get(role)
        if link:
            text = json.dumps({"type": kind, "id": message_id, "mission": mission, "ts": time.time(), "payload": payload},
                              ensure_ascii=False)
            with contextlib.suppress(asyncio.QueueFull):
                link.queue.put_nowait(text)

    def blocked(self, host):
        now = time.monotonic()
        self.fails[host] = [t for t in self.fails.get(host, []) if now - t < FAIL_WINDOW]
        return len(self.fails[host]) >= MAX_FAILS

    def failed(self, host, role):
        self.fails.setdefault(host, []).append(time.monotonic())
        self.db.event(None, role, "auth_failed", host=host)
        log.warning("auth_failed role=%s host=%s", role, host)

    async def run(self, role, ws):
        """接手一條已通過身分檢查的連線；同角色的舊連線會被取代。"""
        old = self.links.pop(role, None)
        if old:
            self.game.set_online(role, False, "replaced")
            with contextlib.suppress(Exception):
                await old.ws.close(4000)
        link = Link(ws)
        self.links[role] = link
        writer = asyncio.create_task(link.writer())
        self.game.set_online(role, True)
        try:
            while True:
                text = await ws.receive_text()
                link.last_seen = time.monotonic()
                if self.links.get(role) is not link:
                    break
                if len(text) > MAX_MESSAGE:
                    await ws.close(1009)
                    break
                try:
                    message = json.loads(text)
                except ValueError:
                    message = None
                if not isinstance(message, dict):
                    self.game.send(role, "error", {"text": "訊息格式錯誤"})
                elif message.get("type") != "hb":
                    self.game.handle(role, message)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            writer.cancel()
            if self.links.get(role) is link:
                del self.links[role]
                self.game.set_online(role, False)

    async def ticker(self):
        beat = 0.0
        while True:
            await asyncio.sleep(.05)
            now = time.monotonic()
            for role, limit in SILENCE_LIMIT.items():
                link = self.links.get(role)
                if link and now - link.last_seen > limit:
                    del self.links[role]
                    self.game.set_online(role, False, "heartbeat")
                    with contextlib.suppress(Exception):
                        await asyncio.wait_for(link.ws.close(4008), 1)
            if now - beat > .5:
                beat = now
                self.send("device", "hb", {}, "hb", None)
            try:
                self.game.tick()
            except Exception:
                log.exception("tick failed")


def create_app(db_path=None, token=None, port=8000):
    hub = Hub(str(db_path or ROOT / "data" / "rescue.db"), token or device_token())

    @contextlib.asynccontextmanager
    async def lifespan(app):
        task = asyncio.create_task(hub.ticker())
        yield
        task.cancel()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.hub = hub

    def is_local(connection):
        return bool(connection.client) and connection.client.host in LOCAL

    def only_local(request: Request):
        # Host 也要是本機，避免別的網站用網域指回本機來讀資料
        if not is_local(request) or request.url.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise HTTPException(403, "只能在主控台電腦上使用")

    def same_origin(ws):
        origin = ws.headers.get("origin")
        return origin is not None and urlparse(origin).netloc == ws.headers.get("host")

    @app.middleware("http")
    async def headers(request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-cache"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/")
    @app.get("/index.html")
    def console_page(request: Request):
        if not is_local(request):
            return RedirectResponse("/phone")
        return FileResponse(WEB / "index.html")

    @app.get("/phone")
    def phone_page():
        return FileResponse(WEB / "phone.html")

    @app.get("/api/pairing")
    def pairing(request: Request):
        only_local(request)
        url = f"http://{lan_ip()}:{port}/phone"
        # 配對碼放在 # 後面，不會出現在伺服器紀錄
        svg = segno.make(f"{url}#{hub.code}", error="m").svg_data_uri(scale=6, border=2, dark="#14100c", light="#f3ead3")
        return {"url": url, "code": hub.code, "qr": svg}

    @app.get("/api/missions")
    def missions(request: Request):
        only_local(request)
        return hub.db.missions()

    @app.get("/api/missions/{mission_id}")
    def mission(mission_id: int, request: Request):
        only_local(request)
        if hub.game.mission == mission_id and hub.game.state not in ("done", "idle"):
            raise HTTPException(409, "任務還在進行")
        return hub.db.mission_log(mission_id)

    @app.websocket("/ws/console")
    async def console(ws: WebSocket):
        if not is_local(ws) or ws.url.hostname not in {"localhost", "127.0.0.1", "::1"} or not same_origin(ws):
            hub.db.event(None, "console", "auth_failed", host=ws.client.host if ws.client else "")
            await ws.close(4403)
            return
        await ws.accept()
        await hub.run("console", ws)

    @app.websocket("/ws/phone")
    async def phone(ws: WebSocket):
        host = ws.client.host if ws.client else ""
        await ws.accept()
        try:
            first = json.loads(await asyncio.wait_for(ws.receive_text(), 5))
            code, session = str(first.get("code", "")), str(first.get("session", ""))
        except (ValueError, AttributeError, asyncio.TimeoutError, WebSocketDisconnect, RuntimeError):
            with contextlib.suppress(RuntimeError):
                await ws.close(4401)
            return
        returning = bool(hub.session) and secrets.compare_digest(session.encode(), hub.session.encode())
        if not returning:
            if hub.blocked(host):
                await ws.close(4429)
                return
            if not same_origin(ws) or not secrets.compare_digest(code.encode(), hub.code.encode()):
                hub.failed(host, "phone")
                await ws.close(4401)
                return
            if "phone" in hub.links:
                await ws.close(4409)
                return
            hub.session = secrets.token_urlsafe(18)
        await ws.send_text(json.dumps({"type": "paired", "id": "paired", "payload": {"session": hub.session}}))
        await hub.run("phone", ws)

    @app.websocket("/ws/device")
    async def device(ws: WebSocket):
        host = ws.client.host if ws.client else ""
        given = ws.headers.get("authorization", "")
        if hub.blocked(host) or not secrets.compare_digest(given.encode(), f"Bearer {hub.token}".encode()):
            hub.failed(host, "device")
            await ws.close(4401)
            return
        await ws.accept()
        hub.game.simulated = ws.query_params.get("sim") == "1"
        await hub.run("device", ws)

    app.mount("/", StaticFiles(directory=WEB))
    return app


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    port = int(os.environ.get("PORT", "8000"))
    app = create_app(port=port)
    print(f"\n主控台： http://localhost:{port}\n手機：   http://{lan_ip()}:{port}/phone   配對碼 {app.state.hub.code}\n")
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
