const $ = id => document.getElementById(id);
const dialog = $('settingsDialog');
const obs = { socket: null, requests: new Map(), scenes: [], activeScene: '', sources: [], audioInputs: [], meterElements: new Map(), pendingAudio: new Set(), stream: false, record: false, busy: false, sourceArrange: false };
let spotify = { connected: false, playing: false, shuffle: false, poll: null };

// Web Crypto is unavailable on some mobile browsers when the panel is opened
// over plain HTTP on a LAN IP. OBS still needs SHA-256 for its auth handshake.
async function sha256(bytes) {
  if (globalThis.crypto?.subtle) return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  const constants = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]);
  const initial = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const message = new Uint8Array(paddedLength); message.set(bytes); message[bytes.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  const words = new Uint32Array(64), rotate = (x, n) => (x >>> n) | (x << (32 - n));
  const state = initial;
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = (words[i - 16] + s0 + words[i - 7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = state;
    for (let i = 0; i < 64; i++) {
      const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choice = (e & f) ^ (~e & g);
      const t1 = (h + sum1 + choice + constants[i] + words[i]) >>> 0;
      const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (sum0 + majority) >>> 0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    state[0]=(state[0]+a)>>>0; state[1]=(state[1]+b)>>>0; state[2]=(state[2]+c)>>>0; state[3]=(state[3]+d)>>>0;
    state[4]=(state[4]+e)>>>0; state[5]=(state[5]+f)>>>0; state[6]=(state[6]+g)>>>0; state[7]=(state[7]+h)>>>0;
  }
  const digest = new Uint8Array(32), output = new DataView(digest.buffer);
  state.forEach((value, i) => output.setUint32(i * 4, value, false));
  return digest;
}
const base64 = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
const requestId = () => globalThis.crypto?.randomUUID?.() || `pc-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function toast(message, error = false) {
  const item = document.createElement('div'); item.className = `toast${error ? ' error' : ''}`; item.textContent = message;
  document.body.append(item); setTimeout(() => item.remove(), 3600);
}
function setStatus(name, connected, hint) {
  const title = name === 'obs' ? 'OBS Studio' : 'Spotify';
  $(`${name}Status`).classList.toggle('connected', connected);
  $(`${name}Status`).innerHTML = `<i></i> ${connected ? 'Bağlı' : 'Bağlı değil'}`;
  $(`${name}Led`).classList.toggle('live', connected);
  $(`${name}Hint`).textContent = hint;
  $(`${name}NavDot`).classList.toggle('live', connected);
  if (name === 'obs') {
    $('obsConnect').querySelector('span').textContent = connected ? 'Bağlantıyı kes' : 'OBS’e bağlan';
    $('obsConnect').classList.toggle('disconnect-button', connected);
    $('streamToggle').disabled = !connected; $('recordToggle').disabled = !connected;
    document.querySelectorAll('.scene-chip').forEach(button => button.disabled = !connected);
  } else {
    $('spotifyConnect').querySelector('span').textContent = connected ? 'Spotify’ı yenile' : 'Spotify’a bağlan';
    $('playToggle').disabled = !connected; $('previousTrack').disabled = !connected; $('nextTrack').disabled = !connected; $('volumeSlider').disabled = !connected;
  }
  $('connectedCount').textContent = `${Number(obs.socket?.readyState === WebSocket.OPEN)} / 2`;
  $('connectedCount').textContent = `${Number(obs.socket?.readyState === WebSocket.OPEN) + Number(spotify.connected)} / 2`;
}
function showSettings(which) {
  $('obsFields').hidden = which !== 'obs'; $('spotifyFields').hidden = which !== 'spotify';
  $('saveSettings').hidden = which !== 'obs';
  $('dialogTitle').textContent = which === 'obs' ? 'OBS Studio' : 'Spotify';
  $('dialogDescription').textContent = which === 'obs' ? 'OBS WebSocket bağlantı ayrıntılarını girin.' : 'Spotify hesabı bağlantı adımları.';
  dialog.showModal();
}

async function obsRequest(requestType, requestData = {}) {
  const socket = obs.socket;
  if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error('OBS bağlantısı açık değil.');
  const id = requestId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { obs.requests.delete(id); reject(new Error('OBS yanıt vermedi.')); }, 7000);
    obs.requests.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    socket.send(JSON.stringify({ op: 6, d: { requestType, requestId: id, requestData } }));
  });
}
function paintScenes() {
  $('sceneCount').textContent = obs.scenes.length;
  const list = $('sceneList'); list.replaceChildren();
  if (!obs.scenes.length) { const empty = document.createElement('span'); empty.className = 'empty-scenes'; empty.textContent = obs.socket ? 'OBS’te henüz sahne bulunamadı.' : 'Bağlanınca sahnelerin burada görünür.'; list.append(empty); return; }
  for (const scene of obs.scenes) {
    const button = document.createElement('button'); button.className = `scene-chip${scene.sceneName === obs.activeScene ? ' selected' : ''}`; button.textContent = scene.sceneName; button.title = scene.sceneName;
      button.addEventListener('click', async () => { try { await obsRequest('SetCurrentProgramScene', { sceneName: scene.sceneName }); obs.activeScene = scene.sceneName; paintScenes(); await refreshSources(); } catch (e) { toast(e.message, true); } }); list.append(button);
  }
}
function orderedSources(sources = obs.sources, sceneName = obs.activeScene) {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(`pc-source-order:${sceneName}`) || '[]'); } catch { saved = []; }
  const byId = new Map(sources.map(source => [String(source.sceneItemId), source]));
  const ordered = saved.map(id => byId.get(String(id))).filter(Boolean);
  const seen = new Set(ordered.map(source => String(source.sceneItemId)));
  return [...ordered, ...sources.filter(source => !seen.has(String(source.sceneItemId)))];
}
function saveSourceOrder(sources) {
  localStorage.setItem(`pc-source-order:${obs.activeScene}`, JSON.stringify(sources.map(source => source.sceneItemId)));
}
function moveSource(sourceItemId, targetItemId, after = false) {
  const sources = orderedSources();
  const from = sources.findIndex(source => source.sceneItemId === sourceItemId);
  const to = sources.findIndex(source => source.sceneItemId === targetItemId);
  if (from < 0 || to < 0 || from === to) return;
  const [source] = sources.splice(from, 1);
  let insertion = sources.findIndex(item => item.sceneItemId === targetItemId);
  if (after) insertion++;
  sources.splice(insertion, 0, source);
  saveSourceOrder(sources); paintSources();
}
function paintSources() {
  $('sourceCount').textContent = obs.sources.length;
  $('sourceArrange').disabled = obs.sources.length < 2;
  $('sourceArrange').textContent = obs.sourceArrange ? 'Bitti' : 'Sırayı düzenle';
  $('sourceArrange').title = obs.sourceArrange ? 'Sıralama modunu kapat' : 'Kaynak sırasını bu sahne için değiştir';
  $('obsControls').classList.toggle('ordering-sources', obs.sourceArrange);
  const list = $('sourceList'); list.replaceChildren();
  if (!obs.sources.length) {
    const empty = document.createElement('span'); empty.className = 'empty-scenes';
    empty.textContent = obs.socket ? 'Bu sahnede kaynak yok.' : 'Bağlanınca sahne kaynakların burada görünür.'; list.append(empty); return;
  }
  const sources = orderedSources();
  for (const [sourceIndex, source] of sources.entries()) {
    const tile = document.createElement('div'); tile.className = 'source-tile';
    const row = document.createElement('button'); row.type = 'button'; row.draggable = obs.sourceArrange; row.className = `source-card${source.sceneItemEnabled ? ' visible' : ' hidden-source'}`;
    row.setAttribute('aria-pressed', String(Boolean(source.sceneItemEnabled)));
    const indicator = document.createElement('span'); indicator.className = 'source-visibility'; indicator.setAttribute('aria-hidden', 'true'); indicator.textContent = source.sceneItemEnabled ? '●' : '○';
    row.append(indicator);
    const name = document.createElement('span'); name.className = 'source-name'; name.textContent = source.sourceName; name.title = source.sourceName;
    const state = document.createElement('span'); state.className = 'source-state'; state.textContent = source.sceneItemEnabled ? 'AÇIK' : 'KAPALI';
    const kind = document.createElement('span'); kind.className = 'source-kind'; kind.textContent = source.isGroup ? 'GRUP' : (source.inputKind || source.sourceType || 'KAYNAK').replace(/^OBS_SOURCE_TYPE_/, '').toLocaleUpperCase('tr-TR');
    row.append(name, state, kind);
    row.addEventListener('click', async event => {
      if (obs.sourceArrange || event.defaultPrevented) return;
      const enabled = !source.sceneItemEnabled;
      row.disabled = true;
      try {
        await obsRequest('SetSceneItemEnabled', { sceneName: obs.activeScene, sceneItemId: source.sceneItemId, sceneItemEnabled: enabled });
        source.sceneItemEnabled = enabled; paintSources();
      } catch (error) { row.disabled = false; toast(error.message, true); }
    });
    row.addEventListener('dragstart', event => {
      if (!obs.sourceArrange) { event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(source.sceneItemId)); row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    tile.addEventListener('dragover', event => { if (obs.sourceArrange) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } });
    tile.addEventListener('drop', event => {
      if (!obs.sourceArrange) return;
      event.preventDefault(); const draggedId = Number(event.dataTransfer.getData('text/plain'));
      const bounds = tile.getBoundingClientRect();
      const after = event.clientY > bounds.top + bounds.height / 2 || (Math.abs(event.clientY - (bounds.top + bounds.height / 2)) < bounds.height / 2 && event.clientX > bounds.left + bounds.width / 2);
      moveSource(draggedId, source.sceneItemId, after);
    });
    tile.append(row);
    if (obs.sourceArrange) {
      const actions = document.createElement('div'); actions.className = 'source-order-actions';
      for (const [direction, label, symbol] of [[-1, 'Yukarı taşı', '↑'], [1, 'Aşağı taşı', '↓']]) {
        const move = document.createElement('button'); move.type = 'button'; move.textContent = symbol; move.title = label; move.setAttribute('aria-label', `${source.sourceName}: ${label}`); move.disabled = direction < 0 ? sourceIndex === 0 : sourceIndex === sources.length - 1;
        move.addEventListener('click', () => {
          const adjacent = sources[sourceIndex + direction];
          if (adjacent) moveSource(source.sceneItemId, adjacent.sceneItemId, direction > 0);
        });
        actions.append(move);
      }
      tile.append(actions);
    }
    list.append(tile);
  }
}
async function refreshSources() {
  if (!obs.activeScene || obs.socket?.readyState !== WebSocket.OPEN) { obs.sources = []; paintSources(); return; }
  const result = await obsRequest('GetSceneItemList', { sceneName: obs.activeScene });
  obs.sources = result.sceneItems || []; paintSources();
}
function paintAudio() {
  $('audioCount').textContent = obs.audioInputs.length;
  const list = $('audioList'); list.replaceChildren();
  obs.meterElements = new Map();
  if (!obs.audioInputs.length) {
    const empty = document.createElement('span'); empty.className = 'empty-scenes';
    empty.textContent = obs.socket ? 'OBS’te ayarlanabilir ses kaynağı bulunamadı.' : 'Bağlanınca ses kaynakların burada görünür.'; list.append(empty); return;
  }
  for (const input of obs.audioInputs) {
    const row = document.createElement('div'); row.className = 'audio-row';
    const top = document.createElement('div'); top.className = 'audio-topline';
    const name = document.createElement('span'); name.className = 'audio-name'; name.textContent = input.inputName; name.title = input.inputName;
    const mute = document.createElement('button'); mute.type = 'button'; mute.className = `mute-button${input.inputMuted ? ' muted' : ''}`; mute.disabled = obs.pendingAudio.has(input.inputName);
    mute.textContent = input.inputMuted ? 'Sessiz' : 'Açık'; mute.setAttribute('aria-label', `${input.inputName}: ${input.inputMuted ? 'sessiz' : 'açık'}`);
    mute.addEventListener('click', async () => {
      if (obs.pendingAudio.has(input.inputName)) return;
      const requestedMuteState = !input.inputMuted;
      obs.pendingAudio.add(input.inputName);
      input.inputMuted = requestedMuteState;
      paintAudio();
      try {
        await obsRequest('SetInputMute', { inputName: input.inputName, inputMuted: requestedMuteState });
        const current = await obsRequest('GetInputMute', { inputName: input.inputName });
        input.inputMuted = Boolean(current.inputMuted);
      } catch (error) {
        await refreshAudio().catch(() => {});
        toast(error.message, true);
      } finally {
        obs.pendingAudio.delete(input.inputName);
        paintAudio();
      }
    });
    top.append(name, mute);
    const controls = document.createElement('div'); controls.className = 'audio-volume';
    const icon = document.createElement('span'); icon.className = 'volume-icon'; icon.textContent = '◖';
    const slider = document.createElement('input'); slider.type = 'range'; slider.min = '0'; slider.max = '200'; slider.step = '1';
    slider.value = String(Math.round(Math.min(2, Math.max(0, input.inputVolumeMul)) * 100)); slider.setAttribute('aria-label', `${input.inputName} ses düzeyi`);
    const value = document.createElement('span'); value.className = 'audio-volume-value'; value.textContent = `${slider.value}%`;
    slider.addEventListener('input', () => { value.textContent = `${slider.value}%`; });
    slider.addEventListener('change', async () => {
      try { await obsRequest('SetInputVolume', { inputName: input.inputName, inputVolumeMul: Number(slider.value) / 100 }); input.inputVolumeMul = Number(slider.value) / 100; }
      catch (error) { toast(error.message, true); }
    });
    controls.append(icon, slider, value);
    const meter = document.createElement('div'); meter.className = 'audio-meter';
    const fill = document.createElement('span'); fill.className = 'audio-meter-fill'; meter.append(fill);
    obs.meterElements.set(input.inputName, fill);
    row.append(top, controls, meter); list.append(row);
  }
}
async function refreshAudio() {
  if (obs.socket?.readyState !== WebSocket.OPEN) { obs.audioInputs = []; paintAudio(); return; }
  const { inputs = [] } = await obsRequest('GetInputList');
  const results = await Promise.allSettled(inputs.map(async input => {
    const [volume, mute] = await Promise.all([
      obsRequest('GetInputVolume', { inputName: input.inputName }),
      obsRequest('GetInputMute', { inputName: input.inputName })
    ]);
    return { inputName: input.inputName, inputKind: input.inputKind, inputVolumeMul: volume.inputVolumeMul ?? 1, inputVolumeDb: volume.inputVolumeDb ?? 0, inputMuted: Boolean(mute.inputMuted) };
  }));
  obs.audioInputs = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  paintAudio();
}
function updateObsButtons() {
  $('streamToggle').classList.toggle('is-active', obs.stream); $('streamToggle').querySelector('strong').textContent = obs.stream ? 'Durdur' : 'Başlat';
  $('recordToggle').classList.toggle('is-active', obs.record); $('recordToggle').querySelector('strong').textContent = obs.record ? 'Durdur' : 'Başlat';
}
async function refreshObs() {
  const [scenes, stream, record] = await Promise.all([obsRequest('GetSceneList'), obsRequest('GetStreamStatus'), obsRequest('GetRecordStatus')]);
  obs.scenes = scenes.scenes || []; obs.activeScene = scenes.currentProgramSceneName || '';
  obs.stream = Boolean(stream.outputActive); obs.record = Boolean(record.outputActive);
  paintScenes(); updateObsButtons();
  await Promise.all([refreshSources(), refreshAudio()]);
}
async function connectObs() {
  if (obs.socket?.readyState === WebSocket.OPEN || obs.socket?.readyState === WebSocket.CONNECTING) { obs.socket.close(); return; }
  const address = $('obsUrl').value.trim() || 'ws://127.0.0.1:4455';
  let socket;
  try { socket = new WebSocket(address); } catch { toast('OBS WebSocket adresi geçersiz.', true); return; }
  obs.socket = socket; obs.busy = true; $('obsHint').textContent = 'OBS’e bağlanıyor…'; $('obsConnect').querySelector('span').textContent = 'Bağlanıyor…';
  socket.addEventListener('message', async event => {
    let message; try { message = JSON.parse(event.data); } catch { return; }
    if (message.op === 0) {
      const { rpcVersion, authentication } = message.d;
      const identify = { rpcVersion, eventSubscriptions: 1023 | (1 << 16) };
      if (authentication) {
        const password = $('obsPassword').value;
        if (!password) { toast('OBS parolası gerekiyor. Ayarlardan girin.', true); socket.close(); return; }
        const secret = await sha256(new TextEncoder().encode(password + authentication.salt));
        const secret64 = base64(secret);
        const auth = await sha256(new TextEncoder().encode(secret64 + authentication.challenge));
        identify.authentication = base64(auth);
      }
      socket.send(JSON.stringify({ op: 1, d: identify }));
    } else if (message.op === 2) {
      obs.busy = false; setStatus('obs', true, 'OBS WebSocket bağlantısı etkin');
      try { await refreshObs(); toast('OBS Studio bağlandı.'); } catch (e) { toast(e.message, true); }
    } else if (message.op === 5) {
      const event = message.d.eventType, data = message.d.eventData || {};
      if (event === 'CurrentProgramSceneChanged') { obs.activeScene = data.sceneName; paintScenes(); refreshSources().catch(e => toast(e.message, true)); }
      if (event === 'StreamStateChanged') { obs.stream = Boolean(data.outputActive); updateObsButtons(); }
      if (event === 'RecordStateChanged') { obs.record = Boolean(data.outputActive); updateObsButtons(); }
      if (event === 'SceneListChanged') refreshObs().catch(() => {});
      if (event === 'SceneItemEnableStateChanged' && data.sceneName === obs.activeScene) {
        const item = obs.sources.find(source => source.sceneItemId === data.sceneItemId);
        if (item) { item.sceneItemEnabled = data.sceneItemEnabled; paintSources(); }
      }
      if (event === 'InputMuteStateChanged') {
        const input = obs.audioInputs.find(item => item.inputName === data.inputName);
        if (input) { input.inputMuted = data.inputMuted; paintAudio(); }
      }
      if (event === 'InputVolumeChanged') {
        const input = obs.audioInputs.find(item => item.inputName === data.inputName);
        if (input) { input.inputVolumeMul = data.inputVolumeMul; paintAudio(); }
      }
      if (event === 'InputVolumeMeters') {
        for (const meter of data.inputs || []) {
          const fill = obs.meterElements.get(meter.inputName);
          if (!fill) continue;
          const peak = Math.max(0, ...(meter.inputLevelsMul || []).map(channel => Number(channel[1]) || 0));
          const db = peak > 0 ? 20 * Math.log10(peak) : -60;
          fill.style.width = `${Math.max(0, Math.min(100, (db + 60) / 60 * 100))}%`;
        }
      }
      if (['SceneItemCreated', 'SceneItemRemoved', 'SceneItemListReindexed'].includes(event) && data.sceneName === obs.activeScene) refreshSources().catch(() => {});
      if (event === 'InputCreated' || event === 'InputRemoved') refreshAudio().catch(() => {});
    } else if (message.op === 7) {
      const item = obs.requests.get(message.d.requestId); if (!item) return;
      obs.requests.delete(message.d.requestId);
      if (message.d.requestStatus?.result) item.resolve(message.d.responseData || {});
      else item.reject(new Error(message.d.requestStatus?.comment || `OBS isteği başarısız (${message.d.requestStatus?.code})`));
    }
  });
  socket.addEventListener('close', () => { obs.busy = false; obs.scenes = []; obs.sources = []; obs.audioInputs = []; obs.meterElements.clear(); obs.stream = false; obs.record = false; paintScenes(); paintSources(); paintAudio(); updateObsButtons(); setStatus('obs', false, 'WebSocket bağlantısı bekleniyor'); });
  socket.addEventListener('error', () => { toast('OBS’e ulaşılamadı. OBS WebSocket ayarlarını kontrol edin.', true); });
}

async function spotifyCall(action, params = '') {
  const response = await fetch(`/api/spotify/${action}${params}`);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Spotify bağlantı hatası (${response.status})`);
  return result;
}
async function updatePlayer() {
  try {
    const player = await spotifyCall('player');
    if (!player || !player.item) { $('trackName').textContent = 'Bir cihazda müzik başlat'; $('artistName').textContent = 'Spotify Connect cihazını seç'; $('albumArt').style.backgroundImage = ''; $('albumArt').innerHTML = '<span>♫</span>'; refreshQueue(); return; }
    spotify.playing = Boolean(player.is_playing); spotify.shuffle = Boolean(player.shuffle_state);
    $('trackName').textContent = player.item.name; $('artistName').textContent = player.item.artists?.map(x => x.name).join(', ') || 'Spotify';
    const image = player.item.album?.images?.[0]?.url;
    $('albumArt').style.backgroundImage = image ? `url("${image}")` : ''; $('albumArt').innerHTML = image ? '' : '<span>♫</span>';
    $('playSymbol').textContent = spotify.playing ? 'Ⅱ' : '▶'; $('playingBars').classList.toggle('active', spotify.playing); $('shuffleToggle').classList.toggle('active', spotify.shuffle);
    if (player.device) { $('volumeSlider').value = player.device.volume_percent ?? 50; $('volumeValue').textContent = `${player.device.volume_percent ?? 50}%`; }
    $('spotifyNote').textContent = player.device ? `Çıkış: ${player.device.name}` : 'Bir Spotify Connect cihazında oynatmayı başlatın.';
    refreshQueue();
  } catch (error) { if (spotify.connected) { $('spotifyNote').textContent = error.message; } }
}
async function refreshQueue() {
  const list = $('queueList');
  try {
    const result = await spotifyCall('queue');
    list.replaceChildren();
    const tracks = result.queue || [];
    if (!tracks.length) { const empty = document.createElement('span'); empty.className = 'queue-empty'; empty.textContent = 'Kuyrukta sıradaki şarkı görünmüyor.'; list.append(empty); return; }
    for (const [queueIndex, track] of tracks.slice(0, 12).entries()) {
      const row = document.createElement('button'); row.type = 'button'; row.className = 'queue-track'; row.disabled = !/^spotify:(track|episode):/.test(track.uri || ''); row.title = 'Bu parçaya geç; çalma listesi akışı korunur';
      const imageUrl = track.album?.images?.at(-1)?.url;
      if (imageUrl) { const image = document.createElement('img'); image.src = imageUrl; image.alt = ''; row.append(image); }
      else { const art = document.createElement('span'); art.className = 'queue-art'; art.textContent = '♫'; row.append(art); }
      const info = document.createElement('div');
      const title = document.createElement('strong'); title.textContent = track.name || 'İsimsiz parça';
      const detail = document.createElement('span'); detail.textContent = track.artists?.map(artist => artist.name).join(', ') || track.show?.name || 'Spotify';
      const action = document.createElement('span'); action.className = 'queue-play'; action.setAttribute('aria-hidden', 'true'); action.textContent = '▶';
      info.append(title, detail); row.append(info, action);
      row.addEventListener('click', async () => {
        row.disabled = true;
        try {
          const response = await fetch('/api/spotify/skip-to-queue-item', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uri: track.uri, queueIndex }) });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || `Spotify bağlantı hatası (${response.status})`);
          toast('Çalma listesinde seçtiğin parçaya geçildi.'); setTimeout(() => { updatePlayer(); refreshQueue(); }, 700);
        } catch (error) { toast(error.message, true); row.disabled = false; }
      });
      list.append(row);
    }
  } catch (error) {
    list.replaceChildren(); const empty = document.createElement('span'); empty.className = 'queue-empty'; empty.textContent = error.message; list.append(empty);
  }
}
async function connectSpotify() {
  const status = await fetch('/api/status').then(r => r.json());
  if (!status.spotifyConfigured) { showSettings('spotify'); return; }
  window.open('/auth/login', 'pocketcontrolSpotify', 'width=520,height=720');
  clearInterval(spotify.poll);
  spotify.poll = setInterval(async () => {
    const state = await fetch('/api/status').then(r => r.json());
    if (state.spotifyConnected) { clearInterval(spotify.poll); spotify.connected = true; setStatus('spotify', true, 'Spotify hesabı bağlı'); updatePlayer(); setInterval(updatePlayer, 5000); toast('Spotify hesabı bağlandı.'); }
  }, 1200);
  setTimeout(() => clearInterval(spotify.poll), 180_000);
}

$('obsUrl').value = localStorage.getItem('pc-obs-url') || 'ws://127.0.0.1:4455';
$('obsPassword').value = localStorage.getItem('pc-obs-password') || '';
$('obsSettings').addEventListener('click', () => showSettings('obs'));
$('spotifySettings').addEventListener('click', () => showSettings('spotify'));
$('settingsOpen').addEventListener('click', () => showSettings('obs'));
$('saveSettings').addEventListener('click', event => { event.preventDefault(); localStorage.setItem('pc-obs-url', $('obsUrl').value.trim()); localStorage.setItem('pc-obs-password', $('obsPassword').value); dialog.close(); toast('OBS bağlantı ayarları kaydedildi.'); });
$('obsConnect').addEventListener('click', connectObs);
$('spotifyConnect').addEventListener('click', connectSpotify);
$('streamToggle').addEventListener('click', async () => { try { await obsRequest(obs.stream ? 'StopStream' : 'StartStream'); obs.stream = !obs.stream; updateObsButtons(); } catch (e) { toast(e.message, true); } });
$('recordToggle').addEventListener('click', async () => { try { await obsRequest(obs.record ? 'StopRecord' : 'StartRecord'); obs.record = !obs.record; updateObsButtons(); } catch (e) { toast(e.message, true); } });
$('playToggle').addEventListener('click', async () => { try { await spotifyCall(spotify.playing ? 'pause' : 'play'); setTimeout(updatePlayer, 500); } catch (e) { toast(e.message, true); } });
$('nextTrack').addEventListener('click', async () => { try { await spotifyCall('next'); setTimeout(updatePlayer, 700); } catch (e) { toast(e.message, true); } });
$('previousTrack').addEventListener('click', async () => { try { await spotifyCall('previous'); setTimeout(updatePlayer, 700); } catch (e) { toast(e.message, true); } });
$('shuffleToggle').addEventListener('click', async () => { try { await spotifyCall('shuffle', `?state=${!spotify.shuffle}`); setTimeout(updatePlayer, 400); } catch (e) { toast(e.message, true); } });
$('volumeSlider').addEventListener('change', async event => { try { await spotifyCall('volume', `?value=${event.target.value}`); $('volumeValue').textContent = `${event.target.value}%`; } catch (e) { toast(e.message, true); } });
$('refreshQueue').addEventListener('click', refreshQueue);
$('sourceArrange').addEventListener('click', () => {
  obs.sourceArrange = !obs.sourceArrange; paintSources();
  if (obs.sourceArrange) toast('Kartları sürükle veya okları kullan. Sıra yalnızca bu sahnede kaydedilir.');
});

function setPage(page) {
  if (!['home', 'obs', 'spotify'].includes(page)) page = 'home';
  document.body.dataset.page = page;
  $('pageTitle').textContent = page === 'home' ? 'Bağlantılar' : page === 'obs' ? 'OBS kontrolü' : 'Spotify kontrolü';
  document.querySelectorAll('[data-page-link]').forEach(link => link.classList.toggle('active', link.dataset.pageLink === page));
  document.querySelectorAll('.rail .nav-item').forEach(link => link.classList.toggle('active', link.getAttribute('href') === `#${page}`));
}
document.querySelectorAll('.rail .nav-item, .mobile-nav a').forEach(link => link.addEventListener('click', event => {
  event.preventDefault(); const page = link.getAttribute('href').slice(1);
  if (location.hash !== `#${page}`) history.pushState(null, '', `#${page}`);
  setPage(page);
}));
window.addEventListener('hashchange', () => setPage(location.hash.slice(1)));
setPage(location.hash.slice(1) || 'home');

fetch('/api/status').then(r => r.json()).then(state => {
  if (state.spotifyConnected) { spotify.connected = true; setStatus('spotify', true, 'Spotify hesabı bağlı'); updatePlayer(); setInterval(updatePlayer, 5000); }
  else if (!state.spotifyConfigured) $('spotifyHint').textContent = 'Client ID kurulumunu bekliyor';
}).catch(() => toast('Yerel servis yanıt vermiyor.', true));
