import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { existsSync, mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { Server } from 'socket.io';
import { availableTags, decodePhotoName, manualTags, prepareDeck, VISION_CACHE_SCHEMA } from './album.js';
import { act, CATEGORIES, createGame, DECK_SIZE, legalCards, MAX_PLAYERS, MIN_PLAYERS, NORMAL_CARDS, resumeRedPacketTurn, takeBotTurn, takeTimedTurn, wildChoices } from './game.js';

const app = express();
const http = createServer(app);
const frontendPort = Number(process.env.FRONTEND_PORT ?? 8080);
const lanAddresses = Object.values(networkInterfaces()).flat()
  .filter((entry) => entry.family === 'IPv4' && !entry.internal)
  .map((entry) => entry.address);
const frontendOrigins = process.env.MEMORY_FRONTEND_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean)
  ?? ['localhost', '127.0.0.1', ...lanAddresses].map((host) => `http://${host}:${frontendPort}`);
const io = new Server(http, { cors: { origin: frontendOrigins } });

app.use('/api', (req, res, next) => {
  const origin = req.get('Origin');
  res.vary('Origin');
  if (frontendOrigins.includes(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
const data = resolve(process.env.MEMORY_DATA_DIR ?? 'data');
const media = join(data, 'media');
const incoming = join(data, 'incoming');
mkdirSync(media, { recursive: true });
mkdirSync(incoming, { recursive: true });
const db = new DatabaseSync(join(data, 'rooms.sqlite'));
db.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, payload TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS vision (hash TEXT PRIMARY KEY, payload TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS exposure (hash TEXT PRIMARY KEY);`);
const storeRoom = db.prepare('INSERT OR REPLACE INTO rooms VALUES (?, ?)');
const cachedVision = db.prepare('SELECT payload FROM vision WHERE hash = ?');
const storeVision = db.prepare('INSERT OR REPLACE INTO vision VALUES (?, ?)');
const localSiglip = join(data, 'models', 'siglip2');
const localDino = join(data, 'models', 'dinov2');
const siglipSource = process.env.MEMORY_SIGLIP_MODEL ?? (existsSync(join(localSiglip, 'model.safetensors')) ? localSiglip : 'google/siglip2-base-patch16-224');
const dinoSource = process.env.MEMORY_DINO_MODEL ?? (existsSync(join(localDino, 'model.safetensors')) ? localDino : 'facebook/dinov2-small');
const visionVersion = `${VISION_CACHE_SCHEMA}:${siglipSource}:${dinoSource}`;
const rooms = new Map(db.prepare('SELECT code, payload FROM rooms').all().map(({ code, payload }) => [code, JSON.parse(payload)]));
const sockets = new Map();
const timers = new Map();
const analyses = new Map();
const BOT_TURN_DELAY = 850;
const validCapacity = (size) => Number.isInteger(size) && size >= MIN_PLAYERS && size <= MAX_PLAYERS;
const token = () => randomBytes(24).toString('base64url');
const upload = multer({ dest: incoming, limits: { files: 80, fileSize: 14 * 1024 * 1024 } });
let visionTail = Promise.resolve();

app.disable('x-powered-by');
app.use(express.json({ limit: '48kb' }));

function save(room) {
  storeRoom.run(room.code, JSON.stringify(room));
}

function photoView(room, photo) {
  return {
    id: photo.id, title: photo.title, tags: availableTags(photo), manual: photo.manual,
    modelTags: photo.vision?.tags, evidence: photo.vision?.evidence, needsAnalysis: needsAnalysis(photo),
    excluded: photo.excluded, blurry: photo.blurry,
    image: `/api/rooms/${room.code}/media/${photo.id}`,
  };
}

function cardView(room, card) {
  return card.type === 'normal' ? { ...card, image: `/api/rooms/${room.code}/media/${card.photoId}` } : card;
}

function connected(room, player) {
  return Boolean(player.bot || sockets.get(`${room.code}:${player.id}`)?.size);
}

function snapshot(room, player) {
  const game = room.game;
  const current = game?.players[game.turn];
  const personal = game ? legalCards(game, player.id) : [];
  return {
    code: room.code, capacity: room.capacity, theme: room.theme, status: room.status,
    me: player.id, host: room.host === player.id, version: room.version,
    players: room.players.map((member) => ({
      id: member.id, name: member.name, bot: Boolean(member.bot), ready: member.ready,
      connected: connected(room, member), count: game?.hands[member.id].length,
    })),
    photos: room.host === player.id ? room.photos.map((photo) => photoView(room, photo)) : [],
    photoCount: room.photos.length, requiredPhotos: NORMAL_CARDS, analysis: room.analysis,
    logs: room.logs.slice(-40), error: room.error,
    game: game && {
      turn: current, phase: game.phase, deadline: game.deadline, condition: game.condition, wild: game.wild,
      reference: cardView(room, game.cards[game.referenceId]),
      deckCount: game.deck.length + game.discard.length, discardCount: game.discard.length,
      hand: game.hands[player.id].map((id) => cardView(room, game.cards[id])),
      legal: personal, allowDraw: current === player.id && game.phase === 'turn' && !personal.length,
      wildChoices: personal.some((id) => game.cards[id].type === 'wild') ? wildChoices(game) : [],
      winners: game.winners,
      events: game.events.slice(-25).map((entry) => ({
        ...entry, card: entry.cardId && cardView(room, game.cards[entry.cardId]),
      })),
    },
  };
}

function broadcast(room) {
  for (const player of room.players) {
    const target = sockets.get(`${room.code}:${player.id}`);
    if (target?.size) {
      const view = snapshot(room, player);
      for (const socket of target) socket.emit('state', view);
    }
  }
}

function changed(room) {
  room.version++;
  save(room);
  broadcast(room);
}

function authenticate(code, secret) {
  const room = rooms.get(String(code ?? '').trim().toUpperCase());
  const player = typeof secret === 'string' && secret && room?.players.find((member) => !member.bot && member.token === secret);
  if (!player) throw new Error('房间会话无效，请重新加入。');
  return { room, player };
}

function access(req, res, next) {
  try {
    const secret = req.get('authorization')?.replace(/^Bearer /, '') ?? req.query.key;
    Object.assign(req, authenticate(req.params.code, secret));
    next();
  } catch (error) {
    res.status(401).json({ error: error.message });
  }
}

function requireHost(req, res, next) {
  if (req.room.host === req.player.id) next();
  else res.status(403).json({ error: '此操作仅对房主开放。' });
}

function albumUnlocked(room) {
  if (room.status === 'preparing' || room.game) throw new Error('组牌或对局期间无法编辑相册。');
}

function invalidateDeck(room) {
  room.cards = null;
  room.error = null;
  room.status = 'lobby';
}

function identity(room, name) {
  const display = String(name ?? '').trim().slice(0, 14);
  if (!display) throw new Error('请输入昵称。');
  const player = { id: randomUUID(), name: display, token: token(), ready: false };
  room.players.push(player);
  return player;
}

function credentials(room, player) {
  return { code: room.code, token: player.token, playerId: player.id };
}

function setBotCount(room, count) {
  if (room.game) throw new Error('开局后无法调整人机人数。');
  const humans = room.players.filter((player) => !player.bot).length;
  const maximum = room.capacity - humans;
  if (!Number.isInteger(count) || count < 0 || count > maximum) throw new Error(`这间房可设置 0–${maximum} 位人机。`);
  const current = room.players.length - humans;
  if (count === current) return false;
  if (count < current) {
    let kept = 0;
    room.players = room.players.filter((player) => !player.bot || kept++ < count);
  } else {
    const names = new Set(room.players.map(({ name }) => name));
    for (let bots = current, index = 1; bots < count; index++) {
      const name = `人机 ${index}`;
      if (names.has(name)) continue;
      room.players.push({ id: randomUUID(), name, bot: true, ready: true });
      bots++;
    }
  }
  return true;
}

app.post('/api/rooms', (req, res) => {
  const capacity = Number(req.body?.capacity);
  if (!validCapacity(capacity)) throw new Error('房间人数请选择 3、4 或 5 人。');
  let code;
  do code = randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(code));
  const room = { code, capacity, theme: String(req.body?.theme ?? '').trim().slice(0, 40), players: [], photos: [],
    logs: [], status: 'lobby', version: 0, actions: {} };
  const host = identity(room, req.body?.name);
  room.host = host.id;
  setBotCount(room, req.body?.botCount ?? 0);
  rooms.set(code, room);
  save(room);
  res.status(201).json(credentials(room, host));
});

app.patch('/api/rooms/:code/bots', access, requireHost, (req, res) => {
  if (setBotCount(req.room, req.body?.count)) changed(req.room);
  res.sendStatus(204);
});

app.post('/api/rooms/:code/join', (req, res) => {
  const room = rooms.get(req.params.code.toUpperCase());
  if (!room) return res.status(404).json({ error: '找不到该房间，请检查房间码。' });
  if (room.game) throw new Error('本局已开场，请等下次开局。');
  if (room.players.length >= room.capacity) throw new Error('房间已满。');
  const player = identity(room, req.body?.name);
  changed(room);
  res.status(201).json(credentials(room, player));
});

app.get('/api/rooms/:code', access, (req, res) => res.json(snapshot(req.room, req.player)));

app.get('/api/rooms/:code/media/:photo', access, (req, res) => {
  const { room, player } = req;
  const id = req.params.photo;
  const game = room.game;
  const accessible = player.id === room.host || (game && (
    game.cards[game.referenceId].photoId === id || game.hands[player.id].some((card) => game.cards[card].photoId === id) ||
    game.events.some((entry) => game.cards[entry.cardId]?.photoId === id || game.cards[entry.previousReference]?.photoId === id)
  ));
  if (!accessible || !room.photos.some((photo) => photo.id === id)) return res.sendStatus(404);
  res.set('Cache-Control', 'private, no-store').sendFile(join(media, `${id}.jpg`));
});

const activeUploads = new Set();

function uploadError(error, _req, res, next) {
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: '单张照片不能超过 14MB。' });
  if (error?.code === 'LIMIT_FILE_COUNT' || error?.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: '每批最多上传 80 张照片。' });
  }
  next(error);
}

function decodeHeic(path) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./heic-worker.js', import.meta.url), { workerData: path });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error('无法解码 HEIC 照片')));
  });
}

app.post('/api/rooms/:code/photos', access, requireHost, upload.array('photos', 80), uploadError, async (req, res) => {
  const room = req.room;
  let locked = false;
  try {
    albumUnlocked(room);
    if (activeUploads.has(room.code)) throw new Error('请等待上一批照片处理完毕。');
    activeUploads.add(room.code);
    locked = true;
    const files = req.files ?? [];
    const added = [];
    const rejected = [];
    for (const file of files) {
      const name = basename(decodePhotoName(file.originalname)).slice(0, 130);
      if (room.photos.length >= 160) {
        rejected.push({ name, reason: '相册已达到 160 张上限' });
        continue;
      }
      try {
        let image = sharp(file.path, { limitInputPixels: 60_000_000 }).rotate();
        const metadata = await image.metadata();
        if (!['jpeg', 'png', 'webp', 'heif', 'avif', 'tiff'].includes(metadata.format) ||
            Math.min(metadata.width ?? 0, metadata.height ?? 0) < 180) throw new Error('文件格式或尺寸不符合要求');
        if (metadata.compression === 'hevc') {
          const { data, width, height } = await decodeHeic(file.path);
          image = sharp(data, { raw: { width, height, channels: 4 }, limitInputPixels: 60_000_000 });
        }
        const normalized = await image.resize({ width: 1500, height: 1500, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
        const hash = createHash('sha256').update(normalized).digest('hex');
        if (room.photos.some((photo) => photo.hash === hash)) throw new Error('相册中已有相同照片');
        const samples = await sharp(normalized).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer();
        let hashBits = 0n;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          hashBits = (hashBits << 1n) | BigInt(samples[y * 9 + x] > samples[y * 9 + x + 1]);
        }
        const id = randomUUID();
        const details = await sharp(normalized).stats();
        await sharp(normalized).toFile(join(media, `${id}.jpg`));
        room.photos.push({ id, hash, dhash: hashBits.toString(16), title: name.replace(/\.[^.]+$/, ''), blurry: details.sharpness < 0.6 });
        added.push(id);
      } catch (error) {
        rejected.push({ name, reason: error.message.includes('尺寸') || error.message.includes('相同') ? error.message : '无法读取这张照片' });
      }
    }
    invalidateDeck(room);
    room.logs.push({ stage: '导入照片', message: `导入 ${added.length} 张，跳过 ${rejected.length} 张`, at: Date.now() });
    changed(room);
    res.json({ added, rejected });
    if (added.length) void analyzeAlbum(room);
  } finally {
    if (locked) activeUploads.delete(room.code);
    await Promise.all((req.files ?? []).map((file) => unlink(file.path).catch(() => {})));
  }
});

app.patch('/api/rooms/:code/photos/:photo', access, requireHost, (req, res) => {
  albumUnlocked(req.room);
  const photo = req.room.photos.find((item) => item.id === req.params.photo);
  if (!photo) return res.sendStatus(404);
  const previousTags = availableTags(photo);
  const excluded = Boolean(photo.excluded);
  if (typeof req.body?.excluded === 'boolean') photo.excluded = req.body.excluded;
  if (req.body?.tags && typeof req.body.tags === 'object') photo.manual = manualTags(req.body.tags);
  if (excluded !== Boolean(photo.excluded) || JSON.stringify(previousTags) !== JSON.stringify(availableTags(photo))) invalidateDeck(req.room);
  changed(req.room);
  res.json(photoView(req.room, photo));
  if (needsAnalysis(photo)) void analyzeAlbum(req.room);
});

function needsAnalysis(photo) {
  return !photo.excluded && !photo.blurry && photo.visionVersion !== visionVersion &&
    !(photo.manual?.place && photo.manual?.event);
}

function appendLog(room, stage, message) {
  room.logs.push({ stage, message, at: Date.now() });
  changed(room);
}

function processVision(photos, references, log, onResult) {
  if (!photos.length) return Promise.resolve();
  const task = visionTail.catch(() => {}).then(() => new Promise((resolveTask, reject) => {
    const windows = process.platform === 'win32';
    const localPython = resolve('.venv', windows ? 'Scripts/python.exe' : 'bin/python');
    const python = process.env.MEMORY_PYTHON ?? (existsSync(localPython) ? localPython : windows ? 'py' : 'python3');
    const child = spawn(python, ['-m', 'server.vision'], {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', MEMORY_SIGLIP_MODEL: siglipSource, MEMORY_DINO_MODEL: dinoSource },
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    const timeout = setTimeout(() => child.kill(), 15 * 60_000);
    let errors = '';
    child.stderr.on('data', (chunk) => { errors = `${errors}${chunk}`.slice(-6000); });
    child.stdin.on('error', () => {});
    const index = new Map(photos.map((photo) => [photo.id, photo]));
    createInterface({ input: child.stdout }).on('line', (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message.stage) log(message.stage, message.message);
      const photo = index.get(message.id);
      if (photo && message.vision?.tags && photo.visionVersion !== visionVersion) {
        photo.vision = message.vision;
        photo.visionVersion = visionVersion;
        storeVision.run(`${visionVersion}:${photo.hash}`, JSON.stringify(message.vision));
        onResult();
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && photos.every((photo) => photo.visionVersion === visionVersion)) resolveTask();
      else {
        console.error('Vision worker:', errors);
        reject(new Error('Agent 未能完成照片识别。请检查本地视觉模型后重试。'));
      }
    });
    child.stdin.end(JSON.stringify({
      photos: photos.map((photo) => ({ id: photo.id, path: join(media, `${photo.id}.jpg`) })),
      references: references.map(({ vision }) => ({ vision })),
    }));
  }));
  visionTail = task;
  return task;
}

function analyzeAlbum(room) {
  if (analyses.has(room.code)) return analyses.get(room.code);
  if (!room.photos.some(needsAnalysis)) return Promise.resolve();
  const task = runAlbumAnalysis(room).finally(() => analyses.delete(room.code));
  analyses.set(room.code, task);
  return task;
}

async function runAlbumAnalysis(room) {
  const eligible = () => room.photos.filter((photo) => !photo.excluded && !photo.blurry);
  const stats = () => {
    const photos = eligible();
    return { total: photos.length, completed: photos.filter((photo) => !needsAnalysis(photo)).length };
  };
  const progress = () => {
    room.analysis = { status: 'working', ...stats() };
    changed(room);
  };
  const log = (stage, message) => appendLog(room, stage, message);
  if (room.status === 'ready') invalidateDeck(room);
  progress();
  try {
    let queue = room.photos.filter(needsAnalysis);
    while (queue.length) {
      for (const photo of queue) {
        const cache = cachedVision.get(`${visionVersion}:${photo.hash}`);
        if (!cache) continue;
        photo.vision = JSON.parse(cache.payload);
        photo.visionVersion = visionVersion;
      }
      const pending = queue.filter(needsAnalysis);
      if (pending.length) {
        log('Agent 自动识别', `识别 ${pending.length} 张照片的地点、场景和事件`);
        let reported = 0;
        const references = eligible().filter((photo) => photo.visionVersion === visionVersion && photo.vision?.evidence);
        await processVision(pending, references, log, () => {
          reported++;
          if (reported % 8 === 0 || reported === pending.length) progress();
        });
      } else log('Agent 自动识别', `复用 ${queue.length} 张照片的标签`);
      queue = room.photos.filter(needsAnalysis);
    }
    room.analysis = { status: 'ready', ...stats() };
    const photos = eligible();
    const scenes = photos.filter((photo) => photo.vision?.tags?.place?.length).length;
    const events = photos.filter((photo) => photo.vision?.tags?.event?.length).length;
    const reviewed = photos.flatMap((photo) => Object.values(photo.vision?.evidence ?? {})).filter((item) => item.route === 'reviewed').length;
    log('识别完成', `Agent 自动识别 ${scenes} 张场景、${events} 张事件，其中 ${reviewed} 项通过双模型复核`);
  } catch (error) {
    room.analysis = { status: 'failed', message: error.message, ...stats() };
    log('识别异常', error.message);
  }
}

async function prepare(room) {
  const log = (stage, message) => appendLog(room, stage, message);
  try {
    await analyzeAlbum(room);
    const seen = new Set(db.prepare('SELECT hash FROM exposure').all().map((row) => row.hash));
    room.cards = prepareDeck(room.photos, { theme: room.theme, seen, log });
    room.status = 'ready';
    log('组牌完成', `${NORMAL_CARDS} 张不同照片牌和 4 张功能牌，已通过接牌图校验`);
  } catch (error) {
    room.status = 'lobby';
    room.error = error.message;
    log('暂无法组牌', error.message);
  }
}

app.post('/api/rooms/:code/prepare', access, requireHost, (req, res) => {
  albumUnlocked(req.room);
  if (activeUploads.has(req.room.code)) throw new Error('请等待照片上传结束。');
  if (req.room.photos.filter((photo) => !photo.excluded && !photo.blurry).length < NORMAL_CARDS) {
    throw new Error(`至少需要 ${NORMAL_CARDS} 张可用的不同照片，建议导入 60–80 张。`);
  }
  req.room.status = 'preparing';
  req.room.error = null;
  changed(req.room);
  res.sendStatus(202);
  void prepare(req.room);
});

app.post('/api/rooms/:code/photos/analyze', access, requireHost, (req, res) => {
  albumUnlocked(req.room);
  if (!req.room.photos.some(needsAnalysis)) throw new Error('这些照片已完成识别。');
  void analyzeAlbum(req.room);
  res.sendStatus(202);
});

function armTimer(room) {
  clearTimeout(timers.get(room.code));
  timers.delete(room.code);
  const game = room.game;
  if (!game || game.phase === 'ended') return;
  const isBot = room.players.find((player) => player.id === game.players[game.turn])?.bot;
  const remaining = game.deadline - Date.now();
  const timeout = setTimeout(() => {
    const moved = isBot ? takeBotTurn(game) : takeTimedTurn(game);
    if (moved) updateGame(room);
    else armTimer(room);
  }, Math.max(1, isBot ? Math.min(remaining, BOT_TURN_DELAY) : remaining));
  timers.set(room.code, timeout);
}

function updateGame(room) {
  if (room.game.phase === 'ended') {
    room.status = 'ended';
    const visible = new Set(room.game.events.flatMap((entry) => [entry.cardId, entry.previousReference]).filter(Boolean));
    visible.add(room.game.referenceId);
    const store = db.prepare('INSERT OR IGNORE INTO exposure VALUES (?)');
    for (const id of visible) {
      const photo = room.photos.find((entry) => entry.id === room.game.cards[id]?.photoId);
      if (photo) store.run(photo.hash);
    }
  }
  changed(room);
  armTimer(room);
}

io.use((socket, next) => {
  try {
    socket.data.session = authenticate(socket.handshake.auth.code, socket.handshake.auth.token);
    next();
  } catch (error) { next(error); }
});

io.on('connection', (socket) => {
  const { room, player } = socket.data.session;
  const key = `${room.code}:${player.id}`;
  const connections = sockets.get(key) ?? new Set();
  connections.add(socket);
  sockets.set(key, connections);
  broadcast(room);
  socket.on('disconnect', () => {
    connections.delete(socket);
    if (!connections.size) sockets.delete(key);
    broadcast(room);
  });

  socket.on('ready', (callback) => {
    if (typeof callback !== 'function') return;
    if (room.game) return callback?.({ error: '本局已开始。' });
    player.ready = !player.ready;
    changed(room);
    callback?.({ ok: true });
  });

  socket.on('start', (callback) => {
    if (typeof callback !== 'function') return;
    try {
      if (room.host !== player.id) throw new Error('只有房主可以开局。');
      if (room.status !== 'ready' || room.game) throw new Error('请先准备好本局牌库。');
      if (room.players.length !== room.capacity || room.players.some((member) =>
        !member.ready || !connected(room, member))) throw new Error(`需要 ${room.capacity} 人在线并准备。`);
      room.game = createGame(room.players.map((member) => member.id), room.cards);
      room.gameId = randomUUID();
      room.status = 'playing';
      updateGame(room);
      callback?.({ ok: true });
    } catch (error) { callback?.({ error: error.message }); }
  });

  socket.on('action', (data, callback) => {
    if (typeof callback !== 'function') return;
    try {
      if (!data || typeof data.id !== 'string' || data.id.length > 90) throw new Error('操作编号无效。');
      const actionKey = `${player.id}:${data.id}`;
      if (Object.hasOwn(room.actions, actionKey)) return callback?.({ ok: true, duplicate: true });
      if (room.status !== 'playing' || data.version !== room.version) throw new Error('牌桌状态已更新，请重试。');
      if (Date.now() >= room.game.deadline) {
        if (takeTimedTurn(room.game)) updateGame(room);
        throw new Error('该回合已超时。');
      }
      act(room.game, player.id, data);
      room.actions[actionKey] = true;
      updateGame(room);
      callback?.({ ok: true });
    } catch (error) { callback?.({ error: error.message }); }
  });
});

const dist = resolve('dist');
const web = fileURLToPath(new URL('../web/', import.meta.url));
app.use(express.static(existsSync(join(dist, 'index.html')) ? dist : web));

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  res.status(400).json({ error: error.message });
});

for (const room of rooms.values()) {
  if (resumeRedPacketTurn(room.game)) changed(room);
  if (room.status === 'ready' && !room.game && room.cards?.length !== DECK_SIZE) {
    invalidateDeck(room);
    room.error = `每局现在需要 ${NORMAL_CARDS} 张不同照片，请补充相册后重新组牌。`;
    save(room);
  }
  if (room.status === 'preparing') {
    room.status = 'lobby';
    room.error = '上次组牌任务被中断，请重新开始。';
    save(room);
  }
  if (room.analysis?.status === 'working') {
    room.analysis = { ...room.analysis, status: 'failed', message: '上次照片识别被中断，可以重试。' };
    save(room);
  }
  armTimer(room);
}

const port = Number(process.env.PORT ?? 3000);
const bindHost = process.env.MEMORY_HOST ?? '0.0.0.0';
http.listen(port, bindHost, () => {
  const bound = http.address().port;
  console.log(`MemoryChain listening on http://localhost:${bound}`);
  if (bindHost === '0.0.0.0') {
    for (const address of lanAddresses) console.log(`LAN: http://${address}:${bound}`);
  }
});
