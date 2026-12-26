import type { AdaptiveMasteryState, AnswerLogEntry, SharedState } from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import { nextLevel, orderByLevel, pushTrack, questionLevel, type Lv } from './difficulty';
import { SECOND_CHECK_GAP_DAYS, remedyLogFields, type RemedyQuestion, type RemedyReason, type RemedyResult } from './remedy';
import { loadStaticWorkbookBank, type StaticWorkbookQuestion } from './staticWorkbookBankLoader';

/**
 * 学校英语同步 6 题（家长 2026-12-26 定：不单独加时间，融进学校部分，少而精）。
 * 上学日放区块一，登记了英语课才出；假日放区块三，每周凑够 2 次就不再出。
 * 判题、答错重学、难度升降都用现成的，这里只管「今天出不出、出哪 6 道、记什么」。
 */

export type EnKind = 'review' | 'listen' | 'main' | 'read' | 'write';
export type EnWhere = 'b1' | 'b3';

export interface EnSlot {
  id: string;
  k: EnKind;
  /** 错题检查：1=隔天（考变式题），7=第 7 天（考原题） */
  chk?: 1 | 7;
  /** 原题做过了，这次出它的另一面（听力和短阅读的另一段内容） */
  alt?: 1;
  /** ok 一次做对；wrong 刚答错，正在学；fixed 学完了；later 答错后先放下，隔天再考；reported 报过错；saved 没批改，先存下 */
  r?: 'ok' | 'wrong' | 'fixed' | 'later' | 'reported' | 'saved';
  /** 往后放过一次 */
  sk?: 1;
  /** 答错的时刻，和重学进度绑在一起 */
  at?: number;
  /** 写句题改了几次 */
  tries?: number;
}

export interface EnDay {
  from: number;
  to: number;
  slots: EnSlot[];
  done?: 1;
}

export interface EnglishSyncState {
  page?: number;
  lv?: Lv;
  lvUp?: number;
  track?: string;
  /** 做过的题 → 日期 */
  seen: Record<string, string>;
  /** 错题检查 */
  due: Array<{ id: string; d: string; st: 1 | 7 }>;
  days: Record<string, EnDay>;
}

export interface EnQuestion extends RemedyQuestion {
  kind: 'main' | 'listen' | 'read' | 'write';
  /** 第几节：单元×2 + 上下半，0 起 */
  sec: number;
  bookId: string;
  fromPage: number;
  toPage: number;
  conceptSlug: string;
  mustZh?: string;
  helpWords?: string[];
  followUp?: StaticWorkbookQuestion['followUp'] & { listen?: string };
}

export const EN_COUNT = 6;
const MAX_REVIEW = 3;
export const EN_MODULE: Record<EnWhere, string> = { b1: 'english_b1', b3: 'english_b3' };
export const EN_WEEKLY_MIN = 2;
/** 课本正文第 9～129 页；130 页以后是附录 */
const FIRST_PAGE = 9;
const LAST_PAGE = 129;

const isEnglish = (subject: unknown) => /英语|Αγγλικά/.test(String(subject || ''));

export const emptyEnglish = (): EnglishSyncState => ({ seen: {}, due: [], days: {} });
export const englishOf = (m?: AdaptiveMasteryState | null): EnglishSyncState => ({ ...emptyEnglish(), ...(m?.english || {}) });

export const slotCleared = (s: EnSlot) => Boolean(s.r && s.r !== 'wrong');

// ── 题库 ─────────────────────────────────────────

/** 同一单元的第一个页码段是上半，第二个是下半；附录不进同步练习 */
function withSections(qs: StaticWorkbookQuestion[]): EnQuestion[] {
  const starts = new Map<number, number[]>();
  for (const q of qs) {
    const list = starts.get(q.unit) || [];
    if (!list.includes(q.fromPage)) starts.set(q.unit, [...list, q.fromPage].sort((a, b) => a - b));
  }
  return qs
    .filter((q) => q.unit <= 10 && !q.retired)
    .map((q) => ({
      ...q,
      options: q.options || [],
      acceptableAnswers: q.acceptableAnswers || [],
      kind: 'main' as const,
      sec: (q.unit - 1) * 2 + Math.min(1, (starts.get(q.unit) || []).indexOf(q.fromPage)),
    }));
}

export function buildEnglishPool(book: StaticWorkbookQuestion[], wb: StaticWorkbookQuestion[], extra: any[]): EnQuestion[] {
  const pool = [...withSections(book), ...withSections(wb)];
  for (const q of extra) {
    const [u, h] = String(q.sec).split('.').map(Number);
    pool.push({ ...q, sec: (u - 1) * 2 + (h - 1) });
  }
  return pool;
}

let poolCache: Promise<EnQuestion[] | null> | null = null;

export function loadEnglishPool(): Promise<EnQuestion[] | null> {
  if (poolCache) return poolCache;
  const p = (async () => {
    try {
      const url = '/question_banks/english_sync.json';
      const [book, wb, extra] = await Promise.all([
        loadStaticWorkbookBank('g4-agglika'),
        loadStaticWorkbookBank('g4-agglika-wb'),
        fetch(url, { cache: 'no-cache' })
          .catch(() => fetch(url, { cache: 'force-cache' }))
          .then((r) => (r.ok ? r.json() : null)),
      ]);
      if (!book || !wb || !Array.isArray(extra?.questions)) return null;
      return buildEnglishPool(book.questions, wb.questions, extra.questions);
    } catch {
      return null;
    }
  })();
  poolCache = p;
  void p.then((x) => {
    if (!x) poolCache = null;
  });
  return p;
}

// ── 今天出不出 ─────────────────────────────────────────

const validPages = (it: any): { from: number; to: number } | null => {
  const from = Number(it?.fromPage) || 0;
  const to = Math.max(from, Number(it?.toPage) || 0);
  // 刚点选科目时默认是第 1～2 页，不算数
  return from >= FIRST_PAGE ? { from, to } : null;
};

/** 练习册页码换成课本页码，再去对应题目 */
function toTextbookPages(it: any, pool: EnQuestion[]): { from: number; to: number } | null {
  if (String(it?.bookId || '') !== 'g4-agglika-wb') {
    const p = validPages(it);
    return p && p.from <= LAST_PAGE ? p : null;
  }
  const to = Number(it?.toPage) || 0;
  const hit = pool.filter((q) => q.bookId === 'g4-agglika-wb' && q.fromPage <= to && q.toPage >= to)[0];
  const same = hit && pool.find((q) => q.bookId === 'g4-agglika' && q.kind === 'main' && q.sec === hit.sec);
  return same ? { from: same.fromPage, to: same.fromPage } : null;
}

export type EnNeed =
  | { need: false }
  | { need: true; pages: { from: number; to: number }; /** 今天的页码还没选，先用上次的 */ guessed?: boolean; done: boolean };

/** 最近一次学校英语页码；没有登记就用上次练到的页 */
function latestPages(state: SharedState, en: EnglishSyncState, today: string, pool: EnQuestion[]) {
  const missions = state.daily_missions || {};
  for (const d of Object.keys(missions).filter((x) => x <= today).sort().reverse()) {
    for (const it of missions[d]?.blockLogs?.school?.items || []) {
      const p = isEnglish(it?.subject) ? toTextbookPages(it, pool) : null;
      if (p) return p;
    }
  }
  const last = en.page || Number(state.adaptive_mastery_state?.curriculumFrontier?.agglika?.currentPage) || 0;
  const pg = last >= FIRST_PAGE && last <= LAST_PAGE ? last : FIRST_PAGE;
  return { from: pg, to: pg };
}

/** 点选英语时，页码直接停在上次学到的地方 */
export function latestEnglishPages(state: SharedState, today: string): { fromPage: number; toPage: number } {
  const p = latestPages(state, englishOf(state.adaptive_mastery_state), today, []);
  return { fromPage: p.to, toPage: p.to };
}

const mondayOf = (d: string) => {
  const day = new Date(`${d}T12:00:00Z`).getUTCDay();
  return addDaysStr(d, -((day + 6) % 7));
};

export function englishNeed(state: SharedState, today: string, where: EnWhere, pool: EnQuestion[] = []): EnNeed {
  const en = englishOf(state.adaptive_mastery_state);
  const day = en.days[today];
  if (day) return { need: true, pages: { from: day.from, to: day.to }, done: Boolean(day.done) };
  if (where === 'b1') {
    const items = (state.daily_missions?.[today]?.blockLogs?.school?.items || []).filter((it: any) => isEnglish(it?.subject));
    if (!items.length) return { need: false };
    const today0 = items.map((it: any) => toTextbookPages(it, pool)).find(Boolean);
    return { need: true, pages: today0 || latestPages(state, en, today, pool), guessed: !today0, done: false };
  }
  // 假日：这周（周一到今天）还没凑够 2 次，且昨天没做过
  const mon = mondayOf(today);
  const thisWeek = Object.keys(en.days).filter((d) => d >= mon && d < today && en.days[d].done).length;
  if (thisWeek >= EN_WEEKLY_MIN || en.days[addDaysStr(today, -1)]?.done) return { need: false };
  return { need: true, pages: latestPages(state, en, today, pool), done: false };
}

// ── 出哪 6 道 ─────────────────────────────────────────

export function sectionOfPage(page: number, pool: EnQuestion[]): number {
  const book = pool.filter((q) => q.kind === 'main' && q.bookId === 'g4-agglika');
  const hit = book.find((q) => q.fromPage <= page && q.toPage >= page);
  return hit ? hit.sec : Math.max(0, ...book.filter((q) => q.fromPage <= page).map((q) => q.sec));
}

const altKey = (id: string) => `${id}#2`;

export function planEnglish(en: EnglishSyncState, pool: EnQuestion[], today: string, pages: { from: number; to: number }): EnDay {
  const sec = sectionOfPage(pages.to, pool);
  const lv = (en.lv || 2) as Lv;
  const byId = new Map(pool.map((q) => [q.id, q]));
  const used = new Set<string>();
  const topics = new Set<string>();
  const fresh = (q: EnQuestion) => !en.seen[q.id] && !used.has(q.id) && !en.due.some((x) => x.id === q.id);
  const take = (q: EnQuestion, k: EnKind, chk?: 1 | 7): EnSlot => {
    used.add(q.id);
    topics.add(q.topicZh);
    return { id: q.id, k, ...(chk ? { chk } : {}) };
  };
  /** 从当前这节往前找，绝不出还没学到的 */
  const pick = (ok: (q: EnQuestion) => boolean, startSec: number): EnQuestion | undefined => {
    for (let s = startSec; s >= 0; s--) {
      const list = pool.filter((q) => q.sec === s && fresh(q) && ok(q));
      const best = orderByLevel(list.filter((q) => !topics.has(q.topicZh)), lv)[0] || orderByLevel(list, lv)[0];
      if (best) return best;
    }
    return undefined;
  };
  const isMain = (q: EnQuestion) => q.kind === 'main';

  const review = en.due
    .filter((x) => x.d <= today && byId.has(x.id))
    .sort((a, b) => a.d.localeCompare(b.d))
    .slice(0, MAX_REVIEW)
    .map((x) => take(byId.get(x.id)!, 'review', x.st));
  if (!review.length && sec > 0) {
    const old = pick(isMain, sec - 1);
    if (old) review.push(take(old, 'review'));
  }

  /** 新的用完了，出两周前那道的另一面：内容不同，不算重复 */
  const altOf = (kind: 'listen' | 'read'): EnSlot | undefined => {
    const before = addDaysStr(today, -14);
    const q = pool
      .filter((x) => x.kind === kind && x.sec <= sec && !used.has(x.id) && en.seen[x.id] && en.seen[x.id] <= before && !en.seen[altKey(x.id)] && !en.due.some((y) => y.id === x.id))
      .sort((a, b) => b.sec - a.sec || en.seen[a.id].localeCompare(en.seen[b.id]))[0];
    return q && { ...take(q, kind), alt: 1 };
  };

  const listenQ = pick((q) => q.kind === 'listen', sec);
  const listenAlt = listenQ ? undefined : altOf('listen');
  const listen = listenQ ? [take(listenQ, 'listen')] : listenAlt ? [listenAlt] : [];
  // 短阅读：没做过的 → 旧题的另一篇 → 题库里的阅读题
  const readQ = pick((q) => q.kind === 'read', sec);
  const readAlt = readQ ? undefined : altOf('read');
  const readBank = readQ || readAlt ? undefined : pick((q) => isMain(q) && /阅读/.test(q.topicZh), sec);
  const read = readQ ? [take(readQ, 'read')] : readAlt ? [readAlt] : readBank ? [take(readBank, 'read')] : [];
  // 写句题没有新的了，就重写最久以前写过的
  const writes = pool.filter((q) => q.kind === 'write' && q.sec <= sec);
  const writeQ = pick((q) => q.kind === 'write', sec)
    || [...writes].sort((a, b) => String(en.seen[a.id]).localeCompare(String(en.seen[b.id])))[0];
  const write = writeQ ? [take(writeQ, 'write')] : [];

  const main: EnSlot[] = [];
  const room = EN_COUNT - review.length - listen.length - read.length - write.length;
  for (let i = 0; i < room; i++) {
    // 至少一道自己写
    const mustWrite = !main.some((s) => byId.get(s.id)!.qType !== 'choice');
    const q = (mustWrite && pick((x) => isMain(x) && x.qType !== 'choice', sec)) || pick(isMain, sec);
    if (!q) break;
    main.push(take(q, 'main'));
  }
  return { ...pages, slots: [...review, ...listen, ...main, ...read, ...write] };
}

/** 现在该做哪一道：正在学的优先，其次没做的，往后放过的最后 */
export const currentSlot = (day: EnDay): EnSlot | undefined =>
  day.slots.find((s) => s.r === 'wrong') || day.slots.find((s) => !s.r && !s.sk) || day.slots.find((s) => !s.r);

/** 屏幕上这一面，和答错后要换的另一面 */
export function facesOf(q: EnQuestion, slot?: Pick<EnSlot, 'chk' | 'alt'>): { shown: EnQuestion; variant: EnQuestion } {
  const fu = q.followUp;
  if (!fu) return { shown: q, variant: q };
  const other: EnQuestion = {
    ...q,
    id: `${q.id}_fu`,
    qType: fu.qType,
    promptEl: fu.promptEl,
    promptZh: fu.promptZh,
    options: fu.options || [],
    answerIndex: fu.answerIndex,
    expectedAnswer: fu.expectedAnswer,
    acceptableAnswers: fu.acceptableAnswers || [],
    listen: fu.listen,
    explanation: { ...q.explanation, stepByStepZh: fu.explanationZh || q.explanation.stepByStepZh },
  };
  return slot?.chk === 1 || slot?.alt ? { shown: other, variant: q } : { shown: q, variant: other };
}

// ── 记结果 ─────────────────────────────────────────

export interface EnAnswer {
  ok: boolean;
  ms: number;
  now: number;
  where: EnWhere;
  /** 听力看过原文 */
  peeked?: boolean;
  text?: string;
}

const patchSlot = (en: EnglishSyncState, today: string, id: string, patch: Partial<EnSlot>): EnglishSyncState => {
  const day = en.days[today];
  const slots = day.slots.map((s) => (s.id === id ? { ...s, ...patch } : s));
  const { done: _drop, ...rest } = day;
  return { ...en, days: { ...en.days, [today]: { ...rest, slots, ...(slots.every(slotCleared) ? { done: 1 as const } : {}) } } };
};

const baseLog = (q: EnQuestion, today: string, a: { ms: number; now: number; where: EnWhere }): AnswerLogEntry => ({
  d: today,
  m: EN_MODULE[a.where],
  q: q.id.slice(0, 40),
  ok: false,
  h: false,
  ms: Math.min(300000, Math.max(300, Math.round(a.ms))),
  t: a.now,
  bookCode: `${q.bookId}:p${q.fromPage}-${q.toPage}`,
  conceptSlug: q.conceptSlug,
});

export const startDay = (en: EnglishSyncState, today: string, day: EnDay): EnglishSyncState => ({
  ...en,
  page: day.to,
  days: { ...en.days, [today]: day },
});

/** 第一次作答：记对错、升降难度、安排检查 */
export function settleFirst(en: EnglishSyncState, today: string, slot: EnSlot, q: EnQuestion, a: EnAnswer): { en: EnglishSyncState; logs: AnswerLogEntry[] } {
  const isWrite = q.kind === 'write';
  const log: AnswerLogEntry = {
    ...baseLog(q, today, a),
    ok: a.ok,
    ...(a.peeked ? { h: true } : {}),
    ...(slot.chk ? { chk: slot.chk, ret48h: true } : { lv: questionLevel(q) }),
    ...(isWrite && a.text ? { a: a.text.slice(0, 120) } : {}),
    ...(!isWrite && a.text ? (a.ok ? { a: a.text.trim().slice(0, 40) } : { w: [a.text.trim().slice(0, 40)] }) : {}),
  };
  let due = en.due.filter((x) => x.id !== q.id);
  if (a.ok && !a.peeked && slot.chk === 1) due = [...due, { id: q.id, d: addDaysStr(today, SECOND_CHECK_GAP_DAYS), st: 7 }];
  else if (!isWrite && (!a.ok || (slot.chk && a.peeked))) due = [...due, { id: q.id, d: addDaysStr(today, 1), st: 1 }];

  let next: EnglishSyncState = { ...en, due, seen: { ...en.seen, [slot.alt ? altKey(q.id) : q.id]: today } };
  // 检查题和写句题不影响难度；看过原文才做对的也不算
  if (!slot.chk && !isWrite && !(a.ok && a.peeked)) {
    const track = pushTrack(en.track, a.ok);
    const lv = nextLevel({ state: { lv: en.lv || 2, lvUp: en.lvUp }, stage: 'extension', question: q, ok: a.ok, track });
    next = { ...next, ...lv, track };
  }
  next = patchSlot(next, today, q.id, a.ok ? { r: 'ok' } : { r: 'wrong', at: a.now });
  return { en: next, logs: [log] };
}

/** 重学走完 */
export function settleRemedy(
  en: EnglishSyncState, today: string, q: EnQuestion,
  r: Omit<RemedyResult, 'reason'> & { reason?: RemedyReason; now: number; where: EnWhere }
): { en: EnglishSyncState; logs: AnswerLogEntry[] } {
  return {
    en: patchSlot(en, today, q.id, { r: 'fixed' }),
    logs: [{
      ...baseLog(q, today, { ms: r.elapsedMs, now: r.now, where: r.where }),
      q: `${q.id.slice(0, 36)}_fu`,
      ok: r.variantOk,
      fu: true,
      fuAttempts: r.attempts,
      ...(r.reason ? { rs: r.reason } : {}),
      ...(r.needsTutor ? { nt: true } : {}),
      ...remedyLogFields(r),
    }],
  };
}

/** 没做完就离开这一题。答错过的隔天照样再考；没答过的只能往后放一次 */
export function leaveSlot(en: EnglishSyncState, today: string, slot: EnSlot, how: 'skip' | 'report' | 'save'): EnglishSyncState {
  if (how === 'report') return patchSlot(en, today, slot.id, { r: slot.r === 'wrong' ? 'later' : 'reported' });
  if (how === 'save') return patchSlot(en, today, slot.id, { r: 'saved' });
  if (slot.r === 'wrong') return patchSlot(en, today, slot.id, { r: 'later' });
  return slot.sk ? en : patchSlot(en, today, slot.id, { sk: 1 });
}

export const bumpTries = (en: EnglishSyncState, today: string, slot: EnSlot): EnglishSyncState =>
  patchSlot(en, today, slot.id, { tries: (slot.tries || 0) + 1 });

/** 云端只留最近 30 天的明细 */
export function compactEnglish(en: EnglishSyncState): EnglishSyncState {
  const keep = Object.keys(en.days || {}).sort().slice(-30);
  return {
    ...en,
    seen: Object.fromEntries(Object.entries(en.seen || {}).sort((a, b) => a[1].localeCompare(b[1])).slice(-700)),
    due: (en.due || []).slice(-80),
    days: Object.fromEntries(keep.map((d) => [d, en.days[d]])),
  };
}
