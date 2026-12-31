import type { AnswerLogEntry } from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import { hashStr, SECOND_CHECK_GAP_DAYS, type RemedyQuestion } from './remedy';

/**
 * 英语区块四：排课规则（只管「今天学什么、什么时候复习、记什么」，不管界面）。
 * 单词靠间隔复习：答对往后推，答错退两格、当天末尾再考一次、明天还考。
 */

export interface CoreWord { id: string; en: string; zh: string; ex: string; exZh: string; emoji?: string; week: number; day: number }
export type CoreKind = 'listen' | 'pattern' | 'read' | 'write' | 'speak';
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
  /** 当天末尾重考第几次 */
  again?: number;
  r?: 'ok' | 'wrong' | 'fixed' | 'later' | 'reported' | 'saved';
  at?: number;
  sk?: 1;
  /** 写句题改了几次 */
  tries?: number;
}
export interface CoreDay { lesson: number; type: 'lesson' | 'check' | 'review'; slots: CoreSlot[]; done?: 1; /** 今天排不下、留给以后的题；开课时移到总状态里 */ left?: string[] }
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
}

export const CORE_MODULE = 'english_core';
export const DAYS_PER_WEEK = 6;
export const GAPS = [1, 4, 12, 35, 90];
export const MAX_REVIEW = 14;
/** 积压超过这么多就先不学新课 */
export const BACKLOG_STOP = 40;
const MAX_AGAIN = 2;
const START_WEEK = [1, 5, 9, 13];

export const emptyCore = (): EnglishCoreState => ({ lesson: 1, cards: {}, due: [], days: {} });
export const coreOf = (m?: { englishCore?: EnglishCoreState } | null): EnglishCoreState => ({ ...emptyCore(), ...(m?.englishCore || {}) });
export const weekOf = (lesson: number) => Math.floor((lesson - 1) / DAYS_PER_WEEK) + 1;
export const dayOf = (lesson: number) => ((lesson - 1) % DAYS_PER_WEEK) + 1;
export const maxWeek = (bank: CoreBank) => Math.max(0, ...bank.words.map((w) => w.week));
export const slotCleared = (s: CoreSlot) => Boolean(s.r && s.r !== 'wrong');
export const faceOfBox = (b: number): WordFace => (b <= 0 ? 'mean' : b === 1 ? 'hear' : 'spell');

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
export function planCore(st: EnglishCoreState, bank: CoreBank, today: string, opt: { short?: boolean } = {}): CoreDay {
  const words = new Map(bank.words.map((w) => [w.id, w]));
  const items = new Map(bank.items.map((q) => [q.id, q]));
  const slots: CoreSlot[] = [];
  const add = (s: Omit<CoreSlot, 'i'>) => slots.push({ i: slots.length, ...s });

  const dueCards = Object.entries(st.cards)
    .filter(([id, c]) => c.d <= today && words.has(id))
    .sort((a, b) => a[1].d.localeCompare(b[1].d) || a[1].b - b[1].b);
  const week = weekOf(st.lesson);
  const day = dayOf(st.lesson);
  const outOfLessons = week > maxWeek(bank);
  // 积压多了先复习一天，但不连着两天不学新课
  const last = Object.keys(st.days).filter((d) => d < today).sort().pop();
  const catchUp = dueCards.length > BACKLOG_STOP && !(last && st.days[last].type === 'review');
  const type: CoreDay['type'] = outOfLessons || catchUp ? 'review' : day === DAYS_PER_WEEK ? 'check' : 'lesson';

  const reviewMax = type === 'review' ? 30 : opt.short ? 8 : MAX_REVIEW;
  for (const [id, c] of dueCards.slice(0, reviewMax)) add({ id, k: 'review', face: faceOfBox(c.b) });
  for (const x of st.due.filter((q) => q.d <= today && items.has(q.id)).sort((a, b) => a.d.localeCompare(b.d)).slice(0, opt.short ? 1 : 3)) {
    add({ id: x.id, k: items.get(x.id)!.kind, chk: x.st });
  }
  // 以前没排下的题加上今天的题，先出最近练得最少的题型；这次排不下的继续留着
  let left = (st.left || []).filter((id) => items.has(id));
  const addItems = (list: CoreItem[], max: number) => {
    const seen: Record<string, number> = {};
    for (const d of Object.values(st.days)) for (const s of d.slots) seen[s.k] = (seen[s.k] || 0) + 1;
    const pool = [...left.map((id) => items.get(id)!), ...list].filter((q, n, all) => all.indexOf(q) === n && !slots.some((s) => s.id === q.id));
    const chosen: CoreItem[] = [];
    while (chosen.length < max && chosen.length < pool.length) {
      const rest = pool.filter((q) => !chosen.includes(q));
      const next = rest.reduce((a, b) => ((seen[b.kind] || 0) < (seen[a.kind] || 0) ? b : a));
      seen[next.kind] = (seen[next.kind] || 0) + 1;
      chosen.push(next);
    }
    for (const q of pool) if (chosen.includes(q)) add({ id: q.id, k: q.kind });
    left = pool.filter((q) => !chosen.includes(q)).map((q) => q.id).slice(-40);
  };
  if (type === 'lesson') {
    const today0 = bank.words.filter((w) => w.week === week && w.day === day);
    for (const w of today0) add({ id: w.id, k: 'new', face: 'mean' });
    addItems(bank.items.filter((q) => q.week === week && q.day === day), opt.short ? 1 : 5);
    // 学完隔几题再拼一次，不是刚看完就拼
    for (const w of today0) add({ id: w.id, k: 'new', face: 'spell' });
  }
  if (type === 'check') {
    const inReview = new Set(slots.map((s) => s.id));
    bank.words.filter((w) => w.week === week && !inReview.has(w.id))
      .sort((a, b) => (st.cards[b.id]?.x || 0) - (st.cards[a.id]?.x || 0) || hashStr(today + a.id) - hashStr(today + b.id))
      .slice(0, 8)
      .forEach((w, n) => add({ id: w.id, k: 'review', face: n % 2 ? 'hear' : 'spell' }));
    addItems([], opt.short ? 2 : 4);
  }
  if (outOfLessons) addItems([], 4);
  return { lesson: st.lesson, type, slots, ...(left.length ? { left } : {}) };
}

export const currentCoreSlot = (day: CoreDay): CoreSlot | undefined =>
  day.slots.find((s) => s.r === 'wrong') || day.slots.find((s) => !s.r && !s.sk) || day.slots.find((s) => !s.r);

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
export function coreFaces(q: CoreItem, slot?: Pick<CoreSlot, 'chk'>): { shown: CoreItem; variant: CoreItem } {
  const fu = q.followUp;
  if (!fu) return { shown: q, variant: q };
  const { explanationZh, ...face } = fu;
  const other: CoreItem = { ...q, ...face, id: `${q.id}_fu`, listen: fu.listen, explanation: { ...q.explanation, stepByStepZh: explanationZh || q.explanation.stepByStepZh, trapTipZh: '' } }; // 提醒是照原题写的，放到变式上会指错地方；空着就改用规则当提示
  return slot?.chk === 1 ? { shown: other, variant: q } : { shown: q, variant: other };
}

// ── 记结果 ──
const finish = (st: EnglishCoreState, today: string, slots: CoreSlot[]): EnglishCoreState => {
  const day = st.days[today];
  const done = slots.every(slotCleared);
  const advance = done && !day.done && day.type !== 'review';
  return { ...st, lesson: advance ? day.lesson + 1 : st.lesson, days: { ...st.days, [today]: { ...day, slots, ...(done ? { done: 1 as const } : {}) } } };
};
export const startCoreDay = (st: EnglishCoreState, today: string, { left = [], ...day }: CoreDay): EnglishCoreState =>
  st.days[today] ? st : { ...st, left, days: { ...st.days, [today]: day.slots.length ? day : { ...day, done: 1 } } };

export interface CoreAnswer { ok: boolean; ms: number; now: number; text?: string; peeked?: boolean }
const logOf = (today: string, q: string, a: CoreAnswer): AnswerLogEntry => ({
  d: today, m: CORE_MODULE, q: q.slice(0, 40), ok: a.ok, h: Boolean(a.peeked), ms: Math.min(300000, Math.max(300, Math.round(a.ms))), t: a.now,
  ...(a.text ? (a.ok ? { a: a.text.trim().slice(0, 120) } : { w: [a.text.trim().slice(0, 120)] }) : {}),
});

export function settleWord(st: EnglishCoreState, today: string, slot: CoreSlot, a: CoreAnswer): { st: EnglishCoreState; logs: AnswerLogEntry[] } {
  const old = st.cards[slot.id];
  let cards = st.cards;
  if (!a.ok) cards = { ...cards, [slot.id]: { b: Math.max(0, (old?.b || 0) - 2), d: addDaysStr(today, 1), x: (old?.x || 0) + 1, w: today } };
  else if (slot.again || (slot.k === 'new' && slot.face === 'mean')) {
    // 当天刚教过、刚重考的，不往后推
    cards = { ...cards, [slot.id]: old || { b: 0, d: addDaysStr(today, 1) } };
  } else if (old?.w !== today) {
    // 今天错过的词，后面做对了明天也要再考
    const b = a.peeked ? old?.b || 0 : Math.min(GAPS.length - 1, (old?.b || 0) + 1);
    cards = { ...cards, [slot.id]: { b, d: addDaysStr(today, GAPS[Math.max(0, b - 1)]), ...(old?.x ? { x: old.x } : {}) } };
  }
  const slots = st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, r: a.ok ? ('ok' as const) : ('fixed' as const), at: a.now } : s));
  if (!a.ok && (slot.again || 0) < MAX_AGAIN) slots.push({ i: slots.length, id: slot.id, k: 'review', face: slot.face, again: (slot.again || 0) + 1 });
  const log = { ...logOf(today, `${slot.id}#${slot.face}`, a), ...(slot.again ? { fu: true, fuAttempts: slot.again } : {}) };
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

/** 重学走完、报错、先放下、先存下。跳过只能往后放一次 */
export function leaveCoreSlot(st: EnglishCoreState, today: string, slot: CoreSlot, how: 'fixed' | 'report' | 'save' | 'skip'): EnglishCoreState {
  if (how === 'skip' && slot.r !== 'wrong' && slot.sk) return st;
  const patch: Partial<CoreSlot> = how === 'fixed' ? { r: 'fixed' } : how === 'report' ? { r: 'reported' } : how === 'save' ? { r: 'saved' } : slot.r === 'wrong' ? { r: 'later' } : { sk: 1 };
  return finish(st, today, st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, ...patch } : s)));
}

export const bumpCoreTries = (st: EnglishCoreState, today: string, slot: CoreSlot): EnglishCoreState =>
  finish(st, today, st.days[today].slots.map((s) => (s.i === slot.i ? { ...s, tries: (s.tries || 0) + 1 } : s)));

export function compactCore(st: EnglishCoreState): EnglishCoreState {
  // 云端只留最近 7 天明细；「最近答错日期」只对当天有用
  const keep = Object.keys(st.days || {}).sort().slice(-7);
  const latest = keep[keep.length - 1] || '';
  const cards = Object.fromEntries(Object.entries(st.cards || {}).map(([id, { w, ...c }]) => [id, w && w >= latest ? { ...c, w } : c]));
  return { ...st, cards, due: (st.due || []).slice(-80), days: Object.fromEntries(keep.map((d) => [d, st.days[d]])) };
}
