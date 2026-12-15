import { app, BrowserWindow, dialog, safeStorage, shell } from 'electron';
import http from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

let mainWindow;
let pocketControlServer;
let ownsServer = false;
let credentialStore;

function readEnv(text) {
  for (const line of text.split(/\r?\n/)) {
    const entry = line.trim();
    if (!entry || entry.startsWith('#')) continue;
    const splitAt = entry.indexOf('=');
    if (splitAt < 1) continue;
    const key = entry.slice(0, splitAt).trim();
    const value = entry.slice(splitAt + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

async function loadConfiguration() {
  if (app.isPackaged) {
    try {
      const clientId = (await readFile(join(process.resourcesPath, 'spotify-client-id.txt'), 'utf8')).trim();
      if (clientId) process.env.SPOTIFY_CLIENT_ID = clientId;
    } catch { /* Spotify setup is optional; OBS still works without it. */ }
  } else {
    try { readEnv(await readFile(join(app.getAppPath(), '.env'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    process.env.MOBILE_UPDATE_DIR ||= join(app.getAppPath(), 'desktop-resources');
  }
  if (app.isPackaged) process.env.MOBILE_UPDATE_DIR = process.resourcesPath;
  process.env.PORT ||= '4173';
}

function isPocketControlRunning(port, expectedVersion) {
  return new Promise(resolve => {
    const request = http.get(`http://127.0.0.1:${port}/api/status`, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        try { const status = JSON.parse(body); resolve(response.statusCode === 200 && status.appVersion === expectedVersion); }
        catch { resolve(false); }
      });
    });
    request.setTimeout(1200, () => { request.destroy(); resolve(false); });
    request.on('error', () => resolve(false));
  });
}

async function createCredentialStore() {
  const file = join(app.getPath('userData'), 'connections.dat');
  let values = {};
  try {
    if (safeStorage.isEncryptionAvailable()) values = JSON.parse(safeStorage.decryptString(await readFile(file)));
  } catch { values = {}; }
  let writes = Promise.resolve();
  const persist = () => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows güvenli parola saklama kullanılamıyor.');
    const encrypted = safeStorage.encryptString(JSON.stringify(values));
    writes = writes.then(async () => {
      await mkdir(app.getPath('userData'), { recursive: true });
      await writeFile(file, encrypted);
    });
    return writes;
  };
  return {
    async get(key) { return values[key] ?? null; },
    async set(key, value) { values[key] = value; await persist(); },
    async delete(key) { delete values[key]; await persist(); }
  };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => { server.removeListener('error', reject); resolve(); });
  });
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 900,
    minWidth: 860,
    minHeight: 640,
    backgroundColor: '#111411',
    title: 'PocketControl',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      if (target.protocol === 'https:' || target.protocol === 'http:') shell.openExternal(url);
    } catch { /* Ignore invalid external targets. */ }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}/`) && !url.startsWith(`http://localhost:${port}/`)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

async function start() {
  await app.whenReady();
  app.setAppUserModelId('app.pocketcontrol.desktop');
  await loadConfiguration();
  credentialStore = await createCredentialStore();
  const port = Number(process.env.PORT || 4173);
  if (!await isPocketControlRunning(port, app.getVersion())) {
    const { createPocketControlServer } = await import('../server.js');
    pocketControlServer = createPocketControlServer({ credentialStore });
    try {
      await pocketControlServer.ready;
      await listen(pocketControlServer, port);
      ownsServer = true;
    } catch (error) {
      dialog.showErrorBox('PocketControl başlatılamadı', error.code === 'EADDRINUSE'
        ? `PocketControl’ün başka bir sürümü ${port} portunda çalışıyor. Eski pencereyi ve sistem tepsisi örneğini kapatıp yeniden deneyin.`
        : error.message);
      app.quit();
      return;
    }
  }
  createWindow(port);
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  start().catch(error => { dialog.showErrorBox('PocketControl açılamadı', error.message); app.quit(); });
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (ownsServer && pocketControlServer) pocketControlServer.close(); });
