import type { AdaptiveMasteryQuestion, AnswerLogEntry } from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import type { MathVisual, WalkStats } from './mathVisual';

/**
 * 「答错后学会为止」的核心规则（纯函数，不碰云端）。
 * 不检查孩子「看没看」讲解，只检查「会不会用」：把已审过的讲解拆成要动手的小卡，再换新题检验。
 */

export type RemedyQType = AdaptiveMasteryQuestion['qType'];

export interface RemedyQuestion {
  id: string;
  subject: AdaptiveMasteryQuestion['subject'];
  tier?: 'base' | 'extension';
  topicZh: string;
  qType: RemedyQType;
  promptEl: string;
  promptZh: string;
  options: string[];
  answerIndex: number;
  expectedAnswer: string;
  acceptableAnswers: string[];
  keyTerms?: Array<{ el: string; zh: string }>;
  explanation: { coreRuleZh: string; stepByStepZh: string; trapTipZh: string };
  svgDiagram?: string;
  /** 数学图解：答错后必须一步步填完 */
  visual?: MathVisual;
  /** 听力题要读出来的英语；屏幕上不显示原文 */
  listen?: string;
}

export type RemedyCard =
  | { kind: 'term' | 'rule'; ask: string; options: string[]; answerIndex: number }
  | { kind: 'calc'; ask: string; expected: string }
  | { kind: 'answer' };

export type RemedyReason = 'read' | 'rule' | 'slip';

export interface RemedyResult {
  reason: RemedyReason;
  /** 第一道新题一次做对 */
  variantOk: boolean;
  /** 做了几道新题（1 或 2） */
  attempts: number;
  /** 两轮都没过，进「请私教讲」清单 */
  needsTutor: boolean;
  elapsedMs: number;
  /** 「再试一次」做对了没有 */
  retryOk?: boolean;
  /** 新题答错时他写的答案 */
  variantAnswer?: string;
  /** 看原题、同类题图解的过程 */
  walk?: WalkStats;
  walk2?: WalkStats;
}

/** 重学结果里写进做题记录的几项 */
export const remedyLogFields = (r: Pick<RemedyResult, 'retryOk' | 'variantAnswer' | 'variantOk' | 'walk' | 'walk2'>) => ({
  ...(typeof r.retryOk === 'boolean' ? { rt: r.retryOk } : {}),
  ...(!r.variantOk && r.variantAnswer ? { w: [r.variantAnswer.trim().slice(0, 40)] } : {}),
  ...(r.walk ? { wk: r.walk } : {}),
  ...(r.walk2 ? { wk2: r.walk2 } : {}),
});

export interface TutorListItem {
  id: string;
  date: string;
  topicZh: string;
  promptEl: string;
  promptZh: string;
  bookCode: string;
}

export const MASK = '【？】';

export function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 固定洗牌：同一题每次刷新顺序都一样，选项不会乱跳 */
function stableOrder<T>(items: T[], keyOf: (x: T) => string, seed: string): T[] {
  return items
    .map((x) => ({ x, h: hashStr(`${seed}|${keyOf(x)}`) }))
    .sort((a, b) => a.h - b.h)
    .map((p) => p.x);
}

const norm = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .trim();

function bigrams(s: string): Set<string> {
  const t = norm(s).replace(/[\s，。、；：:;,.()（）「」“”《》·]/g, '');
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2));
  return out;
}

export function similarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let hit = 0;
  x.forEach((g) => {
    if (y.has(g)) hit++;
  });
  return hit / (x.size + y.size - hit);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 题库建好后选项洗过牌，两百多条讲解里的「A 项、选 B」指的还是旧位置，会把孩子指到错的选项上。
 * 显示前统一改成「有一项」；题目或选项里本来就有 A/B/C/D（人物、秤、图形）的不动。
 */
export function neutralizeOptionLetters(text: string, q: Pick<RemedyQuestion, 'qType' | 'options' | 'promptEl' | 'promptZh'>): string {
  const s = String(text || '');
  if (q.qType !== 'choice') return s;
  const ownLetters = /(?<![A-Za-z])[ABCD](?![A-Za-z])/;
  if (ownLetters.test(`${q.promptEl} ${q.promptZh}`) || q.options.some((o) => ownLetters.test(o))) return s;
  const L = `(?<![\\p{L}\\d«'"“])(?:选项\\s*)?[ABCD](?=\\s*(?:[\\u4e00-\\u9fff、，；。：:/（()）]|$))`;
  return s
    .replace(/(?:，|。)?\s*(?:所以|因此|故)?\s*(?:应?选|正确(?:答案|选项)(?:是|为)?)\s*[ABCD](?![A-Za-zΑ-ώ\d])(?:\s*项)?/gu, '')
    .replace(/[，,]?\s*(?:所以|因此|故)\s*[ABCD]\s*(?:项|句)?\s*(?:完全)?正确/gu, '')
    .replace(new RegExp(`${L}(?:\\s*(?:项|句|组))?(?:\\s*[、/和与]\\s*[ABCD](?![A-Za-zΑ-ώ\\d])(?:\\s*(?:项|句|组))?)+`, 'gu'), '另外几项')
    .replace(new RegExp(`(只有|其中|检查|的是)\\s*${L}(?:\\s*(?:项|句|组))?`, 'gu'), '$1一项')
    .replace(new RegExp(`${L}(?:\\s*(?:项|句|组))?`, 'gu'), '有一项')
    .trim();
}

/** 把讲解里的标准答案遮住，让孩子自己推出来；同时去掉「选 A」这类字母（选项洗过牌，字母不可信） */
export function maskAnswer(text: string, q: Pick<RemedyQuestion, 'expectedAnswer' | 'options' | 'answerIndex'>): string {
  let out = String(text || '');
  const targets = new Set<string>();
  const exp = String(q.expectedAnswer || '').trim();
  if (exp) targets.add(exp);
  const opt = q.options?.[q.answerIndex];
  if (opt) targets.add(String(opt).trim());
  const num = exp.match(/^\D{0,3}(\d[\d.,/]*\d|\d)(?:\s*\D{0,14})$/)?.[1];
  if (num) targets.add(num);
  for (const part of exp.split(/\s*\/\s*(?=\D)/)) if (part.trim().length >= 3) targets.add(part.trim());
  for (const t of [...targets].filter(Boolean).sort((a, b) => b.length - a.length)) {
    const isNum = /^\d[\d.,/]*$/.test(t);
    const re = isNum
      ? new RegExp(`(?<![\\d.,/])${escapeRe(t)}(?![\\d/]|[.,]\\d)`, 'g')
      : new RegExp(`(?<![\\p{L}\\p{M}])${escapeRe(t)}(?![\\p{L}\\p{M}])`, 'giu');
    // 中文词左右没有空格，字母边界会漏掉，单独处理
    out = /[\u4e00-\u9fff]/.test(t) ? out.split(t).join(MASK) : out.replace(re, MASK);
  }
  return out
    .replace(/(?:所以|因此)?\s*(?:正确(?:答案|选项)(?:是|为)|选)\s*[A-DΑΒΓΔ](?![A-Za-zΑ-ώ\d])\s*(?:项)?/gu, '')
    .replace(/(?<![\p{L}\d])[A-D]\s*(?:项)?\s*正确/gu, '')
    .trim();
}

/** 提示里有没有带出答案的一部分（题目本身已写出的数字和词不算） */
function hintLeaks(hint: string, q: RemedyQuestion): boolean {
  if (maskAnswer(hint, q) !== hint) return true;
  const prompt = norm(`${q.promptEl} ${q.promptZh}`);
  const answer = `${q.expectedAnswer} ${q.options?.[q.answerIndex] || ''}`;
  const h = norm(hint);
  const whole = norm(q.expectedAnswer);
  if (whole.length > 1 && h.includes(whole)) return true;
  const parts = norm(answer).match(/\d[\d.,/]*|[a-zα-ω]{4,}|[\u4e00-\u9fff]{2,}/g) || [];
  return parts.some((w) => !prompt.includes(w) && h.includes(w));
}

/** 第一次提示：只说该看哪里，绝不带出答案 */
export function firstHint(q: RemedyQuestion): string {
  for (const t of [q.explanation.trapTipZh, q.explanation.coreRuleZh]) {
    const s = String(t || '').trim();
    if (s.length >= 6 && !s.startsWith('考点：') && !hintLeaks(s, q)) return s;
  }
  return q.subject === 'math'
    ? '先圈出题目最后要你求什么，再看清单位和每个数字，重新算一遍。'
    : '先看清题目最后问什么，再回到句子里找关键词，重新想一遍。';
}

/** 去掉千分位、把小数逗号换成点，验算讲解里的算式；验不过的一律不拿来出题 */
function evalGreekArithmetic(expr: string): number | null {
  const js = expr
    .replace(/(\d)\.(?=\d{3}(?!\d))/g, '$1')
    .replace(/,/g, '.')
    .replace(/[×xX·]/g, '*')
    .replace(/[:÷]/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/\s+/g, '');
  if (!/^[\d.+\-*/()]+$/.test(js)) return null;
  // 不用 eval：递归下降算四则运算
  let i = 0;
  const num = (): number => {
    if (js[i] === '(') {
      i++;
      const v = add();
      if (js[i] !== ')') return NaN;
      i++;
      return v;
    }
    const m = js.slice(i).match(/^\d+(?:\.\d+)?/);
    if (!m) return NaN;
    i += m[0].length;
    return Number(m[0]);
  };
  const mul = (): number => {
    let v = num();
    while (js[i] === '*' || js[i] === '/') {
      const op = js[i++];
      const r = num();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const add = (): number => {
    let v = mul();
    while (js[i] === '+' || js[i] === '-') {
      const op = js[i++];
      const r = mul();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const v = add();
  return i === js.length && Number.isFinite(v) ? v : null;
}

const EQ_RE = /(\(?\d[\d.,/\s()+\-−–×xX·:÷]*[+\-−–×xX·:÷][\d.,/\s()+\-−–×xX·:÷]*)=\s*(\d[\d.,/]*)/g;

/** 从数学讲解里挑一步中间计算，挖空让孩子补 */
export function pickCalcStep(q: RemedyQuestion): { ask: string; expected: string } | null {
  if (q.subject !== 'math') return null;
  const expNum = q.expectedAnswer.match(/\d[\d.,/]*/)?.[0]?.replace(/[.,]$/, '') || '';
  const found: Array<{ ask: string; expected: string }> = [];
  for (const m of String(q.explanation.stepByStepZh || '').matchAll(EQ_RE)) {
    const lhs = m[1].trim();
    const rhs = m[2].replace(/[.,/]+$/, '');
    const a = evalGreekArithmetic(lhs);
    const b = evalGreekArithmetic(rhs);
    if (a === null || b === null || Math.abs(a - b) > 1e-6 || rhs === expNum) continue;
    // 一道里直接露出最终答案的式子不用
    if (expNum && new RegExp(`(?<![\\d.,/])${escapeRe(expNum)}(?![\\d/]|[.,]\\d)`).test(lhs)) continue;
    found.push({ ask: `${lhs} = ____`, expected: rhs });
  }
  return found[0] || null;
}

const termInPrompt = (el: string, prompt: string): boolean => {
  const p = norm(prompt);
  const words = norm(el).split(/[\s/(),]+/).filter((w) => w.length >= 4);
  if (!words.length) return false;
  const w = words.sort((a, b) => b.length - a.length)[0];
  return p.includes(w.slice(0, Math.max(4, w.length - 2)));
};

export function buildRemedyCards(q: RemedyQuestion, siblings: RemedyQuestion[]): RemedyCard[] {
  const cards: RemedyCard[] = [];

  const own = (q.keyTerms || []).filter((k) => k?.el && k?.zh);
  const target = own.find((k) => termInPrompt(k.el, q.promptEl));
  if (target) {
    const seen: string[] = [target.zh];
    for (const k of [...own, ...siblings.flatMap((s) => s.keyTerms || [])]) {
      if (seen.length >= 3) break;
      if (!k?.zh || norm(k.el) === norm(target.el)) continue;
      if (seen.some((z) => z === k.zh || z.includes(k.zh) || k.zh.includes(z) || similarity(z, k.zh) > 0.25)) continue;
      seen.push(k.zh);
    }
    if (seen.length === 3) {
      const options = stableOrder(seen, (x) => x, `${q.id}:term`);
      cards.push({
        kind: 'term',
        ask: `先看懂题：题目里的「${target.el}」是什么意思？`,
        options,
        answerIndex: options.indexOf(target.zh),
      });
    }
  }

  const rule = maskAnswer(q.explanation.coreRuleZh, q);
  // 规则里被遮掉答案的会一眼看出是哪条，这种不出规则卡
  if (rule.length >= 8 && !rule.includes(MASK) && !rule.startsWith('考点：')) {
    const rules = [rule];
    for (const s of stableOrder(siblings, (x) => x.id, `${q.id}:rulepool`)) {
      if (rules.length >= 3) break;
      const r = maskAnswer(s.explanation.coreRuleZh, s);
      if (s.id === q.id || r.length < 8 || r.includes(MASK) || r.startsWith('考点：')) continue;
      if (similarity(s.topicZh, q.topicZh) > 0.2) continue;
      if (rules.some((x) => similarity(x, r) > 0.18)) continue;
      rules.push(r);
    }
    if (rules.length === 3) {
      const options = stableOrder(rules, (x) => x, `${q.id}:rule`);
      cards.push({ kind: 'rule', ask: '想方法：做这道题要用哪一条？', options, answerIndex: options.indexOf(rule) });
    }
  }

  const calc = pickCalcStep(q);
  if (calc) cards.push({ kind: 'calc', ...calc });

  cards.push({ kind: 'answer' });
  return cards;
}

/** 再错时退一级：优先用同一节里他做对过的、考点最接近的基础题 */
export function pickEasierQuestion(
  q: RemedyQuestion,
  siblings: RemedyQuestion[],
  usedPrompts: string[],
  doneIds: Set<string>
): RemedyQuestion | null {
  const used = new Set(usedPrompts.map(norm));
  const rank = (s: RemedyQuestion) =>
    similarity(s.topicZh, q.topicZh) * 2 +
    similarity(s.explanation.coreRuleZh, q.explanation.coreRuleZh) +
    (doneIds.has(s.id) ? 0.35 : 0) +
    (s.tier === 'base' ? 0.25 : 0) +
    (s.qType === 'choice' ? 0.1 : 0);
  const pool = siblings.filter((s) => s.id !== q.id && !used.has(norm(`${s.promptEl}${s.promptZh}`)) && s.expectedAnswer);
  return pool.sort((a, b) => rank(b) - rank(a) || hashStr(a.id) - hashStr(b.id))[0] || null;
}

/** 示范中学专项没有自带变式：找同年级同考点、没做过的另一题当新题 */
export function pickSameTopicVariant(
  q: RemedyQuestion,
  siblings: RemedyQuestion[],
  avoidIds: Set<string>,
  doneIds: Set<string>
): RemedyQuestion | null {
  const pool = siblings.filter((s) => s.id !== q.id && !avoidIds.has(s.id));
  const rank = (s: RemedyQuestion) =>
    (s.topicZh === q.topicZh ? 2 : similarity(s.topicZh, q.topicZh)) +
    similarity(s.explanation.coreRuleZh, q.explanation.coreRuleZh) +
    (doneIds.has(s.id) ? 0 : 0.3);
  return pool.sort((a, b) => rank(b) - rank(a) || hashStr(q.id + a.id) - hashStr(q.id + b.id))[0] || null;
}

export function variantFromFollowUp(q: RemedyQuestion, fu: AdaptiveMasteryQuestion['followUp'] & { visual?: MathVisual }): RemedyQuestion {
  return {
    id: `${q.id}_fu`,
    visual: fu.visual,
    subject: q.subject,
    tier: q.tier,
    topicZh: q.topicZh,
    qType: fu.qType,
    promptEl: fu.promptEl,
    promptZh: fu.promptZh,
    options: fu.options || [],
    answerIndex: fu.answerIndex,
    expectedAnswer: fu.expectedAnswer,
    acceptableAnswers: fu.acceptableAnswers || [],
    explanation: {
      coreRuleZh: q.explanation.coreRuleZh,
      stepByStepZh: fu.explanationZh || q.explanation.stepByStepZh,
      trapTipZh: q.explanation.trapTipZh,
    },
  };
}

// ── 隔天 / 第 7 天检查 ─────────────────────────────────────────

/** 第一次检查过关后，再过 6 天做第二次（距答错正好 7 天） */
export const SECOND_CHECK_GAP_DAYS = 6;

export interface MgCheckState {
  /** 答错后还没在别的日子做对 */
  wrongOpen: boolean;
  /** 隔天已做对、等第 7 天检查的日期 */
  secondDue?: string;
}

const isCountedMg = (e: AnswerLogEntry | null | undefined): e is AnswerLogEntry =>
  Boolean(e && e.q && e.d && String(e.q).startsWith('mg_') && !e.fu && !e.s && !e.extra && !e.hg);

/**
 * 从作答记录推出每道示范中学题处在哪个检查阶段（只看 beforeDate 之前，每题最后一次作答）。
 * 云端流水只留 7 天，所以「隔天做对」时在那条记录上直接打 chk=1，不靠回看更早的错题记录。
 */
export function computeMgChecks(log: AnswerLogEntry[], beforeDate: string): Map<string, MgCheckState> {
  const last = new Map<string, AnswerLogEntry>();
  for (const e of log) {
    if (!isCountedMg(e) || e.d >= beforeDate) continue;
    const prev = last.get(String(e.q));
    if (!prev || e.d > prev.d || (e.d === prev.d && (e.t || 0) >= (prev.t || 0))) last.set(String(e.q), e);
  }
  const out = new Map<string, MgCheckState>();
  last.forEach((e, q) => {
    if (!e.ok) out.set(q, { wrongOpen: true });
    else if (e.chk === 1) out.set(q, { wrongOpen: false, secondDue: addDaysStr(e.d, SECOND_CHECK_GAP_DAYS) });
  });
  return out;
}

/** 今天做这道题算哪一次检查：1=隔天，7=第 7 天，undefined=不是检查 */
export function mgCheckStage(check: MgCheckState | undefined, today: string): 1 | 7 | undefined {
  if (!check) return undefined;
  if (check.wrongOpen) return 1;
  return check.secondDue && check.secondDue <= today ? 7 : undefined;
}

export interface TurnaroundCount {
  /** 隔天检查做对 */
  d1: number;
  /** 第 7 天检查做对，算真学会 */
  d7: number;
}

/** 某天的翻身题：曾经做错、隔天或第 7 天不看提示做对（同一题一天只算一次） */
export function countTurnarounds(log: AnswerLogEntry[], date: string): TurnaroundCount {
  const res: TurnaroundCount = { d1: 0, d7: 0 };
  const seen = new Set<string>();
  for (const e of log) {
    if (!e || e.d !== date || !e.chk || !e.ok || e.h || e.fu || e.s || e.extra || e.hg || seen.has(String(e.q))) continue;
    seen.add(String(e.q));
    if (e.chk === 7) res.d7++;
    else res.d1++;
  }
  return res;
}

/** 翻身题积分：隔天做对 +1，第 7 天做对 +2，每天最多 5 分，免得故意做错来刷分 */
export const TURNAROUND_DAILY_CAP = 5;

export function evaluateTurnaroundXp(
  date: string,
  counts: TurnaroundCount,
  rewards: Record<string, boolean>
): { newlyEarnedXp: number; nextDailyRewardsAwarded: Record<string, boolean> } {
  const total = Math.min(TURNAROUND_DAILY_CAP, counts.d1 + counts.d7 * 2);
  const next = { ...rewards };
  let gained = 0;
  for (let i = 1; i <= total; i++) {
    const key = `${date}:turn_${i}`;
    if (next[key]) continue;
    next[key] = true;
    gained++;
  }
  return { newlyEarnedXp: gained, nextDailyRewardsAwarded: next };
}

export function upsertTutorItem(list: TutorListItem[] | undefined, item: TutorListItem): TutorListItem[] {
  return [...(list || []).filter((x) => x.id !== item.id), item].slice(-30);
}
