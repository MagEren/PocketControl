import { createHash } from 'node:crypto';

const EVENT_SUBSCRIPTIONS = 1023 | (1 << 16);
const ALLOWED_REQUESTS = new Set([
  'GetSceneList', 'GetStreamStatus', 'GetRecordStatus', 'GetSceneItemList',
  'SetSceneItemEnabled', 'GetInputList', 'GetInputVolume', 'GetInputMute',
  'SetInputMute', 'SetInputVolume', 'SetCurrentProgramScene',
  'StartStream', 'StopStream', 'StartRecord', 'StopRecord'
]);

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const isLoopback = address => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
const encodeAuth = (password, salt, challenge) => {
  const secret = createHash('sha256').update(password + salt).digest('base64');
  return createHash('sha256').update(secret + challenge).digest('base64');
};

export function createObsController({ credentialStore } = {}) {
  let config = null;
  let socket = null;
  let connected = false;
  let connecting = false;
  let retryTimer = null;
  let requestSequence = 0;
  let streamSequence = 0;
  const pending = new Map();
  const clients = new Set();

  const publish = event => {
    const packet = `id: ${++streamSequence}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const response of clients) {
      try { response.write(packet); } catch { clients.delete(response); }
    }
  };
  const status = () => ({ connected, address: config?.address || '', configured: Boolean(config?.address), hasPassword: Boolean(config?.password) });
  const setConnected = value => {
    if (connected === value) return;
    connected = value;
    publish({ type: 'status', ...status() });
  };

  function failPending(message) {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error(message));
    }
    pending.clear();
  }

  function request(requestType, requestData = {}) {
    if (!connected || !socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('OBS bilgisayara bağlı değil.'));
    const requestId = `pc-${++requestSequence}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('OBS yanıt vermedi.')); }, 7000);
      pending.set(requestId, { resolve, reject, timer });
      try { socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } })); }
      catch (error) { clearTimeout(timer); pending.delete(requestId); reject(error); }
    });
  }

  function onMessage(event, source) {
    let message;
    try { message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)); }
    catch { return; }
    if (message.op === 0) {
      const hello = message.d || {};
      const identify = { rpcVersion: hello.rpcVersion || 1, eventSubscriptions: EVENT_SUBSCRIPTIONS };
      if (hello.authentication) identify.authentication = encodeAuth(config?.password || '', hello.authentication.salt, hello.authentication.challenge);
      source.send(JSON.stringify({ op: 1, d: identify }));
    } else if (message.op === 2) {
      connecting = false;
      setConnected(true);
      publish({ type: 'ready' });
    } else if (message.op === 5) {
      publish({ type: 'obs-event', eventType: message.d?.eventType, eventData: message.d?.eventData || {} });
    } else if (message.op === 7) {
      const item = pending.get(message.d?.requestId);
      if (!item) return;
      pending.delete(message.d.requestId);
      clearTimeout(item.timer);
      if (message.d.requestStatus?.result) item.resolve(message.d.responseData || {});
      else item.reject(new Error(message.d.requestStatus?.comment || `OBS isteği başarısız (${message.d.requestStatus?.code})`));
    }
  }

  function scheduleReconnect() {
    if (!config || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect(config, { persist: false, reconnect: true }).catch(() => {});
    }, 5000);
    retryTimer.unref?.();
  }

  async function connect(nextConfig, { persist = true, reconnect = false } = {}) {
    if (connecting) throw new Error('OBS bağlantısı kuruluyor.');
    const address = String(nextConfig?.address || '').trim();
    if (!/^wss?:\/\/[^\s/]+(?::\d+)?$/i.test(address)) throw new Error('OBS WebSocket adresi geçersiz. Örnek: ws://127.0.0.1:4455');
    const password = nextConfig.password === undefined || nextConfig.password === '' ? (config?.password || '') : String(nextConfig.password);
    config = { address, password };
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (persist && credentialStore?.set) await credentialStore.set('obs', JSON.stringify(config));
    if (socket) { const old = socket; socket = null; try { old.close(); } catch {} }
    setConnected(false);
    failPending('OBS bağlantısı yeniden kuruluyor.');
    if (typeof WebSocket !== 'function') throw new Error('Bu PocketControl sürümü OBS WebSocket bağlantısını desteklemiyor.');

    connecting = true;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        connecting = false;
        if (error) {
          scheduleReconnect();
          reject(error);
        } else resolve(status());
      };
      const timeout = setTimeout(() => {
        try { socket?.close(); } catch {}
        finish(new Error('OBS zamanında yanıt vermedi. OBS WebSocket sunucusu ve parolasını kontrol edin.'));
      }, 8000);
      try {
        const currentSocket = new WebSocket(address);
        socket = currentSocket;
        currentSocket.addEventListener('message', event => {
          if (socket !== currentSocket) return;
          onMessage(event, currentSocket);
          let parsed;
          try { parsed = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)); } catch {}
          if (parsed?.op === 2) finish();
          if (parsed?.op === 2 && parsed.d?.negotiatedRpcVersion === undefined) { /* OBS 5.x can omit negotiated version. */ }
        });
        currentSocket.addEventListener('error', () => finish(new Error('OBS’e bağlanılamadı. OBS WebSocket ayarlarını kontrol edin.')));
        currentSocket.addEventListener('close', () => {
          if (socket !== currentSocket) return;
          const wasConnected = connected;
          connecting = false;
          setConnected(false);
          failPending('OBS bağlantısı kesildi.');
          if (!settled) finish(new Error('OBS bağlantısı kapandı. Adres, parola ve OBS durumunu kontrol edin.'));
          else if (wasConnected) scheduleReconnect();
        });
      } catch (error) { finish(error); }
    });
  }

  async function initialize() {
    try {
      const saved = await credentialStore?.get?.('obs');
      if (saved) {
        config = JSON.parse(saved);
        if (config?.address) scheduleReconnect();
      }
    } catch { config = null; }
  }

  async function readBody(req) {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16_384) throw Object.assign(new Error('İstek çok büyük.'), { status: 413 });
    }
    try { return JSON.parse(body || '{}'); }
    catch { throw Object.assign(new Error('İstek biçimi geçersiz.'), { status: 400 }); }
  }

  async function handle(req, res, url) {
    if (url.pathname === '/api/obs/status' && req.method === 'GET') {
      return json(res, 200, { ...status(), canConfigure: isLoopback(req.socket.remoteAddress) });
    }
    if (url.pathname === '/api/obs/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'status', ...status() })}\n\n`);
      clients.add(res);
      const heartbeat = setInterval(() => { try { res.write(': keep-alive\n\n'); } catch { clearInterval(heartbeat); clients.delete(res); } }, 20_000);
      heartbeat.unref?.();
      req.on('close', () => { clearInterval(heartbeat); clients.delete(res); });
      return true;
    }
    if (url.pathname === '/api/obs/connect' && req.method === 'POST') {
      if (!isLoopback(req.socket.remoteAddress)) return json(res, 403, { error: 'OBS bağlantısı yalnızca PC uygulamasından ayarlanabilir.' });
      const body = await readBody(req);
      try { return json(res, 200, await connect(body)); }
      catch (error) { return json(res, 400, { error: error.message }); }
    }
    if (url.pathname === '/api/obs/disconnect' && req.method === 'POST') {
      if (!isLoopback(req.socket.remoteAddress)) return json(res, 403, { error: 'OBS bağlantısı yalnızca PC uygulamasından yönetilebilir.' });
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      config = null;
      await credentialStore?.delete?.('obs');
      if (socket) { const old = socket; socket = null; try { old.close(); } catch {} }
      setConnected(false); failPending('OBS bağlantısı kapatıldı.');
      return json(res, 200, status());
    }
    if (url.pathname === '/api/obs/request' && req.method === 'POST') {
      const body = await readBody(req);
      if (!ALLOWED_REQUESTS.has(body.requestType) || !body.requestData || typeof body.requestData !== 'object' || Array.isArray(body.requestData)) return json(res, 400, { error: 'OBS isteği desteklenmiyor.' });
      return json(res, 200, await request(body.requestType, body.requestData));
    }
    return false;
  }

  return { handle, initialize, status, request, close() {
    if (retryTimer) clearTimeout(retryTimer);
    config = null;
    if (socket) { try { socket.close(); } catch {} }
    for (const client of clients) { try { client.end(); } catch {} }
    clients.clear(); failPending('PocketControl kapatıldı.');
  } };
}
