/**
 * 黄金十二宫专属精准连击（A/B/C 三轨）与三大圣域道具引擎（v1.0）
 *
 * 激活门槛：总积分达到黄金十二宫第 1 宫（3,401 XP）后正式生效加分与道具发放。
 *
 * 规则总览：
 * 1. A 轨 · 当日有效部分「黄金精准连击」（每日封顶 +5 XP，不要求连续不断，按累计达标部分数结算）：
 *    - 全站每个有效做题部分均 >= 6 题（区块一/三闯关 >= 10 题、四年级热身 6 题、示范中学 8 题、日常练习 16-30 题等）
 *    - 单个部分正确率（含使用 1 枚黄金圣衣护盾 +5% 后）>= 75% 即计 1 个达标部分
 *    - 累计 3 个达标 -> +1 XP | 5 个 -> 再 +1 XP | 7 个 -> 再 +1 XP | 10 个 -> 再 +2 XP（最高 +5 XP）
 * 2. B 轨 · 全天综合正确率奖（每日封顶 +5 XP）：
 *    - 当日汇总有效做题部分 >= 3 个（或总题量 >= 24 题）时结算：
 *    - 全天综合 >= 80% -> +2 XP | >= 88% -> 再 +3 XP（最高 +5 XP）
 * 3. C 轨 · 黄金「每日 80% 精准连胜 Combo」（最高 +20 XP/天）：
 *    - 连续每日全天综合正确率 >= 80%（若某天未满 80% 可消耗 1 枚🔥雅典娜续命火种保级不断）：
 *    - 连续第 2 天 +2 XP、第 3 天 +4 XP、第 4 天 +6 XP …… 第 11 天起每日 +20 XP；中断则归零重计！
 * 4. 三大圣域道具（每次晋级一宫自动发放并可永久累积）：
 *    - 🔄 时空逆转沙漏（单题重做卡）：第 1 宫一次送 10 个，随后逐宫递增
 *    - 🛡️ 黄金圣衣护盾（单部分正确率 +5% 补偿卡）：第 1 宫一次送 1 个，逐宫轮流递增
 *    - 🔥 雅典娜续命火种（精准连胜保级卡）：第 1 宫一次送 1 个，逐宫轮流递增
 */
import type { AnswerLogEntry, GoldSaintSanctuaryState, SharedState } from '../dbService';
import { addDaysStr } from './dailyMissionHelpers';
import { getScoutLevelInfo } from './levelSystem';

export const GOLD_SAINT_UNLOCK_XP = 3401;

export interface EffectivePartStat {
  key: string;
  label: string;
  blockLabel: '区块一' | '区块二' | '区块三';
  minRequired: number;
  total: number;
  correct: number;
  rawAccPct: number;
  shielded: boolean;
  effectiveAccPct: number;
  eligible: boolean; // total >= minRequired
  passed75: boolean; // eligible && effectiveAccPct >= 75
}

export interface GoldSaintDailySummary {
  dateStr: string;
  unlocked: boolean;
  palaceNo: number;
  parts: EffectivePartStat[];
  eligiblePartCount: number;
  passed75Count: number;
  trackAXp: number; // 0..5
  totalQuestions: number;
  totalCorrect: number;
  overallAccPct: number | null;
  trackBXp: number; // 0..5
  precisionStreakDays: number;
  trackCXp: number; // 0..20
  flameSavedToday: boolean;
  totalGoldXpToday: number;
  nextAMilestone: { target: number; reward: number } | null;
}

export function createDefaultSanctuaryState(): GoldSaintSanctuaryState {
  return {
    claimedPalaces: [],
    items: {
      hourglass: 0,
      shield: 0,
      flame: 0,
    },
    shieldedPartsByDate: {},
    flameSavedDates: [],
    hourglassUsedByDate: {},
  };
}

export function ensureSanctuaryState(
  raw?: GoldSaintSanctuaryState | null
): GoldSaintSanctuaryState {
  const base = createDefaultSanctuaryState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    claimedPalaces: Array.isArray(raw.claimedPalaces) ? raw.claimedPalaces : [],
    items: {
      hourglass: Math.max(0, Number(raw.items?.hourglass) || 0),
      shield: Math.max(0, Number(raw.items?.shield) || 0),
      flame: Math.max(0, Number(raw.items?.flame) || 0),
    },
    shieldedPartsByDate:
      raw.shieldedPartsByDate && typeof raw.shieldedPartsByDate === 'object'
        ? raw.shieldedPartsByDate
        : {},
    flameSavedDates: Array.isArray(raw.flameSavedDates) ? raw.flameSavedDates : [],
    hourglassUsedByDate:
      raw.hourglassUsedByDate && typeof raw.hourglassUsedByDate === 'object'
        ? raw.hourglassUsedByDate
        : {},
  };
}

/**
 * 每晋级一宫（palaceNo = 1..12）赠送的三大圣域道具数量：
 * - 🔄 时空逆转沙漏：第 1 宫 10 个，每升 1 宫 +5 个（10, 15, 20, ..., 65）
 * - 🛡️ 黄金圣衣护盾：第 1 宫 1 个，每升 1 宫 +1 个（1, 2, 3, ..., 12）
 * - 🔥 雅典娜续命火种：第 3 宫起赠送 1 个，每升 2 宫 +1 个（第1-2宫 0、第3-4宫 1、第5-6宫 2、...、第11-12宫 5）
 */
export function getPalaceRelicGrant(palaceNo: number): {
  hourglass: number;
  shield: number;
  flame: number;
} {
  const p = Math.max(1, Math.min(12, Math.floor(palaceNo)));
  const hourglass = 10 + (p - 1) * 5;
  const shield = p;
  const flame = p < 3 ? 0 : Math.floor((p - 1) / 2);
  return { hourglass, shield, flame };
}

/** 自动核验是否有尚未领取的新晋级黄金宫位道具礼包，并无损发放进背包 */
export function syncPalaceRelicGrants(
  score: number,
  rawSanctuary?: GoldSaintSanctuaryState | null
): {
  nextSanctuary: GoldSaintSanctuaryState;
  newlyClaimedPalaces: number[];
  grantedTotals: { hourglass: number; shield: number; flame: number };
} {
  const cur = ensureSanctuaryState(rawSanctuary);
  const lvl = getScoutLevelInfo(score);
  const palaceNo = lvl.tier === 'gold_saint' ? lvl.palaceNo || 0 : 0;
  if (palaceNo <= 0) {
    return {
      nextSanctuary: cur,
      newlyClaimedPalaces: [],
      grantedTotals: { hourglass: 0, shield: 0, flame: 0 },
    };
  }
  const claimedSet = new Set(cur.claimedPalaces);
  const newlyClaimedPalaces: number[] = [];
  const grantedTotals = { hourglass: 0, shield: 0, flame: 0 };
  for (let p = 1; p <= palaceNo; p++) {
    if (!claimedSet.has(p)) {
      const g = getPalaceRelicGrant(p);
      grantedTotals.hourglass += g.hourglass;
      grantedTotals.shield += g.shield;
      grantedTotals.flame += g.flame;
      claimedSet.add(p);
      newlyClaimedPalaces.push(p);
    }
  }
  if (newlyClaimedPalaces.length === 0) {
    return { nextSanctuary: cur, newlyClaimedPalaces, grantedTotals };
  }
  return {
    nextSanctuary: {
      ...cur,
      claimedPalaces: Array.from(claimedSet).sort((a, b) => a - b),
      items: {
        hourglass: cur.items.hourglass + grantedTotals.hourglass,
        shield: cur.items.shield + grantedTotals.shield,
        flame: cur.items.flame + grantedTotals.flame,
      },
    },
    newlyClaimedPalaces,
    grantedTotals,
  };
}

interface PartDef {
  key: string;
  label: string;
  blockLabel: '区块一' | '区块二' | '区块三';
  minRequired: number;
  matchModules: string[];
}

const LOG_PART_DEFS: PartDef[] = [
  { key: 'adaptive_g3', label: '三年级阶梯闯关', blockLabel: '区块一', minRequired: 10, matchModules: ['adaptive_g3', 'adaptive_b1', 'adaptive_cycle'] },
  { key: 'matching', label: '配对连连看', blockLabel: '区块二', minRequired: 6, matchModules: ['matching'] },
  { key: 'tf', label: '词义判断题', blockLabel: '区块二', minRequired: 6, matchModules: ['tf'] },
  { key: 'quiz', label: '词义选择题', blockLabel: '区块二', minRequired: 6, matchModules: ['quiz'] },
  { key: 'spelling', label: '拼字大作战', blockLabel: '区块二', minRequired: 6, matchModules: ['spelling'] },
  { key: 'grzh', label: '希→中翻译', blockLabel: '区块二', minRequired: 6, matchModules: ['grzh'] },
  { key: 'zhgr', label: '中→希翻译', blockLabel: '区块二', minRequired: 6, matchModules: ['zhgr'] },
  { key: 'glossary', label: '单词表默写', blockLabel: '区块二', minRequired: 6, matchModules: ['glossary'] },
  { key: 'grammar_drill', label: '语法与句型特训', blockLabel: '区块二', minRequired: 6, matchModules: ['grammar_drill'] },
  { key: 'model_gym', label: '示范中学双主科', blockLabel: '区块二', minRequired: 6, matchModules: ['mg_math', 'mg_greek'] },
  { key: 'g4_warmup', label: '四年级课文热身', blockLabel: '区块三', minRequired: 6, matchModules: ['g4_warmup'] },
  { key: 'adaptive_frontier', label: '四年级同步超前', blockLabel: '区块三', minRequired: 10, matchModules: ['adaptive_frontier'] },
  { key: 'adaptive_mock', label: '示范中学结营模考', blockLabel: '区块三', minRequired: 6, matchModules: ['adaptive_mock'] },
];

export function computeTrackAXp(passed75Count: number): number {
  let xp = 0;
  if (passed75Count >= 3) xp += 1;
  if (passed75Count >= 5) xp += 1;
  if (passed75Count >= 7) xp += 1;
  if (passed75Count >= 10) xp += 2;
  return xp;
}

export function computeTrackBXp(overallAccPct: number | null, eligibleParts: number, totalQs: number): number {
  if (overallAccPct === null) return 0;
  if (eligibleParts < 3 && totalQs < 24) return 0;
  let xp = 0;
  if (overallAccPct >= 80) xp += 2;
  if (overallAccPct >= 88) xp += 3;
  return xp;
}

export function computeTrackCXp(precisionStreakDays: number): number {
  if (precisionStreakDays < 2) return 0;
  return Math.min(20, (precisionStreakDays - 1) * 2);
}

/** 汇总某一天全部有效做题部分的正确率、A/B/C 三轨得分与黄金精准连胜天数 */
export function evaluateGoldSaintDailySummary(
  dateStr: string,
  sharedState: SharedState
): GoldSaintDailySummary {
  const score = Number(sharedState.score) || 0;
  const lvl = getScoutLevelInfo(score);
  const palaceNo = lvl.tier === 'gold_saint' ? lvl.palaceNo || 0 : 0;
  const unlocked = palaceNo >= 1;

  const sanctuary = ensureSanctuaryState(sharedState.gold_saint_sanctuary);
  const shieldedSet = new Set(sanctuary.shieldedPartsByDate[dateStr] || []);
  const flameSavedToday = sanctuary.flameSavedDates.includes(dateStr);

  const dayLogs: AnswerLogEntry[] = (sharedState.answer_log || []).filter(
    (e) => e && e.d === dateStr && !e.fu && !e.s && !e.extra && !e.hg
  );

  const parts: EffectivePartStat[] = [];

  for (const def of LOG_PART_DEFS) {
    const matched = dayLogs.filter((e) => def.matchModules.includes(String(e.m || '')));
    if (matched.length === 0) continue;
    const total = matched.length;
    const correct = matched.filter((e) => e.ok).length;
    const rawAccPct = Math.round((correct / total) * 100);
    const shielded = shieldedSet.has(def.key);
    const effectiveAccPct = Math.min(100, rawAccPct + (shielded ? 5 : 0));
    const eligible = total >= def.minRequired;
    parts.push({
      key: def.key,
      label: def.label,
      blockLabel: def.blockLabel,
      minRequired: def.minRequired,
      total,
      correct,
      rawAccPct,
      shielded,
      effectiveAccPct,
      eligible,
      passed75: eligible && effectiveAccPct >= 75,
    });
  }

  // 合并假日区块一（6 个 10 题考场）与区块三（阅读+历史 10 题、下周探路 6 题）
  const mission = sharedState.daily_missions?.[dateStr];
  const hb1 = mission?.blockLogs?.holidayBlock1;
  if (hb1?.answeredMap) {
    const hb1Stages: Array<{ key: string; label: string; prefix: string }> = [
      { key: 'hb1_matching', label: '假日新词·连连看', prefix: 'match_' },
      { key: 'hb1_spelling', label: '假日新词·拼字', prefix: 'spell_' },
      { key: 'hb1_tf', label: '假日新词·判断', prefix: 'tf_' },
      { key: 'hb1_grzh', label: '假日新词·希译中', prefix: 'grzh_' },
      { key: 'hb1_zhgr', label: '假日新词·中译希', prefix: 'zhgr_' },
      { key: 'hb1_grammar', label: '假日新词·写句', prefix: 'gram_' },
    ];
    for (const st of hb1Stages) {
      const items = Object.entries(hb1.answeredMap)
        .filter(([id, rec]) => id.startsWith(st.prefix) && rec && !rec.skipped)
        .map(([, rec]) => rec);
      if (items.length === 0) continue;
      const total = items.length;
      const correct = items.filter((r) => r.ok).length;
      const rawAccPct = Math.round((correct / total) * 100);
      const shielded = shieldedSet.has(st.key);
      const effectiveAccPct = Math.min(100, rawAccPct + (shielded ? 5 : 0));
      const eligible = total >= 6;
      parts.push({
        key: st.key,
        label: st.label,
        blockLabel: '区块一',
        minRequired: 6,
        total,
        correct,
        rawAccPct,
        shielded,
        effectiveAccPct,
        eligible,
        passed75: eligible && effectiveAccPct >= 75,
      });
    }
  }

  const hb3 = mission?.blockLogs?.holidayBlock3;
  if (hb3) {
    const rhTot = (hb3.readingDone || 0) + (hb3.historyDone || 0);
    const rhOk = (hb3.readingCorrect || 0) + (hb3.historyCorrect || 0);
    if (rhTot > 0) {
      const rawAccPct = Math.round((rhOk / rhTot) * 100);
      const shielded = shieldedSet.has('hb3_reading_history');
      const effectiveAccPct = Math.min(100, rawAccPct + (shielded ? 5 : 0));
      const eligible = rhTot >= 6;
      parts.push({
        key: 'hb3_reading_history',
        label: '假日阅读与历史专题',
        blockLabel: '区块三',
        minRequired: 6,
        total: rhTot,
        correct: rhOk,
        rawAccPct,
        shielded,
        effectiveAccPct,
        eligible,
        passed75: eligible && effectiveAccPct >= 75,
      });
    }
    const pvTot = hb3.previewDone || 0;
    const pvOk = hb3.previewCorrect || 0;
    if (pvTot > 0) {
      const rawAccPct = Math.round((pvOk / pvTot) * 100);
      const shielded = shieldedSet.has('hb3_preview');
      const effectiveAccPct = Math.min(100, rawAccPct + (shielded ? 5 : 0));
      const eligible = pvTot >= 6;
      parts.push({
        key: 'hb3_preview',
        label: '下周新课探路',
        blockLabel: '区块三',
        minRequired: 6,
        total: pvTot,
        correct: pvOk,
        rawAccPct,
        shielded,
        effectiveAccPct,
        eligible,
        passed75: eligible && effectiveAccPct >= 75,
      });
    }
  }

  const eligibleParts = parts.filter((p) => p.eligible);
  const passed75Count = eligibleParts.filter((p) => p.passed75).length;
  const totalQuestions = parts.reduce((s, p) => s + p.total, 0);
  const totalCorrect = parts.reduce((s, p) => s + p.correct, 0);
  const overallAccPct = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null;

  const trackAXp = computeTrackAXp(passed75Count);
  const trackBXp = computeTrackBXp(overallAccPct, eligibleParts.length, totalQuestions);

  // 计算「黄金 80% 精准连胜天数」（C 轨）：向前回溯连续达标或使用续命火种的天数
  const rewards = sharedState.daily_rewards_awarded || {};
  const isPrecisionDay = (d: string): boolean => {
    if (d === dateStr) {
      const todayB80 = (eligibleParts.length >= 3 || totalQuestions >= 24) && (overallAccPct ?? 0) >= 80;
      return todayB80 || flameSavedToday || Boolean(rewards[`gs_b80_${d}`]);
    }
    return Boolean(rewards[`gs_b80_${d}`]) || sanctuary.flameSavedDates.includes(d);
  };

  let precisionStreakDays = 0;
  let cursor = dateStr;
  if (isPrecisionDay(dateStr)) {
    while (precisionStreakDays < 365 && isPrecisionDay(cursor)) {
      precisionStreakDays += 1;
      cursor = addDaysStr(cursor, -1);
    }
  } else {
    // 今日尚未满 80% 时，展示截至昨日已保持的连续天数，激励今天守住！
    cursor = addDaysStr(dateStr, -1);
    while (precisionStreakDays < 365 && isPrecisionDay(cursor)) {
      precisionStreakDays += 1;
      cursor = addDaysStr(cursor, -1);
    }
  }

  const todayReal80 = (eligibleParts.length >= 3 || totalQuestions >= 24) && (overallAccPct ?? 0) >= 80;
  const trackCXp = todayReal80 ? computeTrackCXp(precisionStreakDays) : 0;

  const nextAMilestone =
    passed75Count < 3
      ? { target: 3, reward: 1 }
      : passed75Count < 5
        ? { target: 5, reward: 1 }
        : passed75Count < 7
          ? { target: 7, reward: 1 }
          : passed75Count < 10
            ? { target: 10, reward: 2 }
            : null;

  return {
    dateStr,
    unlocked,
    palaceNo,
    parts,
    eligiblePartCount: eligibleParts.length,
    passed75Count,
    trackAXp,
    totalQuestions,
    totalCorrect,
    overallAccPct,
    trackBXp,
    precisionStreakDays,
    trackCXp,
    flameSavedToday,
    totalGoldXpToday: unlocked ? trackAXp + trackBXp + trackCXp : 0,
    nextAMilestone,
  };
}

/** 原子增量结算当日黄金十二宫 A / B / C 三轨尚未发放的精准奖励积分 */
export function evaluateGoldSaintXpIncrement(
  dateStr: string,
  sharedState: SharedState,
  currentRewards: Record<string, boolean>
): {
  newlyEarnedXp: number;
  nextDailyRewardsAwarded: Record<string, boolean>;
} {
  const next = { ...currentRewards };
  const summary = evaluateGoldSaintDailySummary(dateStr, {
    ...sharedState,
    daily_rewards_awarded: next,
  });
  if (!summary.unlocked) {
    return { newlyEarnedXp: 0, nextDailyRewardsAwarded: next };
  }

  let newlyEarnedXp = 0;

  // A 轨：3 / 5 / 7 / 10 个有效部分 >= 75%
  const aSteps: Array<{ key: string; req: number; xp: number }> = [
    { key: `gs_a3_${dateStr}`, req: 3, xp: 1 },
    { key: `gs_a5_${dateStr}`, req: 5, xp: 1 },
    { key: `gs_a7_${dateStr}`, req: 7, xp: 1 },
    { key: `gs_a10_${dateStr}`, req: 10, xp: 2 },
  ];
  for (const s of aSteps) {
    if (summary.passed75Count >= s.req && !next[s.key]) {
      next[s.key] = true;
      newlyEarnedXp += s.xp;
    }
  }

  // B 轨：全天综合正确率 >= 80% (+2) / >= 88% (+3)，至少完成 3 个有效部分或 24 题
  const bEligible = summary.eligiblePartCount >= 3 || summary.totalQuestions >= 24;
  if (bEligible && (summary.overallAccPct ?? 0) >= 80 && !next[`gs_b80_${dateStr}`]) {
    next[`gs_b80_${dateStr}`] = true;
    newlyEarnedXp += 2;
  }
  if (bEligible && (summary.overallAccPct ?? 0) >= 88 && !next[`gs_b88_${dateStr}`]) {
    next[`gs_b88_${dateStr}`] = true;
    newlyEarnedXp += 3;
  }

  // C 轨：连续每日 80% 精准连胜 Combo（最高 +20 XP/天；须当日真实达标 >=80% 且完成 >= 6 个有效部分或当日任务已收尾，防 3 个简单模块就提前锁死 C 轨）
  const missionDoneCount = Object.values(sharedState.daily_missions?.[dateStr]?.blocks || {}).filter(
    (b) => b?.status === 'done'
  ).length;
  const readyForC =
    bEligible &&
    (summary.overallAccPct ?? 0) >= 80 &&
    (summary.eligiblePartCount >= 6 || missionDoneCount >= 2);
  if (readyForC && summary.precisionStreakDays >= 2 && !next[`gs_c_${dateStr}`]) {
    const cXp = computeTrackCXp(summary.precisionStreakDays);
    if (cXp > 0) {
      next[`gs_c_${dateStr}`] = true;
      newlyEarnedXp += cXp;
    }
  }

  return { newlyEarnedXp, nextDailyRewardsAwarded: next };
}

/** 统一消耗 1 枚「🔄 时空逆转沙漏」并记录当日使用次数（背包不足或未觉醒黄金十二宫时返回 null） */
export function consumeHourglassInSanctuary(
  rawSanctuary: GoldSaintSanctuaryState | null | undefined,
  dateStr: string,
  currentScore?: number
): GoldSaintSanctuaryState | null {
  if (typeof currentScore === 'number' && currentScore < GOLD_SAINT_UNLOCK_XP) {
    return null;
  }
  const cur = ensureSanctuaryState(rawSanctuary);
  if (cur.items.hourglass <= 0) return null;
  return {
    ...cur,
    items: {
      ...cur.items,
      hourglass: Math.max(0, cur.items.hourglass - 1),
    },
    hourglassUsedByDate: {
      ...(cur.hourglassUsedByDate || {}),
      [dateStr]: (cur.hourglassUsedByDate?.[dateStr] || 0) + 1,
    },
  };
}

