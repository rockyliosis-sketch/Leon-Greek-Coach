/**
 * 历史故事馆 · 官方练习册小测与三步通关闭环纯函数引擎
 *
 * 设计红线：
 * 1. 100% 忠于各课官方练习册现有题量（2–5 道客观题），绝不拔高、绝不硬凑题数；
 * 2. 开放思考卡（prompt_card）拆出为可选延伸彩蛋，不计入客观题对错；
 * 3. 同一集完成「中文版 100% + 希腊语版 100% + 练习册小测过关」三步自动点亮今日历史故事任务；
 * 4. 成绩仅存在 daily_missions[date].historyLog，绝不写入 answer_log，彻底隔离黄金十二宫 A/B/C 轨；
 * 5. 按年级动态统计累计通关进度（三年级 47 / 四年级 44，未来加五年级自动无缝扩展），全通后保留每日复听打卡。
 */
import type { DailyMissionRecord, HistoryTrackCompletionEntry } from '../dbService';

export interface HistoryLessonMeta {
  id: string;
  grade: number;
  unitNumber: number;
  lessonNumber: number;
  titleZh: string;
}

export interface HistoryPracticeQuestionLike {
  type: string;
  questionEl: string;
  questionZhHint: string;
  options?: string[];
  answer?: string;
  pairs?: { left: string; right: string }[];
  ideas?: { el: string; zh: string }[];
  explanationZh?: string;
}

export interface SplitPracticeResult<T extends HistoryPracticeQuestionLike = HistoryPracticeQuestionLike> {
  objective: T[];
  promptCards: T[];
}

export interface HistoryQuizOutcome {
  total: number;
  firstTryCorrect: number;
  skipped: number;
  passedAt?: string;
}

export type HistoryStepUpdate =
  | { kind: 'audio'; track: 'zh' | 'el'; heardSec: number }
  | { kind: 'quiz'; outcome: HistoryQuizOutcome };

export interface HistoryGradeProgress {
  grade: number;
  completed: number;
  total: number;
  completedIds: string[];
}

export interface HistoryMasteryProgress {
  totalLessons: number;
  completedTotal: number;
  allGraduated: boolean;
  completedSet: Set<string>;
  byGrade: HistoryGradeProgress[];
}

/** 拆出本课客观可判分题（choice / truefalse / match）与可选开放思考卡（prompt_card） */
export function splitLessonPractice<T extends HistoryPracticeQuestionLike>(
  practice: readonly T[] | undefined | null
): SplitPracticeResult<T> {
  const list = Array.isArray(practice) ? practice : [];
  const objective: T[] = [];
  const promptCards: T[] = [];
  for (const q of list) {
    if (q?.type === 'prompt_card') promptCards.push(q);
    else if (q) objective.push(q);
  }
  return { objective, promptCards };
}

/**
 * 允许跳过的最大题数（防靠连点跳过白嫖过关，同时不卡死孩子）：
 * - 4–5 题：最多跳过 1 题
 * - 2–3 题（或更少）：不可跳过超过 0 题（全部作答才算过关）
 */
export function maxAllowedSkips(objectiveCount: number): number {
  return objectiveCount >= 4 ? 1 : 0;
}

/** 判断某集在当日是否已满足三步全通（中文 100% + 希腊语 100% + 练习册小测过关） */
export function isEpisodeCompleteForDay(entry?: HistoryTrackCompletionEntry | null): boolean {
  if (!entry) return false;
  return Boolean(entry.zh && entry.el && entry.quizPassed);
}

/** 纯状态机：将某一步进展（中文音轨 / 希腊语音轨 / 练习册小测过关）应用到当日 mission */
export function applyHistoryStepToMission(params: {
  todayStr: string;
  prevMission?: DailyMissionRecord;
  lesson: HistoryLessonMeta;
  allLessons: readonly HistoryLessonMeta[];
  update: HistoryStepUpdate;
  nowIso?: string;
}): {
  nextMission: DailyMissionRecord;
  entry: HistoryTrackCompletionEntry;
  allThreeDone: boolean;
  newlyCompletedEpisode: boolean;
  audioBothDone: boolean;
} {
  const { todayStr, prevMission, lesson, allLessons, update, nowIso } = params;
  const baseMission: DailyMissionRecord = prevMission || {
    date: todayStr,
    hasTutorClass: false,
    lightPreviewMode: false,
    vocabChecks: { morning: false, afternoon: false, night: false },
    blocks: {},
  };

  const prevLog = baseMission.historyLog || {
    listened: false,
    episodesCount: 0,
    episodeNote: '',
    episodeIds: [],
  };

  const prevTrackMap = { ...(prevLog.trackCompletion || {}) };
  const curEntry: HistoryTrackCompletionEntry = { ...(prevTrackMap[lesson.id] || {}) };

  if (update.kind === 'audio') {
    if (update.track === 'zh') {
      curEntry.zh = true;
      curEntry.zhHeardSec = Math.max(curEntry.zhHeardSec || 0, Math.round(update.heardSec));
    } else {
      curEntry.el = true;
      curEntry.elHeardSec = Math.max(curEntry.elHeardSec || 0, Math.round(update.heardSec));
    }
  } else {
    if (!curEntry.quizPassed) {
      curEntry.quizPassed = true;
      curEntry.quizTotal = Math.max(0, Math.round(update.outcome.total));
      curEntry.quizFirstTryCorrect = Math.max(
        0,
        Math.min(curEntry.quizTotal, Math.round(update.outcome.firstTryCorrect))
      );
      curEntry.quizSkipped = Math.max(0, Math.round(update.outcome.skipped));
      curEntry.quizPassedAt = update.outcome.passedAt || nowIso || new Date().toISOString();
    }
  }

  prevTrackMap[lesson.id] = curEntry;

  const audioBothDone = Boolean(curEntry.zh && curEntry.el);
  const allThreeDone = isEpisodeCompleteForDay(curEntry);
  const prevIds = Array.isArray(prevLog.episodeIds) ? prevLog.episodeIds : [];
  const newlyCompletedEpisode = allThreeDone && !prevIds.includes(lesson.id);
  const nextIds = newlyCompletedEpisode ? [...prevIds, lesson.id] : prevIds;

  const lessonById = new Map(allLessons.map((l) => [l.id, l]));
  const nextEps = nextIds
    .map((id) => lessonById.get(id))
    .filter(Boolean) as HistoryLessonMeta[];

  const noteStr = nextEps
    .map((e) => {
      const tc = prevTrackMap[e.id];
      const quizTag = formatHistoryQuizShortTag(tc);
      return `${e.grade}年级U${e.unitNumber}L${e.lessonNumber}《${e.titleZh}》${quizTag ? `（${quizTag}）` : ''}`;
    })
    .join('、');

  const nextMission: DailyMissionRecord = {
    ...baseMission,
    historyLog: {
      listened: nextIds.length > 0 || Boolean(prevLog.listened && prevIds.length > 0),
      episodesCount: nextIds.length,
      episodeNote: noteStr || prevLog.episodeNote || '',
      episodeIds: nextIds,
      trackCompletion: prevTrackMap,
    },
  };

  return {
    nextMission,
    entry: curEntry,
    allThreeDone,
    newlyCompletedEpisode,
    audioBothDone,
  };
}

/** 格式化单集练习册首答成绩短标签，例如「练习 4/5 对 · 80%」 */
export function formatHistoryQuizShortTag(entry?: HistoryTrackCompletionEntry | null): string {
  if (!entry?.quizPassed || !entry.quizTotal || entry.quizTotal <= 0) return '';
  const ok = Math.max(0, Math.min(entry.quizTotal, Number(entry.quizFirstTryCorrect) || 0));
  const pct = Math.round((ok / entry.quizTotal) * 100);
  return `练习 ${ok}/${entry.quizTotal} 对 · ${pct}%`;
}

/** 按年级动态汇总全馆历史故事累计通关进度（支持三年级、四年级及未来五年级无缝扩展） */
export function computeHistoryMasteryProgress(
  dailyMissions: Record<string, DailyMissionRecord> | undefined | null,
  allLessons: readonly Pick<HistoryLessonMeta, 'id' | 'grade'>[]
): HistoryMasteryProgress {
  const completedSet = new Set<string>();
  const validIds = new Set(allLessons.map((l) => l.id));

  if (dailyMissions && typeof dailyMissions === 'object') {
    for (const rec of Object.values(dailyMissions)) {
      const ids = rec?.historyLog?.episodeIds;
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (validIds.has(id)) completedSet.add(id);
        }
      }
    }
  }

  const gradeNums = Array.from(new Set(allLessons.map((l) => l.grade))).sort((a, b) => a - b);
  const byGrade: HistoryGradeProgress[] = gradeNums.map((grade) => {
    const gradeLessons = allLessons.filter((l) => l.grade === grade);
    const completedIds = gradeLessons.filter((l) => completedSet.has(l.id)).map((l) => l.id);
    return {
      grade,
      completed: completedIds.length,
      total: gradeLessons.length,
      completedIds,
    };
  });

  const totalLessons = allLessons.length;
  const completedTotal = completedSet.size;
  const allGraduated = totalLessons > 0 && completedTotal >= totalLessons;

  return {
    totalLessons,
    completedTotal,
    allGraduated,
    completedSet,
    byGrade,
  };
}

/** 格式化累计通关进度文案，例如「三年级 18/47 · 四年级 5/44（共 23/91 集）」 */
export function formatHistoryMasteryLine(progress: HistoryMasteryProgress): string {
  if (progress.totalLessons <= 0) return '';
  const gradeNames: Record<number, string> = {
    1: '一年级',
    2: '二年级',
    3: '三年级',
    4: '四年级',
    5: '五年级',
    6: '六年级',
  };
  const parts = progress.byGrade.map(
    (g) => `${gradeNames[g.grade] || `${g.grade}年级`} ${g.completed}/${g.total}`
  );
  const tail = progress.allGraduated
    ? `（全 ${progress.totalLessons} 集首轮已全通 · 复听巩固中）`
    : `（共 ${progress.completedTotal}/${progress.totalLessons} 集）`;
  return `${parts.join(' · ')}${tail}`;
}
