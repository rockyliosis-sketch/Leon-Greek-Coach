/**
 * /practice 出题排期的纯函数（2026-12-25 出题机制检查后抽出，便于直接测试）。
 * 共同约束：同一天内结果必须恒定 —— 今天刚做的题不能让今天的题单重排。
 */

/** 题型难度台阶：认 → 选 → 说出意思 → 拼写 → 主动产出 */
export const WORD_MODULE_RANK: Record<string, number> = {
  tf: 0,
  matching: 0,
  quiz: 1,
  grzh: 2,
  spelling: 3,
  zhgr: 4,
};

/** 每天的语法特训里，专门留给「以前做错的语法题」的名额 */
export const GRAMMAR_RETRY_PER_DAY = 10;
/** 每天的语法特训里，先测后教错题回流的名额 */
export const BACKFLOW_PER_DAY = 8;

const dayDiff = (from: string, to: string): number => {
  const p = (s: string) => {
    const [y, m, d] = String(s || '').split('-').map(Number);
    return y && m && d ? Date.UTC(y, m - 1, d) : NaN;
  };
  return Math.round((p(to) - p(from)) / 86400000);
};

const seededRank = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
};

/**
 * 给临时拼进语法池的题发数字题号：同一道题每次都得到同一个号，撞号就顺延一位。
 * 题号重复会让续做时少一题（断点按题号对账）。
 */
export const assignDrillIds = <T extends { srcId: string }>(items: T[], base: number, span: number): Array<T & { id: number }> => {
  const used = new Set<number>();
  return items.map((it) => {
    let off = seededRank(it.srcId) % span;
    while (used.has(off)) off = (off + 1) % span;
    used.add(off);
    return { ...it, id: base + off };
  });
};

/**
 * 今天该回来的错题回流：加入次日起到期；没掌握的隔 1 天、答对过一次的隔 3 天再来。
 * 排不上的继续算到期，第二天接着排；满 30 天也不会消失，直到隔日连对 2 次。
 */
export const selectDueBackflow = <T extends {
  id?: string; addedDate?: string; lastReviewDate?: string; consecutiveOk?: number;
}>(items: T[], today: string, limit = BACKFLOW_PER_DAY): T[] => {
  const scored = (items || []).map((bf) => {
    if (bf.lastReviewDate === today) return { bf, seen: 1, overdue: 0 };
    if ((bf.consecutiveOk || 0) >= 2) return null;
    const from = bf.lastReviewDate || String(bf.addedDate || '').slice(0, 10);
    const since = dayDiff(from, today);
    if (!Number.isFinite(since)) return { bf, seen: 0, overdue: 0 };
    const gap = bf.lastReviewDate && (bf.consecutiveOk || 0) >= 1 ? 3 : 1;
    return since >= gap ? { bf, seen: bf.lastReviewDate ? 1 : 0, overdue: since - gap } : null;
  }).filter((x): x is { bf: T; seen: number; overdue: number } => x !== null);
  // 今天做过的先占住原来的名额，否则做一题就会补进一题
  const doneToday = scored.filter((x) => x.bf.lastReviewDate === today);
  const rest = scored
    .filter((x) => x.bf.lastReviewDate !== today)
    .sort((a, b) => a.seen - b.seen || b.overdue - a.overdue ||
      seededRank(String(a.bf.id)) - seededRank(String(b.bf.id)));
  return [...doneToday, ...rest].slice(0, limit).map((x) => x.bf);
};

/** 回流题作答后的记账：同一天做几次只算一次连对 */
export const applyBackflowResult = <T extends {
  reviewCount?: number; consecutiveOk?: number; lastReviewDate?: string;
}>(bf: T, cleanOk: boolean, today: string): T => ({
  ...bf,
  reviewCount: (bf.reviewCount || 0) + 1,
  consecutiveOk: !cleanOk
    ? 0
    : bf.lastReviewDate === today ? (bf.consecutiveOk || 0) : (bf.consecutiveOk || 0) + 1,
  lastReviewDate: today,
});

/**
 * 今天该重做哪几道语法错题（返回题面键，按优先级排好）。
 * 最近 3 天刚错的先回来，然后是近一周的，再按当天种子从旧错题里轮着补；最近 3 天答对过的先歇着。
 */
export const selectGrammarRetryKeys = (params: {
  /** 最近几天（不含今天）最后一次作答：题面键 -> 是否答对 */
  recentOutcome: Map<string, boolean>;
  ledger: Array<{ key: string; wrongCount: number; lastDate?: string; consecutiveOk?: number; lastOkDate?: string }>;
  isKnown: (key: string) => boolean;
  today: string;
  limit?: number;
}): string[] => {
  const { recentOutcome, ledger, isKnown, today, limit = GRAMMAR_RETRY_PER_DAY } = params;
  const byDay = (a: string, b: string) => seededRank(`${today}:${a}`) - seededRank(`${today}:${b}`);
  const recent = [...recentOutcome.entries()].filter(([k, ok]) => !ok && isKnown(k)).map(([k]) => k).sort(byDay);
  const picked = new Set(recent);
  // 近一周错的排在更早的旧账前面，保证新错题 7 天内一定回来
  const thisWeek = new Set<string>();
  const older = new Set<string>();
  for (const e of ledger) {
    if (!e.key || picked.has(e.key) || recentOutcome.get(e.key) === true || !isKnown(e.key)) continue;
    // 今天才第一次做错的，明天再来；今天刚答对的按今天之前的连对数算
    if (e.lastDate === today && e.wrongCount <= 1) continue;
    const ok = (e.consecutiveOk || 0) - (e.lastOkDate === today ? 1 : 0);
    if (e.wrongCount < 1 || ok >= 2) continue;
    (dayDiff(String(e.lastDate || ''), today) <= 7 ? thisWeek : older).add(e.key);
  }
  thisWeek.forEach((k) => older.delete(k));
  return [...recent, ...[...thisWeek].sort(byDay), ...[...older].sort(byDay)].slice(0, limit);
};

/** 四年级热身选 6 题：没做过的先上；做完一轮才回头，且优先做错过的。今天已经提交过就原样返回那 6 题。 */
export const pickWarmupQuestions = <T extends { id: string; qType: string }>(params: {
  baseQs: T[];
  extQs: T[];
  okIds: string[];
  wrongIds: string[];
  logs: Array<{ d?: string; m?: string; q?: string; ok?: boolean; fu?: boolean }>;
  today: string;
  count?: number;
}): T[] => {
  const { baseQs, extQs, okIds, wrongIds, logs, today, count = 6 } = params;
  const all = [...baseQs, ...extQs];
  const cut = (id: string) => String(id).slice(0, 40);
  const doneToday = new Set(logs.filter((e) => e.m === 'g4_warmup' && e.d === today).map((e) => String(e.q)));
  if (doneToday.size > 0) {
    const same = all.filter((q) => doneToday.has(cut(q.id)));
    if (same.length > 0) return same.slice(0, count);
  }
  const lastOk = new Map<string, boolean>();
  okIds.forEach((id) => lastOk.set(cut(id), true));
  wrongIds.forEach((id) => lastOk.set(cut(id), false));
  logs.forEach((e) => { if (e.q && !e.fu) lastOk.set(String(e.q), Boolean(e.ok)); });
  const choiceFirst = (list: T[]) => [
    ...list.filter((q) => q.qType === 'choice'),
    ...list.filter((q) => q.qType !== 'choice'),
  ];
  const ordered = [...choiceFirst(baseQs), ...choiceFirst(extQs)];
  return [
    ...ordered.filter((q) => !lastOk.has(cut(q.id))),
    ...ordered.filter((q) => lastOk.get(cut(q.id)) === false),
    ...ordered.filter((q) => lastOk.get(cut(q.id)) === true),
  ].slice(0, count);
};
