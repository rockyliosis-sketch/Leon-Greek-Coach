/** 每日一篇：两遍阅读的规则。第一遍不能查词，只算独立分；第二遍可查词，成绩单独记。 */

export interface GlossEntry { lemma: string; zh: string; el: string; ex: string; book: { el: string; zh: string } }
export interface ReadingQuestion {
  id: string; kindZh: string; promptEl: string; options: string[]; answer: number;
  /** 依据句，格式「段.句」，点中任意一句都算对 */
  evidence: string[];
}
export interface Reading {
  id: string; series: string; part: number; genreZh: string; cover: string; words: number; tier: number;
  titleEl: string; hookEl: string; sourceZh: string; nextEl: string;
  paragraphs: string[][];
  guesses: { q: string; options: string[]; answer: number }[];
  /** 第二天开头问，不给看短文 */
  recall: { promptEl: string; options: string[]; answer: number };
  questions: ReadingQuestion[];
  /** 全对时也要拿这一题找依据，免得是猜中的 */
  checkIfPerfect: string;
  gloss: Record<string, GlossEntry>;
  small: Record<string, string>;
}

export const MAX_LOOKUPS = 8;
export const MAX_SAVED = 5;
/** 每一级大约多少词 */
export const TIER_WORDS = [100, 150, 200, 300, 450];

export const tokenize = (sentence: string): string[] => sentence.match(/[\p{L}\p{M}]+|[^\p{L}\p{M}]+/gu) || [];
export const isWord = (token: string): boolean => /\p{L}/u.test(token);
export const wordKey = (token: string): string => token.toLowerCase();

export const independentScore = (r: Reading, first: Record<string, number>): number =>
  r.questions.filter((q) => first[q.id] === q.answer).length;

/** 第二遍要做的题：错的和跳过的；全对时留一题找依据 */
export const reviewQuestions = (r: Reading, first: Record<string, number>): ReadingQuestion[] => {
  const wrong = r.questions.filter((q) => first[q.id] !== q.answer);
  return wrong.length ? wrong : r.questions.filter((q) => q.id === r.checkIfPerfect);
};

export interface ReadingOutcome { tier: number; score: number; total: number; tooHard: boolean }

/** history 从旧到新。查词超量立刻降；连续两篇低于 50% 降；同一级最近 4 篇有 3 篇达 80% 升 */
export const nextTier = (history: ReadingOutcome[]): number => {
  const last = history[history.length - 1];
  if (!last) return 0;
  const down = Math.max(0, last.tier - 1);
  if (last.tooHard) return down;
  const sameTier: ReadingOutcome[] = [];
  for (let i = history.length - 1; i >= 0 && history[i].tier === last.tier; i -= 1) sameTier.push(history[i]);
  const rate = (o: ReadingOutcome) => o.score / o.total;
  if (sameTier.length >= 2 && sameTier.slice(0, 2).every((o) => rate(o) < 0.5)) return down;
  if (sameTier.slice(0, 4).filter((o) => rate(o) >= 0.8 && !o.tooHard).length >= 3) {
    return Math.min(TIER_WORDS.length - 1, last.tier + 1);
  }
  return last.tier;
};

// ---------------------------------------------------------------------------
// 每日任务里的位置：2026-12-27 起顶替「判断对错」；读完库存就自动换回判断题
// ---------------------------------------------------------------------------

export interface ReadingIndexItem { id: string; series: string; part: number; titleEl: string }

/** 云端 shared_state.daily_reading，一篇一条，永久保留（逐题流水只留 7 天） */
export interface DailyReadingRecord {
  /** 第一遍交卷那天 */
  d: string;
  first: Record<string, number>;
  score: number;
  total: number;
  sec: number;
  tier: number;
  marked?: string[];
  /** 第二遍也做完那天；没有就是还没读完 */
  doneD?: string;
  fixed?: number;
  reviewTotal?: number;
  looked?: number;
  tooHard?: boolean;
  /** 哪天做过「昨天讲到哪儿了」，一篇只问一次 */
  recallD?: string;
}
export type DailyReadingState = Record<string, DailyReadingRecord>;

export const READING_START_DATE = '2026-12-27';
export const LOW_STOCK = 4;

export const readingsLeft = (index: ReadingIndexItem[], state: DailyReadingState): number =>
  index.filter((x) => !state[x.id]?.doneD).length;

/** 今天第三个模块是阅读还是判断题 */
export const thirdModule = (
  dateStr: string, completed: string[], left: number
): 'daily_reading' | 'truefalse' => {
  if (completed.includes('daily_reading')) return 'daily_reading';
  if (dateStr < READING_START_DATE || completed.includes('truefalse')) return 'truefalse';
  return left > 0 ? 'daily_reading' : 'truefalse';
};

/** 九大模块里这一项做没做；第三项做了阅读或判断题都算，旧日期不受影响 */
export const isCoreModuleDone = (mod: string, completed: readonly string[]): boolean =>
  mod === 'truefalse' || mod === 'daily_reading'
    ? completed.includes('truefalse') || completed.includes('daily_reading')
    : completed.includes(mod);

export interface ReadingPlan { offered: string[]; resumeId?: string; recallId?: string }

/** 没读完的那篇优先接着读；否则每个系列给出下一集。最近读完的一篇先回想 */
export const planReadings = (index: ReadingIndexItem[], state: DailyReadingState, today: string): ReadingPlan => {
  const unfinished = index.find((x) => state[x.id] && !state[x.id].doneD);
  if (unfinished) return { offered: [unfinished.id], resumeId: unfinished.id };
  const offered: string[] = [];
  const seen = new Set<string>();
  for (const x of [...index].sort((a, b) => a.part - b.part)) {
    if (state[x.id]?.doneD || seen.has(x.series)) continue;
    seen.add(x.series);
    offered.push(x.id);
  }
  const last = index
    .filter((x) => state[x.id]?.doneD)
    .sort((a, b) => String(state[b.id].doneD).localeCompare(String(state[a.id].doneD)))[0];
  const recallId = last && String(state[last.id].doneD) < today && !state[last.id].recallD ? last.id : undefined;
  return { offered, recallId };
};

/** 按读完的先后算出下一批该写多长 */
export const suggestedTier = (state: DailyReadingState): number => {
  const done = Object.values(state).filter((x) => x.doneD).sort((a, b) => String(a.doneD).localeCompare(String(b.doneD)));
  return nextTier(done.map((x) => ({ tier: x.tier, score: x.score, total: x.total, tooHard: Boolean(x.tooHard) })));
};
