import json
import socket
import threading
import time

import pytest
import uvicorn
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from websockets.exceptions import ConnectionClosed
from websockets.sync.client import connect

from server.app import create_app

LOCAL = {"base_url": "http://localhost:8000", "client": ("127.0.0.1", 5000)}
LAN = {"base_url": "http://192.168.1.5:8000", "client": ("192.168.1.9", 5000)}
ORIGIN = {"origin": "http://localhost:8000"}
LAN_ORIGIN = {"origin": "http://192.168.1.5:8000"}


@pytest.fixture
def app():
    return create_app(":memory:", token="secret")


def closed_code(ws):
    with pytest.raises(WebSocketDisconnect) as error:
        while True:
            ws.receive_text()
    return error.value.code


def pair(client, code, session=""):
    ws = client.websocket_connect("ws://192.168.1.5:8000/ws/phone", headers=LAN_ORIGIN)
    ws.__enter__()
    ws.send_text(json.dumps({"code": code, "session": session}))
    return ws


@pytest.mark.parametrize("path", ["/api/pairing", "/api/missions", "/api/missions/1"])
def test_private_api_is_local_only(app, path):
    assert TestClient(app, **LAN).get(path).status_code == 403
    assert TestClient(app, base_url="http://evil.example", client=("127.0.0.1", 1)).get(path).status_code == 403
    assert TestClient(app, **LOCAL).get(path).status_code == 200


def test_console_page_redirects_other_devices(app):
    response = TestClient(app, **LAN).get("/", follow_redirects=False)
    assert response.headers["location"] == "/phone"


def test_scripts_have_executable_type(app):
    assert TestClient(app, **LAN).get("/js/app.js").headers["content-type"].startswith("text/javascript")


def test_secrets_are_not_served(app):
    client = TestClient(app, **LOCAL)
    for path in ("/config.local.json", "/../config.local.json", "/%2e%2e/config.local.json", "/data/rescue.db"):
        assert client.get(path).status_code == 404


@pytest.mark.parametrize("client,headers", [(LAN, LAN_ORIGIN), (LOCAL, {"origin": "http://evil.example"}), (LOCAL, {})])
def test_console_socket_rejects_strangers(app, client, headers):
    with pytest.raises(WebSocketDisconnect):
        with TestClient(app, **client).websocket_connect(client["base_url"].replace("http", "ws") + "/ws/console", headers=headers) as ws:
            ws.receive_text()


def test_console_socket_accepts_local(app):
    with TestClient(app, **LOCAL).websocket_connect("ws://localhost:8000/ws/console", headers=ORIGIN) as ws:
        assert json.loads(ws.receive_text())["payload"]["state"] == "idle"


def test_wrong_code_then_lockout(app):
    client = TestClient(app, **LAN)
    code = app.state.hub.code
    wrong = "000000" if code != "000000" else "111111"
    assert [closed_code(pair(client, wrong)) for _ in range(5)] == [4401] * 5
    assert closed_code(pair(client, code)) == 4429
    events = app.state.hub.db.rows("SELECT * FROM events WHERE name='auth_failed'")
    assert len(events) == 5 and wrong not in str(events)


@pytest.fixture
def live():
    """真的開一個伺服器，用真的 WebSocket 連線。"""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    app = create_app(":memory:", token="secret", port=port)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(.01)
    yield app, port
    server.should_exit = server.force_exit = True
    thread.join(5)


def dial(port, code="", session=""):
    ws = connect(f"ws://127.0.0.1:{port}/ws/phone", origin=f"http://127.0.0.1:{port}")
    ws.send(json.dumps({"code": code, "session": session}))
    return ws


def live_close_code(ws):
    with pytest.raises(ConnectionClosed) as error:
        while True:
            ws.recv(timeout=5)
    return error.value.rcvd.code


def test_phone_pairs_reconnects_and_blocks_second_phone(live):
    app, port = live
    code = app.state.hub.code
    first = dial(port, code)
    session = json.loads(first.recv(timeout=5))["payload"]["session"]
    assert live_close_code(dial(port, code)) == 4409
    again = dial(port, session=session)                 # 同一支手機重連會取代舊連線
    assert json.loads(again.recv(timeout=5))["type"] == "paired"
    assert live_close_code(first) == 4000
    assert app.state.hub.game.online["phone"]
    again.close()
    deadline = time.time() + 3
    while app.state.hub.game.online["phone"] and time.time() < deadline:
        time.sleep(.02)
    assert not app.state.hub.game.online["phone"]


@pytest.mark.parametrize("token", ["", "Bearer wrong", "secret"])
def test_device_needs_token(app, token):
    with pytest.raises(WebSocketDisconnect):
        with TestClient(app, **LAN).websocket_connect("/ws/device", headers={"authorization": token}) as ws:
            ws.receive_text()


def test_simulated_board_is_marked(app):
    client = TestClient(app, **LAN)
    for query, expected in (("?sim=1", True), ("", False)):
        with client.websocket_connect("/ws/device" + query, headers={"authorization": "Bearer secret"}) as ws:
            ws.receive_text()
            assert app.state.hub.game.simulated is expected


def test_device_with_token_gets_stop_first(app):
    with TestClient(app, **LAN).websocket_connect("/ws/device", headers={"authorization": "Bearer secret"}) as ws:
        assert json.loads(ws.receive_text())["type"] == "stop"


def test_garbage_messages_do_not_break_connection(app):
    with TestClient(app, **LOCAL).websocket_connect("ws://localhost:8000/ws/console", headers=ORIGIN) as ws:
        ws.receive_text()
        for text in ("not json", "[]", "5", '{"type":5,"id":"a"}', '{"type":"turn","id":"b","payload":[1]}'):
            ws.send_text(text)
            assert json.loads(ws.receive_text())["type"] == "error"
