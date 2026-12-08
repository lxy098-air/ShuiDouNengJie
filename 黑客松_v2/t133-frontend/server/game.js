export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const HAND_SIZE = 6;
export const NORMAL_CARDS = 52;
export const DECK_SIZE = NORMAL_CARDS + 4;
export const TURN_MS = 20_000;
export const CATEGORIES = { person: '人物', place: '地点／场景', event: '事件' };
const RED_PACKET_DRAW = 2;

export function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

export function matches(first, second) {
  return Object.fromEntries(Object.keys(CATEGORIES).flatMap((category) => {
    const shared = (first[category] ?? []).filter((label) => second[category]?.includes(label));
    return shared.length ? [[category, shared]] : [];
  }));
}

export function createGame(playerIds, cards, now = Date.now()) {
  if (playerIds.length < MIN_PLAYERS || playerIds.length > MAX_PLAYERS) {
    throw new Error('需要 3–5 名玩家才能开局。');
  }
  const ordinary = cards.filter((card) => card.type === 'normal');
  const special = cards.filter((card) => card.type !== 'normal');
  if (cards.length !== DECK_SIZE || ordinary.length !== NORMAL_CARDS ||
      new Set(ordinary.map(({ photoId }) => photoId)).size !== NORMAL_CARDS) {
    throw new Error(`牌库需要 ${NORMAL_CARDS} 张不同照片牌和 4 张功能牌。`);
  }
  const openings = shuffle(ordinary).map((reference) => ({
    reference,
    matching: ordinary.filter((card) => card.id !== reference.id && Object.keys(matches(card.tags, reference.tags)).length),
  }));
  const normalSlots = (opening) => Math.min(opening.matching.length, playerIds.length);
  openings.sort((first, second) => normalSlots(second) - normalSlots(first));
  const { reference, matching } = openings[0];
  const reserved = shuffle(matching).slice(0, playerIds.length);
  const specialNeeded = playerIds.length - reserved.length;
  if (specialNeeded > special.length) throw new Error('没有找到能让每位玩家都拥有至少一张可出手牌的开局照片。');

  const functionCards = shuffle(special);
  const stockSpecial = specialNeeded < functionCards.length ? functionCards.pop() : null;
  const dealt = shuffle([...reserved, ...functionCards.splice(0, specialNeeded)]).map((card) => [card]);
  const recipients = shuffle(dealt.filter(([card]) => card.type === 'normal'));
  for (const [index, card] of functionCards.entries()) recipients[index].push(card);

  const reservedIds = new Set(reserved.map(({ id }) => id));
  const pile = shuffle(ordinary.filter(({ id }) => id !== reference.id && !reservedIds.has(id)));
  for (const hand of dealt) hand.push(...pile.splice(0, HAND_SIZE - hand.length));
  if (stockSpecial) pile.push(stockSpecial);

  return {
    cards: Object.fromEntries(cards.map((card) => [card.id, card])),
    players: playerIds,
    hands: Object.fromEntries(playerIds.map((id, index) => [id, shuffle(dealt[index]).map((card) => card.id)])),
    deck: shuffle(pile).map((card) => card.id), discard: [],
    referenceId: reference.id, condition: reference.tags, wild: false,
    turn: 0, phase: 'turn', deadline: now + TURN_MS, blocked: 0, winners: [], events: [],
  };
}

export function legalCards(game, id) {
  if (game.phase === 'ended' || game.players[game.turn] !== id) return [];
  return game.hands[id].filter((cardId) => {
    const card = game.cards[cardId];
    return card.type === 'normal'
      ? Object.keys(matches(card.tags, game.condition)).length > 0
      : game.phase === 'turn';
  });
}

export function wildChoices(game) {
  const labels = new Map();
  for (const card of Object.values(game.cards)) {
    if (card.type !== 'normal' || card.id === game.referenceId) continue;
    for (const category of Object.keys(CATEGORIES)) {
      for (const label of card.tags[category] ?? []) {
        const key = JSON.stringify([category, label]);
        const entry = labels.get(key) ?? { category, label, count: 0 };
        entry.count++;
        labels.set(key, entry);
      }
    }
  }
  return [...labels.values()].sort((first, second) => second.count - first.count || first.label.localeCompare(second.label, 'zh'));
}

function event(game, type, fields = {}) {
  game.events.push({ seq: game.events.length + 1, type, ...fields });
}

function nextTurn(game, now, offset = 1) {
  game.turn = (game.turn + offset) % game.players.length;
  game.phase = 'turn';
  game.deadline = now + TURN_MS;
}

function draw(game, id, count) {
  let drawn = 0;
  while (drawn < count) {
    if (!game.deck.length && game.discard.length) {
      // Draw uses pop(), so the oldest discarded card belongs at the end.
      game.deck = game.discard.toReversed();
      game.discard = [];
      event(game, 'RECYCLE');
    }
    if (!game.deck.length) break;
    game.hands[id].push(game.deck.pop());
    drawn++;
  }
  return drawn;
}

export function resumeRedPacketTurn(game, now = Date.now()) {
  if (game?.phase !== 'penalty') return false;
  const previous = game.events.findLast(({ type }) => type === 'RED_PACKET');
  const nextPlayer = game.players[game.turn];
  const count = draw(game, nextPlayer, RED_PACKET_DRAW);
  game.discard.push(...(game.pendingRedPackets ?? []));
  delete game.pendingRedPackets;
  event(game, 'DRAW_TWO', { playerId: previous?.playerId, nextPlayer, count });
  nextTurn(game, now);
  return true;
}

function finish(game, winners, reason) {
  game.winners = winners;
  game.phase = 'ended';
  game.deadline = null;
  event(game, 'WIN', { winners, reason });
}

export function act(game, id, action, now = Date.now()) {
  if (game.phase === 'ended' || game.players[game.turn] !== id) throw new Error('现在不是你的回合。');
  if (action.type === 'end') {
    if (game.phase !== 'bonus') throw new Error('当前没有追加出牌机会。');
    nextTurn(game, now);
    return;
  }
  const legal = legalCards(game, id);
  if (action.type === 'draw') {
    if (game.phase !== 'turn' || legal.length) throw new Error('只有普通回合无牌可出时才可摸牌。');
    const count = draw(game, id, 1);
    event(game, 'DRAW', { playerId: id, count });
    game.blocked = count ? 0 : game.blocked + 1;
    if (game.blocked >= game.players.length) {
      const minimum = Math.min(...game.players.map((player) => game.hands[player].length));
      finish(game, game.players.filter((player) => game.hands[player].length === minimum), 'stalemate');
    } else nextTurn(game, now);
    return;
  }
  if (action.type !== 'play' || !legal.includes(action.cardId)) throw new Error('这张牌当前不可出。');

  const card = game.cards[action.cardId];
  const wasBonus = game.phase === 'bonus';
  const previousReference = game.referenceId;
  const matched = card.type === 'normal' ? matches(card.tags, game.condition) : {};
  const combo = !wasBonus && !game.wild && Object.keys(matched).length >= 2;
  if (card.type === 'wild' && !wildChoices(game).some(({ category, label }) =>
    category === action.category && label === action.label)) throw new Error('请选择牌库已有的可用标签。');

  game.hands[id] = game.hands[id].filter((cardId) => cardId !== card.id);
  game.blocked = 0;
  event(game, 'PLAY', { playerId: id, cardId: card.id, previousReference, matched, wasBonus });
  if (game.hands[id].length === 1) event(game, 'LAST_CARD', { playerId: id });
  let offset = 1;
  if (card.type === 'normal') {
    game.discard.push(previousReference);
    game.referenceId = card.id;
    game.condition = card.tags;
    game.wild = false;
  } else if (card.type === 'draw') {
    const nextPlayer = game.players[(game.turn + 1) % game.players.length];
    const count = draw(game, nextPlayer, RED_PACKET_DRAW);
    game.discard.push(card.id);
    event(game, 'DRAW_TWO', { playerId: id, nextPlayer, count });
    offset = 2;
  } else {
    game.discard.push(card.id);
    game.condition = { [action.category]: [action.label] };
    game.wild = true;
    event(game, 'WILD', { playerId: id, category: action.category, label: action.label });
  }

  if (!game.hands[id].length) {
    finish(game, [id], 'empty_hand');
    return;
  }
  if (combo) {
    event(game, 'COMBO', { playerId: id, cardId: card.id, previousReference, matched });
    game.phase = 'bonus';
    game.deadline = now + TURN_MS;
    if (legalCards(game, id).length) return;
  }
  nextTurn(game, now, offset);
}

function playAutomaticCard(game, id, cardId, now) {
  if (!cardId) {
    act(game, id, { type: game.phase === 'bonus' ? 'end' : 'draw' }, now);
    return;
  }
  const wild = game.cards[cardId].type === 'wild' ? wildChoices(game)[0] : undefined;
  act(game, id, { type: 'play', cardId, ...wild }, now);
}

export function takeBotTurn(game, now = Date.now()) {
  if (game.phase === 'ended') return false;
  const id = game.players[game.turn];
  const legal = legalCards(game, id);
  const ordinary = legal.filter((cardId) => game.cards[cardId].type === 'normal');
  const next = game.players[(game.turn + 1) % game.players.length];
  const redPacket = game.hands[next].length <= 2 && legal.find((cardId) => game.cards[cardId].type === 'draw');
  const combo = game.phase === 'turn' && !game.wild && ordinary.find((cardId) =>
    Object.keys(matches(game.cards[cardId].tags, game.condition)).length >= 2);
  playAutomaticCard(game, id, redPacket || combo || ordinary[0] || legal[0], now);
  return true;
}

export function takeTimedTurn(game, now = Date.now()) {
  if (game.phase === 'ended' || game.deadline > now) return false;
  const id = game.players[game.turn];
  const legal = game.phase === 'bonus' ? [] : legalCards(game, id);
  const cardId = legal.find((candidate) => game.cards[candidate].type === 'normal') ?? legal[0];
  playAutomaticCard(game, id, cardId, now);
  return true;
}
