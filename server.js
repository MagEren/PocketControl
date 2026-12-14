import http from 'node:http';
import dgram from 'node:dgram';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
try {
  const envFile = await readFile(join(root, '.env'), 'utf8');
  for (const line of envFile.split(/\r?\n/)) {
    const entry = line.trim();
    if (!entry || entry.startsWith('#')) continue;
    const separator = entry.indexOf('=');
    if (separator < 1) continue;
    const key = entry.slice(0, separator).trim();
    const value = entry.slice(separator + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = value;
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const port = Number(process.env.PORT || 4173);
const clientId = process.env.SPOTIFY_CLIENT_ID || '';
const mobileUpdateDir = process.env.MOBILE_UPDATE_DIR || join(root, 'desktop-resources');
const redirectUri = process.env.SPOTIFY_REDIRECT_URI || `http://127.0.0.1:${port}/auth/callback`;
let oauth = null;
let spotifyToken = null;

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const html = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(body);
};
const hash = value => createHash('sha256').update(value).digest('base64url');

async function spotifyFetch(path, options = {}) {
  if (!spotifyToken) throw new Error('Spotify oturumu yok. Yeniden bağlanın.');
  if (spotifyToken.expires < Date.now()) {
    if (!spotifyToken.refresh_token) throw new Error('Spotify oturumu süresi doldu. Yeniden bağlanın.');
    const response = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, grant_type: 'refresh_token', refresh_token: spotifyToken.refresh_token }) });
    const renewed = await response.json();
    if (!response.ok) { spotifyToken = null; throw new Error('Spotify oturumu yenilenemedi. Yeniden bağlanın.'); }
    spotifyToken = { ...spotifyToken, ...renewed, refresh_token: renewed.refresh_token || spotifyToken.refresh_token, expires: Date.now() + renewed.expires_in * 1000 - 30_000 };
  }
  const response = await fetch(`https://api.spotify.com/v1${path}`, {
    ...options, headers: { Authorization: `Bearer ${spotifyToken.access_token}`, ...(options.headers || {}) }
  });
  if (response.status === 204) return {};
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error?.message || `Spotify isteği başarısız (${response.status})`);
  return body;
}

export function createPocketControlServer() {
  const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/status') return json(res, 200, { spotifyConfigured: Boolean(clientId), spotifyConnected: Boolean(spotifyToken) });
    if (url.pathname === '/api/mobile/update') {
      try {
        const update = JSON.parse(await readFile(join(mobileUpdateDir, 'mobile-update.json'), 'utf8'));
        return json(res, 200, { available: true, ...update, downloadUrl: '/api/mobile/update/apk' });
      } catch (error) {
        if (error.code === 'ENOENT') return json(res, 200, { available: false });
        throw error;
      }
    }
    if (url.pathname === '/api/mobile/update/apk') {
      try {
        const apk = await readFile(join(mobileUpdateDir, 'PocketControl-mobile.apk'));
        res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': apk.length, 'Cache-Control': 'no-store' });
        return res.end(apk);
      } catch (error) {
        if (error.code === 'ENOENT') return json(res, 404, { error: 'Android güncelleme paketi bulunamadı.' });
        throw error;
      }
    }
    if (url.pathname === '/auth/login') {
      if (!clientId) return json(res, 400, { error: 'Spotify bağlantısı için SPOTIFY_CLIENT_ID ayarlayın.' });
      const verifier = randomBytes(48).toString('base64url');
      const state = randomBytes(18).toString('hex');
      oauth = { verifier, state, created: Date.now() };
      const params = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, code_challenge_method: 'S256', code_challenge: hash(verifier), state, scope: 'user-read-playback-state user-modify-playback-state user-read-currently-playing' });
      res.writeHead(302, { Location: `https://accounts.spotify.com/authorize?${params}` }); return res.end();
    }
    if (url.pathname === '/auth/callback') {
      if (url.searchParams.get('error')) return html(res, 400, 'Spotify bağlantısı iptal edildi. Bu pencereyi kapatabilirsiniz.');
      const code = url.searchParams.get('code');
      if (!oauth || oauth.created < Date.now() - 10 * 60_000 || url.searchParams.get('state') !== oauth.state || !code) return html(res, 400, 'Spotify bağlantı isteği doğrulanamadı. PocketControl üzerinden yeniden deneyin.');
      const verifier = oauth.verifier; oauth = null;
      const response = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }) });
      const token = await response.json();
      if (!response.ok) return html(res, 400, `Spotify token alınamadı: ${token.error_description || token.error}`);
      spotifyToken = { ...token, expires: Date.now() + token.expires_in * 1000 - 30_000 };
      return html(res, 200, '<!doctype html><meta charset="utf-8"><title>PocketControl</title><body style="font:16px system-ui;background:#101311;color:#edf4ed;padding:40px"><h2>Spotify bağlandı ✓</h2><p>Bu pencereyi kapatıp PocketControl’a dönün.</p><script>setTimeout(()=>window.close(),1200)</script></body>');
    }
    if (url.pathname.startsWith('/api/spotify/')) {
      if (url.pathname === '/api/spotify/player') return json(res, 200, await spotifyFetch('/me/player'));
      if (url.pathname === '/api/spotify/queue') return json(res, 200, await spotifyFetch('/me/player/queue'));
      if (url.pathname === '/api/spotify/skip-to-queue-item') {
        if (req.method !== 'POST') return json(res, 405, { error: 'Bu işlem için POST isteği gerekir.' });
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4096) return json(res, 413, { error: 'İstek çok büyük.' });
        }
        let request;
        try { request = JSON.parse(body); } catch { return json(res, 400, { error: 'Spotify parça bilgisi geçersiz.' }); }
        const { uri, queueIndex } = request;
        if (typeof uri !== 'string' || !/^spotify:(track|episode):[A-Za-z0-9]+$/.test(uri) || !Number.isInteger(queueIndex) || queueIndex < 0 || queueIndex >= 12) return json(res, 400, { error: 'Spotify parça bilgisi geçersiz.' });
        const playbackQueue = await spotifyFetch('/me/player/queue');
        const queue = playbackQueue.queue || [];
        let targetIndex = queue[queueIndex]?.uri === uri ? queueIndex : queue.findIndex((item, index) => index >= queueIndex && item.uri === uri);
        if (targetIndex < 0) targetIndex = queue.findIndex(item => item.uri === uri);
        if (targetIndex < 0) return json(res, 409, { error: 'Parça kuyruktan çıkmış. Listeyi yenileyip tekrar dene.' });
        for (let i = 0; i <= targetIndex; i++) {
          await spotifyFetch('/me/player/next', { method: 'POST' });
          if (i < targetIndex) await new Promise(resolve => setTimeout(resolve, 350));
        }
        return json(res, 200, { ok: true, skipped: targetIndex + 1 });
      }
      if (url.pathname === '/api/spotify/volume') {
        const volume = Math.max(0, Math.min(100, Number(url.searchParams.get('value'))));
        return json(res, 200, await spotifyFetch(`/me/player/volume?volume_percent=${volume}`, { method: 'PUT' }));
      }
      const actions = { '/api/spotify/play': ['PUT', '/me/player/play'], '/api/spotify/pause': ['PUT', '/me/player/pause'], '/api/spotify/next': ['POST', '/me/player/next'], '/api/spotify/previous': ['POST', '/me/player/previous'], '/api/spotify/shuffle': ['PUT', `/me/player/shuffle?state=${url.searchParams.get('state') === 'true'}`] };
      if (actions[url.pathname]) { const [method, path] = actions[url.pathname]; return json(res, 200, await spotifyFetch(path, { method })); }
      return json(res, 404, { error: 'Bilinmeyen Spotify işlemi.' });
    }
    const file = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    if (file.includes('..')) return json(res, 400, { error: 'Geçersiz yol.' });
    const data = await readFile(join(root, 'public', file));
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(data);
  } catch (error) { json(res, 500, { error: error.message || 'Bir hata oluştu.' }); }
  });
  const discovery = dgram.createSocket('udp4');
  discovery.on('error', error => console.warn(`PocketControl otomatik keşif kapalı: ${error.message}`));
  discovery.on('message', (message, remote) => {
    if (message.toString('utf8').trim() !== 'POCKETCONTROL_DISCOVER_V1') return;
    const reply = Buffer.from(JSON.stringify({ service: 'pocketcontrol', version: 1, name: hostname(), port }));
    discovery.send(reply, remote.port, remote.address);
  });
  discovery.bind(Number(process.env.DISCOVERY_PORT || 4174), '0.0.0.0', () => discovery.setBroadcast(true));
  server.on('close', () => { try { discovery.close(); } catch { /* Already closed. */ } });
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const server = createPocketControlServer();
  server.listen(port, '0.0.0.0', () => console.log(`PocketControl hazır: http://localhost:${port}`));
}
