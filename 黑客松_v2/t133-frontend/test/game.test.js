import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createGame, DECK_SIZE, HAND_SIZE, legalCards, matches, NORMAL_CARDS, resumeRedPacketTurn, takeBotTurn, takeTimedTurn, TURN_MS, wildChoices } from '../server/game.js';
import { availableTags, manualTags, prepareDeck } from '../server/album.js';

const tags = { person: ['小王', '小林'], place: ['海边'], event: ['旅行'] };
const names = ['A', 'B', 'C', 'D', 'E'];
const cards = Array.from({ length: DECK_SIZE }, (_, index) => ({
  id: String(index), photoId: String(index), tags,
  type: index === 32 || index === 33 ? 'draw' : index === 34 || index === 35 ? 'wild' : 'normal',
}));

for (const size of [3, 4, 5]) {
  test(`${size} 人各发六张，普通牌可接，功能牌分散`, () => {
    const seats = names.slice(0, size);
    const game = createGame(seats, cards, 0);
    assert.equal(game.deck.length, DECK_SIZE - 1 - size * HAND_SIZE);
    assert.equal(new Set([...Object.values(game.hands).flat(), ...game.deck, game.referenceId]).size, DECK_SIZE);
    assert.equal(new Set(Object.values(game.cards).filter(({ type }) => type === 'normal').map(({ photoId }) => photoId)).size, NORMAL_CARDS);
    assert.ok(seats.every((seat) => game.hands[seat].length === 6));
    assert.equal(game.deck.filter((id) => game.cards[id].type !== 'normal').length, 1);
    for (const [index, seat] of seats.entries()) {
      game.turn = index;
      assert.ok(legalCards(game, seat).some((id) => game.cards[id].type === 'normal'));
      assert.ok(game.hands[seat].filter((id) => game.cards[id].type !== 'normal').length <= 1);
    }
  });
}

test('照片只有两个相邻接点时，五人仍能开局', () => {
  const sparse = cards.filter(({ type }) => type === 'normal').map((card, index) => ({
    ...card, tags: { event: [String(index), String((index + 1) % NORMAL_CARDS)] },
  })).concat(cards.filter(({ type }) => type !== 'normal'));
  const game = createGame(names, sparse, 0);
  assert.equal(game.deck.length, DECK_SIZE - 1 - names.length * HAND_SIZE);
  for (const [index, seat] of names.entries()) {
    game.turn = index;
    assert.ok(legalCards(game, seat).length >= 1);
  }
});

test('红包强制下家摸两张并跳过，持有红包也不能反制', () => {
  const game = createGame(['A', 'B', 'C'], cards, 0);
  const condition = { event: ['旅行'] };
  Object.assign(game, {
    turn: 2, referenceId: '0', condition, wild: true, hands: { A: ['33', '2', '34'], B: ['3', '4'], C: ['32', '5'] },
    deck: ['6'], discard: ['7'],
  });
  act(game, 'C', { type: 'play', cardId: '32' }, 1);
  assert.equal(game.phase, 'turn');
  assert.equal(game.players[game.turn], 'B');
  assert.equal(game.referenceId, '0');
  assert.equal(game.condition, condition);
  assert.equal(game.wild, true);
  assert.deepEqual(game.hands.A, ['33', '2', '34', '6', '7']);
  assert.deepEqual(legalCards(game, 'A'), []);
  assert.throws(() => act(game, 'A', { type: 'play', cardId: '33' }, 1), /不是你的回合/);
  assert.deepEqual(game.discard, ['32']);
  assert.equal(game.events.filter(({ type }) => type === 'RECYCLE').length, 1);
  assert.deepEqual(game.events.at(-1), { seq: game.events.length, type: 'DRAW_TWO', playerId: 'C', nextPlayer: 'A', count: 2 });
});

test('恢复旧的待反制状态时只结算一次，并在牌量不足时摸实际张数', () => {
  const game = createGame(['A', 'B', 'C'], cards, 0);
  Object.assign(game, { turn: 1, phase: 'penalty', hands: { A: ['1'], B: ['33','2'], C: ['3','4'] }, deck: ['5'], discard: [],
    pendingRedPackets: ['32'], events: [{ seq: 1, type: 'RED_PACKET', playerId: 'A', nextPlayer: 'B', count: 2 }] });
  assert.ok(resumeRedPacketTurn(game, 20));
  assert.equal(resumeRedPacketTurn(game, 21), false);
  assert.deepEqual(game.hands.B, ['33','2','5']);
  assert.deepEqual(game.discard, ['32']);
  assert.equal(game.events.at(-1).count, 1);
  assert.equal(game.players[game.turn], 'C');
});

test('摸完原牌堆后按离桌顺序摸回旧牌，所有牌耗尽后按手牌数量结算', () => {
  const seats = ['A', 'B', 'C'];
  const game = createGame(seats, cards, 0);
  Object.assign(game, { deck: ['4'], discard: ['5', '6', '7'], referenceId: '0', condition: { event: ['不同的事件'] },
    hands: { A: ['1'], B: ['2'], C: ['3'] } });
  act(game, 'A', { type: 'draw' }, 1);
  act(game, 'B', { type: 'draw' }, 2);
  act(game, 'C', { type: 'draw' }, 3);
  act(game, 'A', { type: 'draw' }, 4);
  assert.deepEqual(game.hands, { A: ['1','4','7'], B: ['2','5'], C: ['3','6'] });
  assert.equal(game.referenceId, '0');
  assert.deepEqual(game.events.map(({ type }) => type), ['DRAW','RECYCLE','DRAW','DRAW','DRAW']);
  for (let index = 0; index < seats.length; index++) act(game, seats[game.turn], { type: 'draw' }, index + 5);
  assert.deepEqual(game.winners, ['B','C']);
  assert.equal(game.phase, 'ended');
});

test('暴击只计不同类别，追加结束后交棒，全家福以单标签接回三类', () => {
  const game = createGame(names, cards, 0);
  assert.deepEqual(Object.keys(matches({ person: ['小王', '小林'] }, tags)), ['person']);
  game.referenceId = '0';
  game.hands.A = ['1', '2', '32', '35', '3'];
  game.hands.B = ['34', '5'];
  game.hands.C = ['6', '7'];
  act(game, 'A', { type: 'play', cardId: '1' }, 10);
  assert.equal(game.phase, 'bonus');
  assert.equal(game.referenceId, '1');
  assert.deepEqual(legalCards(game, 'A'), ['2', '3']);
  assert.throws(() => act(game, 'A', { type: 'play', cardId: '32' }, 11), /不可出/);
  assert.throws(() => act(game, 'A', { type: 'play', cardId: '35', category: 'place', label: '海边' }, 11), /不可出/);
  assert.throws(() => act(game, 'A', { type: 'draw' }, 11));
  act(game, 'A', { type: 'play', cardId: '2' }, 12);
  assert.equal(game.phase, 'turn');
  assert.equal(game.players[game.turn], 'B');
  act(game, 'B', { type: 'play', cardId: '34', category: 'event', label: '旅行' }, 13);
  assert.deepEqual(game.condition, { event: ['旅行'] });
  act(game, 'C', { type: 'play', cardId: '6' }, 14);
  assert.deepEqual(game.condition, tags);
  assert.equal(game.players[game.turn], 'D');
  assert.equal(game.events.filter((entry) => entry.type === 'COMBO').length, 1);
});

test('暴击可以主动结束，也会在没有合法普通牌时自动交棒', () => {
  for (const withExtra of [true, false]) {
    const game = createGame(names, cards, 0);
    game.hands.A = withExtra ? ['1','2','32'] : ['1','32','34'];
    act(game, 'A', { type: 'play', cardId: '1' }, 1);
    if (withExtra) {
      assert.equal(game.phase, 'bonus');
      act(game, 'A', { type: 'end' }, 2);
      assert.ok(game.hands.A.includes('2'));
    }
    assert.equal(game.phase, 'turn');
    assert.equal(game.players[game.turn], 'B');
  }
});

test('全家福排除只在当前照片上的标签，指定条件可跨功能牌保留', () => {
  const game = createGame(names, cards, 0);
  game.referenceId = '0';
  game.cards['0'] = { ...game.cards['0'], tags: { event: ['仅桌面'] } };
  game.hands.A = ['34','1'];
  game.hands.B = ['32','2'];
  game.hands.C = ['3','4'];
  game.hands.D = ['5','6'];
  assert.ok(!wildChoices(game).some(({ label }) => label === '仅桌面'));
  assert.throws(() => act(game, 'A', { type: 'play', cardId: '34', category: 'event', label: '仅桌面' }, 1));
  act(game, 'A', { type: 'play', cardId: '34', category: 'event', label: '旅行' }, 2);
  act(game, 'B', { type: 'play', cardId: '32' }, 3);
  assert.deepEqual(game.condition, { event: ['旅行'] });
  assert.equal(game.wild, true);
  assert.equal(game.players[game.turn], 'D');
  act(game, 'D', { type: 'play', cardId: '5' }, 4);
  assert.deepEqual(game.condition, tags);
  assert.equal(game.wild, false);
  assert.equal(game.phase, 'turn');
});

test('超时自动出牌，暴击超时只结束追加', () => {
  const game = createGame(names, cards, 0);
  game.hands.A = ['32', '1', '2'];
  assert.equal(takeTimedTurn(game, TURN_MS - 1), false);
  assert.equal(takeTimedTurn(game, TURN_MS), true);
  assert.equal(game.referenceId, '1');
  assert.equal(game.phase, 'bonus');
  assert.equal(takeTimedTurn(game, 2 * TURN_MS), true);
  assert.equal(game.players[game.turn], 'B');
  assert.deepEqual(game.hands.A, ['32', '2']);
});

test('人机优先接出暴击，并在追加回合出普通牌', () => {
  const game = createGame(names, cards, 0);
  game.referenceId = '0';
  game.hands.A = ['1', '2', '32'];
  game.cards['1'] = { ...game.cards['1'], tags: { event: ['旅行'] } };
  assert.ok(takeBotTurn(game, 1));
  assert.equal(game.referenceId, '2');
  assert.equal(game.phase, 'bonus');
  assert.ok(takeBotTurn(game, 2));
  assert.equal(game.referenceId, '1');
  assert.deepEqual(game.hands.A, ['32']);
  assert.equal(game.players[game.turn], 'B');
  assert.equal(game.events.filter(({ type }) => type === 'COMBO').length, 1);
});

test('组牌替换孤立高优先级照片并排除模糊照片', () => {
  const photos = Array.from({ length: NORMAL_CARDS }, (_, index) => ({ id: `photo-${index}`, hash: String(index), title: `照片 ${index}`,
    manual: { person: ['同一家庭'], place: ['海边'], event: ['旅行'] } }));
  photos.push({ id: 'isolated', hash: 'isolated', manual: { event: ['露营'] } });
  photos.push({ id: 'blur', hash: 'blur', manual: { event: ['旅行'] }, blurry: true });
  const messages = [];
  const deck = prepareDeck(photos, { theme: '露营', seen: new Set(photos.slice(0, NORMAL_CARDS).map((photo) => photo.hash)),
    log: (stage, message) => messages.push({ stage, message }) });
  assert.equal(deck.length, DECK_SIZE);
  assert.equal(deck.some((card) => ['isolated', 'blur'].includes(card.photoId)), false);
  assert.ok(messages.some(({ stage }) => stage === '替换并复核'));
});

test('照片数量不能靠同一张照片凑齐', () => {
  const photos = Array.from({ length: NORMAL_CARDS - 1 }, (_, index) => ({ id: `photo-${index}`, hash: String(index), manual: tags }));
  photos.push({ ...photos[0], id: 'duplicate' });
  assert.throws(() => prepareDeck(photos, { theme: '', seen: new Set(), log: () => {} }), /只有 51 张可用照片/);
  const repeatedCards = cards.map((card) => card.id === '1' ? { ...card, photoId: cards[0].photoId } : card);
  assert.throws(() => createGame(names, repeatedCards, 0), /52 张不同照片牌/);
});

test('只确认人物时保留模型识别的地点和事件，明确标记未知时不采用模型标签', () => {
  const vision = { tags: { place: ['海边'], event: ['旅行'] } };
  assert.deepEqual(availableTags({ vision, manual: manualTags({ person: '小王', place: '', event: '' }) }), {
    person: ['小王'], place: ['海边'], event: ['旅行'],
  });
  assert.deepEqual(availableTags({ vision, manual: manualTags({ place: '未知' }) }).place, []);
});

test('相同标签的候选牌按双模型关联重排', () => {
  const tags = { place: ['室内会场'], event: ['合影'] };
  const photos = Array.from({ length: NORMAL_CARDS + 2 }, (_, index) => {
    const vector = index < 2 ? [-1, 0] : [1, 0];
    return { id: `photo-${index}`, hash: `hash-${index}`, title: `照片 ${index}`, vision: { tags, semantic: vector, visual: vector } };
  });
  const logs = [];
  const deck = prepareDeck(photos, { theme: '', seen: new Set(), log: (stage, message) => logs.push({ stage, message }) });
  assert.equal(deck.length, DECK_SIZE);
  assert.equal(deck.some((card) => ['photo-0', 'photo-1'].includes(card.photoId)), false);
  const pairs = photos.length * (photos.length - 1) / 2;
  assert.ok(logs.some(({ stage, message }) => stage === '双模型关联' && message.includes(`${pairs} 对场景关系`)));
});
