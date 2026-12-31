import type {
  AnswerLogEntry,
  DailyMissionRecord,
  MistakeLedgerEntry,
  SharedState,
} from '../dbService';
import {
  addDaysStr,
  getLiveElapsedSec,
  resolveDetailedDayMode,
} from './dailyMissionHelpers';
import { getBookById } from './textbookService';
import { ensureAdaptiveMasteryState } from './adaptiveMasteryService';
import { computeG3GraduationSummary } from './tieredGraduationEngine';
import { isMakeupApproved } from './makeupCheckIn';
import { ENGLISH_BLOCK_ID, countRequiredBlocksDone } from './optionalBlocks';

export interface WeeklyModuleStat {
  moduleKey: string;
  label: string;
  total: number;
  correct: number;
  accuracyPct: number;
  hinted: number;
  blindClickCount: number;
  avgSec: number;
}

export interface WeeklyDailyRow {
  date: string;
  weekdayShort: string;
  modeLabel: string;
  practiceCount: number;
  practiceAccPct: number | null;
  adaptiveCount: number;
  adaptiveAccPct: number | null;
  /** 区块四英语（学校英语 + 每日课程），不混进先测后教池 */
  englishCount: number;
  englishAccPct: number | null;
  blocksDoneCount: number;
  blocksTotalMin: number;
  vocabTotalMin: number;
  blindClickCount: number;
  newWordsCount: number;
}

export interface RetentionBucket {
  label: string;
  total: number;
  correct: number;
  ratePct: number | null;
}

export interface StubbornMistakeSummary {
  q: string;
  moduleLabel: string;
  wrongCount: number;
  consecutiveOk: number;
  relapseCount: number;
  lastDate: string;
  lastWrong?: string;
}

export interface FrontierTrackSummary {
  subjectKey: 'glossa' | 'math' | 'istoria' | 'agglika';
  subjectLabel: string;
  bookTitle: string;
  grade: 3 | 4;
  currentPage: number;
  maxPage: number;
  progressPct: number;
  fastTrackedCount: number;
  reinforcedCount: number;
  needsReinforcement: boolean;
  weeklyRangesCompleted: number;
}

export interface WeeklyDiagnosticReport {
  weekKey: string; // e.g. "2026-11-30_to_2026-12-06"
  startDate: string;
  endDate: string;
  days: string[];
  generatedAtIso: string;

  // 全局出勤与投入
  overview: {
    activeDays: number;
    totalQuestions: number;
    practiceQuestions: number;
    adaptiveQuestions: number;
    englishQuestions: number;
    holidayPanelQuestions: number;
    overallAccPct: number | null;
    totalBlockMinutes: number;
    totalVocabMinutes: number;
    newWordsAddedThisWeek: number;
    circledWordsThisWeek: number;
    totalCustomVocabSize: number;
    totalCircledWordsSize: number;
  };

  // 评定标准一：以前学的掌握得怎么样？忘了没有？易错的现在还错不错？
  retentionStandard: {
    coldStartTotal: number;
    coldStartCorrect: number;
    coldStartRatePct: number | null;
    retentionBuckets: RetentionBucket[]; // 3-6d, 7-14d, 15+d
    mistakesGraduatedCount: number; // consecutiveOk >= 2 真销账
    mistakesRelapsedCount: number; // relapseCount >= 1 假懂复发
    activeStubbornCount: number; // wrongCount >= 2 && consecutiveOk < 2
    topStubbornList: StubbornMistakeSummary[];
    blindClickTotal: number;
    blindClickRatePct: number;
    hintCountTotal: number;
    hintRatePct: number;
    aiSemanticPassCount: number;
    practiceModuleStats: WeeklyModuleStat[];
    modelGymBreakdown: {
      mathTotal: number;
      mathAccPct: number | null;
      mathAvgSec: number;
      greekTotal: number;
      greekAccPct: number | null;
      greekAvgSec: number;
    };
  };

  // 评定标准二：超前预习部分掌握得如何？进度如何？速度如何？接受能力如何？
  advanceStandard: {
    g3CompletedLessons: number;
    g3TotalLessons: number;
    g3WeeklyPassedCount: number;
    frontierTracks: FrontierTrackSummary[];
    previewSessionsThisWeek: number;
    previewPagesThisWeek: number;
    baselineProbeTotal: number;
    baselineProbeCorrect: number;
    baselineMasteryPct: number | null; // 初见裸测免修率
    followUpTotal: number;
    followUpCorrect: number;
    immediateUptakePct: number | null; // 探针 fu：一点就透率
    ret48hTotal: number;
    ret48hCorrect: number;
    ret48hRetentionPct: number | null; // 探针 ret48h：48h 跨日留存核验率
    pendingOverflowCount: number;
    pending48hCount: number;
    pendingBackflowCount: number;
    paceVerdict: {
      code: 'accelerate' | 'steady' | 'reinforce' | 'insufficient_data';
      badge: string;
      summaryZh: string;
    };
  };

  /** 2026-12-15 新增：学习习惯与防偏科体检指标（供家长每半月/每周定期复盘与组卷） */
  habitSignals: {
    g3SubjectCounts: { glossa: number; istoria: number; math: number };
    g4SubjectCounts: { glossa: number; math: number; istoria: number; agglika: number };
    subjectBalanceAlertZh: string;
    mgChineseHintRatePct: number | null;
    honestForgotCount: number;
    suspectedProbeMashCount: number;
    spellingSlipPassCount: number;
    followUpAvgAttempts: number | null;
  };

  dailyRows: WeeklyDailyRow[];
  executiveConclusions: string[];
}

export const REPORT_MODULE_LABELS: Record<string, string> = {
  matching: '连连看',
  spelling: '拼字大作战',
  quiz: '词义选择题',
  quiz_grammar: '语法选择题',
  tf: '判断对错',
  reading: '每日一篇阅读',
  grzh: '希→中翻译',
  zhgr: '中→希翻译',
  glossary: '纸质词表自测',
  grammar_drill: '核心语法特训',
  cloze: '语境填空',
  mg_math: '示范中学 · 数学',
  mg_greek: '示范中学 · 希腊语',
  adaptive_g3: '区块一 · 三年级语/数/史阶梯毕业专场',
  adaptive_b1: '区块一 · 以题代学池',
  adaptive_cycle: '单休/周末 · 周期清账池',
  adaptive_frontier: '区块三/长假 · 四年级以题代学超前专场',
  adaptive_mock: '示范中学 · 结营迷你模考',
  english_b1: '区块四 · 学校英语（上学日）',
  english_b3: '区块四 · 学校英语（假日）',
  english_core: '英语区块四',
};

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function safePct(ok: number, total: number): number | null {
  if (!total || total <= 0) return null;
  return Math.round((ok / total) * 100);
}

function getWeekdayShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  return WEEKDAY_CN[new Date(y, m - 1, d).getDay()] || '';
}

function getMissionBlockSeconds(m: DailyMissionRecord | undefined): {
  blocksDone: number;
  blocksSec: number;
  vocabSec: number;
} {
  if (!m) return { blocksDone: 0, blocksSec: 0, vocabSec: 0 };
  const blocksDone = countRequiredBlocksDone(m.blocks);
  const blocksSec = Object.entries(m.blocks || {})
    .filter(([id]) => id !== ENGLISH_BLOCK_ID)
    .reduce((sum, [, b]) => sum + getLiveElapsedSec(b?.elapsedSec, null, Date.now()), 0);
  const vt = m.vocabTimers;
  const vocabSec =
    getLiveElapsedSec(vt?.morning?.elapsedSec, null, Date.now()) +
    getLiveElapsedSec(vt?.afternoon?.elapsedSec, null, Date.now()) +
    getLiveElapsedSec(vt?.night?.elapsedSec, null, Date.now());
  return { blocksDone, blocksSec, vocabSec };
}

/**
 * 综合计算任意 7 天周期（周一至周日）的双维深度学情报告
 */
export function computeWeeklyDiagnosticReport(params: {
  sharedState: SharedState;
  answerLog: AnswerLogEntry[];
  weekStartDate: string; // Monday YYYY-MM-DD
}): WeeklyDiagnosticReport {
  const { sharedState, answerLog, weekStartDate } = params;
  const days: string[] = Array.from({ length: 7 }, (_, i) => addDaysStr(weekStartDate, i));
  const daySet = new Set(days);
  const endDate = days[6];

  const missions = sharedState.daily_missions || {};
  const campConfig = sharedState.adaptive_mastery_state?.longHolidayCamp;
  const isEnglishMod = (m: unknown) => /^english_/.test(String(m || ''));
  // 英语（学校英语 + 区块四课程）只算第一次作答：排除 extra、fu、s，与日报、每周邮件口径一致
  const inWeekLogs = (answerLog || []).filter(
    (e) => e?.d && daySet.has(e.d) && !e.hg && !(isEnglishMod(e.m) && (e.extra || e.fu || e.s))
  );

  const isAdaptiveMod = (m: string) => /^adaptive_/.test(String(m || ''));
  const practiceLogs = inWeekLogs.filter((e) => !isAdaptiveMod(e.m) && !isEnglishMod(e.m));
  const englishLogs = inWeekLogs.filter((e) => isEnglishMod(e.m));
  const adaptiveLogs = inWeekLogs.filter((e) => isAdaptiveMod(e.m));

  // 统计本周假日面板做题量（兼容旧日志未写入 answer_log 的假日考场数据）
  let holidayPanelQuestions = 0;
  let totalBlockSec = 0;
  let totalVocabSec = 0;
  let previewSessionsThisWeek = 0;
  let previewPagesThisWeek = 0;

  for (const d of days) {
    const m = missions[d];
    if (!m) continue;
    const { blocksSec, vocabSec } = getMissionBlockSeconds(m);
    totalBlockSec += blocksSec;
    totalVocabSec += vocabSec;
    const hb1 = m.blockLogs?.holidayBlock1;
    if (hb1?.totalDone) holidayPanelQuestions += hb1.totalDone;
    const hb3 = m.blockLogs?.holidayBlock3;
    if (hb3) {
      holidayPanelQuestions +=
        (hb3.readingDone || 0) + (hb3.historyDone || 0) + (hb3.previewDone || 0);
    }
    const pvs = m.blockLogs?.previews || [];
    for (const pv of pvs) {
      if (pv?.subject && (pv.fromPage || pv.toPage)) {
        previewSessionsThisWeek += 1;
        const span = Math.max(1, (Number(pv.toPage) || Number(pv.fromPage) || 1) - (Number(pv.fromPage) || 1) + 1);
        previewPagesThisWeek += Math.min(10, span);
      }
    }
  }

  // 统计本周新增自录词与电子书圈词
  const customVocab = Array.isArray(sharedState.custom_vocab) ? sharedState.custom_vocab : [];
  const newWordsAddedThisWeek = customVocab.filter(
    (w: any) =>
      w?.note_date &&
      daySet.has(String(w.note_date)) &&
      w?.source !== 'history_story' &&
      w?.book_id !== '历史故事词汇'
  ).length;

  const circledMap = sharedState.textbook_preferences?.circledWordsByBookPage || {};
  let totalCircledWordsSize = 0;
  let circledWordsThisWeek = 0;
  for (const arr of Object.values(circledMap)) {
    if (!Array.isArray(arr)) continue;
    for (const cw of arr as any[]) {
      totalCircledWordsSize += 1;
      const dt = String(cw?.date || cw?.addedAt || '').slice(0, 10);
      if (dt && daySet.has(dt)) circledWordsThisWeek += 1;
    }
  }

  // 每日明细表
  const dailyRows: WeeklyDailyRow[] = days.map((d) => {
    const m = missions[d];
    const detailedMode = resolveDetailedDayMode(d, m, campConfig);
    const baseModeLabel =
      detailedMode === 'long_holiday'
        ? '长假远征'
        : detailedMode === 'single_holiday'
          ? '单休/周末'
          : '平日';
    const makeupEntry = isMakeupApproved(sharedState.makeup_requests, d)
      ? sharedState.makeup_requests?.[d]
      : undefined;
    const modeLabel = makeupEntry
      ? `补卡保连胜${makeupEntry.reason ? `（${makeupEntry.reason.slice(0, 12)}）` : ''}`
      : baseModeLabel;
    const pLogs = practiceLogs.filter((e) => e.d === d);
    const aLogs = adaptiveLogs.filter((e) => e.d === d);
    const enLogs = englishLogs.filter((e) => e.d === d);
    const { blocksDone, blocksSec, vocabSec } = getMissionBlockSeconds(m);
    const dayNewWords = customVocab.filter(
      (w: any) =>
        w?.note_date === d &&
        w?.source !== 'history_story' &&
        w?.book_id !== '历史故事词汇'
    ).length;

    return {
      date: d,
      weekdayShort: getWeekdayShort(d),
      modeLabel,
      practiceCount: pLogs.length,
      practiceAccPct: safePct(pLogs.filter((x) => x.ok).length, pLogs.length),
      adaptiveCount: aLogs.length,
      adaptiveAccPct: safePct(aLogs.filter((x) => x.ok).length, aLogs.length),
      englishCount: enLogs.length,
      englishAccPct: safePct(enLogs.filter((x) => x.ok).length, enLogs.length),
      blocksDoneCount: blocksDone,
      blocksTotalMin: Math.round(blocksSec / 60),
      vocabTotalMin: Math.round(vocabSec / 60),
      blindClickCount: [...pLogs, ...aLogs, ...enLogs].filter((x) => x.bc).length,
      newWordsCount: dayNewWords,
    };
  });

  const activeDays = dailyRows.filter(
    (r) => r.practiceCount > 0 || r.adaptiveCount > 0 || r.englishCount > 0 || r.blocksTotalMin >= 5 || r.vocabTotalMin >= 5
  ).length;

  // =========================================================================
  // 评定标准一：旧知留存 & 易错题销账/复发
  // =========================================================================
  const nonSkipLogs = inWeekLogs.filter((e) => !e.s);
  const coldStartLogs = nonSkipLogs.filter((e) => e.cs && !e.fu && !e.bc);
  const coldStartOk = coldStartLogs.filter((e) => e.ok && !e.h).length;

  const bucket3to6 = coldStartLogs.filter((e) => (e.age || 3) >= 3 && (e.age || 3) <= 6);
  const bucket7to14 = coldStartLogs.filter((e) => (e.age || 0) >= 7 && (e.age || 0) <= 14);
  const bucket15plus = coldStartLogs.filter((e) => (e.age || 0) >= 15);
  const makeBucket = (label: string, arr: AnswerLogEntry[]): RetentionBucket => ({
    label,
    total: arr.length,
    correct: arr.filter((x) => x.ok && !x.h).length,
    ratePct: safePct(arr.filter((x) => x.ok && !x.h).length, arr.length),
  });

  const ledgerValues: MistakeLedgerEntry[] = Object.values(sharedState.mistake_ledger || {});
  const mistakesGraduatedCount = ledgerValues.filter(
    (m) => (m.consecutiveOk || 0) >= 2 && (!m.lastOkDate || daySet.has(m.lastOkDate))
  ).length;
  const mistakesRelapsedCount = ledgerValues.filter((m) => (m.relapseCount || 0) >= 1).length;
  const activeStubborn = ledgerValues
    .filter((m) => (m.wrongCount || 0) >= 2 && (m.consecutiveOk || 0) < 2)
    .sort((a, b) => (b.relapseCount || 0) - (a.relapseCount || 0) || (b.wrongCount || 0) - (a.wrongCount || 0));

  const topStubbornList: StubbornMistakeSummary[] = activeStubborn.slice(0, 12).map((m) => ({
    q: m.q,
    moduleLabel: REPORT_MODULE_LABELS[m.m] || m.m,
    wrongCount: m.wrongCount || 0,
    consecutiveOk: m.consecutiveOk || 0,
    relapseCount: m.relapseCount || 0,
    lastDate: m.lastDate || '',
    lastWrong: m.lastWrong,
  }));

  const blindClickTotal = nonSkipLogs.filter((e) => e.bc).length;
  const hintCountTotal = nonSkipLogs.filter((e) => e.h).length;
  const aiSemanticPassCount = nonSkipLogs.filter((e) => e.ai).length;

  // 按模块汇总
  const byModMap = new Map<string, AnswerLogEntry[]>();
  for (const e of nonSkipLogs) {
    const key = e.m || 'unknown';
    if (!byModMap.has(key)) byModMap.set(key, []);
    byModMap.get(key)!.push(e);
  }
  const practiceModuleStats: WeeklyModuleStat[] = Array.from(byModMap.entries())
    .map(([moduleKey, arr]) => {
      const okCnt = arr.filter((x) => x.ok).length;
      const avgMs = arr.length ? arr.reduce((s, x) => s + (x.ms || 0), 0) / arr.length : 0;
      return {
        moduleKey,
        label: REPORT_MODULE_LABELS[moduleKey] || moduleKey,
        total: arr.length,
        correct: okCnt,
        accuracyPct: Math.round((okCnt / Math.max(1, arr.length)) * 100),
        hinted: arr.filter((x) => x.h).length,
        blindClickCount: arr.filter((x) => x.bc).length,
        avgSec: Number((avgMs / 1000).toFixed(1)),
      };
    })
    .sort((a, b) => b.total - a.total);

  const mgMathLogs = nonSkipLogs.filter((e) => e.m === 'mg_math');
  const mgGreekLogs = nonSkipLogs.filter((e) => e.m === 'mg_greek');
  const avgSecOf = (arr: AnswerLogEntry[]) =>
    arr.length ? Number((arr.reduce((s, x) => s + (x.ms || 0), 0) / arr.length / 1000).toFixed(1)) : 0;

  // =========================================================================
  // 评定标准二：超前预习掌握度、进度、速度与当场接受能力（一点就透率）+ 三年级毕业总进度
  // =========================================================================
  const ensuredMastery = ensureAdaptiveMasteryState(sharedState, endDate);
  const g3GradSummary = computeG3GraduationSummary(ensuredMastery, endDate);
  const g3WeeklyPassedCount = Object.values(ensuredMastery.tieredSections || {}).filter(
    (s) => s?.grade === 3 && s.stage === 'graduated' && s.graduatedDate && daySet.has(s.graduatedDate)
  ).length;
  const g3Summary = {
    completedLessonsCount: g3GradSummary.graduatedSections,
    totalLessons: g3GradSummary.totalSections,
  };

  const mastery = ensuredMastery;
  const trackMeta: Array<{ key: 'glossa' | 'math' | 'istoria' | 'agglika'; label: string; defaultBook: string }> = [
    { key: 'glossa', label: '希腊语 (Γλώσσα)', defaultBook: 'g4-glossa-a' },
    { key: 'math', label: '数学 (Μαθηματικά)', defaultBook: 'g4-math' },
    { key: 'istoria', label: '历史 (Ιστορία)', defaultBook: 'g4-istoria' },
    { key: 'agglika', label: '英语 (Αγγλικά)', defaultBook: 'g4-agglika' },
  ];
  const frontierTracks: FrontierTrackSummary[] = trackMeta.map((tm) => {
    const tr = mastery?.curriculumFrontier?.[tm.key];
    const bkId = tr?.bookId || tm.defaultBook;
    const bk = getBookById(bkId);
    const maxP = bk?.maxPage || 100;
    const curP = Math.min(maxP, Math.max(1, tr?.currentPage || 1));
    return {
      subjectKey: tm.key,
      subjectLabel: tm.label,
      bookTitle: bk?.shortTitle || bkId,
      grade: tr?.grade === 3 ? 3 : 4,
      currentPage: curP,
      maxPage: maxP,
      progressPct: Math.round((curP / Math.max(1, maxP)) * 100),
      fastTrackedCount: tr?.fastTrackedCount || 0,
      reinforcedCount: tr?.reinforcedCount || 0,
      needsReinforcement: Boolean(tr?.needsReinforcement),
      weeklyRangesCompleted: (tr?.completedRanges || []).length,
    };
  });

  // 初见裸测免修率（adaptive_frontier 非追问、非 48h 回访的首次作答）
  const baselineProbes = adaptiveLogs.filter(
    (e) => e.m === 'adaptive_frontier' && !e.fu && !e.ret48h && !e.s
  );
  const baselineCorrect = baselineProbes.filter((e) => e.ok && !e.h).length;
  const baselineMasteryPct = safePct(baselineCorrect, baselineProbes.length);

  // 当场接受能力（一点就透率）：全站 fu === true（语法平行追问 + 先测后教同类变式追问）
  // 英语不算：它决定的是四年级语数史的推进节奏，英语单词重考会把结论带偏
  const followUpLogs = nonSkipLogs.filter((e) => e.fu);
  const followUpCorrect = followUpLogs.filter((e) => e.ok).length;
  const immediateUptakePct = safePct(followUpCorrect, followUpLogs.length);

  // 48h 跨日留存核验率（探针 ret48h === true）
  const ret48hLogs = nonSkipLogs.filter((e) => e.ret48h);
  const ret48hCorrect = ret48hLogs.filter((e) => e.ok && !e.h).length;
  const ret48hRetentionPct = safePct(ret48hCorrect, ret48hLogs.length);

  // 系统推进节奏自动判定
  let paceVerdict: WeeklyDiagnosticReport['advanceStandard']['paceVerdict'];
  if (baselineProbes.length + followUpLogs.length + ret48hLogs.length < 3) {
    paceVerdict = {
      code: 'insufficient_data',
      badge: '🌱 探针样本积累中',
      summaryZh: '新版先测后教与平行追问探针刚刚上线，随着本周超前推进题量积累，下周起将输出精准节奏评级。',
    };
  } else if (
    (baselineMasteryPct === null || baselineMasteryPct >= 80) &&
    (immediateUptakePct === null || immediateUptakePct >= 75) &&
    (ret48hRetentionPct === null || ret48hRetentionPct >= 75)
  ) {
    paceVerdict = {
      code: 'accelerate',
      badge: '🚀 接受力强 · 建议加速超前推进',
      summaryZh: `初见裸测免修率 ${baselineMasteryPct ?? '—'}%、一点就透率 ${immediateUptakePct ?? '—'}%、48h 留存 ${ret48hRetentionPct ?? '—'}%，孩子消化游刃有余，系统可保持快进节奏直推四年级后半程与拔高题。`,
    };
  } else if (
    (immediateUptakePct !== null && immediateUptakePct < 60) ||
    (ret48hRetentionPct !== null && ret48hRetentionPct < 60) ||
    frontierTracks.some((t) => t.needsReinforcement)
  ) {
    paceVerdict = {
      code: 'reinforce',
      badge: '🛡️ 局部夹生 · 建议放缓并加密同类变式',
      summaryZh: `检测到错后平行追问吸收率（${immediateUptakePct ?? '—'}%）或 48h 留存（${ret48hRetentionPct ?? '—'}%）偏低，系统已自动在卡点页暂缓翻页并增加同类变式题加固。`,
    };
  } else {
    paceVerdict = {
      code: 'steady',
      badge: '✅ 吸收稳健 · 保持当前先测后教节奏',
      summaryZh: `新知吸收与跨日留存处于健康区间（一点就透率 ${immediateUptakePct ?? '—'}%），按当前「区块一+区块三跨块接力」节奏稳步推进即可。`,
    };
  }

  // 生成高密度「家长决策结论（2-4条）」
  const conclusions: string[] = [];
  const csPct = safePct(coldStartOk, coldStartLogs.length);
  if (csPct !== null) {
    conclusions.push(
      `【旧知留存】本周隔期冷启动裸测留存率为 ${csPct}%（${coldStartOk}/${coldStartLogs.length} 题零提示一次答对）；永久易错本真销账 ${mistakesGraduatedCount} 项，假懂复发 ${mistakesRelapsedCount} 项。`
    );
  } else {
    conclusions.push(
      `【旧知底盘】本周共完成 ${nonSkipLogs.length + holidayPanelQuestions} 道练习（整体正确率 ${safePct(nonSkipLogs.filter((x) => x.ok).length, nonSkipLogs.length) ?? '—'}%），累计在库自录词 ${customVocab.length} 词 + 课本圈词 ${totalCircledWordsSize} 词。`
    );
  }
  if (mgMathLogs.length > 0 || mgGreekLogs.length > 0) {
    conclusions.push(
      `【示范中学双主科】数学 ${mgMathLogs.length} 题（正确率 ${safePct(mgMathLogs.filter((x) => x.ok).length, mgMathLogs.length) ?? '—'}%，均时 ${avgSecOf(mgMathLogs)}s）；现代希腊语 ${mgGreekLogs.length} 题（正确率 ${safePct(mgGreekLogs.filter((x) => x.ok).length, mgGreekLogs.length) ?? '—'}%，均时 ${avgSecOf(mgGreekLogs)}s）。`
    );
  }
  if (blindClickTotal >= 5) {
    conclusions.push(
      `【专注度提醒】本周监测到 ${blindClickTotal} 次 <2.5 秒盲点秒错（占比 ${Math.round((blindClickTotal / Math.max(1, nonSkipLogs.length)) * 100)}%），建议提醒孩子读完题干再落笔。`
    );
  }
  conclusions.push(`【超前推进判定】${paceVerdict.badge}：${paceVerdict.summaryZh}`);

  return {
    weekKey: `${weekStartDate}_to_${endDate}`,
    startDate: weekStartDate,
    endDate,
    days,
    generatedAtIso: new Date().toISOString(),
    overview: {
      activeDays,
      totalQuestions: nonSkipLogs.length + holidayPanelQuestions,
      practiceQuestions: practiceLogs.length,
      adaptiveQuestions: adaptiveLogs.length,
      englishQuestions: englishLogs.length,
      holidayPanelQuestions,
      overallAccPct: safePct(nonSkipLogs.filter((x) => x.ok).length, nonSkipLogs.length),
      totalBlockMinutes: Math.round(totalBlockSec / 60),
      totalVocabMinutes: Math.round(totalVocabSec / 60),
      newWordsAddedThisWeek,
      circledWordsThisWeek,
      totalCustomVocabSize: customVocab.length,
      totalCircledWordsSize,
    },
    retentionStandard: {
      coldStartTotal: coldStartLogs.length,
      coldStartCorrect: coldStartOk,
      coldStartRatePct: csPct,
      retentionBuckets: [
        makeBucket('间隔 3–6 天', bucket3to6),
        makeBucket('间隔 7–14 天', bucket7to14),
        makeBucket('间隔 15 天+', bucket15plus),
      ],
      mistakesGraduatedCount,
      mistakesRelapsedCount,
      activeStubbornCount: activeStubborn.length,
      topStubbornList,
      blindClickTotal,
      blindClickRatePct: Math.round((blindClickTotal / Math.max(1, nonSkipLogs.length)) * 100),
      hintCountTotal,
      hintRatePct: Math.round((hintCountTotal / Math.max(1, nonSkipLogs.length)) * 100),
      aiSemanticPassCount,
      practiceModuleStats,
      modelGymBreakdown: {
        mathTotal: mgMathLogs.length,
        mathAccPct: safePct(mgMathLogs.filter((x) => x.ok).length, mgMathLogs.length),
        mathAvgSec: avgSecOf(mgMathLogs),
        greekTotal: mgGreekLogs.length,
        greekAccPct: safePct(mgGreekLogs.filter((x) => x.ok).length, mgGreekLogs.length),
        greekAvgSec: avgSecOf(mgGreekLogs),
      },
    },
    advanceStandard: {
      g3CompletedLessons: g3Summary.completedLessonsCount,
      g3TotalLessons: g3Summary.totalLessons,
      g3WeeklyPassedCount,
      frontierTracks,
      previewSessionsThisWeek,
      previewPagesThisWeek,
      baselineProbeTotal: baselineProbes.length,
      baselineProbeCorrect: baselineCorrect,
      baselineMasteryPct,
      followUpTotal: followUpLogs.length,
      followUpCorrect,
      immediateUptakePct,
      ret48hTotal: ret48hLogs.length,
      ret48hCorrect,
      ret48hRetentionPct,
      pendingOverflowCount: mastery?.recentOverflowQueue?.length || 0,
      pending48hCount: mastery?.due48hQueue?.length || 0,
      pendingBackflowCount:
        (mastery?.practiceBackflowItems || []).filter((it) => (it.consecutiveOk || 0) < 2).length,
      paceVerdict,
    },
    habitSignals: (() => {
      const g3SubjectCounts = { glossa: 0, istoria: 0, math: 0 };
      const g4SubjectCounts = { glossa: 0, math: 0, istoria: 0, agglika: 0 };
      for (const e of nonSkipLogs) {
        const q = String(e.q || '');
        if (e.m === 'adaptive_g3') {
          if (q.includes('glossa')) g3SubjectCounts.glossa++;
          else if (q.includes('istoria')) g3SubjectCounts.istoria++;
          else if (q.includes('math')) g3SubjectCounts.math++;
        } else if (e.m === 'english_b1' || e.m === 'english_b3') {
          g4SubjectCounts.agglika++;
        } else if (e.m === 'adaptive_frontier') {
          if (q.includes('glossa')) g4SubjectCounts.glossa++;
          else if (q.includes('istoria')) g4SubjectCounts.istoria++;
          else if (q.includes('agglika')) g4SubjectCounts.agglika++;
          else if (q.includes('math')) g4SubjectCounts.math++;
        }
      }
      const g3Tot = g3SubjectCounts.glossa + g3SubjectCounts.istoria + g3SubjectCounts.math;
      const g4Tot =
        g4SubjectCounts.glossa +
        g4SubjectCounts.math +
        g4SubjectCounts.istoria +
        g4SubjectCounts.agglika;
      let subjectBalanceAlertZh = '各科推进较为均衡，继续保持！';
      if (g3Tot >= 10 && g3SubjectCounts.math / g3Tot >= 0.65) {
        subjectBalanceAlertZh = `注意偏科：三年级本周数学占 ${Math.round((g3SubjectCounts.math / g3Tot) * 100)}%，语文/历史偏少，系统已自动提高语史优先级。`;
      } else if (g4Tot >= 10 && g4SubjectCounts.math / g4Tot >= 0.7) {
        subjectBalanceAlertZh = `注意偏科：四年级本周数学占 ${Math.round((g4SubjectCounts.math / g4Tot) * 100)}%，系统已自动向四年级语文/历史倾斜。`;
      } else if (g3Tot + g4Tot === 0) {
        subjectBalanceAlertZh = '本周尚未产生年级闯关记录。';
      }

      const mgAll = [...mgMathLogs, ...mgGreekLogs];
      const mgChineseHintRatePct = mgAll.length
        ? Math.round((mgAll.filter((x) => x.h).length / mgAll.length) * 100)
        : null;

      const honestForgotCount = nonSkipLogs.filter((x) => Boolean(x.forgot)).length;
      const suspectedProbeMashCount = nonSkipLogs.filter((x) => {
        if (x.ok || !['zhgr', 'grzh', 'glossary'].includes(String(x.m || ''))) return false;
        const ws = Array.isArray(x.w) ? x.w.map((s) => String(s || '').trim()) : [];
        return ws.some(
          (w) =>
            ['Η', 'η', 'Σ', 'σ', 'Ης', 'Σησηση', 'Σηησης', 'Ησιης', 'Ηση', '嫉妒', '我', '男'].includes(w) ||
            (x.m !== 'grzh' && w.length <= 1)
        );
      }).length;
      const spellingSlipPassCount = nonSkipLogs.filter(
        (x) => x.m === 'spelling' && x.ok && (Number(x.slips) || 0) > 0
      ).length;
      const fuWithAtt = followUpLogs.filter((x) => typeof x.fuAttempts === 'number' && x.fuAttempts > 0);
      const followUpAvgAttempts = fuWithAtt.length
        ? Math.round(
            (fuWithAtt.reduce((s, x) => s + (Number(x.fuAttempts) || 1), 0) / fuWithAtt.length) * 10
          ) / 10
        : null;

      return {
        g3SubjectCounts,
        g4SubjectCounts,
        subjectBalanceAlertZh,
        mgChineseHintRatePct,
        honestForgotCount,
        suspectedProbeMashCount,
        spellingSlipPassCount,
        followUpAvgAttempts,
      };
    })(),
    dailyRows,
    executiveConclusions: conclusions,
  };
}

/** 生成适配各大邮箱客户端的高颜值响应式 HTML 周报邮件 */
export function buildWeeklyReportEmailHtml(report: WeeklyDiagnosticReport): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const fmtPct = (v: number | null) => (v === null ? '—' : `${v}%`);

  const dailyRowsHtml = report.dailyRows
    .map(
      (r) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">${esc(r.date.slice(5))} (${esc(r.weekdayShort)})</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${esc(r.modeLabel)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${r.practiceCount} 题 (${fmtPct(r.practiceAccPct)})</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${r.adaptiveCount} 题 (${fmtPct(r.adaptiveAccPct)})</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${r.englishCount ? `${r.englishCount} 题 (${fmtPct(r.englishAccPct)})` : '—'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${r.blocksTotalMin} 分 (${r.blocksDoneCount}块)</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:${r.blindClickCount > 0 ? '#dc2626' : '#047857'};font-weight:700;">${r.blindClickCount}</td>
      </tr>`
    )
    .join('');

  const moduleRowsHtml = report.retentionStandard.practiceModuleStats
    .slice(0, 12)
    .map(
      (m) => `
      <tr>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">${esc(m.label)}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">${m.total} 题</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:${m.accuracyPct >= 80 ? '#047857' : m.accuracyPct >= 60 ? '#b45309' : '#dc2626'};">${m.accuracyPct}%</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">${m.avgSec}s</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">提示 ${m.hinted} · 盲点 ${m.blindClickCount}</td>
      </tr>`
    )
    .join('');

  const frontierRowsHtml = report.advanceStandard.frontierTracks
    .map(
      (t) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">${esc(t.subjectLabel)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${esc(t.bookTitle)} · 第 ${t.currentPage} / ${t.maxPage} 页 (${t.progressPct}%)</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">⚡快进 ${t.fastTrackedCount} 节 · 🛡️加固 ${t.reinforcedCount} 节${t.needsReinforcement ? ' · ⚠️待巩固' : ''}</td>
      </tr>`
    )
    .join('');

  const stubbornHtml =
    report.retentionStandard.topStubbornList.length > 0
      ? report.retentionStandard.topStubbornList
          .slice(0, 8)
          .map(
            (s) =>
              `<span style="display:inline-block;margin:3px 4px;padding:4px 10px;border-radius:999px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:12px;"><strong>${esc(s.q)}</strong> (${esc(s.moduleLabel)} · 错${s.wrongCount}次${s.relapseCount ? ` · 复发${s.relapseCount}` : ''})</span>`
          )
          .join('')
      : '<span style="color:#047857;font-weight:700;">本周暂无高危顽固未销账错题！</span>';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>Leon 每周双维学情深度分析报告 (${esc(report.startDate)} ~ ${esc(report.endDate)})</title></head>
<body style="margin:0;padding:20px;background:#f1f5f9;font-family:'Microsoft YaHei',-apple-system,BlinkMacSystemFont,sans-serif;color:#0f172a;">
  <div style="max-width:740px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #cbd5e1;">
    <div style="background:linear-gradient(120deg,#0b4f9c 0%,#1e3a8a 100%);padding:24px 28px;color:#ffffff;">
      <div style="font-size:12px;opacity:0.88;letter-spacing:0.06em;">LEON GREEK COACH · WEEKLY DIAGNOSTIC REPORT</div>
      <h1 style="margin:6px 0 4px;font-size:22px;line-height:1.3;">Leon 每周综合学情深度分析报告</h1>
      <div style="font-size:13px;opacity:0.92;">统计周期：${esc(report.startDate)} 至 ${esc(report.endDate)}（覆盖 /practice 九大模块 + 三大日常区块 + 周末/长假先测后教）</div>
    </div>

    <div style="padding:22px 26px;">
      <!-- Executive Conclusions -->
      <div style="background:#f0fdf4;border:1.5px solid #86efac;border-radius:12px;padding:14px 16px;margin-bottom:20px;">
        <div style="font-size:14px;font-weight:800;color:#166534;margin-bottom:6px;">📌 本周核心学情结论与下周建议</div>
        <ul style="margin:0;padding-left:18px;font-size:13.5px;line-height:1.65;color:#14532d;">
          ${report.executiveConclusions.map((c) => `<li>${esc(c)}</li>`).join('')}
        </ul>
      </div>

      <!-- KPI Grid -->
      <table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 20px;">
        <tr>
          <td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:11px;color:#64748b;">本周有效学习</div>
            <div style="font-size:20px;font-weight:800;color:#0b4f9c;margin-top:3px;">${report.overview.activeDays} / 7 天</div>
          </td>
          <td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:11px;color:#64748b;">全站总做题量</div>
            <div style="font-size:20px;font-weight:800;color:#0f766e;margin-top:3px;">${report.overview.totalQuestions} 题</div>
          </td>
          <td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:11px;color:#64748b;">三大区块总专注</div>
            <div style="font-size:20px;font-weight:800;color:#6d28d9;margin-top:3px;">${report.overview.totalBlockMinutes} 分钟</div>
          </td>
          <td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:11px;color:#64748b;">新增词 / 圈词</div>
            <div style="font-size:20px;font-weight:800;color:#b45309;margin-top:3px;">+${report.overview.newWordsAddedThisWeek} / +${report.overview.circledWordsThisWeek}</div>
          </td>
        </tr>
      </table>

      <!-- Standard 1 -->
      <h2 style="font-size:16px;color:#0b4f9c;border-left:4px solid #0b4f9c;padding-left:10px;margin:20px 0 10px;">
        一、评定标准一：以前学的掌握得怎么样？忘了没有？易错的现在还错不错？
      </h2>
      <div style="font-size:13px;line-height:1.7;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:12px;">
        <div>• <strong>隔期冷启动裸测留存率（≥3天零提示首次通过）</strong>：<strong>${fmtPct(report.retentionStandard.coldStartRatePct)}</strong>（${report.retentionStandard.coldStartCorrect}/${report.retentionStandard.coldStartTotal} 题）｜ ${report.retentionStandard.retentionBuckets.map((b) => `${b.label}: ${fmtPct(b.ratePct)}`).join(' · ')}</div>
        <div>• <strong>顽固错题销账追踪</strong>：本周真销账（跨日连对≥2次）<strong>${report.retentionStandard.mistakesGraduatedCount}</strong> 项 ｜ 假懂复发 <strong>${report.retentionStandard.mistakesRelapsedCount}</strong> 项 ｜ 当前待攻克顽固错题 <strong>${report.retentionStandard.activeStubbornCount}</strong> 项</div>
        <div>• <strong>示范中学双主科专项</strong>：数学 ${report.retentionStandard.modelGymBreakdown.mathTotal} 题（${fmtPct(report.retentionStandard.modelGymBreakdown.mathAccPct)}，均时 ${report.retentionStandard.modelGymBreakdown.mathAvgSec}s）｜ 现代希腊语 ${report.retentionStandard.modelGymBreakdown.greekTotal} 题（${fmtPct(report.retentionStandard.modelGymBreakdown.greekAccPct)}，均时 ${report.retentionStandard.modelGymBreakdown.greekAvgSec}s）</div>
        <div>• <strong>专注度与提示依赖</strong>：&lt;2.5s 盲点秒错 <strong>${report.retentionStandard.blindClickTotal}</strong> 次（${report.retentionStandard.blindClickRatePct}%）｜ 提示使用率 <strong>${report.retentionStandard.hintRatePct}%</strong> ｜ AI 宽容语义放行 ${report.retentionStandard.aiSemanticPassCount} 次</div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:12px;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;color:#475569;">
            <th style="padding:7px 10px;">模块</th>
            <th style="padding:7px 10px;">题量</th>
            <th style="padding:7px 10px;">正确率</th>
            <th style="padding:7px 10px;">均时</th>
            <th style="padding:7px 10px;">提示与盲点</th>
          </tr>
        </thead>
        <tbody>${moduleRowsHtml || '<tr><td colspan="5" style="padding:10px;color:#64748b;">本周暂无分模块记录</td></tr>'}</tbody>
      </table>

      <div style="margin-bottom:18px;">
        <div style="font-size:12.5px;font-weight:800;color:#991b1b;margin-bottom:6px;">🎯 重点关注顽固错题（已自动进入下周高频加练）：</div>
        <div>${stubbornHtml}</div>
      </div>

      <!-- Standard 2 -->
      <h2 style="font-size:16px;color:#6d28d9;border-left:4px solid #6d28d9;padding-left:10px;margin:20px 0 10px;">
        二、评定标准二：超前预习掌握得如何？进度、速度与接受能力（一点就透率）
      </h2>
      <div style="font-size:13px;line-height:1.7;background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:12px 14px;margin-bottom:12px;">
        <div>• <strong>系统节奏判定</strong>：<strong>${esc(report.advanceStandard.paceVerdict.badge)}</strong></div>
        <div>• <strong>三大核心感知探针</strong>：初见裸测免修率 <strong>${fmtPct(report.advanceStandard.baselineMasteryPct)}</strong>（${report.advanceStandard.baselineProbeCorrect}/${report.advanceStandard.baselineProbeTotal}）｜ <strong>当场一点就透率（错后平行追问）${fmtPct(report.advanceStandard.immediateUptakePct)}</strong>（${report.advanceStandard.followUpCorrect}/${report.advanceStandard.followUpTotal}）｜ <strong>48h 跨日留存核验 ${fmtPct(report.advanceStandard.ret48hRetentionPct)}</strong>（${report.advanceStandard.ret48hCorrect}/${report.advanceStandard.ret48hTotal}）</div>
        <div>• <strong>三年级夯底 &amp; 平日预习</strong>：三年级《语言》跳单元已通关 <strong>${report.advanceStandard.g3CompletedLessons}/${report.advanceStandard.g3TotalLessons}</strong> 课（本周 +${report.advanceStandard.g3WeeklyPassedCount} 课）｜ 本周系统预习 ${report.advanceStandard.previewSessionsThisWeek} 科次（约 ${report.advanceStandard.previewPagesThisWeek} 页）</div>
        <div>• <strong>顺延题池储备状态</strong>：当前待做顺延池 ${report.advanceStandard.pendingOverflowCount} 题 ｜ 待核验 48h 留存 ${report.advanceStandard.pending48hCount} 题 ｜ 回流 /practice 复测项 ${report.advanceStandard.pendingBackflowCount} 项</div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:18px;">
        <thead>
          <tr style="background:#f5f3ff;text-align:left;color:#4c1d95;">
            <th style="padding:8px 10px;">学科轨道</th>
            <th style="padding:8px 10px;">当前超前前沿页码</th>
            <th style="padding:8px 10px;">快进与加固状态</th>
          </tr>
        </thead>
        <tbody>${frontierRowsHtml}</tbody>
      </table>

      <!-- Daily Breakdown -->
      <h2 style="font-size:16px;color:#0f766e;border-left:4px solid #0f766e;padding-left:10px;margin:20px 0 10px;">
        三、本周每日综合出勤与执行明细（周一至周日）
      </h2>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;color:#475569;">
            <th style="padding:8px 10px;">日期</th>
            <th style="padding:8px 10px;">模式</th>
            <th style="padding:8px 10px;">/practice</th>
            <th style="padding:8px 10px;">先测后教池</th>
            <th style="padding:8px 10px;">区块四英语</th>
            <th style="padding:8px 10px;">三大区块</th>
            <th style="padding:8px 10px;">盲点</th>
          </tr>
        </thead>
        <tbody>${dailyRowsHtml}</tbody>
      </table>

      <div style="margin-top:22px;padding-top:14px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;text-align:center;">
        本报告由 Leon Greek Coach 双维学情感知引擎自动生成 · <a href="https://leon-greek-coach.vercel.app/admin" style="color:#0b4f9c;text-decoration:none;">点击登录家长控制后台查看实时明细</a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/** 生成纯 Markdown 文本版本（便于家长微信/备忘录归档或 Obsidian 留存） */
export function buildWeeklyReportMarkdown(report: WeeklyDiagnosticReport): string {
  const fmtPct = (v: number | null) => (v === null ? '—' : `${v}%`);
  const lines = [
    `# Leon 每周综合学情深度分析报告（${report.startDate} ~ ${report.endDate}）`,
    '',
    '## 核心结论与建议',
    ...report.executiveConclusions.map((c) => `- ${c}`),
    '',
    '## 一、旧知掌握、遗忘留存与易错销账',
    `- 隔期冷启动裸测留存率：${fmtPct(report.retentionStandard.coldStartRatePct)}（${report.retentionStandard.coldStartCorrect}/${report.retentionStandard.coldStartTotal}）`,
    ...report.retentionStandard.retentionBuckets.map(
      (b) => `  - ${b.label}：${fmtPct(b.ratePct)}（${b.correct}/${b.total}）`
    ),
    `- 永久易错本：本周真销账 ${report.retentionStandard.mistakesGraduatedCount} 项 · 假懂复发 ${report.retentionStandard.mistakesRelapsedCount} 项 · 待攻克顽固题 ${report.retentionStandard.activeStubbornCount} 项`,
    `- 示范中学双主科：数学 ${report.retentionStandard.modelGymBreakdown.mathTotal} 题（${fmtPct(report.retentionStandard.modelGymBreakdown.mathAccPct)}，均时 ${report.retentionStandard.modelGymBreakdown.mathAvgSec}s）｜ 希腊语 ${report.retentionStandard.modelGymBreakdown.greekTotal} 题（${fmtPct(report.retentionStandard.modelGymBreakdown.greekAccPct)}，均时 ${report.retentionStandard.modelGymBreakdown.greekAvgSec}s）`,
    `- 专注度：<2.5s 盲点秒错 ${report.retentionStandard.blindClickTotal} 次（${report.retentionStandard.blindClickRatePct}%）｜ 提示依赖率 ${report.retentionStandard.hintRatePct}%`,
    '',
    '## 二、超前预习掌握度、推进速度与当场接受能力',
    `- 系统节奏判定：${report.advanceStandard.paceVerdict.badge}`,
    `- 初见裸测免修率：${fmtPct(report.advanceStandard.baselineMasteryPct)}（${report.advanceStandard.baselineProbeCorrect}/${report.advanceStandard.baselineProbeTotal}）`,
    `- 当场一点就透率（错后平行追问）：${fmtPct(report.advanceStandard.immediateUptakePct)}（${report.advanceStandard.followUpCorrect}/${report.advanceStandard.followUpTotal}）`,
    `- 48 小时跨日留存核验率：${fmtPct(report.advanceStandard.ret48hRetentionPct)}（${report.advanceStandard.ret48hCorrect}/${report.advanceStandard.ret48hTotal}）`,
    `- 三年级《语言》闯关：${report.advanceStandard.g3CompletedLessons}/${report.advanceStandard.g3TotalLessons} 课（本周 +${report.advanceStandard.g3WeeklyPassedCount} 课）`,
    ...report.advanceStandard.frontierTracks.map(
      (t) =>
        `- ${t.subjectLabel}：${t.bookTitle} 第 ${t.currentPage}/${t.maxPage} 页（${t.progressPct}%，⚡快进 ${t.fastTrackedCount} / 🛡️加固 ${t.reinforcedCount}）`
    ),
    '',
    '## 三、每日出勤明细',
    '| 日期 | 模式 | /practice | 先测后教 | 区块四英语 | 三大区块 | 盲点 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...report.dailyRows.map(
      (r) =>
        `| ${r.date.slice(5)} (${r.weekdayShort}) | ${r.modeLabel} | ${r.practiceCount}题 (${fmtPct(r.practiceAccPct)}) | ${r.adaptiveCount}题 (${fmtPct(r.adaptiveAccPct)}) | ${r.englishCount ? `${r.englishCount}题 (${fmtPct(r.englishAccPct)})` : '—'} | ${r.blocksTotalMin}分 (${r.blocksDoneCount}块) | ${r.blindClickCount} |`
    ),
  ];
  return lines.join('\n');
}
