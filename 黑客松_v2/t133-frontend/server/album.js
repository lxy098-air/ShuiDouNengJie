import { NORMAL_CARDS, matches } from './game.js';

export const VISION_CACHE_SCHEMA = 'dual-v4';

const RELATION_WEIGHTS = {
  place: { semantic: .30, visual: .50, label: .20 },
  event: { semantic: .45, visual: .15, label: .40 },
};

const aliases = new Map(Object.entries({
  沙滩: '海边', 海滩: '海边', 沙滩海边: '海边', 爬山: '登山', 山里: '山地',
  生日宴: '生日', 生日会: '生日', 家中: '家里', 旅行游玩: '旅行', 旅游: '旅行',
}));

export function decodePhotoName(value) {
  // Multipart clients commonly send UTF-8 bytes in the Latin-1 filename field.
  if (/[^\u0000-\u00ff]/u.test(value) || !/[^\u0000-\u007f]/u.test(value)) return value;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(value, 'latin1'));
  } catch {
    return value;
  }
}

export function normalizeLabel(value) {
  const label = String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, 24);
  return ['未知', '不确定', 'unknown', ''].includes(label.toLowerCase()) ? '' : aliases.get(label) ?? label;
}

export function manualTags(value) {
  const people = String(value.person ?? '').split(/[,，、]/).map(normalizeLabel).filter(Boolean);
  return {
    person: [...new Set(people)].slice(0, 8),
    ...(String(value.place ?? '').trim() && { place: [normalizeLabel(value.place)].filter(Boolean) }),
    ...(String(value.event ?? '').trim() && { event: [normalizeLabel(value.event)].filter(Boolean) }),
  };
}

export function availableTags(photo) {
  const manual = photo.manual ?? {};
  const model = photo.vision?.tags ?? {};
  return {
    person: manual.person ?? [],
    place: manual.place ?? model.place ?? [],
    event: manual.event ?? model.event ?? [],
  };
}

function connectionQuality(first, second, shared) {
  if (!first?.semantic?.length || first.semantic.length !== second?.semantic?.length ||
      !first.visual?.length || first.visual.length !== second.visual?.length) return [];
  const semantic = (1 + Math.max(-1, Math.min(1, cosine(first.semantic, second.semantic)))) / 2;
  const visual = (1 + Math.max(-1, Math.min(1, cosine(first.visual, second.visual)))) / 2;
  return Object.entries(RELATION_WEIGHTS).flatMap(([kind, weights]) => shared[kind]?.length ?
    [{ kind, score: weights.semantic * semantic + weights.visual * visual + weights.label }] : []);
}

function graphFor(photos) {
  const graph = new Map(photos.map(({ id }) => [id, new Set()]));
  const scores = new Map(photos.map(({ id }) => [id, []]));
  const relations = { place: 0, event: 0 };
  const tags = photos.map(availableTags);
  for (const [index, first] of photos.entries()) {
    for (let other = index + 1; other < photos.length; other++) {
      const second = photos[other];
      const shared = matches(tags[index], tags[other]);
      if (!Object.keys(shared).length) continue;
      graph.get(first.id).add(second.id);
      graph.get(second.id).add(first.id);
      const weights = connectionQuality(first.vision, second.vision, shared);
      if (!weights.length) continue;
      for (const { kind } of weights) relations[kind]++;
      const best = Math.max(...weights.map(({ score }) => score));
      scores.get(first.id).push(best);
      scores.get(second.id).push(best);
    }
  }
  const quality = new Map([...scores].map(([id, values]) => {
    const strongest = values.sort((first, second) => second - first).slice(0, 6);
    return [id, strongest.length ? strongest.reduce((sum, value) => sum + value, 0) / strongest.length : 0];
  }));
  return { graph, quality, relations };
}

function components(ids, graph) {
  const pending = new Set(ids);
  const groups = [];
  while (pending.size) {
    const stack = [pending.values().next().value];
    pending.delete(stack[0]);
    for (let index = 0; index < stack.length; index++) {
      for (const neighbor of graph.get(stack[index])) {
        if (pending.delete(neighbor)) stack.push(neighbor);
      }
    }
    groups.push(stack);
  }
  return groups;
}

function validate(ids, graph) {
  const selected = new Set(ids);
  const degrees = ids.map((id) => [...graph.get(id)].filter((neighbor) => selected.has(neighbor)).length);
  return {
    count: ids.length, isolated: degrees.filter((count) => count === 0).length,
    minimumNeighbors: Math.min(...degrees), components: components(ids, graph).length,
  };
}

function cosine(first, second) {
  if (!first?.length || first.length !== second?.length) return 0;
  return first.reduce((sum, value, index) => sum + value * second[index], 0);
}

function nearDuplicate(first, second) {
  if (first.hash === second.hash) return true;
  if (!first.dhash || !second.dhash) return false;
  let delta = BigInt(`0x${first.dhash}`) ^ BigInt(`0x${second.dhash}`);
  let distance = 0;
  for (; delta && distance < 5; distance++) delta &= delta - 1n;
  return distance <= 4 && cosine(first.vision?.visual, second.vision?.visual) >= 0.97;
}

export function prepareDeck(photos, { theme, seen, log }) {
  const candidates = [];
  let duplicates = 0;
  for (const photo of photos) {
    if (photo.excluded || photo.blurry) continue;
    if (candidates.some((candidate) => nearDuplicate(photo, candidate))) {
      duplicates++;
      continue;
    }
    if (Object.values(availableTags(photo)).some((values) => values.length)) candidates.push(photo);
  }
  log('筛选照片', `${photos.length} 张中有 ${candidates.length} 张可匹配，排除 ${duplicates} 张重复或近重复照片`);
  if (candidates.length < NORMAL_CARDS) throw new Error(`当前只有 ${candidates.length} 张可用照片，请补充素材或确认更多照片标签。`);

  const { graph, quality, relations } = graphFor(candidates);
  if (relations.place || relations.event) {
    log('双模型关联', `融合 SigLIP 2 语义与 DINOv2 视觉特征，对 ${relations.place} 对场景关系、${relations.event} 对事件关系重排序`);
  }
  const byId = new Map(candidates.map((photo) => [photo.id, photo]));
  const themeTerms = theme.split(/[\s、，,]+/).filter(Boolean);
  const rank = (id) => {
    const photo = byId.get(id);
    const labels = Object.values(availableTags(photo)).flat();
    const themeScore = themeTerms.some((term) => labels.some((label) => term.includes(label) || label.includes(term))) ? 3 : 0;
    return themeScore + (seen.has(photo.hash) ? 0 : 4) + Math.log1p(graph.get(id).size) + quality.get(id);
  };
  const ranked = [...graph.keys()].sort((first, second) => rank(second) - rank(first));
  const firstDraft = ranked.slice(0, NORMAL_CARDS);
  const initial = validate(firstDraft, graph);
  log('检查接牌图', `${initial.isolated} 张孤立牌，${initial.components} 个连通分组，最少 ${initial.minimumNeighbors} 个邻居`);
  let selected = firstDraft;
  const passes = (report) => report.components === 1 && report.minimumNeighbors >= 2;
  if (!passes(initial)) {
    const core = new Set(ranked);
    for (let removed = true; removed;) {
      removed = false;
      for (const id of core) {
        if ([...graph.get(id)].filter((neighbor) => core.has(neighbor)).length >= 2) continue;
        core.delete(id);
        removed = true;
      }
    }
    const groups = components(core, graph).filter((group) => group.length >= NORMAL_CARDS);
    groups.sort((left, right) => right.length - left.length);
    const group = groups[0];
    if (!group) throw new Error('照片之间缺少足够的共同标签，无法组成连通牌库。请补充同人物、场景或事件的照片。');
    for (let attempt = 0; attempt < 3; attempt++) {
      let repaired = [...group];
      while (repaired.length > NORMAL_CARDS) {
        const order = [...repaired].sort((first, second) => rank(first) - rank(second) +
          (attempt === 1 ? graph.get(second).size - graph.get(first).size : 0));
        if (attempt === 2) order.reverse();
        const drop = order.find((id) => passes(validate(repaired.filter((item) => item !== id), graph)));
        if (!drop) break;
        repaired = repaired.filter((item) => item !== drop);
      }
      const report = validate(repaired, graph);
      if (repaired.length === NORMAL_CARDS && passes(report)) {
        const replaced = firstDraft.filter((id) => !repaired.includes(id)).length;
        log('替换并复核', `第 ${attempt + 1} 轮替换 ${replaced} 张照片，${report.components} 个连通分组，最少 ${report.minimumNeighbors} 个邻居`);
        selected = repaired;
        break;
      }
      log('替换并复核', `第 ${attempt + 1} 轮未找到通过校验的 32 张组合`);
    }
    if (selected === firstDraft) throw new Error('本批照片暂时无法组成可玩牌库，请补充具有共同标签的照片。');
  }

  const normal = selected.map((id) => {
    const photo = byId.get(id);
    const tags = availableTags(photo);
    return { id: photo.id, photoId: photo.id, title: photo.title, type: 'normal', tags };
  });
  return [...normal, ...['draw', 'draw', 'wild', 'wild'].map((type, index) => ({
    id: `special-${index + 1}`, photoId: normal[index].photoId, type,
    title: type === 'draw' ? '红包炸弹' : '全家福', tags: {},
  }))];
}
