import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import sharp from 'sharp';
import { io } from 'socket.io-client';
import { VISION_CACHE_SCHEMA } from '../server/album.js';
import { DECK_SIZE, HAND_SIZE, NORMAL_CARDS } from '../server/game.js';

async function until(check, message, limit = 8000) {
  const expires = Date.now() + limit;
  do {
    const result = await check();
    if (result) return result;
    await wait(25);
  } while (Date.now() < expires);
  assert.fail(message);
}

function request(base, method, path, body, auth) {
  const form = body instanceof FormData;
  return fetch(`${base}${path}`, { method,
    headers: { ...(body && !form && { 'Content-Type': 'application/json' }), ...(auth && { Authorization: `Bearer ${auth}` }) },
    body: body && (form ? body : JSON.stringify(body)),
  });
}

async function fixturePhoto(index) {
  const width = 200;
  const height = 190;
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const position = (y * width + x) * 3;
    data[position] = ((x >> 2) * 17 + y * index) % 256;
    data[position + 1] = ((y >> 2) * 49 + x * index) % 256;
    data[position + 2] = (x * 53 + y * (index + 1)) % 256;
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).jpeg().toBuffer();
}

async function connect(base, credentials, tracked) {
  const socket = io(base, { auth: credentials, transports: ['websocket'], reconnection: false });
  const client = { credentials, socket };
  tracked.push(client);
  socket.on('state', (state) => { client.view = state; });
  await until(() => client.view, '未收到房间快照');
  return client;
}

function uploadAlbum(base, path, token, assets) {
  const form = new FormData();
  assets.forEach((asset, index) => form.append('photos', new Blob([asset], { type: 'image/jpeg' }), `照片${index}.jpg`));
  return request(base, 'POST', `${path}/photos`, form, token);
}

test('3、4、5 人对局均支持上传、识别、组牌、重连和结算', { timeout: 90_000 }, async (context) => {
  const storage = await mkdtemp(join(tmpdir(), 'memory-chain-test-'));
  const browserClients = [];
  const visionSources = { MEMORY_SIGLIP_MODEL: 'fixture-semantic-model', MEMORY_DINO_MODEL: 'fixture-visual-model' };
  let output = '';
  const server = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: '0', MEMORY_DATA_DIR: storage, ...visionSources },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (message) => { output += message; });
  server.stderr.on('data', (message) => { output += message; });
  context.after(async () => {
    for (const client of browserClients) client.socket.disconnect();
    if (server.exitCode === null) await new Promise((resolve) => { server.on('close', resolve); server.kill(); });
    await rm(storage, { recursive: true, force: true, maxRetries: 3 });
  });
  const base = await until(() => output.match(/http:\/\/localhost:\d+/)?.[0], '本地服务未启动');
  const assets = await Promise.all(Array.from({ length: NORMAL_CARDS }, (_, index) => fixturePhoto(index)));
  const modelTags = { place: ['海边'], event: ['旅行'] };
  const cacheDatabase = new DatabaseSync(join(storage, 'rooms.sqlite'));
  try {
    const record = cacheDatabase.prepare('INSERT INTO vision VALUES (?, ?)');
    for (const asset of assets) {
      const normalized = await sharp(asset).rotate().resize({ width: 1500, height: 1500, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 86 }).toBuffer();
      const hash = createHash('sha256').update(normalized).digest('hex');
      const key = [VISION_CACHE_SCHEMA, ...Object.values(visionSources), hash].join(':');
      record.run(key, JSON.stringify({ tags: modelTags }));
    }
  } finally {
    cacheDatabase.close();
  }
  for (const capacity of [3, 4, 5]) {
    const response = await request(base, 'POST', '/api/rooms', { name: '房主', capacity, theme: `${capacity} 人测试` });
    assert.equal(response.status, 201);
    const owner = await response.json();
    const path = `/api/rooms/${owner.code}`;
    const clients = [await connect(base, owner, browserClients)];
    for (let index = 1; index < capacity; index++) {
      const joined = await request(base, 'POST', `${path}/join`, { name: `玩家 ${index + 1}` });
      assert.equal(joined.status, 201);
      clients.push(await connect(base, await joined.json(), browserClients));
    }
    assert.equal((await request(base, 'POST', `${path}/join`, { name: '额外玩家' })).status, 400);
    const uploaded = await uploadAlbum(base, path, owner.token, assets);
    assert.equal(uploaded.status, 200);
    const album = await uploaded.json();
    assert.equal(album.added.length, NORMAL_CARDS, JSON.stringify(album.rejected));
    await until(() => clients[0].view.analysis?.status === 'ready', '导入后未自动加载识别结果');
    assert.equal(clients[0].view.photos[0].title, '照片0');
    for (const photo of clients[0].view.photos) {
      assert.deepEqual(photo.tags, { person: [], ...modelTags });
      assert.equal(photo.manual, undefined);
    }
    assert.equal((await request(base, 'POST', `${path}/prepare`, null, owner.token)).status, 202);
    await until(() => clients[0].view.status === 'ready', '已确认的相册未生成牌库');
    assert.equal(clients[0].view.capacity, capacity);
    assert.match((await clients[0].socket.emitWithAck('start')).error, /在线并准备/);
    for (const client of clients) assert.equal((await client.socket.emitWithAck('ready')).ok, true);
    assert.equal((await clients[0].socket.emitWithAck('start')).ok, true);
    await until(() => clients.every(({ view }) => view.game?.hand.length === HAND_SIZE), '未给全部玩家发牌');
    const first = clients[0].view;
    assert.equal(first.game.deckCount, DECK_SIZE - 1 - HAND_SIZE * capacity);
    const target = clients.at(-1);
    const privateIds = new Set(clients[1].view.game.hand.map((card) => card.photoId));
    const hidden = target === clients[1] ? null : target.view.game.hand.find((card) => card.type === 'normal' && !privateIds.has(card.photoId));
    assert.ok(hidden);
    assert.equal((await request(base, 'GET', hidden.image, null, clients[1].credentials.token)).status, 404);
    assert.equal((await request(base, 'GET', hidden.image, null, target.credentials.token)).status, 200);
    const expectedHand = target.view.game.hand.map((card) => card.id);
    target.socket.disconnect();
    await until(() => clients[0].view.players.at(-1).connected === false, '断线状态未同步');
    clients[capacity - 1] = await connect(base, target.credentials, browserClients);
    assert.deepEqual(clients.at(-1).view.game.hand.map((card) => card.id), expectedHand);

    let firstAction;
    for (let turn = 0; turn < 100; turn++) {
      const observed = clients[0].view;
      if (observed.game.phase === 'ended') break;
      const active = clients.find((client) => client.credentials.playerId === observed.game.turn);
      await until(() => active.view.version >= observed.version, '私人状态版本未同步');
      const state = active.view;
      const action = { id: `move-${turn}`, version: state.version };
      const candidate = state.game.legal.map((id) => state.game.hand.find((card) => card.id === id));
      const card = candidate.find((item) => item.type === 'normal') ?? candidate[0];
      if (card) {
        Object.assign(action, { type: 'play', cardId: card.id });
        if (card.type === 'wild') Object.assign(action, state.game.wildChoices[0]);
      } else action.type = state.game.phase === 'bonus' ? 'end' : 'draw';
      const result = await active.socket.emitWithAck('action', action);
      assert.equal(result.ok, true, result.error);
      if (!firstAction) {
        firstAction = action;
        assert.deepEqual(await active.socket.emitWithAck('action', action), { ok: true, duplicate: true });
      }
      await until(() => clients[0].view.version > observed.version, '新回合未同步');
    }
    assert.equal(clients[0].view.game.phase, 'ended');
    assert.ok(clients[0].view.game.winners.length >= 1);
    await until(() => clients.every(({ view }) => view.status === 'ended'), '结算没有同步到所有玩家');
    const final = clients[0].view;
    assert.ok(clients.every(({ view }) => JSON.stringify(view.game.winners) === JSON.stringify(final.game.winners)));
    assert.equal(final.video, undefined);
    assert.equal((await request(base, 'GET', `${path}/video`, null, owner.token)).status, 404);
    assert.equal((await request(base, 'POST', `${path}/video`, null, owner.token)).status, 404);
    const persisted = new DatabaseSync(join(storage, 'rooms.sqlite'), { readOnly: true });
    try {
      const { payload } = persisted.prepare('SELECT payload FROM rooms WHERE code = ?').get(owner.code);
      assert.equal(JSON.parse(payload).status, 'ended');
      assert.ok(persisted.prepare('SELECT COUNT(*) AS total FROM exposure').get().total > 0);
    } finally {
      persisted.close();
    }
  }
  await context.test('房主可管理人机席位，并单人开局和两位人机完成对局', async () => {
    assert.equal((await request(base, 'POST', '/api/rooms', { name: '房主', capacity: 3, botCount: 3 })).status, 400);
    const created = await request(base, 'POST', '/api/rooms', { name: '房主', capacity: 3, botCount: 2 });
    assert.equal(created.status, 201);
    const owner = await created.json();
    const path = `/api/rooms/${owner.code}`;
    const client = await connect(base, owner, browserClients);
    const initialBots = client.view.players.filter(({ bot }) => bot);
    assert.equal(initialBots.length, 2);
    assert.ok(initialBots.every(({ connected, ready }) => connected && ready));
    assert.equal(await request(base, 'GET', path).then(({ status }) => status), 401);
    assert.equal(await request(base, 'POST', `${path}/join`, { name: '访客' }).then(({ status }) => status), 400);
    assert.equal(await request(base, 'PATCH', `${path}/bots`, { count: 1 }, owner.token).then(({ status }) => status), 204);
    await until(() => client.view.players.length === 2, '未腾出席位');
    assert.equal(client.view.players.find(({ bot }) => bot).id, initialBots[0].id);
    const joined = await request(base, 'POST', `${path}/join`, { name: '访客' });
    assert.equal(joined.status, 201);
    const guest = await joined.json();
    assert.equal(await request(base, 'PATCH', `${path}/bots`, { count: 0 }, guest.token).then(({ status }) => status), 403);
    assert.equal(await request(base, 'PATCH', `${path}/bots`, { count: 2 }, owner.token).then(({ status }) => status), 400);

    const solo = await request(base, 'POST', '/api/rooms', { name: '单人房主', capacity: 3 });
    assert.equal(solo.status, 201);
    const soloOwner = await solo.json();
    const soloPath = `/api/rooms/${soloOwner.code}`;
    const human = await connect(base, soloOwner, browserClients);
    assert.equal(await request(base, 'PATCH', `${soloPath}/bots`, { count: 2 }, soloOwner.token).then(({ status }) => status), 204);
    await until(() => human.view.players.length === 3, '人机未入座');
    const botIds = human.view.players.filter(({ bot }) => bot).map(({ id }) => id);
    assert.equal((await uploadAlbum(base, soloPath, soloOwner.token, assets)).status, 200);
    await until(() => human.view.analysis?.status === 'ready', '识别未结束');
    assert.equal((await request(base, 'POST', `${soloPath}/prepare`, null, soloOwner.token)).status, 202);
    await until(() => human.view.status === 'ready', '牌库未准备好');
    assert.match((await human.socket.emitWithAck('start')).error, /在线并准备/);
    assert.equal((await human.socket.emitWithAck('ready')).ok, true);
    assert.equal((await human.socket.emitWithAck('start')).ok, true);
    assert.equal(await request(base, 'PATCH', `${soloPath}/bots`, { count: 0 }, soloOwner.token).then(({ status }) => status), 400);

    for (let step = 0; step < 30; step++) {
      const state = await until(() => (human.view.game?.phase === 'ended' || human.view.game?.turn === soloOwner.playerId) && human.view,
        '人机未按时完成回合');
      if (state.game.phase === 'ended') break;
      const { game, version } = state;
      const card = game.hand.find((entry) => entry.type === 'normal' && game.legal.includes(entry.id)) ??
        game.hand.find((entry) => game.legal.includes(entry.id));
      const details = card ? { type: 'play', cardId: card.id, ...(card.type === 'wild' ? game.wildChoices[0] : {}) }
        : { type: game.phase === 'bonus' ? 'end' : 'draw' };
      const result = await human.socket.emitWithAck('action', { ...details, id: `solo-${step}`, version });
      assert.equal(result.ok, true, result.error);
      await until(() => human.view.version > version, '对局状态未更新');
    }
    assert.equal(human.view.game.phase, 'ended');
    assert.ok(botIds.every((id) => human.view.game.events.some((event) => event.playerId === id && event.type === 'PLAY')));
  });
});
