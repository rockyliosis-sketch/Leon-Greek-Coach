import type { DailyMissionRecord, VocabSrsEntry } from '../dbService';
import {
  formatSessionsGreece,
  getLiveElapsedSec,
  normalizeGreekKey,
} from './dailyMissionHelpers';
import { GLOSSARY_RANGE, getBookFrontier, normalizeMarks, type PageMark } from './pageProgress';
import { ENGLISH_BLOCK_ID, isEnglishBlockDone, isEnglishRequired } from './optionalBlocks';
import glossaryV2Data from '../data/glossary_v2.json';
import vocabV2Data from '../data/vocabulary_v2.json';

export const PRACTICE_MODULE_LABELS: Record<string, string> = {
  matching: '连连看',
  spelling: '拼字大作战',
  tf: '判断对错',
  truefalse: '判断对错',
  reading: '每日一篇阅读',
  daily_reading: '每日一篇阅读',
  quiz: '选择题',
  quiz_grammar: '语法选择题',
  cloze: '选词填空',
  grzh: '希译中',
  gr_zh: '希译中',
  translation_gr_zh: '希译中',
  zhgr: '中译希',
  zh_gr: '中译希',
  translation_zh_gr: '中译希',
  glossary: '单词表复习',
  glossary_review: '单词表复习',
  grammar: '语法特训',
  grammar_drill: '语法特训',
  mg_math: '示范中学数学',
  mg_greek: '示范中学语文',
};

export const ADAPTIVE_BLOCK1_MODULES = new Set(['adaptive_g3', 'adaptive_b1', 'adaptive_cycle']);
export const ADAPTIVE_BLOCK3_MODULES = new Set(['adaptive_frontier', 'adaptive_mock']);

const BOOK_ID_ZH_LABELS: Record<string, string> = {
  'g3-glossa-wb-a': '三年级希腊语 Α',
  'g3-glossa-wb-b': '三年级希腊语 Β',
  'g3-math-wb-a': '三年级数学 Α',
  'g3-math-wb-b': '三年级数学 Β',
  'g3-math-wb-g': '三年级数学 Γ',
  'g3-math-wb-d': '三年级数学 Δ',
  'g3-istoria-wb': '三年级历史',
  'g4-glossa-wb-a': '四年级希腊语 Α',
  'g4-glossa-wb-b': '四年级希腊语 Β',
  'g4-math-wb-a': '四年级数学 Α',
  'g4-math-wb-b': '四年级数学 Β',
  'g4-math-wb-g': '四年级数学 Γ',
  'g4-math-wb-d': '四年级数学 Δ',
  'g4-istoria-wb': '四年级历史',
  'g4-agglika': '四年级英语课本',
  'g4-agglika-sb': '四年级英语课本',
  'g4-agglika-wb': '四年级英语活动手册',
  'g3-glossa-a': '三年级希腊语课本 Α',
  'g3-glossa-b': '三年级希腊语课本 Β',
  'g4-glossa-a': '四年级希腊语课本 Α',
  'g4-glossa-b': '四年级希腊语课本 Β',
  'g3-math': '三年级数学课本',
  'g4-math': '四年级数学课本',
  'g3-istoria': '三年级历史课本',
  'g4-istoria': '四年级历史课本',
};

const RAW_INTERNAL_QID_RE = /^(?:g[34]-[a-z]+-(?:wb|sb)|ret48h_|loc_|dr_)/i;

function parseAdaptiveSectionLabel(entry: any): {
  key: string;
  label: string;
  tier: 'base' | 'ext' | 'other';
} {
  const qStr = String(entry?.q || '').trim();
  const bookCode = String(entry?.bookCode || '').trim();
  const tier: 'base' | 'ext' | 'other' =
    /-(?:e|ext)-\d/i.test(qStr) ? 'ext' : /-(?:b|base)-\d/i.test(qStr) ? 'base' : 'other';

  let bookId = '';
  let pagePart = '';

  if (bookCode) {
    const [bPart, pPart] = bookCode.split(':');
    if (bPart) bookId = bPart.trim();
    if (pPart) {
      const m = pPart.match(/p(\d+)(?:-(\d+))?/i);
      if (m) {
        pagePart = m[2] && m[2] !== m[1] ? `P.${m[1]}-${m[2]}` : `P.${m[1]}`;
      }
    }
  }

  if (!bookId && qStr) {
    const cleanQ = qStr.replace(/^ret48h_/, '');
    const mBook = cleanQ.match(/^(g[34]-(?:glossa|math|istoria|agglika)(?:-wb(?:-[abgd])?|-sb)?)/i);
    if (mBook) bookId = mBook[1].toLowerCase();
  }

  if (!pagePart && qStr) {
    const mPage = qStr.match(/-p(\d+)(?:_(\d+))?/i);
    if (mPage) {
      pagePart = mPage[2] && mPage[2] !== mPage[1] ? `P.${mPage[1]}-${mPage[2]}` : `P.${mPage[1]}`;
    }
  }

  const bookLabel =
    BOOK_ID_ZH_LABELS[bookId] ||
    (bookId ? bookId : String(entry?.m || '') === 'adaptive_frontier' ? '四年级超前推进' : '三年级阶梯补课');
  const label = pagePart ? `${bookLabel} · ${pagePart}` : bookLabel;
  return { key: label, label, tier };
}

export interface ReportWordPair {
  greek: string;
  chinese: string;
  source?: string;
  level?: number;
}

export interface VocabSlotReportItem {
  key: 'morning' | 'afternoon' | 'night';
  label: string;
  elapsedSec: number;
  completed: boolean;
  timeRange: string;
}

export interface BlockTimeReportItem {
  elapsedSec: number;
  timeRange: string;
}

export interface PracticeModuleStat {
  label: string;
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
  activeSec: number;
}

export interface PracticeWrongItem {
  q: string;
  chinese?: string;
  moduleLabel: string;
  count: number;
}

export interface AdaptiveSectionStat {
  label: string;
  total: number;
  correct: number;
  wrong: number;
  accuracy: number;
  baseWrong: number;
  extWrong: number;
  fuTotal: number;
  fuCorrect: number;
  activeSec: number;
}

export interface AdaptiveBlockReportSummary {
  mainTotal: number;
  mainCorrect: number;
  mainWrong: number;
  accuracy: number;
  fuTotal: number;
  fuCorrect: number;
  activeSec: number;
  timeRange: string;
  sections: AdaptiveSectionStat[];
}

export interface EnglishBlockReportSummary {
  total: number;
  correct: number;
  elapsedSec: number;
  /** 每一部分做了几道、首答对几道；跟读不判对错，不写对几道 */
  parts?: Array<{ label: string; total: number; correct?: number }>;
  /** 整个区块四做完没有；还没开始必做的日子不写 */
  blockDone?: boolean;
  /** 必做的英语单词：背完 / 没背完；还没开始必做的日子不写 */
  wordsDone?: boolean;
  /** 一次就默写对的词、当天错过的词（最多各列 30 个） */
  wordsOk?: string[];
  wordsMissed?: string[];
}

const EN_PART_ORDER = ['单词', '连词成句', '听写句子', '听力', '句型', '阅读', '写句', '跟读', '学校英语'];
/** 从题号看出是哪一部分；摸底不列 */
function englishPartOf(module: string, q: string): string {
  if (module !== 'english_core') return '学校英语';
  if (q.startsWith('ew-')) return '单词';
  const kind = q.match(/^e[cs]-([a-z]+)-/)?.[1] || '';
  return { order: '连词成句', dict: '听写句子', listen: '听力', pattern: '句型', read: '阅读', write: '写句', speak: '跟读' }[kind] || '';
}

/** 日报里区块四的几行字；没做、也还没开始必做的日子返回空 */
export function formatEnglishBlockReportLines(
  englishBlock: EnglishBlockReportSummary | undefined,
  formatElapsed: (sec: number) => string
): string[] {
  if (!englishBlock || (englishBlock.total <= 0 && englishBlock.blockDone === undefined && englishBlock.wordsDone === undefined)) return [];
  const { total, correct, elapsedSec, parts, blockDone, wordsDone, wordsOk, wordsMissed } = englishBlock;
  const state = blockDone === undefined ? '' : blockDone ? '，今天已完成' : '，今天没做完';
  const head = total > 0
    ? `区块四（英语 · 用时 ${formatElapsed(elapsedSec)} · 做了 ${total} 题，首答对 ${correct} 题）${state}`
    : `区块四（英语）${state || ''}`;
  const lines = [head];
  if (parts?.length) lines.push(`练了什么：${parts.map((p) => `${p.label} ${p.total}${p.correct === undefined ? ' 句' : ` 题对 ${p.correct}`}`).join('，')}`);
  if (wordsDone !== undefined) lines.push(wordsDone ? '英语单词已背完' : '英语单词没背完');
  if (wordsOk?.length) lines.push(`默写一次就对：${wordsOk.join('、')}`);
  if (wordsMissed?.length) lines.push(`写错过的：${wordsMissed.join('、')}`);
  return lines;
}

export interface DailyReportComputedData {
  totalBlockSec: number;
  totalVocabSec: number;
  vocabDoneCount: number;
  vocabSlots: VocabSlotReportItem[];
  blocks: {
    block_school: BlockTimeReportItem;
    block_web: BlockTimeReportItem;
    block_preview: BlockTimeReportItem;
  };
  paperVocab: {
    a2PrevIdx: number;
    a2Idx: number;
    a2Total: number;
    a2Remaining: number;
    a2AnchorWord: ReportWordPair | null;
    b1PrevIdx: number;
    b1Idx: number;
    b1Total: number;
    b1Remaining: number;
    b1AnchorWord: ReportWordPair | null;
    todayNewWords: ReportWordPair[];
  };
  srsVocab: {
    masteredToday: ReportWordPair[];
    unmasteredToday: ReportWordPair[];
    unreviewedTodayEntered: ReportWordPair[];
    duePendingCount: number;
  };
  practice: {
    total: number;
    correct: number;
    wrong: number;
    skipped: number;
    accuracy: number;
    activeSec: number;
    timeRange: string;
    newCount: number;
    reviewCount: number;
    modules: PracticeModuleStat[];
    wrongItems: PracticeWrongItem[];
  };
  adaptiveBlock1: AdaptiveBlockReportSummary;
  adaptiveBlock3: AdaptiveBlockReportSummary;
  englishBlock: EnglishBlockReportSummary;
}

let staticDictCache: Map<string, { greek: string; chinese: string }> | null = null;

function getStaticGreekDict(): Map<string, { greek: string; chinese: string }> {
  if (staticDictCache) return staticDictCache;
  const map = new Map<string, { greek: string; chinese: string }>();
  const add = (gr?: string, zh?: string) => {
    const g = String(gr || '').trim();
    const c = String(zh || '').trim();
    if (!g || !c) return;
    const k = normalizeGreekKey(g);
    if (k && !map.has(k)) {
      map.set(k, { greek: g, chinese: c });
    }
  };
  const gLists = (glossaryV2Data as any)?.lists || {};
  for (const list of [gLists.A2, gLists.B1, gLists.A1]) {
    if (!Array.isArray(list)) continue;
    for (const w of list) add(w?.word_greek, w?.word_chinese);
  }
  const vList = Array.isArray((vocabV2Data as any)?.words)
    ? (vocabV2Data as any).words
    : Array.isArray(vocabV2Data)
      ? (vocabV2Data as any)
      : [];
  for (const w of vList) add(w?.word_greek, w?.word_chinese);
  staticDictCache = map;
  return map;
}

function getFrontierBeforeDate(marks: PageMark[], bookId: string, dateStr: string): number {
  const before = (marks || []).filter((m) => m.bookId === bookId && m.upToPage > 0 && m.date && m.date < dateStr);
  const norm = normalizeMarks(before, bookId);
  return norm.length ? Math.max(...norm.map((m) => m.upToPage)) : 0;
}

function getFrontierUpToDate(marks: PageMark[], bookId: string, dateStr: string): number {
  const upto = (marks || []).filter((m) => m.bookId === bookId && m.upToPage > 0 && m.date && m.date <= dateStr);
  const norm = normalizeMarks(upto, bookId);
  if (norm.length) return Math.max(...norm.map((m) => m.upToPage));
  return getBookFrontier(marks || [], bookId);
}

export interface BuildDailyReportInput {
  todayStr: string;
  mission: DailyMissionRecord;
  todayWords: any[];
  pageProgress: PageMark[];
  answerLog?: any[];
  vocabSrs?: Record<string, VocabSrsEntry>;
  englishWordsDone?: boolean;
  customVocab?: any[];
  nowMs?: number;
}

export function buildDailyReportData(input: BuildDailyReportInput): DailyReportComputedData {
  const {
    todayStr,
    mission,
    todayWords = [],
    pageProgress = [],
    answerLog = [],
    vocabSrs = {},
    englishWordsDone,
    customVocab = [],
    nowMs = Date.now(),
  } = input;

  // Build Greek -> { greek, chinese } lookup (customVocab overrides static dict)
  const dict = new Map(getStaticGreekDict());
  for (const w of [...(customVocab || []), ...(todayWords || [])]) {
    const g = String(w?.word_greek || '').trim();
    const c = String(w?.word_chinese || '').trim();
    if (!g) continue;
    const k = normalizeGreekKey(g);
    if (k) dict.set(k, { greek: g, chinese: c });
  }

  // 1. Vocab 3 slots (duration + Greece HH:MM-HH:MM)
  const vt = mission.vocabTimers || {
    morning: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(mission.vocabChecks?.morning) },
    afternoon: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(mission.vocabChecks?.afternoon) },
    night: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(mission.vocabChecks?.night) },
  };
  const slotDefs: Array<{ key: 'morning' | 'afternoon' | 'night'; label: string }> = [
    { key: 'morning', label: '早间背词' },
    { key: 'afternoon', label: '午后快刷' },
    { key: 'night', label: '睡前锁存' },
  ];
  const vocabSlots: VocabSlotReportItem[] = slotDefs.map(({ key, label }) => {
    const st = vt[key];
    const elapsedSec = getLiveElapsedSec(st?.elapsedSec, st?.runningSinceMs, nowMs);
    const completed = Boolean(mission.vocabChecks?.[key] || st?.completed);
    const timeRange = formatSessionsGreece(st?.sessions, st?.runningSinceMs);
    return { key, label, elapsedSec, completed, timeRange };
  });
  const totalVocabSec = vocabSlots.reduce((s, x) => s + x.elapsedSec, 0);
  const vocabDoneCount = vocabSlots.filter((x) => x.completed).length;

  // 2. Three main blocks (duration + Greece HH:MM-HH:MM) — block_english is timed separately
  const blockEntries = Object.entries(mission.blocks || {});
  const totalBlockSec = blockEntries
    .filter(([id]) => id !== ENGLISH_BLOCK_ID)
    .reduce((sum, [, b]) => sum + getLiveElapsedSec(b?.elapsedSec, b?.runningSinceMs, nowMs), 0);
  const engBlockState = mission.blocks?.[ENGLISH_BLOCK_ID];
  const englishBlock: EnglishBlockReportSummary = {
    total: 0,
    correct: 0,
    elapsedSec: getLiveElapsedSec(engBlockState?.elapsedSec, engBlockState?.runningSinceMs, nowMs),
  };
  const buildBlockItem = (key: 'block_school' | 'block_web' | 'block_preview'): BlockTimeReportItem => {
    const b = mission.blocks?.[key];
    return {
      elapsedSec: getLiveElapsedSec(b?.elapsedSec, b?.runningSinceMs, nowMs),
      timeRange: formatSessionsGreece(b?.sessions, b?.runningSinceMs),
    };
  };
  const blocks = {
    block_school: buildBlockItem('block_school'),
    block_web: buildBlockItem('block_web'),
    block_preview: buildBlockItem('block_preview'),
  };

  // 3. Paper glossary delta (what was memorized today vs remaining)
  const gLists = (glossaryV2Data as any)?.lists || {};
  const a2List = (gLists.A2 || []) as Array<{ idx: number; word_greek: string; word_chinese: string }>;
  const b1List = (gLists.B1 || []) as Array<{ idx: number; word_greek: string; word_chinese: string }>;

  const a2PrevIdx = getFrontierBeforeDate(pageProgress, 'glossary-a2', todayStr);
  const a2Idx = getFrontierUpToDate(pageProgress, 'glossary-a2', todayStr);
  const a2Total = GLOSSARY_RANGE['glossary-a2']?.max || a2List.length || 1682;
  const a2AnchorRaw = a2Idx ? a2List.find((w) => w.idx === a2Idx) : null;

  const b1PrevIdx = getFrontierBeforeDate(pageProgress, 'glossary-b1', todayStr);
  const b1Idx = getFrontierUpToDate(pageProgress, 'glossary-b1', todayStr);
  const b1Total = GLOSSARY_RANGE['glossary-b1']?.max || b1List.length || 967;
  const b1AnchorRaw = b1Idx ? b1List.find((w) => w.idx === b1Idx) : null;

  const paperTodayNewWords: ReportWordPair[] = [];
  if (a2Idx > a2PrevIdx && a2PrevIdx > 0) {
    for (const w of a2List) {
      if (w.idx > a2PrevIdx && w.idx <= a2Idx) {
        paperTodayNewWords.push({ greek: w.word_greek, chinese: w.word_chinese, source: 'A2词表' });
      }
    }
  } else if (a2Idx > 0 && a2PrevIdx === 0 && pageProgress.some((m) => m.bookId === 'glossary-a2' && m.date === todayStr)) {
    for (const w of a2List) {
      if (w.idx <= Math.min(a2Idx, 40)) {
        paperTodayNewWords.push({ greek: w.word_greek, chinese: w.word_chinese, source: 'A2词表' });
      }
    }
  }
  if (b1Idx > b1PrevIdx && b1PrevIdx > 0) {
    for (const w of b1List) {
      if (w.idx > b1PrevIdx && w.idx <= b1Idx) {
        paperTodayNewWords.push({ greek: w.word_greek, chinese: w.word_chinese, source: 'B词表' });
      }
    }
  }

  // 4. SRS flashcard words reviewed today (mastered vs unmastered) & today's unreviewed entered words
  const masteredToday: ReportWordPair[] = [];
  const unmasteredToday: ReportWordPair[] = [];
  const reviewedKeysToday = new Set<string>();
  let duePendingCount = 0;

  for (const [key, entry] of Object.entries(vocabSrs || {})) {
    if (!entry) continue;
    if (entry.lastReviewed === todayStr) {
      reviewedKeysToday.add(key);
      const found = dict.get(key);
      const pair: ReportWordPair = {
        greek: found?.greek || key,
        chinese: found?.chinese || '',
        level: entry.level,
      };
      if ((entry.level ?? 0) >= 1) {
        masteredToday.push(pair);
      } else {
        unmasteredToday.push(pair);
      }
    } else if (entry.nextDue && entry.nextDue <= todayStr) {
      duePendingCount += 1;
    }
  }

  const unreviewedTodayEntered: ReportWordPair[] = [];
  const todayNewKeySet = new Set<string>();
  for (const w of paperTodayNewWords) {
    const k = normalizeGreekKey(w.greek);
    if (k) todayNewKeySet.add(k);
  }
  for (const w of todayWords || []) {
    const g = String(w?.word_greek || '').trim();
    const c = String(w?.word_chinese || '').trim();
    if (!g) continue;
    const k = normalizeGreekKey(g);
    if (k) {
      todayNewKeySet.add(k);
      if (!reviewedKeysToday.has(k)) {
        unreviewedTodayEntered.push({ greek: g, chinese: c, source: '今日新录' });
      }
    }
  }

  // 5. Route today's answerLog into Block 1 adaptive, Block 3 adaptive, and Block 2 pure /practice (+ Model Gym)
  const rawLog = Array.isArray(answerLog) ? answerLog : [];
  const todayEntries = rawLog.filter((e: any) => e && String(e.d || '') === todayStr && !e.hg);
  let total = 0;
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let totalMs = 0;
  let newCount = 0;
  let reviewCount = 0;
  const timestamps: number[] = [];
  const byMod: Record<
    string,
    { label: string; total: number; correct: number; wrong: number; skipped: number; ms: number }
  > = {};
  const wrongMap = new Map<string, PracticeWrongItem>();

  interface AdaptiveBucket {
    mainTotal: number;
    mainCorrect: number;
    mainWrong: number;
    fuTotal: number;
    fuCorrect: number;
    totalMs: number;
    timestamps: number[];
    sections: Map<
      string,
      {
        label: string;
        total: number;
        correct: number;
        wrong: number;
        baseWrong: number;
        extWrong: number;
        fuTotal: number;
        fuCorrect: number;
        ms: number;
      }
    >;
  }
  const createAdaptiveBucket = (): AdaptiveBucket => ({
    mainTotal: 0,
    mainCorrect: 0,
    mainWrong: 0,
    fuTotal: 0,
    fuCorrect: 0,
    totalMs: 0,
    timestamps: [],
    sections: new Map(),
  });
  const b1Adaptive = createAdaptiveBucket();
  const b3Adaptive = createAdaptiveBucket();

  const groupTimestamps = (tsList: number[]): string => {
    if (!tsList.length) return '';
    const sorted = [...tsList].sort((a, b) => a - b);
    const segs: Array<{ startMs: number; endMs: number }> = [];
    for (const ts of sorted) {
      const last = segs[segs.length - 1];
      if (last && ts - last.endMs <= 20 * 60 * 1000) {
        last.endMs = ts;
      } else {
        segs.push({ startMs: ts, endMs: ts });
      }
    }
    return formatSessionsGreece(segs, null);
  };

  const enParts = new Map<string, { total: number; correct?: number }>();
  const enSpelled = new Map<string, { en: string; missed: boolean }>();
  for (const e of todayEntries) {
    const mKey = String(e.m || 'other');
    const isSkip = Boolean(e.s);
    const isOk = Boolean(e.ok);
    const isHint = Boolean(e.h);
    const ms = Number(e.ms) || 0;
    const validMs = ms > 0 && ms < 300000 ? ms : 0;
    const ts = Number(e.t);
    const validTs = Number.isFinite(ts) && ts > 1_600_000_000_000 ? ts : 0;
    const qText = String(e.q || '').trim();

    // Block 4 English (school English + daily core course) is routed out before Block 1/2/3
    if (/^english_/.test(mKey)) {
      if (mKey === 'english_core' && !isSkip && qText.endsWith('#spell')) {
        const w = enSpelled.get(qText) || { en: '', missed: false };
        // 拼对时记下的作答就是这个词；错过的词当天拼对后，也能从那次作答知道是哪个词
        if (isOk) w.en = String(e.a || w.en).toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
        else w.missed = true;
        enSpelled.set(qText, w);
      }
      if (!isSkip && !e.fu && !e.extra) {
        englishBlock.total += 1;
        if (isOk) englishBlock.correct += 1;
      }
      const part = !isSkip && !e.fu ? englishPartOf(mKey, qText) : '';
      if (part && (!e.extra || part === '跟读')) {
        const p = enParts.get(part) || { total: 0, ...(part === '跟读' ? {} : { correct: 0 }) };
        p.total += 1;
        if (isOk && p.correct !== undefined) p.correct += 1;
        enParts.set(part, p);
      }
      continue;
    }

    // Adaptive Block 1 / Block 3 entries are routed out of Block 2 /practice
    if (ADAPTIVE_BLOCK1_MODULES.has(mKey) || ADAPTIVE_BLOCK3_MODULES.has(mKey)) {
      const bucket = ADAPTIVE_BLOCK1_MODULES.has(mKey) ? b1Adaptive : b3Adaptive;
      if (validMs > 0) bucket.totalMs += validMs;
      if (validTs > 0) bucket.timestamps.push(validTs);
      const secInfo = parseAdaptiveSectionLabel(e);
      let sec = bucket.sections.get(secInfo.key);
      if (!sec) {
        sec = {
          label: secInfo.label,
          total: 0,
          correct: 0,
          wrong: 0,
          baseWrong: 0,
          extWrong: 0,
          fuTotal: 0,
          fuCorrect: 0,
          ms: 0,
        };
        bucket.sections.set(secInfo.key, sec);
      }
      if (validMs > 0) sec.ms += validMs;
      const isFu = Boolean(e.fu) || qText.endsWith('_fu');
      if (isFu) {
        bucket.fuTotal += 1;
        sec.fuTotal += 1;
        if (isOk) {
          bucket.fuCorrect += 1;
          sec.fuCorrect += 1;
        }
      } else if (!isSkip) {
        bucket.mainTotal += 1;
        sec.total += 1;
        if (isOk) {
          bucket.mainCorrect += 1;
          sec.correct += 1;
        } else {
          bucket.mainWrong += 1;
          sec.wrong += 1;
          if (secInfo.tier === 'base') sec.baseWrong += 1;
          else if (secInfo.tier === 'ext') sec.extWrong += 1;
        }
      }
      continue;
    }

    total += 1;
    if (isSkip) skipped += 1;
    else if (isOk) correct += 1;
    else wrong += 1;

    if (validMs > 0) totalMs += validMs;
    if (validTs > 0) timestamps.push(validTs);

    const label = PRACTICE_MODULE_LABELS[mKey] || mKey;
    if (!byMod[label]) {
      byMod[label] = { label, total: 0, correct: 0, wrong: 0, skipped: 0, ms: 0 };
    }
    byMod[label].total += 1;
    if (isSkip) byMod[label].skipped += 1;
    else if (isOk) byMod[label].correct += 1;
    else byMod[label].wrong += 1;
    if (validMs > 0) byMod[label].ms += validMs;

    const qNorm = normalizeGreekKey(qText);
    if (qNorm && todayNewKeySet.has(qNorm)) {
      newCount += 1;
    } else {
      reviewCount += 1;
    }

    if ((!isOk || isHint || isSkip) && !RAW_INTERNAL_QID_RE.test(qText)) {
      const wKey = `${label}::${qText || '(未命名题)'}`;
      const existing = wrongMap.get(wKey);
      if (existing) {
        existing.count += 1;
      } else {
        const lookup = qNorm ? dict.get(qNorm) : undefined;
        wrongMap.set(wKey, {
          q: qText || '(未命名题)',
          chinese: lookup?.chinese,
          moduleLabel: label,
          count: 1,
        });
      }
    }
  }

  const finalizeAdaptiveBucket = (b: AdaptiveBucket): AdaptiveBlockReportSummary => ({
    mainTotal: b.mainTotal,
    mainCorrect: b.mainCorrect,
    mainWrong: b.mainWrong,
    accuracy: b.mainTotal > 0 ? Math.round((b.mainCorrect / b.mainTotal) * 1000) / 10 : 0,
    fuTotal: b.fuTotal,
    fuCorrect: b.fuCorrect,
    activeSec: Math.round(b.totalMs / 1000),
    timeRange: groupTimestamps(b.timestamps),
    sections: Array.from(b.sections.values())
      .map((s) => ({
        label: s.label,
        total: s.total,
        correct: s.correct,
        wrong: s.wrong,
        accuracy: s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0,
        baseWrong: s.baseWrong,
        extWrong: s.extWrong,
        fuTotal: s.fuTotal,
        fuCorrect: s.fuCorrect,
        activeSec: Math.round(s.ms / 1000),
      }))
      .sort((a, b2) => b2.total - a.total),
  });

  // Group practice timestamps into Greece HH:MM-HH:MM segments (split if gap > 20 min)
  const practiceTimeRange = groupTimestamps(timestamps);

  const graded = correct + wrong;
  const accuracy = graded > 0 ? Math.round((correct / graded) * 1000) / 10 : 0;
  const activeSec = Math.round(totalMs / 1000);
  const modules: PracticeModuleStat[] = Object.values(byMod)
    .map((m) => {
      const mGraded = m.correct + m.wrong;
      return {
        label: m.label,
        total: m.total,
        correct: m.correct,
        wrong: m.wrong,
        skipped: m.skipped,
        accuracy: mGraded > 0 ? Math.round((m.correct / mGraded) * 100) : 0,
        activeSec: Math.round(m.ms / 1000),
      };
    })
    .sort((a, b) => b.total - a.total);

  const wrongItems = Array.from(wrongMap.values()).sort((a, b) => b.count - a.count);

  const spelledAll = [...enSpelled.values()].filter((w) => w.en);
  const spelledOk = spelledAll.filter((w) => !w.missed).map((w) => w.en);
  const spelledMissed = spelledAll.filter((w) => w.missed).map((w) => w.en);

  return {
    totalBlockSec,
    totalVocabSec,
    vocabDoneCount,
    vocabSlots,
    blocks,
    paperVocab: {
      a2PrevIdx,
      a2Idx,
      a2Total,
      a2Remaining: Math.max(0, a2Total - a2Idx),
      a2AnchorWord: a2AnchorRaw
        ? { greek: a2AnchorRaw.word_greek, chinese: a2AnchorRaw.word_chinese }
        : null,
      b1PrevIdx,
      b1Idx,
      b1Total,
      b1Remaining: Math.max(0, b1Total - b1Idx),
      b1AnchorWord: b1AnchorRaw
        ? { greek: b1AnchorRaw.word_greek, chinese: b1AnchorRaw.word_chinese }
        : null,
      todayNewWords: paperTodayNewWords,
    },
    srsVocab: {
      masteredToday,
      unmasteredToday,
      unreviewedTodayEntered,
      duePendingCount,
    },
    practice: {
      total,
      correct,
      wrong,
      skipped,
      accuracy,
      activeSec,
      timeRange: practiceTimeRange,
      newCount,
      reviewCount,
      modules,
      wrongItems,
    },
    adaptiveBlock1: finalizeAdaptiveBucket(b1Adaptive),
    adaptiveBlock3: finalizeAdaptiveBucket(b3Adaptive),
    englishBlock: {
      ...englishBlock,
      ...(englishWordsDone !== undefined && isEnglishRequired(todayStr) ? { wordsDone: englishWordsDone } : {}),
      ...(isEnglishRequired(todayStr) ? { blockDone: isEnglishBlockDone(mission.blocks) } : {}),
      ...(enParts.size ? { parts: EN_PART_ORDER.flatMap((label) => (enParts.has(label) ? [{ label, ...enParts.get(label)! }] : [])) } : {}),
      ...(spelledOk.length ? { wordsOk: spelledOk.slice(0, 30) } : {}),
      ...(spelledMissed.length ? { wordsMissed: spelledMissed.slice(0, 30) } : {}),
    },
  };
}
