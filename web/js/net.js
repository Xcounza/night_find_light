// 與後端的 WebSocket：自動重連、每則訊息有 ID、每秒送心跳
(function (N) {
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

  // hello()：連上後第一則要送的內容（手機配對用）；onClose 回傳 false 表示不要重連
  N.connect = function (path, { hello, onMessage, onOpen = () => {}, onClose = () => true }) {
    let ws = null, stopped = false;
    function open() {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`);
      ws.onopen = () => { if (hello) ws.send(JSON.stringify(hello())); onOpen(); };
      ws.onmessage = e => { const m = JSON.parse(e.data); onMessage(m.type, m.payload); };
      ws.onclose = e => { if (onClose(e.code) !== false && !stopped) setTimeout(open, 1000); };
    }
    open();
    const beat = setInterval(() => { if (ws.readyState === 1) ws.send('{"type":"hb"}'); }, 1000);
    return {
      send(type, payload = {}) {
        if (ws.readyState !== 1) return false;
        ws.send(JSON.stringify({ type, id: newId(), ts: Date.now() / 1000, payload }));
        return true;
      },
      close() { stopped = true; clearInterval(beat); ws.close(); }
    };
  };
})(window.N = window.N || {});
