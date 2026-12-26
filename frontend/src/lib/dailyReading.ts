/** 每日一篇：两遍阅读的规则。第一遍不能查词，只算独立分；第二遍可查词，成绩单独记。 */

export interface GlossEntry { lemma: string; zh: string; el: string; ex: string; isNew: boolean }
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
