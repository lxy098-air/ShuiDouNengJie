import { createTable } from './online-table.js';

const element = (id) => document.getElementById(id);
const roomCode = /^[A-F0-9]{6}$/;

function options(select, maximum, selected = 0) {
  if (select.options.length !== maximum + 1) {
    select.replaceChildren(...Array.from({ length: maximum + 1 }, (_, count) => new Option(count, count)));
  }
  select.value = Math.min(maximum, selected);
}

function roomUrl(code) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('room', code);
  return url;
}

async function findBackend() {
  const response = await fetch(new URL('connection.json', location.href));
  if (!response.ok) throw new Error('无法读取服务器连接配置。');
  const config = await response.json();
  if (config.backendUrl) {
    const url = new URL(config.backendUrl);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('服务器地址需要使用 HTTP 或 HTTPS。');
    return url.origin;
  }
  const url = new URL(location.origin);
  if (config.backendPort) url.port = config.backendPort;
  return url.origin;
}

function socketClient(backend) {
  if (window.io) return Promise.resolve(window.io);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('/socket.io/socket.io.js', backend);
    script.onload = () => resolve(window.io);
    script.onerror = () => {
      script.remove();
      reject(new Error('无法连接联机服务，请确认后端正在运行。'));
    };
    document.head.append(script);
  });
}

function cachedSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

export function startOnline({ solo = false } = {}) {
  let backend;
  let credentials;
  let socket;
  let state;
  let pending = false;
  let gameMessage = '';
  let uploadMessage = '';
  const images = new Map();
  const photoRows = new Map();
  const lobby = element('onlineLobby');
  const entry = element('lobbyEntry');
  const create = element('createRoom');
  const join = element('joinRoom');
  const album = element('albumDetails');
  const roomPanel = element('roomLobby');
  const albumThumbnails = new IntersectionObserver((entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      setImage(target, target.dataset.photoPath);
    }
  }, { root: element('photoList'), rootMargin: '120px' });
  const requested = new URLSearchParams(location.search).get('room')?.toUpperCase();
  const soloEntry = solo && !roomCode.test(requested);
  const backendOrigin = () => backend ??= findBackend().catch((error) => {
    backend = null;
    throw error;
  });
  const sessionKey = (code, origin) => `memory-chain:${origin}:${code}`;
  const table = createTable({
    play: (move) => run(async () => {
      const random = crypto.getRandomValues(new Uint8Array(16));
      const id = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
      await command('action', { ...move, id, version: state.version });
    }, true),
    setImage,
  });

  async function request(path, { method = 'GET', body, token } = {}) {
    const form = body instanceof FormData;
    const response = await fetch(new URL(path, await backendOrigin()), {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body && !form && { 'Content-Type': 'application/json' }),
      },
      body: body && (form ? body : JSON.stringify(body)),
    });
    if (response.ok) return response;
    const failure = response.headers.get('content-type')?.includes('application/json') && await response.json();
    throw new Error(failure?.error || `服务器请求失败（${response.status}）。`);
  }

  function roomRequest(suffix, method, body) {
    return request(`/api/rooms/${credentials.code}${suffix}`, { method, body, token: credentials.token });
  }

  async function command(event, ...args) {
    if (!socket?.connected) throw new Error('连接已中断，请等待重连。');
    const response = await socket.timeout(10_000).emitWithAck(event, ...args);
    if (!response?.ok) throw new Error(response?.error ?? '服务器未确认操作。');
  }

  async function run(operation, inGame = false) {
    if (pending) return;
    pending = true;
    gameMessage = '';
    element('lobbyMessage').textContent = '';
    render();
    try {
      await operation();
    } catch (error) {
      const message = error instanceof TypeError ? '无法连接后端，请检查服务地址和网络。' : error.message;
      if (inGame) gameMessage = message;
      else element('lobbyMessage').textContent = message;
    } finally {
      pending = false;
      render();
    }
  }

  function setImage(img, path) {
    if (!path || img.dataset.roomPhoto === path) return;
    img.dataset.roomPhoto = path;
    img.removeAttribute('src');
    if (!images.has(path)) {
      images.set(path, request(path, { token: credentials.token })
        .then((response) => response.blob())
        .then((blob) => URL.createObjectURL(blob))
        .catch(() => {
          images.delete(path);
          return null;
        }));
    }
    images.get(path).then((url) => {
      if (url && img.dataset.roomPhoto === path) img.src = url;
    });
  }

  function connect(io, origin, session) {
    credentials = session;
    history.replaceState(null, '', roomUrl(session.code));
    try {
      sessionStorage.setItem(sessionKey(session.code, origin), JSON.stringify(session));
    } catch {
      // The live connection can still be used when storage is unavailable.
    }
    entry.hidden = true;
    roomPanel.hidden = false;
    element('roomTitle').textContent = `房间 ${session.code}`;
    element('roomInvite').value = roomUrl(session.code).href;
    element('startGame').hidden = true;
    element('readyPlayer').disabled = true;
    element('roomConnection').textContent = '正在连接房间…';

    socket = io(origin, { auth: session });
    socket.on('connect', render);
    socket.on('disconnect', render);
    socket.on('state', (next) => {
      if (state && next.version < state.version) return;
      state = next;
      render();
    });
    socket.on('connect_error', (error) => {
      if (!socket.active) {
        socket.disconnect();
        try {
          sessionStorage.removeItem(sessionKey(session.code, origin));
        } catch {
          // No stored session to remove.
        }
        if (state?.game) {
          location.replace(roomUrl(session.code));
          return;
        }
        state = null;
        for (const image of images.values()) image.then((url) => url && URL.revokeObjectURL(url));
        images.clear();
        albumThumbnails.disconnect();
        photoRows.clear();
        element('photoList').replaceChildren();
        element('roomAlbum').hidden = true;
        uploadMessage = '';
        roomPanel.hidden = true;
        entry.hidden = false;
        element('joinCode').value = session.code;
        element('lobbyMessage').textContent = error.message;
      } else {
        element('roomConnection').textContent = '连接中断，正在重试…';
      }
    });
  }

  async function enter(form, path, code) {
    const origin = await backendOrigin();
    const io = await socketClient(origin);
    const stored = code && cachedSession(sessionKey(code, origin));
    if (stored) return connect(io, origin, stored);
    const { name, theme, capacity, botCount } = Object.fromEntries(new FormData(form));
    const body = code ? { name } : { name, theme, capacity: Number(capacity), botCount: Number(botCount) };
    const response = await request(path, { method: 'POST', body });
    connect(io, origin, await response.json());
  }

  function renderPhotos(editable) {
    if (!album.open) return;
    for (const photo of state.photos) {
      let form = photoRows.get(photo.id);
      if (!form) {
        form = element('photoEditor').content.firstElementChild.cloneNode(true);
        form.querySelector('strong').textContent = photo.title + (photo.blurry ? ' · 清晰度不足' : '');
        const photoImage = form.querySelector('img');
        photoImage.dataset.photoPath = photo.image;
        albumThumbnails.observe(photoImage);
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const tags = Object.fromEntries(new FormData(form));
          const excluded = form.elements.excluded.checked;
          delete tags.excluded;
          run(async () => {
            await roomRequest(`/photos/${photo.id}`, 'PATCH', { tags, excluded });
            form.reset();
          });
        });
        photoRows.set(photo.id, form);
        element('photoList').append(form);
      }
      for (const tag of ['person', 'place', 'event']) {
        const field = form.elements[tag];
        const changed = field.value !== field.defaultValue;
        const draft = field.value;
        field.defaultValue = (photo.tags[tag] ?? []).join('，');
        if (changed) field.value = draft;
      }
      form.elements.excluded.defaultChecked = Boolean(photo.excluded);
      for (const field of form.elements) field.disabled = !editable;
    }
  }

  function render() {
    for (const form of [create, join]) form.querySelector('button').disabled = pending;
    if (!state) return;
    const connected = Boolean(socket?.connected);
    const locked = pending || !connected;
    lobby.hidden = Boolean(state.game);
    if (state.game) {
      table.render(state, { connected, pending, message: gameMessage });
      return;
    }
    const me = state.players.find((player) => player.id === state.me);
    const ready = state.players.filter((player) => player.ready && player.connected).length;
    const editable = !locked && state.status !== 'preparing';
    const title = state.theme ? `房间 ${state.code} · ${state.theme}` : `房间 ${state.code}`;
    element('roomTitle').textContent = title;
    element('roomConnection').textContent = connected ? `${state.players.length} / ${state.capacity} 人入座` : '连接中断，正在重连…';
    element('roomPlayers').replaceChildren(...state.players.map((player) => {
      const li = document.createElement('li');
      const status = player.connected ? (player.ready ? '已准备' : '未准备') : '离线';
      li.textContent = `${player.name}${player.id === state.me ? '（你）' : ''} · ${player.bot ? '机器人' : status}`;
      return li;
    }));
    element('roomHint').textContent = `${state.status === 'ready' ? '牌库已生成' : '等待房主生成牌库'} · ${ready} / ${state.capacity} 人在线并准备`;
    element('readyPlayer').textContent = me?.ready ? '取消准备' : '准备';
    element('readyPlayer').disabled = locked;
    element('startGame').hidden = !state.host;
    element('startGame').disabled = locked || state.status !== 'ready' || ready !== state.capacity;
    element('roomAlbum').hidden = !state.host;
    if (!state.host) return;

    const bots = state.players.filter((player) => player.bot).length;
    options(element('roomBots'), state.capacity - state.players.length + bots, bots);
    element('roomBots').disabled = locked;
    element('photoFiles').disabled = !editable;
    element('photoFolder').disabled = !editable;
    const available = state.photos.filter((photo) => !photo.blurry && !photo.excluded).length;
    const analysis = state.analysis;
    const progress = analysis?.status === 'working' ? `识别中 ${analysis.completed} / ${analysis.total}`
      : analysis?.status === 'failed' ? `识别失败：${analysis.message}`
      : analysis?.status === 'ready' ? '识别完成' : '';
    element('albumStatus').textContent = [
      `${available} / ${state.photoCount} 张可用`, uploadMessage, progress,
      state.status === 'preparing' && '正在组牌…', state.error,
    ].filter(Boolean).join(' · ');
    element('retryAnalysis').hidden = analysis?.status !== 'failed' || !state.photos.some((photo) => photo.needsAnalysis);
    element('retryAnalysis').disabled = !editable;
    element('prepareDeck').disabled = !editable || available < (state.requiredPhotos ?? 52) || state.status === 'ready';
    renderPhotos(editable);
  }

  function upload(input) {
    const files = Array.from(input.files).filter((file) => file.type.startsWith('image/')
      || /\.(jpe?g|png|webp|heic|heif|avif|tiff?)$/i.test(file.name));
    input.value = '';
    run(async () => {
      if (files.length === 0) throw new Error('所选位置没有可上传的照片。');
      if (files.length > 80) throw new Error('每次最多选择 80 张照片。');
      const limit = 14 * 1024 * 1024;
      const valid = files.filter((file) => file.size <= limit);
      const oversized = files.length - valid.length;
      if (!valid.length) throw new Error('单张照片不能超过 14 MB。');
      const batches = [];
      let batchBytes = 0;
      for (const file of valid) {
        // Leave room for multipart overhead and proxy request limits.
        if (!batches.length || batchBytes + file.size > 48 * 1024 * 1024) {
          batches.push(new FormData());
          batchBytes = 0;
        }
        batches.at(-1).append('photos', file);
        batchBytes += file.size;
      }
      let imported = 0;
      let skipped = oversized;
      const reasons = new Set(oversized ? ['单张超过 14 MB'] : []);
      for (const [index, batch] of batches.entries()) {
        uploadMessage = `正在上传 ${index + 1} / ${batches.length} 批，已导入 ${imported} 张`;
        render();
        try {
          const { added, rejected } = await (await roomRequest('/photos', 'POST', batch)).json();
          imported += added.length;
          skipped += rejected.length;
          for (const { reason } of rejected) reasons.add(reason);
        } catch (error) {
          uploadMessage = `上传中断，已导入 ${imported} 张。可重新选择照片继续上传。`;
          throw error;
        }
      }
      uploadMessage = `本次导入 ${imported} 张，跳过 ${skipped} 张${reasons.size ? `（${[...reasons].join('、')}）` : ''}`;
    });
  }

  if (soloEntry) {
    const link = element('gameModeLink');
    link.href = '?';
    link.textContent = '返回联机大厅';
    element('lobbyTitle').textContent = '照片接龙 · 单人体验';
    entry.classList.add('single-player');
    join.hidden = true;
    element('createSeats').hidden = true;
    create.querySelector('h2').textContent = '你和 3 位机器人';
    create.querySelector('button').textContent = '创建单人房间';
    create.elements.capacity.value = '4';
    create.elements.name.value = '玩家';
  }
  const capacity = Number(create.elements.capacity.value);
  options(element('createBots'), capacity - 1, soloEntry ? capacity - 1 : 0);
  create.elements.capacity.addEventListener('change', () => {
    options(element('createBots'), Number(create.elements.capacity.value) - 1, Number(element('createBots').value));
  });
  create.addEventListener('submit', (event) => {
    event.preventDefault();
    run(() => enter(create, '/api/rooms'));
  });
  join.addEventListener('submit', (event) => {
    event.preventDefault();
    const code = element('joinCode').value.toUpperCase();
    run(() => enter(join, `/api/rooms/${code}/join`, code));
  });
  for (const id of ['photoFiles', 'photoFolder']) element(id).addEventListener('change', (event) => upload(event.target));
  element('roomBots').addEventListener('change', (event) => {
    const count = Number(event.target.value);
    run(() => roomRequest('/bots', 'PATCH', { count }));
  });
  element('prepareDeck').addEventListener('click', () => run(() => roomRequest('/prepare', 'POST')));
  element('retryAnalysis').addEventListener('click', () => run(() => roomRequest('/photos/analyze', 'POST')));
  element('readyPlayer').addEventListener('click', () => run(() => command('ready')));
  element('startGame').addEventListener('click', () => run(() => command('start')));
  album.addEventListener('toggle', render);
  element('copyInvite').addEventListener('click', async () => {
    const input = element('roomInvite');
    try {
      await navigator.clipboard.writeText(input.value);
      element('lobbyMessage').textContent = '邀请链接已复制。';
    } catch {
      input.hidden = false;
      input.select();
    }
  });

  if (roomCode.test(requested)) {
    element('joinCode').value = requested;
    run(async () => {
      const origin = await backendOrigin();
      const stored = cachedSession(sessionKey(requested, origin));
      if (stored) connect(await socketClient(origin), origin, stored);
    });
  }
}
