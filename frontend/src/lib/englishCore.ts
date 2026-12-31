import type { AnswerLogEntry } from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import { hashStr, SECOND_CHECK_GAP_DAYS, type RemedyQuestion } from './remedy';

/**
 * 英语区块四：排课规则（只管「今天学什么、什么时候复习、记什么」，不管界面）。
 * 单词靠默写和间隔复习：新词当天要独立拼对两次；答错先照着拼，隔几个词再考，当天拼对才算完，明天还考。
 * 家长 2026-12-31 定：答错、拖延、报错、刷新都不能换来少做（AGENTS.md Rule I）。
 * 同一天又定：区块四每天必做，内容不能单薄。一课 = 单词默写 + 连词成句 + 听写句子 + 8 道练习题，
 * 有学校英语的日子也不缩短。
 */

export interface CoreWord { id: string; en: string; zh: string; ex: string; exZh: string; /** 连词成句时也算对的语序 */ alt?: string[]; emoji?: string; week: number; day: number }
export type CoreKind = 'listen' | 'pattern' | 'read' | 'write' | 'speak' | 'order' | 'dict';
export interface CoreItem extends RemedyQuestion {
  kind: CoreKind;
  week: number;
  day: number;
  mustZh?: string;
  helpWords?: string[];
  followUp?: { promptEl: string; promptZh: string; options: string[]; answerIndex: number; expectedAnswer: string; acceptableAnswers: string[]; explanationZh: string; listen?: string; qType: RemedyQuestion['qType'] };
}
export interface CoreBank { words: CoreWord[]; items: CoreItem[]; placement: Array<RemedyQuestion & { tier4: 1 | 2 | 3 | 4 }> }

export type WordFace = 'mean' | 'hear' | 'spell';
export interface CoreSlot {
  /** 当天第几格，唯一标识 */
  i: number;
  id: string;
  k: 'new' | 'review' | CoreKind;
  face?: WordFace;
  chk?: 1 | 7;
  /** 以前做过的题，这次出它的变式 */
  alt?: 1;
  /** 答错后重考第几次 */
  again?: number;
  /** 新词当天的第二次默写 */
  rep?: 1;
  /** 重考前隔开用的别的词 */
  fill?: 1;
  /** 连错多次，先给一半字母；拼对后还要再独立拼一次 */
  help?: 1;
  /** 单词答错时他写的；刷新后还要照着拼一遍 */
  w?: string;
  r?: 'ok' | 'wrong' | 'fixed' | 'later' | 'reported' | 'saved';
  at?: number;
  sk?: 1;
  /** 写句题改了几次 */
  tries?: number;
}
export interface CoreDay { lesson: number; type: 'lesson' | 'check' | 'review'; slots: CoreSlot[]; done?: 1; /** 今天的单词背完了（必做的部分） */ words?: 1; /** 今天排不下、留给以后的题；开课时移到总状态里 */ left?: string[]; old?: 1 }
export interface EnglishCoreState {
  /** 摸底做完的日期；没有就先摸底 */
  placed?: string;
  /** 下一课：(周-1)*6+第几天，从 1 开始 */
  lesson: number;
  /** 单词卡：b 第几格，d 下次复习日，x 累计答错，w 最近一次答错的日期 */
  cards: Record<string, { b: number; d: string; x?: number; w?: string }>;
  due: Array<{ id: string; d: string; st: 1 | 7 }>;
  days: Record<string, CoreDay>;
  /** 上短课时没排下的题，以后补上，不丢 */
  left?: string[];
  /** 摸底跳过的那几周的题，已经放进 left 当复习 */
  old?: 1;
  /** 这天打开过，但没有要背的词 */
  idle?: string;
}

export const CORE_MODULE = 'english_core';
export const DAYS_PER_WEEK = 6;
export const GAPS = [1, 4, 12, 35, 90];
export const MAX_REVIEW = 20;
/** 旧词积压越多，学一课新的之前要先复习越多天：超过 40 个复习 1 天，90 个 2 天，180 个 4 天。
 * 复习日的词比平时多，不会因此变轻松；最多 4 天，不会一直不学新课 */
const BACKLOG_DAYS: Array<[number, number]> = [[180, 4], [90, 2], [40, 1]];
const REVIEW_DAY_MAX = 40;
/** 重考前至少隔几个别的词 */
export const RETRY_SPACING = 3;
/** 一天最多几个单词能靠报错放行；再多的照样要背，不会卡死：照着拼一遍总能过 */
export const MAX_WORD_REPORTS = 2;
/** 一天最多几道题能靠报错放行；再多的照样要做，答错了有讲解，不会卡死 */
export const MAX_ITEM_REPORTS = 2;
/** 每课练习题的道数：当天的新题全出，不够的用以前的题补满 */
export const LESSON_ITEMS = 8;
/** 每天听写几句；昨天写错的先来 */
export const DICT_COUNT = 4;
/** 周测和复习日没有新词，连词成句用学过的词 */
const ORDER_REVIEW = 4;
/** 留着以后补的题最多记多少道 */
const MAX_LEFT = 300;
const START_WEEK = [1, 5, 9, 13];

export const emptyCore = (): EnglishCoreState => ({ lesson: 1, cards: {}, due: [], days: {} });
export const coreOf = (m?: { englishCore?: EnglishCoreState } | null): EnglishCoreState => ({ ...emptyCore(), ...(m?.englishCore || {}) });
export const weekOf = (lesson: number) => Math.floor((lesson - 1) / DAYS_PER_WEEK) + 1;
export const dayOf = (lesson: number) => ((lesson - 1) % DAYS_PER_WEEK) + 1;
export const maxWeek = (bank: CoreBank) => Math.max(0, ...bank.words.map((w) => w.week));
export const slotCleared = (s: CoreSlot) => Boolean(s.r && s.r !== 'wrong');
/** 必做的单词部分今天背完没有 */
export const coreWordsDone = (st: EnglishCoreState, today: string): boolean =>
  Boolean(st.idle === today || st.days[today]?.words || st.days[today]?.done);
/** 先给一半字母：hair → h _ i _ */
export const halfLetters = (en: string): string => [...en].map((c, i) => (/[a-z]/i.test(c) && i % 2 ? '_' : c)).join(' ');
/** 跟读后要写出来的词：取最长的那个 */
export const speakKeyWord = (sentence: string): string =>
  (sentence.match(/[A-Za-z']+/g) || []).reduce((a, b) => (b.length > a.length ? b : a), '');

// ── 句子练习：拿单词自己的例句来练，不用另外出题 ──
const SENTENCE_KINDS = ['order', 'dict'] as const;
export const isSentenceKind = (k: CoreSlot['k'] | CoreKind): k is 'order' | 'dict' => k === 'order' || k === 'dict';
const DIGITS: Record<string, string> = { '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten', '11': 'eleven', '12': 'twelve', '20': 'twenty', '30': 'thirty', '100': 'hundred' };
/** 大小写、标点、弯引号、数字写法都不算错 */
export const sentenceWords = (s: string): string[] =>
  (s.replace(/[’‘´`]/g, "'").toLowerCase().match(/[a-z0-9']+/g) || []).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean).map((w) => DIGITS[w] || w);
const sameWords = (a: string, b: string): boolean => sentenceWords(a).join(' ') === sentenceWords(b).join(' ');
/** T-shirt、e-book 这类带连字符的词，写成 T shirt、ebook 也算对 */
export const sameEnglishSentence = (a: string, b: string): boolean =>
  sameWords(a, b) || (b.includes('-') && sameWords(a.replace(/-/g, ''), b.replace(/-/g, '')));
/** 他没学过怎么拼的人名、地名：听写时直接给出来 */
export const namesIn = (s: string): string[] => [...new Set(s.match(/\b(Leon|Sam|Nikos|Maria|Anna|Peter|Greece|Athens|China|March)\b/g) || [])];

/** 逐个对齐（字母或单词）：漏一个只标那一个（显示 _），后面写对的不跟着变红 */
export function diffCells(typed: string[], exp: string[]): Array<{ ch: string; ok: boolean }> {
  const same = (i: number, j: number) => typed[i].toLowerCase() === exp[j].toLowerCase();
  // cost[i][j]：从 typed 第 i 个、exp 第 j 个往后，最少要改几处
  const cost = Array.from({ length: typed.length + 1 }, () => new Array<number>(exp.length + 1).fill(0));
  for (let i = typed.length; i >= 0; i--) {
    for (let j = exp.length; j >= 0; j--) {
      if (i === typed.length) cost[i][j] = exp.length - j;
      else if (j === exp.length) cost[i][j] = typed.length - i;
      else cost[i][j] = same(i, j) ? cost[i + 1][j + 1] : 1 + Math.min(cost[i + 1][j + 1], cost[i + 1][j], cost[i][j + 1]);
    }
  }
  const out: Array<{ ch: string; ok: boolean }> = [];
  let i = 0;
  let j = 0;
  while (i < typed.length || j < exp.length) {
    if (i < typed.length && j < exp.length && same(i, j)) {
      out.push({ ch: typed[i], ok: true });
      i += 1;
      j += 1;
    } else if (i < typed.length && j < exp.length && cost[i][j] === 1 + cost[i + 1][j + 1]) {
      out.push({ ch: typed[i], ok: false });
      i += 1;
      j += 1;
    } else if (j < exp.length && cost[i][j] === 1 + cost[i][j + 1]) {
      out.push({ ch: '_', ok: false });
      j += 1;
    } else {
      out.push({ ch: typed[i], ok: false });
      i += 1;
    }
  }
  return out;
}

function sentenceItem(w: CoreWord, kind: 'order' | 'dict'): CoreItem {
  const tiles = w.ex.split(/\s+/).map((x) => x.replace(/[.,!?]/g, ''));
  const mixed = tiles.map((t, n) => ({ t, h: hashStr(`${w.id}${kind}${n}`) })).sort((a, b) => a.h - b.h).map((x) => x.t);
  if (mixed.join(' ') === tiles.join(' ')) mixed.reverse();
  return {
    id: `es-${kind}-${w.id.slice(3)}`, kind, week: w.week, day: w.day, subject: 'agglika', tier: 'base',
    topicZh: kind === 'order' ? '连词成句' : '听写句子', keyTerms: [{ el: w.en, zh: w.zh }], qType: 'short_en',
    promptEl: '', promptZh: kind === 'order' ? w.exZh : '听句子，把整句写出来。',
    options: kind === 'order' ? mixed : [], answerIndex: -1, expectedAnswer: w.ex, acceptableAnswers: [w.ex, ...(kind === 'order' ? w.alt || [] : [])], listen: w.ex,
    explanation: { coreRuleZh: w.exZh, stepByStepZh: '', trapTipZh: '' },
  };
}

const itemMaps = new WeakMap<CoreBank, Map<string, CoreItem>>();
/** 题库里的题，加上由例句生成的句子练习 */
export function coreItems(bank: CoreBank): Map<string, CoreItem> {
  let m = itemMaps.get(bank);
  if (!m) {
    m = new Map(bank.items.map((q) => [q.id, q]));
    for (const w of bank.words) for (const k of SENTENCE_KINDS) { const q = sentenceItem(w, k); m.set(q.id, q); }
    itemMaps.set(bank, m);
  }
  return m;
}

let bankCache: Promise<CoreBank | null> | null = null;
export function loadCoreBank(): Promise<CoreBank | null> {
  if (bankCache) return bankCache;
  const url = '/question_banks/english_core.json';
  const p = fetch(url, { cache: 'no-cache' })
    .catch(() => fetch(url, { cache: 'force-cache' }))
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (Array.isArray(j?.words) && Array.isArray(j?.items) && Array.isArray(j?.placement) ? (j as CoreBank) : null))
    .catch(() => null);
  bankCache = p;
  void p.then((x) => { if (!x) bankCache = null; });
  return p;
}

// ── 摸底 ──
/** 从最容易的一档往上考，一档 6 题对 5 题才考下一档；passed = 过了几档 */
export function finishPlacement(st: EnglishCoreState, bank: CoreBank, today: string, passed: number): EnglishCoreState {
  const week = Math.max(1, Math.min(START_WEEK[Math.min(3, passed)], maxWeek(bank)));
  // 跳过的单词不当成已经会：放进第 3 格，从明天起每天抽几个用拼写验证
  const skipped = bank.words.filter((w) => w.week < week);
  const cards = { ...st.cards };
  skipped.forEach((w, n) => { cards[w.id] = cards[w.id] || { b: 2, d: addDaysStr(today, 1 + Math.floor(n / 4)) }; });
  return { ...st, placed: today, lesson: (week - 1) * DAYS_PER_WEEK + 1, cards };
}

// ── 今天学什么 ──
/** short 只在摸底当天用：摸底本身已经做了不少题 */
export function planCore(st: EnglishCoreState, bank: CoreBank, today: string, opt: { short?: boolean } = {}): CoreDay {
  const words = new Map(bank.words.map((w) => [w.id, w]));
  const items = coreItems(bank);
  const slots: CoreSlot[] = [];
  const add = (s: Omit<CoreSlot, 'i'>) => slots.push({ i: slots.length, ...s });

  const dueCards = Object.entries(st.cards)
    .filter(([id, c]) => c.d <= today && words.has(id))
    .sort((a, b) => a[1].d.localeCompare(b[1].d) || a[1].b - b[1].b);
  const week = weekOf(st.lesson);
  const day = dayOf(st.lesson);
  const outOfLessons = week > maxWeek(bank);
  const past = Object.keys(st.days).filter((d) => d < today).sort().reverse().map((d) => st.days[d].type);
  const reviewed = past.findIndex((x) => x !== 'review') < 0 ? past.length : past.findIndex((x) => x !== 'review');
  const catchUp = reviewed < (BACKLOG_DAYS.find(([n]) => dueCards.length > n)?.[1] || 0);
  const type: CoreDay['type'] = outOfLessons || catchUp ? 'review' : day === DAYS_PER_WEEK ? 'check' : 'lesson';

  const newWords = type === 'lesson' ? bank.words.filter((w) => w.week === week && w.day === day) : type === 'check' ? bank.words.filter((w) => w.week === week) : [];
  const isNew = new Set(newWords.map((w) => w.id));

  // 单词全排在前面：这是必做的部分，默写只给中文和读音
  const reviewMax = type === 'review' ? REVIEW_DAY_MAX : type === 'check' ? 10 : opt.short ? 14 : MAX_REVIEW;
  for (const [id] of dueCards.filter(([x]) => !isNew.has(x)).slice(0, reviewMax)) add({ id, k: 'review', face: 'spell' });
  if (type === 'lesson') {
    for (const w of newWords) add({ id: w.id, k: 'new', face: 'mean' });
    for (const w of newWords) add({ id: w.id, k: 'new', face: 'spell' });
    for (const w of newWords) add({ id: w.id, k: 'new', face: 'spell', rep: 1 });
  }
  // 周测：这一周的词全部默写
  if (type === 'check') {
    [...newWords].sort((a, b) => hashStr(today + a.id) - hashStr(today + b.id)).forEach((w) => add({ id: w.id, k: 'review', face: 'spell' }));
  }

  // 句子：先补昨天写错的，再用今天的新词连词成句，再听写学过的词的例句
  const dueNow = st.due.filter((q) => q.d <= today && items.has(q.id)).sort((x, y) => x.d.localeCompare(y.d));
  const isSentence = (id: string) => isSentenceKind(items.get(id)!.kind);
  const dueSentences = dueNow.filter((x) => isSentence(x.id)).slice(0, 3);
  for (const x of dueSentences) add({ id: x.id, k: items.get(x.id)!.kind, chk: x.st });
  const recent = new Set(Object.values(st.days).flatMap((d) => d.slots.map((s) => s.id)));
  const usedText = new Set<string>(dueSentences.map((x) => items.get(x.id)!.expectedAnswer));
  const addSentences = (kind: 'order' | 'dict', from: CoreWord[], max: number) => {
    let n = 0;
    for (const w of from) {
      const id = `es-${kind}-${w.id.slice(3)}`;
      if (n >= max) break;
      if (usedText.has(w.ex) || recent.has(id) || st.due.some((x) => x.id === id) || (kind === 'order' && sentenceWords(w.ex).length < 4)) continue;
      usedText.add(w.ex);
      add({ id, k: kind });
      n += 1;
    }
  };
  // 错得多的词排前面，其余每天换着来
  const learned = bank.words
    .filter((w) => st.cards[w.id] && !(type === 'lesson' && isNew.has(w.id)))
    .sort((x, y) => (st.cards[y.id].x || 0) - (st.cards[x.id].x || 0) || hashStr(today + x.id) - hashStr(today + y.id));
  addSentences('order', type === 'lesson' ? newWords : learned, type === 'lesson' ? newWords.length : ORDER_REVIEW);
  // 第一课还没有学过的词，就听写刚才排好的句子
  if (!learned.length) usedText.clear();
  if (!opt.short) addSentences('dict', [...learned, ...newWords], Math.max(2, DICT_COUNT - dueSentences.length));

  const dueItems = dueNow.filter((x) => !isSentence(x.id)).slice(0, opt.short ? 1 : 3);
  for (const x of dueItems) add({ id: x.id, k: items.get(x.id)!.kind, chk: x.st });

  // 练习题：当天的新题全出，再用以前没做的题补满，先出最近练得最少的题型；还不够就出做过的题的变式
  const indexOf = (q: CoreItem) => (q.week - 1) * DAYS_PER_WEEK + q.day;
  const fresh = type === 'lesson' ? bank.items.filter((q) => q.week === week && q.day === day) : [];
  let left = (st.left || []).filter((id) => items.has(id));
  // 摸底跳过的那几周，题一道也没做过，拿来当复习
  if (!st.old) left = [...new Set([...left, ...bank.items.filter((q) => indexOf(q) < st.lesson && !recent.has(q.id)).map((q) => q.id)])];
  const want = opt.short ? 4 : LESSON_ITEMS;
  const seen: Record<string, number> = {};
  for (const d of Object.values(st.days)) for (const s of d.slots) if (s.r) seen[s.k] = (seen[s.k] || 0) + 1;
  const chosen: CoreSlot['id'][] = [];
  const alts = new Set<string>();
  const inDay = (id: string) => chosen.includes(id) || slots.some((s) => s.id === id);
  const take = (from: CoreItem[], max: number, alt = false) => {
    for (let rest = from.filter((q) => !inDay(q.id)); rest.length && max > 0; max--) {
      const next = rest.reduce((x, y) => ((seen[y.kind] || 0) < (seen[x.kind] || 0) ? y : x));
      seen[next.kind] = (seen[next.kind] || 0) + 1;
      chosen.push(next.id);
      if (alt) alts.add(next.id);
      rest = rest.filter((q) => q !== next);
    }
  };
  const altPool = (list: CoreItem[]) =>
    list.filter((q) => q.followUp && !left.includes(q.id) && !st.due.some((x) => x.id === q.id)).sort((x, y) => hashStr(today + x.id) - hashStr(today + y.id));
  // 周测先把这一周的题换个样子再考 6 道
  if (type === 'check') take(altPool(bank.items.filter((q) => q.week === week)), 6, true);
  take(fresh, want);
  take(left.map((id) => items.get(id)!), want - chosen.length);
  take(altPool(bank.items.filter((q) => indexOf(q) < st.lesson && !recent.has(q.id))), want - chosen.length, true);
  for (const id of chosen) add({ id, k: items.get(id)!.kind, ...(alts.has(id) ? { alt: 1 as const } : {}) });
  left = [...new Set([...left, ...fresh.map((q) => q.id)])].filter((id) => !inDay(id)).slice(-MAX_LEFT);
  return { lesson: st.lesson, type, slots, old: 1, ...(left.length ? { left } : {}) };
}

export const currentCoreSlot = (day: CoreDay): CoreSlot | undefined =>
  day.slots.find((s) => s.r === 'wrong')
  // 单词没背完，不往后面的题走
  || day.slots.find((s) => s.face && !s.r && !s.sk) || day.slots.find((s) => s.face && !s.r)
  || day.slots.find((s) => !s.r && !s.sk) || day.slots.find((s) => !s.r);

// ── 单词变成题 ──
export function wordQuestion(w: CoreWord, face: WordFace, bank: CoreBank): RemedyQuestion {
  const base = {
    id: `${w.id}#${face}`, subject: 'agglika' as const, tier: 'base' as const, topicZh: '单词',
    keyTerms: [{ el: w.en, zh: w.zh }],
    explanation: { coreRuleZh: `${w.en}：${w.zh}`, stepByStepZh: `例句：${w.ex} ${w.exZh}`, trapTipZh: '先听一遍读音，再想意思。' },
  };
  if (face === 'spell') {
    return { ...base, qType: 'short_en', promptEl: w.ex.replace(new RegExp(`\\b${w.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), '____'), promptZh: `听读音，写出「${w.zh}」的英语`, options: [], answerIndex: -1, expectedAnswer: w.en, acceptableAnswers: [w.en], listen: w.en };
  }
  const key = face === 'mean' ? 'zh' : 'en';
  const seen = new Set([w[key].toLowerCase()]);
  const wrong = [...bank.words]
    .filter((x) => x.zh !== w.zh && x.en !== w.en)
    .sort((a, b) => Math.abs(a.week - w.week) - Math.abs(b.week - w.week) || hashStr(w.id + a.id) - hashStr(w.id + b.id))
    .filter((x) => !seen.has(x[key].toLowerCase()) && Boolean(seen.add(x[key].toLowerCase())))
    .slice(0, 3).map((x) => x[key]);
  // 选项顺序固定，云端快照回来也不会乱跳
  const options = [w[key], ...wrong].sort((a, b) => hashStr(w.id + face + a) - hashStr(w.id + face + b));
  return { ...base, qType: 'choice', promptEl: face === 'mean' ? w.en : '', promptZh: face === 'mean' ? '听一听，选出意思' : '听读音，选出听到的单词', options, answerIndex: options.indexOf(w[key]), expectedAnswer: w[key], acceptableAnswers: [w[key]], listen: w.en };
}

/** 屏幕上这一面，和答错后要换的另一面；隔天检查考变式，第 7 天考原题 */
export function coreFaces(q: CoreItem, slot?: Pick<CoreSlot, 'chk' | 'alt'>): { shown: CoreItem; variant: CoreItem } {
  const fu = q.followUp;
  if (!fu) return { shown: q, variant: q };
  const { explanationZh, ...face } = fu;
  const other: CoreItem = { ...q, ...face, id: `${q.id}_fu`, listen: fu.listen, explanation: { ...q.explanation, stepByStepZh: explanationZh || q.explanation.stepByStepZh, trapTipZh: '' } }; // 提醒是照原题写的，放到变式上会指错地方；空着就改用规则当提示
  return slot?.chk === 1 || slot?.alt ? { shown: other, variant: q } : { shown: q, variant: other };
}

// ── 记结果 ──
/** 单词背完就进入下一课；后面的题没做完，留到以后补 */
const finish = (st: EnglishCoreState, today: string, slots: CoreSlot[]): EnglishCoreState => {
  const day = st.days[today];
  const done = slots.every(slotCleared);
  const words = slots.every((s) => !s.face || slotCleared(s));
  const advance = words && !day.words && !day.done && day.type !== 'review';
  return {
    ...st,
    lesson: advance ? day.lesson + 1 : st.lesson,
    days: { ...st.days, [today]: { ...day, slots, ...(words ? { words: 1 as const } : {}), ...(done ? { done: 1 as const } : {}) } },
  };
};
/** 以前哪天没做完的题（不含单词和错题检查，那两样自己会再排）；要在排今天的课之前先并进来 */
export function carryOver(st: EnglishCoreState, today: string): EnglishCoreState {
  if (st.days[today]) return st;
  const left = new Set(st.left || []);
  const days = Object.fromEntries(Object.entries(st.days).map(([d, day]) => {
    if (day.done) return [d, day];
    const rest = day.slots.filter((s) => !s.face && !s.chk && !s.alt && !s.r);
    rest.forEach((s) => left.add(s.id));
    return [d, { ...day, slots: day.slots.filter((s) => !rest.includes(s)) }];
  }));
  return { ...st, left: [...left], days };
}
export const startCoreDay = (st: EnglishCoreState, today: string, { left = [], old, ...day }: CoreDay): EnglishCoreState =>
  st.days[today] ? st : { ...st, ...(old ? { old } : {}), left, days: { ...st.days, [today]: day.slots.length ? day : { ...day, words: 1, done: 1 } } };

export interface CoreAnswer { ok: boolean; ms: number; now: number; text?: string; peeked?: boolean }
const logOf = (today: string, q: string, a: CoreAnswer): AnswerLogEntry => ({
  d: today, m: CORE_MODULE, q: q.slice(0, 40), ok: a.ok, h: Boolean(a.peeked), ms: Math.min(300000, Math.max(300, Math.round(a.ms))), t: a.now,
  ...(a.text ? (a.ok ? { a: a.text.trim().slice(0, 120) } : { w: [a.text.trim().slice(0, 120)] }) : {}),
});

/** 答错的词隔几个别的词再考：后面剩的不够，就拿今天别的词垫上 */
function queueRetry(slots: CoreSlot[], slot: CoreSlot, help: boolean): CoreSlot[] {
  const out = [...slots];
  const others = out.filter((s) => s.face && s.id !== slot.id && s.i !== slot.i && !s.r).length;
  const ids = [...new Set(out.filter((s) => s.face && s.id !== slot.id).map((s) => s.id))]
    .sort((a, b) => hashStr(`${slot.i}${a}`) - hashStr(`${slot.i}${b}`))
    .slice(0, Math.max(0, RETRY_SPACING - others));
  ids.forEach((id, n) => out.push({ i: out.length, id, k: 'review', face: n % 2 ? 'mean' : 'hear', fill: 1 }));
  out.push({ i: out.length, id: slot.id, k: 'review', face: slot.face, again: (slot.again || 0) + 1, ...(help ? { help: 1 as const } : {}) });
  return out;
}

export function settleWord(st: EnglishCoreState, today: string, slot: CoreSlot, a: CoreAnswer): { st: EnglishCoreState; logs: AnswerLogEntry[] } {
  const old = st.cards[slot.id];
  const repeat = Boolean(slot.again || slot.rep || slot.fill);
  let cards = st.cards;
  if (!a.ok) cards = { ...cards, [slot.id]: { b: Math.max(0, (old?.b || 0) - 2), d: addDaysStr(today, 1), x: (old?.x || 0) + 1, w: today } };
  else if (repeat || (slot.k === 'new' && slot.face === 'mean')) {
    // 当天刚教过、刚重考的，不往后推
    cards = { ...cards, [slot.id]: old || { b: 0, d: addDaysStr(today, 1) } };
  } else if (old?.w !== today) {
    // 今天错过的词，后面做对了明天也要再考
    const b = a.peeked ? old?.b || 0 : Math.min(GAPS.length, (old?.b || 0) + 1);
    cards = { ...cards, [slot.id]: { b, d: addDaysStr(today, GAPS[Math.max(0, b - 1)]), ...(old?.x ? { x: old.x } : {}) } };
  }
  let slots = st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, r: a.ok ? ('ok' as const) : ('wrong' as const), at: a.now, ...(!a.ok && a.text ? { w: a.text.trim().slice(0, 40) } : {}) } : s));
  // 默写错了必须重考到拼对；给过一半字母的，拼对后还要不看提示再拼一次。认意思错了，后面本来就有默写
  const mustSpell = slot.face === 'spell' && !slot.fill;
  if (mustSpell && !a.ok) slots = queueRetry(slots, slot, (slot.again || 0) >= 1);
  else if (mustSpell && slot.help) slots = queueRetry(slots, slot, false);
  else if (!a.ok && !slot.fill && slot.k === 'review') slots = queueRetry(slots, slot, false);
  const log = { ...logOf(today, `${slot.id}#${slot.face}`, a), ...(repeat ? { fu: true, fuAttempts: slot.again || 1 } : {}) };
  return { st: finish({ ...st, cards }, today, slots), logs: [log] };
}

export function settleItem(st: EnglishCoreState, today: string, slot: CoreSlot, a: CoreAnswer): { st: EnglishCoreState; logs: AnswerLogEntry[] } {
  const scored = slot.k !== 'write' && slot.k !== 'speak';
  let due = st.due.filter((x) => x.id !== slot.id);
  if (scored && a.ok && !a.peeked && slot.chk === 1) due = [...due, { id: slot.id, d: addDaysStr(today, SECOND_CHECK_GAP_DAYS), st: 7 }];
  else if (scored && (!a.ok || (slot.chk && a.peeked))) due = [...due, { id: slot.id, d: addDaysStr(today, 1), st: 1 }];
  const slots = st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, r: a.ok ? ('ok' as const) : ('wrong' as const), at: a.now } : s));
  return { st: finish({ ...st, due }, today, slots), logs: [{ ...logOf(today, slot.id, a), ...(slot.chk ? { chk: slot.chk, ret48h: true } : {}) }] };
}

/** 重学走完、报错、先放下、先存下。跳过只能往后放一次；报过错的明天还要考 */
export function leaveCoreSlot(st: EnglishCoreState, today: string, slot: CoreSlot, how: 'fixed' | 'report' | 'save' | 'skip'): EnglishCoreState {
  if (how === 'skip' && slot.r !== 'wrong' && slot.sk) return st;
  const tomorrow = addDaysStr(today, 1);
  if (how === 'report' && slot.face) {
    const cards = { ...st.cards, [slot.id]: { ...st.cards[slot.id], b: Math.min(1, st.cards[slot.id]?.b || 0), d: tomorrow } };
    const reported = new Set(st.days[today].slots.filter((s) => s.face && s.r === 'reported').map((s) => s.id));
    if (!reported.has(slot.id) && reported.size >= MAX_WORD_REPORTS) return { ...st, cards };
    return finish({ ...st, cards }, today, st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, r: 'reported' as const } : s)));
  }
  if (how === 'report' && st.days[today].slots.filter((s) => !s.face && s.r === 'reported').length >= MAX_ITEM_REPORTS) return st;
  // 写句、跟读没过就放下的，以后接着写，不能白白放过
  if (how === 'skip' && slot.r === 'wrong' && (slot.k === 'write' || slot.k === 'speak') && !(st.left || []).includes(slot.id)) st = { ...st, left: [...(st.left || []), slot.id] };
  const again = how === 'report' && !slot.chk && ['listen', 'pattern', 'read', 'order', 'dict'].includes(slot.k);
  const due = again ? [...st.due.filter((x) => x.id !== slot.id), { id: slot.id, d: tomorrow, st: 1 as const }] : st.due;
  const patch: Partial<CoreSlot> = how === 'fixed' ? { r: 'fixed' } : how === 'report' ? { r: 'reported' } : how === 'save' ? { r: 'saved' } : slot.r === 'wrong' ? { r: 'later' } : { sk: 1 };
  return finish({ ...st, due }, today, st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, ...patch } : s)));
}

export const bumpCoreTries = (st: EnglishCoreState, today: string, slot: CoreSlot): EnglishCoreState =>
  finish(st, today, st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, tries: (s.tries || 0) + 1 } : s)));

export function compactCore(st: EnglishCoreState): EnglishCoreState {
  // 云端只留最近 7 天明细；「最近答错日期」只对当天有用
  const keep = Object.keys(st.days || {}).sort().slice(-7);
  const latest = keep[keep.length - 1] || '';
  const cards = Object.fromEntries(Object.entries(st.cards || {}).map(([id, { w, ...c }]) => [id, w && w >= latest ? { ...c, w } : c]));
  // 以前几天的单词格只占地方：复习时间都在 cards 里，逐题记录在 answer_log
  // 做过了的格子不用再记是几点做的；只有正在改错的那一格要用
  const light = (s: CoreSlot): CoreSlot => {
    if (s.r === 'wrong' || s.at === undefined) return s;
    const c = { ...s };
    delete c.at;
    return c;
  };
  const slim = (d: string): CoreDay => ({ ...st.days[d], slots: st.days[d].slots.filter((s) => d === latest || !s.face).map(light) });
  return { ...st, cards, due: (st.due || []).slice(-80), days: Object.fromEntries(keep.map((d) => [d, slim(d)])) };
}
