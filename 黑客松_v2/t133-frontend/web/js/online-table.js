const element = (id) => document.getElementById(id);
const categories = [
  ['person', '人物', 'p', 'condPerson'],
  ['place', '地点', 'l', 'condPlace'],
  ['event', '事件', 'e', 'condEvent'],
];
const titleOf = (card) => card.title || '照片牌';

function text(tag, content, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function overlay(id, open) {
  const node = element(id);
  node.classList.toggle('show', open);
  node.setAttribute('aria-hidden', String(!open));
}

export function createTable({ play, setImage }) {
  const table = element('gameTable');
  const hand = element('hand');
  const dialog = element('wildDialog');
  const choice = element('wildChoice');
  const status = element('status');
  const dial = element('dialCv').getContext('2d');
  const seats = ['oppDad', 'oppAunt', 'oppMom', 'oppExtra'].map((id) => {
    const seat = element(id);
    return {
      seat,
      name: seat.querySelector('.s-name'),
      subtitle: seat.querySelector('.s-sub'),
      count: seat.querySelector('.s-count span'),
    };
  });
  const cards = new Map();
  let snapshot;
  let ui;
  let wildCard;
  let dismissedBonus;
  let shownSeconds;
  let timer;

  function playerName(id) {
    return snapshot.players.find((player) => player.id === id)?.name ?? '玩家';
  }

  function eventLabel(event) {
    if (!event) return '接上人物、地点或事件相同的照片。';
    const name = playerName(event.playerId);
    switch (event.type) {
      case 'PLAY': return `${name} 打出「${titleOf(event.card)}」。`;
      case 'DRAW': return event.count ? `${name} 摸了一张牌。` : `${name} 无牌可摸，本回合跳过。`;
      case 'DRAW_TWO': return `${name} 打出红包炸弹，${playerName(event.nextPlayer)} 摸 ${event.count} 张并跳过回合。`;
      case 'WILD': return `${name} 将接牌条件改为「${event.label}」。`;
      case 'COMBO': return `${name} 触发回忆暴击。`;
      case 'LAST_CARD': return `${name} 只剩一张牌。`;
      case 'RECYCLE': return '用过的牌已按顺序回到牌堆。';
      case 'RESHUFFLE': return '用过的牌已回到牌堆。';
      default: return '';
    }
  }

  function renderSeats() {
    const mySeat = snapshot.players.findIndex((player) => player.id === snapshot.me);
    const opponents = [...snapshot.players.slice(mySeat + 1), ...snapshot.players.slice(0, mySeat)];
    seats.forEach(({ seat, name, subtitle, count }, index) => {
      const player = opponents[index];
      seat.hidden = !player;
      if (!player) return;
      seat.classList.toggle('active', player.id === snapshot.game.turn && snapshot.game.phase !== 'ended');
      name.textContent = player.name;
      name.title = player.name;
      subtitle.textContent = player.bot ? '机器人' : (player.connected ? '在线' : '离线');
      count.textContent = player.count;
    });
    element('tableZone').classList.toggle('has-extra-seat', opponents.length === 4);
  }

  function renderReference({ reference, condition, wild, events }) {
    setImage(element('bigImg'), reference.image);
    element('bigTitle').textContent = titleOf(reference);
    element('bigLine').textContent = wild ? '全家福指定了本轮接牌条件' : '';
    for (const [key, , , id] of categories) element(id).textContent = condition[key]?.join('、') || '—';
    element('bigTags').replaceChildren(...categories.map(([key, label]) => {
      const tag = text('div', '', `ana-tag ${key}`);
      tag.append(text('small', label), text('span', reference.tags[key]?.join('、') || '—'));
      return tag;
    }));
    const source = events.findLast((event) => event.type === 'PLAY' && event.cardId === reference.id);
    element('bigBy').textContent = source ? `${playerName(source.playerId)} 打出` : '开局照片';
  }

  function renderHand(game, canAct) {
    for (const [id, button] of cards) {
      if (game.hand.some((card) => card.id === id)) continue;
      button.remove();
      cards.delete(id);
    }
    const legal = new Set(game.legal);
    game.hand.forEach((card, index) => {
      let button = cards.get(card.id);
      if (!button) {
        button = text('button', '', 'hcard');
        button.type = 'button';
        button.dataset.cardId = card.id;
        const photo = text('div', '', 'l-photo');
        if (card.type === 'normal') {
          const image = document.createElement('img');
          image.alt = '';
          setImage(image, card.image);
          photo.append(image);
        } else {
          const art = text('span', card.type === 'draw' ? '🧧' : '✦', `special-card-art ${card.type}`);
          art.setAttribute('aria-hidden', 'true');
          photo.append(art);
        }
        const details = text('div', '', 'l-text');
        details.append(text('div', titleOf(card), 'h-title'), text('div', '', 'h-ana'));
        button.append(photo, details);
        button.title = card.type === 'draw' ? '下一位玩家摸两张牌并跳过回合'
          : card.type === 'wild' ? '指定下一张照片的接牌条件'
          : [titleOf(card), ...categories.flatMap(([key]) => card.tags[key] ?? [])].join(' · ');
        cards.set(card.id, button);
      }
      if (hand.children[index] !== button) hand.insertBefore(button, hand.children[index] ?? null);
      const hit = ([key]) => card.tags[key]?.some((tag) => game.condition[key]?.includes(tag));
      const combo = game.phase === 'turn' && !game.wild && categories.filter(hit).length >= 2;
      button.classList.toggle('playable', legal.has(card.id));
      button.classList.toggle('crit-ready', legal.has(card.id) && combo);
      button.classList.toggle('dim', !legal.has(card.id));
      button.disabled = !canAct || !legal.has(card.id);
      button.querySelector('.h-ana').replaceChildren(...categories.flatMap(([key, , short]) => {
        const label = card.tags[key]?.join('、');
        return label ? [text('span', label, short + (hit([key]) ? ' hit' : ''))] : [];
      }));
    });
    element('handCount').textContent = game.hand.length;
  }

  function tick() {
    const deadline = snapshot?.game.deadline;
    const remaining = deadline ? Math.max(0, Math.min(20, Math.ceil((deadline - Date.now()) / 1000))) : 0;
    if (remaining === shownSeconds) return;
    shownSeconds = remaining;
    element('timerSec').textContent = deadline ? remaining : '—';
    element('dialNum').textContent = deadline ? remaining : '—';
    element('timerNum').classList.toggle('low', Boolean(deadline && remaining <= 5));
    element('ruler').style.setProperty('--remaining', `${remaining * 5}%`);
    dial.clearRect(0, 0, 112, 112);
    if (remaining) {
      dial.beginPath();
      dial.arc(56, 56, 45, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * remaining / 20);
      dial.strokeStyle = remaining <= 5 ? '#b03a1e' : '#a97f3e';
      dial.lineWidth = 5;
      dial.stroke();
    }
  }

  function render(next, controls) {
    snapshot = next;
    ui = controls;
    const { game } = next;
    const ended = game.phase === 'ended';
    const myTurn = !ended && game.turn === next.me;
    const canAct = myTurn && ui.connected && !ui.pending;
    const bonus = myTurn && game.phase === 'bonus';
    const enteringTable = table.hidden;
    table.hidden = false;
    table.classList.add('online-table');
    element('tableRoom').textContent = `房间 ${next.code}`;
    const turn = element('turnChip');
    turn.textContent = ended ? '已结算' : myTurn ? (bonus ? '追加出牌' : '轮到你了') : `轮到 ${playerName(game.turn)}`;
    turn.classList.toggle('thinking', !myTurn);
    turn.title = turn.textContent;
    element('deckCount').textContent = game.deckCount;
    element('drawDeckN').textContent = `牌堆 ${game.deckCount}`;
    element('drawBtn').disabled = !canAct || !game.allowDraw;
    element('drawBtn').classList.toggle('glow', canAct && game.allowDraw);
    element('endBonusBtn').hidden = !bonus;
    element('endBonusBtn').disabled = !canAct;
    element('timerWrap').classList.toggle('idle', ended);
    renderSeats();
    renderReference(game);
    renderHand(game, canAct);
    status.textContent = ui.message || (!ui.connected ? '连接中断，正在重连…' : eventLabel(game.events.at(-1)));
    if (dialog.open && (!canAct || !game.legal.includes(wildCard))) dialog.close();

    const combo = game.events.findLast((event) => event.type === 'COMBO');
    const showBonus = bonus && Boolean(combo) && combo.seq !== dismissedBonus && canAct;
    if (showBonus) {
      setImage(element('critImg'), combo.card?.image);
      element('critSub').textContent = '可以再出一张符合条件的照片。';
    }
    overlay('critOverlay', showBonus);
    if (ended) {
      const names = game.winners.map(playerName).join('、');
      const title = element('winOverlay').querySelector('h2');
      title.textContent = game.winners.includes(next.me) ? '你赢了！' : '本局结束';
      element('winStats').textContent = `获胜：${names}`;
      setImage(element('winImg'), game.reference.image);
      element('againBtn').textContent = '返回大厅';
    }
    overlay('winOverlay', ended);
    tick();
    if (enteringTable) window.scrollTo(0, 0);
    if (ended) {
      clearInterval(timer);
      timer = undefined;
    } else timer ??= setInterval(tick, 200);
  }

  hand.addEventListener('click', (event) => {
    const cardId = event.target.closest('button[data-card-id]')?.dataset.cardId;
    const card = snapshot?.game.hand.find((item) => item.id === cardId);
    if (!card) return;
    if (card.type !== 'wild') return play({ type: 'play', cardId });
    wildCard = cardId;
    choice.replaceChildren(...snapshot.game.wildChoices.map(({ category, label }, index) => {
      const name = categories.find(([key]) => key === category)[1];
      return new Option(`${name} · ${label}`, index);
    }));
    dialog.showModal();
  });
  element('wildForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const match = snapshot.game.wildChoices[Number(choice.value)];
    const cardId = wildCard;
    dialog.close();
    if (match) play({ type: 'play', cardId, category: match.category, label: match.label });
  });
  element('cancelWild').addEventListener('click', () => dialog.close());
  element('drawBtn').addEventListener('click', () => play({ type: 'draw' }));
  for (const id of ['critEndBtn', 'endBonusBtn']) {
    element(id).addEventListener('click', () => {
      dismissedBonus = snapshot.game.events.findLast((event) => event.type === 'COMBO')?.seq;
      play({ type: 'end' });
    });
  }
  element('critGoBtn').addEventListener('click', () => {
    dismissedBonus = snapshot.game.events.findLast((event) => event.type === 'COMBO')?.seq;
    overlay('critOverlay', false);
  });
  element('againBtn').addEventListener('click', () => location.assign(location.pathname));
  status.setAttribute('role', 'status');
  return { render };
}
