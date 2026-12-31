import {
  doc,
  onSnapshot,
  setDoc,
  getDoc,
  getDocFromServer,
  updateDoc,
  runTransaction,
  deleteField,
  enableNetwork,
  type Unsubscribe,
} from "firebase/firestore";
import type { DailyReadingState } from './lib/dailyReading';
import {
  buildMakeupRestPatchPayload,
  type MakeupCheckInEntry,
  type MakeupCheckInMap,
} from './lib/makeupCheckIn';
import {
  buildUserFeedbackRestPayload,
  fromFirestoreRestValue,
  mergeUserFeedbackLists,
  parseUserFeedbackRestDoc,
} from './lib/feedbackSync';
import {
  buildRestPatchPayload,
  FIELD_DELETE,
  mergeDailyMissionMonotonic,
} from './lib/missionRecovery';
import { setLocal } from './lib/localStore';
import {
  answerLogKey,
  applyPending,
  applyPendingDeletes,
  confirmSent,
  dropEntry,
  holdSent,
  holdValue,
  isStorageOk,
  leftoverHeld,
  mark,
  pendingEntries,
  pendingFields,
  pendingSummary,
  pruneConfirmed,
  releaseHeld,
  settleLeftover,
  splitKey,
  SPECS,
  stable,
  stagedFields,
  stageChange,
  stageDelete,
} from './lib/saveOutbox';
import { auth, db, FIREBASE_PROJECT_ID } from "./firebase";
export type { MakeupCheckInEntry, MakeupCheckInMap };
import { compactEnglish, type EnglishSyncState } from './lib/englishSync';
import { compactCore, type EnglishCoreState } from './lib/englishCore';
import { todayStr as greeceTodayStr } from "./lib/pageProgress";
import { WORD_MODULE_RANK } from "./lib/practiceScheduling";

/** 单段计时起止毫秒时间戳（仅用于最近 7 天日报展示希腊时间「几点到几点」，满 7 天自动清理） */
export interface TimerSessionSegment {
  startMs: number;
  endMs: number;
}

export interface DailyMissionBlockState {
  status: 'idle' | 'in_progress' | 'done';
  currentStep: number;
  elapsedSec: number;
  /** 正在计时时的墙钟起始毫秒时间戳（Date.now()）；null/undefined 表示已暂停 */
  runningSinceMs?: number | null;
  /** 当日各次开始→暂停/完成的时间段记录（保留 7 天，过期自动清理） */
  sessions?: TimerSessionSegment[];
  extraMinutes?: number;
  subject?: string;
  wordsAdded?: number;
  completedAt?: string;
}

export interface VocabSlotTimerState {
  elapsedSec: number;
  /** 正在计时时的墙钟起始毫秒时间戳（Date.now()）；null/undefined 表示已暂停 */
  runningSinceMs?: number | null;
  /** 本时段背词的起止时间段记录（保留 7 天，过期自动清理） */
  sessions?: TimerSessionSegment[];
  completed: boolean;
}

export interface OldNotesTimerState {
  elapsedSec: number;
  runningSinceMs?: number | null;
  sessions?: TimerSessionSegment[];
}

export interface PreviewSubjectLog {
  id: string;
  subject: string;
  bookId?: string;
  fromPage?: number;
  toPage?: number;
  pages: string;
  actions: string[];
  newWordsCount: number;
  summary: string;
  aiKeyPoints?: string[];
}

export interface WorkbookCheckLog {
  id: string;
  bookName: string;
  bookId?: string;
  fromPage: number;
  toPage: number;
  actions: string[];
  note: string;
}

export interface SchoolSubjectTaskLog {
  subject: string;
  bookId?: string;
  fromPage: number;
  toPage: number;
  hwActions?: string[];
  questionMarks?: number;
  note?: string;
}

export interface G3ChallengeDailyLog {
  unitId: string;
  unitTitle: string;
  lessonId: string;
  lessonTitle: string;
  tbBookId: string;
  tbPages: string;
  wbBookId: string;
  wbPages: string;
  quizPassed: boolean;
  wordsAdded: number;
}

export interface HolidayItemAnswerRecord {
  ok: boolean;
  skipped?: boolean;
  userText?: string;
  aiFeedback?: string;
  polishedEl?: string;
}

export interface HolidayBlock1Log {
  focusSummary?: string;
  sourceWordsCount?: number;
  completedStages?: string[];
  answeredMap?: Record<string, HolidayItemAnswerRecord>;
  totalDone?: number;
  totalCorrect?: number;
  totalSkipped?: number;
}

export interface HolidayBlock3Log {
  readingTitleEl?: string;
  readingTitleZh?: string;
  historyTopicEl?: string;
  historyTopicZh?: string;
  historyBookId?: string;
  historyFromPage?: number;
  historyToPage?: number;
  readingHistoryAnswered?: Record<string, HolidayItemAnswerRecord>;
  readingDone?: number;
  readingCorrect?: number;
  historyDone?: number;
  historyCorrect?: number;
  previewSubject?: string;
  previewBookId?: string;
  previewFromPage?: number;
  previewToPage?: number;
  previewAnswered?: Record<string, HolidayItemAnswerRecord>;
  previewDone?: number;
  previewCorrect?: number;
}

export interface DailyBlockLogs {
  school?: {
    subjects: string[];
    pages: string;
    summary: string;
    items?: SchoolSubjectTaskLog[];
  };
  tutor?: {
    mode: 'review' | 'both' | 'preview';
    book?: string;
    unitNo?: number;
    fromPage?: number;
    toPage?: number;
    pages: string;
    questionMarks: number;
    actions?: string[];
    summary: string;
    previewBook?: string;
    previewFromPage?: number;
    previewToPage?: number;
    previewQuestionMarks?: number;
    previewActions?: string[];
    previewSummary?: string;
    /** 2026-12-15 私教课学习内容与老师额外补充（哪怕 B 册页码暂未推进也完整记录） */
    extraContent?: string;
    noPageAdvance?: boolean;
    advancedToPage?: number;
  };
  oldNotesReview?: {
    subject: string;
    bookId?: string;
    fromPage: number;
    toPage: number;
    actions?: string[];
    note?: string;
  };
  g3Challenge?: G3ChallengeDailyLog;
  previews?: PreviewSubjectLog[];
  workbookChecks?: WorkbookCheckLog[];
  workbookCheck?: {
    bookName: string;
    fromPage: number;
    toPage: number;
    actions: string[];
    note: string;
  };
  holidayBlock1?: HolidayBlock1Log;
  holidayBlock3?: HolidayBlock3Log;
}

export interface HistoryTrackCompletionEntry {
  zh?: boolean;
  el?: boolean;
  zhHeardSec?: number;
  elHeardSec?: number;
  /** 2026-12-16 配套官方练习册小测过关明细（独立于黄金十二宫与 answer_log） */
  quizPassed?: boolean;
  quizTotal?: number;
  quizFirstTryCorrect?: number;
  quizSkipped?: number;
  quizPassedAt?: string;
}

export interface DailyMissionRecord {
  date: string;
  /** 用户手动切换「平日 / 单日假 / 长假远征」并跨设备同步；未设置时自动按星期与法定/连续长假识别 */
  dayModeOverride?: 'weekday' | 'holiday' | 'long_holiday';
  hasTutorClass: boolean;
  lightPreviewMode: boolean;
  vocabChecks: {
    morning: boolean;
    afternoon: boolean;
    night: boolean;
  };
  vocabTimers?: {
    morning: VocabSlotTimerState;
    afternoon: VocabSlotTimerState;
    night: VocabSlotTimerState;
  };
  oldNotesTimer?: OldNotesTimerState;
  historyLog?: {
    listened: boolean;
    episodesCount: number;
    episodeNote: string;
    episodeIds?: string[];
    /** 双语故事 100% 播放 + 配套练习册小测过关三步明细（按集 ID 索引：中文 + 希腊语 + 练习册小测三步全过自动点亮） */
    trackCompletion?: Record<string, HistoryTrackCompletionEntry>;
  };
  blockLogs?: DailyBlockLogs;
  /** 当日各板块操作清单的勾选状态（跨设备云端持久化，满 7 天自动清理） */
  checkedItems?: Record<string, boolean>;
  /** 当日导出高清 PNG 日报的时间戳（ISO 字符串）；2026-12-03 起作为解锁当日满分与 Combo 的必做收尾项 */
  reportExportedAt?: string;
  blocks: Record<string, DailyMissionBlockState>;
  parentApproval?: {
    checkedBook: boolean;
    heardSummary: boolean;
    approved: boolean;
    approvedAt?: string;
  };
}

export interface VocabSrsEntry {
  level: number;
  nextDue: string;
  lastReviewed: string;
  /** 练习里答对而解除「忘了」的那天；当天题单仍按「忘了」排，次日生效 */
  clearedOn?: string;
}

export interface CircledBookWord {
  raw: string;
  lemma: string;
  chinese: string;
  formNote?: string;
  sentence?: string;
  date: string;
}

export interface G3GlossaProgressState {
  completedLessonIds: string[];
  completedUnitIds: string[];
  /** 按日期记录当天已通关的三年级小课 ID，例如 { "2026-11-26": "g3_u7_l1" } */
  dailyCompletedLesson?: Record<string, string>;
  lastCompletedDate?: string;
}

export interface GeminiDailyUsage {
  totalTokens: number;
  promptTokens: number;
  outputTokens: number;
  calls: number;
  cacheHits?: number;
}

export interface TextbookPreferencesState {
  /** 记住每个科目上次选中的具体册别 ID，如 { "希腊语 (Γλώσσα)": "g4-glossa-a" } */
  selectedBookBySubject?: Record<string, string>;
  /** 记住每个练习册科目上次选中的具体册别 ID */
  selectedWorkbookBySubject?: Record<string, string>;
  /** 孩子在各课本具体页码圈出/点选过的不会生词与笔记，按 `${bookId}:${page}` 索引 */
  circledWordsByBookPage?: Record<string, CircledBookWord[]>;
  /** 云端持久化的 Gemini 课本伴读/重点小测/讲题缓存，跨刷新、跨设备免重复调用 API */
  aiAssistCache?: Record<string, any>;
  /** 按希腊日期累计全站 Gemini API 真实 Token 消耗与调用次数（跨设备实时同步） */
  geminiUsageByDate?: Record<string, GeminiDailyUsage>;
}

export interface PracticeModuleProgress {
  /** 本轮已做过或跳过的题目 ID（连连看为 r0, r1...），刷新/退出后据此精准跳过已做题 */
  doneIds: string[];
  /** 当前停留的题号索引（快速定位参考） */
  index: number;
  /** 本模块累计得分 */
  score: number;
  /** 已真实走过的步数（供完成打卡闸门校验） */
  walked: number;
  /** 本轮锁定的题目 ID 顺序（防云端分片补齐或当天加词导致题号与进度来回跳动） */
  pinnedIds?: string[];
  /** 首答已判错/看答案的题目 ID（即时落盘锁账，防退回大厅或刷新洗白为一次答对） */
  failedIds?: string[];
  /** 已消耗时空逆转沙漏重做过的题目 ID（每题限用 1 次） */
  hourglassIds?: string[];
  /** 连连看专属：当前组内已配对成功的词 ID */
  matchedIds?: number[];
  /** 最后更新时间（毫秒时间戳） */
  updatedAt: number;
}

export interface ModelGymSessionProgress {
  mode?: 'locked_daily' | 'free';
  subject: 'math' | 'greek';
  syncMode: 'progress' | 'all';
  gradeFilter: 'all' | 3 | 4;
  tierFilter: 'all' | 'A' | 'B';
  seedBump: number;
  roundQuestionIds: string[];
  skippedIds?: string[];
  /** 已消耗时空逆转沙漏重做过的题目 ID（每题限用 1 次） */
  hourglassIds?: string[];
  qIdx: number;
  selectedOpt: number | null;
  combo: number;
  roundCorrect: number;
  roundDone: boolean;
  updatedAt: number;
}

export interface DailyPracticeProgressMap {
  [moduleId: string]: PracticeModuleProgress | ModelGymSessionProgress;
}

/** v2.36.0 多文档分仓清单（存于 shared_state，自动发现并动态扩展新分卷/新月份） */
export interface ShardManifest {
  version: number;
  vocabShards: string[];
  circledShards: string[];
  activeAnswerMonths: string[];
  activeMissionMonths: string[];
  migratedAt?: string;
}

/** 永久高频易错/不熟悉词题账本条目（长期保留于 answer_log_mistakes，供总复习与加练） */
export interface MistakeLedgerEntry {
  q: string;
  m: string;
  wrongCount: number;
  hintCount: number;
  lastDate: string;
  lastWrong?: string;
  /** 最近连续跨日零提示一次答对次数（>=2 视为顽固错题真销账） */
  consecutiveOk?: number;
  /** 最近一次零提示答对日期 */
  lastOkDate?: string;
  /** 曾销账(>=2次连对)后再次答错的假懂复发次数 */
  relapseCount?: number;
}

/** 系统统筹自动驾驶超前指针单科状态 */
export interface CurriculumFrontierTrack {
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  grade: 3 | 4;
  bookId: string;
  currentPage: number;
  completedRanges: string[];
  fastTrackedCount: number;
  reinforcedCount: number;
  needsReinforcement?: boolean;
  updatedAt: string;
}

/** v3.0 两级阶梯（Base 85%/80% -> Extension 85%/80% + 三年级数学 8 题满分免修）单小节状态 */
export interface TieredSectionProgress {
  sectionId: string;
  bookId: string;
  grade: 3 | 4;
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  /**
   * probe = 三年级数学 4 base + 4 ext 满分免修探底中
   * base = 校内基石阶段（须完成 >=85% 题量且正确率 >=80%）
   * extension = 示范中学拔高阶段（须完成 >=85% 题量且正确率 >=80%）
   * graduated = 已双阶毕业（不再重复存单题数组，节省云端体积）
   */
  stage: 'probe' | 'base' | 'extension' | 'graduated';
  /** 四年级新课前哨卡（先看电子课本 + 认重点生词）是否已完成 */
  preReadDone?: boolean;
  /** 本节内已答对的主干题 ID（跨天精准顺延，含错题补测订正通过项） */
  okIds?: string[];
  /** 本节内首次答错待补测订正的主干题 ID（当完成度达 85% 但正确率 <80% 时循环重测） */
  wrongIds?: string[];
  /** 是否通过三年级数学 8 题 100% 满分免修直接毕业 */
  graduatedViaFastProbe?: boolean;
  graduatedDate?: string;
  /** 当前难度 1～4（见 lib/difficulty.ts）和这一级已连对几道 */
  lv?: 1 | 2 | 3 | 4;
  lvUp?: number;
  /** 6 道摸底全对，跳过了基础档 */
  baseSkipped?: boolean;
  /** 四年级学完后还没通过第 7 天检查的题；全部通过才写 masteredDate */
  checkIds?: string[];
  checkStart?: string;
  masteredDate?: string;
  updatedAt: string;
}

/** 「先测后教 / 以题代学」顺延池与 48h 回访单题结构 */
export interface AdaptiveMasteryQuestion {
  id: string;
  sourceKind:
    | 'g3_graduation'
    | 'g4_frontier'
    | 'weekday_recent'
    | 'cycle_review'
    | 'frontier_probe'
    | 'due_48h'
    | 'mini_mock';
  tier?: 'base' | 'extension';
  sectionId?: string;
  isRemedialRetry?: boolean;
  /** 第 4 级综合题：先只显示希腊语 */
  hard?: boolean;
  /** 拔高卡住时插进来补基础的题 */
  stepDown?: boolean;
  /** 被跳过几次，排队时往后放 */
  skips?: number;
  /** 闯关题只能往后放一次，回来必须作答（不许靠跳过避开难题） */
  skipUsed?: boolean;
  /** 孩子报过错，等家长看，一直排在后面 */
  reported?: boolean;
  /** 四年级学完后的检查题（不是错题） */
  secCheck?: boolean;
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  grade: 3 | 4;
  bookId: string;
  fromPage: number;
  toPage: number;
  conceptSlug: string;
  topicZh: string;
  qType: 'choice' | 'short_el' | 'short_zh' | 'short_en' | 'math_input';
  promptEl: string;
  promptZh: string;
  options: string[];
  answerIndex: number;
  expectedAnswer: string;
  acceptableAnswers: string[];
  keyTerms?: Array<{ el: string; zh: string }>;
  explanation: {
    coreRuleZh: string;
    stepByStepZh: string;
    trapTipZh: string;
  };
  followUp: {
    qType: 'choice' | 'short_el' | 'short_zh' | 'short_en' | 'math_input';
    promptEl: string;
    promptZh: string;
    options: string[];
    answerIndex: number;
    expectedAnswer: string;
    acceptableAnswers: string[];
    explanationZh: string;
  };
  createdDate: string;
  /** 48 小时回访题目指定触发日期 YYYY-MM-DD */
  dueDate?: string;
  is48hCheck?: boolean;
  /** 错题检查到第几次：1（或空）=隔天，7=第 7 天 */
  retStage?: 1 | 7;
}

/** 区块 API 诊断做错后自动回流至 /practice 按艾宾浩斯周期复测的条目 */
export interface PracticeBackflowItem {
  id: string;
  addedDate: string;
  subject: 'glossa' | 'math' | 'istoria' | 'agglika';
  conceptSlug: string;
  bookCode: string;
  qType: 'choice' | 'short_el' | 'short_zh';
  promptEl: string;
  promptZh: string;
  options: string[];
  answerIndex: number;
  expectedAnswer: string;
  acceptableAnswers: string[];
  /** 可选提取的核心词（供 /practice 词汇模块单独巩固词义，严禁覆盖原题干/答案） */
  keyTermEl?: string;
  keyTermZh?: string;
  tipZh: string;
  reviewCount: number;
  consecutiveOk: number;
  /** 最近一次在练习里做到它的日期 */
  lastReviewDate?: string;
}

/** 长假（>=3天）远征课表配置（支持一键休整顺延与结营迷你模考） */
export interface LongHolidayCampConfig {
  active: boolean;
  startDate: string;
  endDate: string;
  pausedDates: string[];
  miniMockActive?: boolean;
}

/** 独立存于 model_gym_mastery 分片仓的自适应顺延池、超前指针与 /practice 错题回流总状态 */
export interface AdaptiveMasteryState {
  curriculumFrontier: Record<string, CurriculumFrontierTrack>;
  /** v3.0 三/四年级全 346 小节两级阶梯毕业账本（按 sectionId 索引） */
  tieredSections?: Record<string, TieredSectionProgress>;
  /** v3.0 已在平日区块三 Step 1 完成每日必过热身的四年级小节映射 { 'YYYY-MM-DD': sectionId } */
  g4DailyWarmupByDate?: Record<string, string>;
  /** v2.44.2 四年级热身首次提交即锁定的首答正确率记录（防改答案刷正确率与重复灌水） */
  g4WarmupLockedByDate?: Record<
    string,
    { sectionId: string; total: number; firstTryCorrect: number; loggedAt: number }
  >;
  /** v2.44.2 阶梯闯关首答判错即时锁账（按 questionId 索引，防答错看到解析后刷新/切页免费重做） */
  lockedProbeWrong?: Record<
    string,
    { at: number; elapsedMs: number; modName: string; loggedAt?: number; hourglassUsed?: boolean }
  >;
  /** v3.0 每日主干题完成计数 { 'YYYY-MM-DD': { g3: number, g4: number } } 用于近 7 天真实毕业日期预测 */
  dailySolvedStats?: Record<string, { g3: number; g4: number }>;
  /** 各年级各科近 12 题首答对错（'1101…'），决定升降级快慢 */
  lvTrack?: Record<string, string>;
  /** 今天已放出几道四年级「学完检查」题，每天有上限 */
  secCheckDay?: { d: string; n: number };
  /** 未做完自动顺延总队列（按 sourceKind 路由至三年级毕业池、四年级超前池或结营模考） */
  recentOverflowQueue: AdaptiveMasteryQuestion[];
  /** 超前新知 48 小时跨日回访测验队列 */
  due48hQueue: AdaptiveMasteryQuestion[];
  /** 做错后回流至 /practice 九大模块按遗忘曲线复测的精选题池 */
  practiceBackflowItems: PracticeBackflowItem[];
  /** 近 7 天已出过的题干哈希前缀（防重复生成） */
  recentPromptHashes?: string[];
  /** 已做过的结营模考原始题号集合（跨轮/跨月永久去重，彻底杜绝继续冲刺重复出原卷） */
  completedMockIds?: string[];
  /** 已完成学校同步抽检的页码段（防对学校慢进度旧页码反复炒冷饭） */
  checkedSchoolRangeKeys?: string[];
  /** 学了两轮仍没过、需要请私教讲的题（第 7 天检查做对后自动移除） */
  tutorList?: Array<{ id: string; date: string; topicZh: string; promptEl: string; promptZh: string; bookCode: string }>;
  /** 学校英语同步 6 题（见 lib/englishSync.ts） */
  english?: EnglishSyncState;
  /** 英语区块四（见 lib/englishCore.ts） */
  englishCore?: EnglishCoreState;
  /** 长假远征配置 */
  longHolidayCamp?: LongHolidayCampConfig;
  updatedAt?: string;
}

export interface WeeklyReportConfig {
  recipientEmail?: string;
  autoSendSunday?: boolean;
  lastSentWeekKey?: string;
  lastSentAt?: string;
}

export interface GoldSaintSanctuaryState {
  /** 已领取晋级道具礼包的黄金宫位号（1..12），确保每升一宫精确发一次 */
  claimedPalaces: number[];
  /** 黄金圣域三大道具背包（可永久累积） */
  items: {
    hourglass: number; // 🔄 时空逆转沙漏（单题重做卡，第 1 宫起一次送 10 个）
    shield: number;    // 🛡️ 黄金圣衣护盾（为任一有效做题部分正确率 +5%，第 1 宫起一次送 1 个）
    flame: number;     // 🔥 雅典娜续命火种（当日综合未满 80% 时保住精准连胜不断，第 1 宫起一次送 1 个）
  };
  /** 已使用黄金圣衣护盾提升 +5% 的有效部分（按日期索引） */
  shieldedPartsByDate: Record<string, string[]>;
  /** 已使用雅典娜续命火种保住 80% 精准连胜的日期列表 */
  flameSavedDates: string[];
  /** 每日已使用沙漏重做次数统计 */
  hourglassUsedByDate?: Record<string, number>;
}

export interface SharedState {
  shard_manifest?: ShardManifest;
  unit_study_dates: Record<string, string>;
  /** 按课本页码的课堂进度：每次课记一笔「上到第几页」 */
  page_progress?: Array<{
    id: string;
    date: string;
    bookId: string;
    upToPage: number;
    note?: string;
  }>;
  custom_vocab: any[];
  score: number;
  completed_date_modules: Record<string, string[]>;
  /**
   * 「今天这个模块还欠着哪几道题」——学生点了「跳过此题」才会记进来。
   * 形如 { '2026-09-06': { spelling: ['1234'], matching: ['round-2'] } }。
   * 欠账没清空, 这个模块首页就不给绿勾, 只挂一个红点 + 欠几道的数字。
   */
  skipped_date_modules?: Record<string, Record<string, string[]>>;
  daily_rewards_awarded: Record<string, boolean>;
  alternative_translations?: Record<string, string[]>;
  user_feedback?: Array<{
    id: string;
    questionId: number | string;
    greek: string;
    expected: string;
    userTyped: string;
    date: string;
    status: 'pending' | 'approved' | 'rejected';
    /** 报错原因：alt_answer=我的答案也对；bad_word=这道题/这个词有问题；other=孩子自己描述 */
    reason?: 'alt_answer' | 'bad_word' | 'other';
    /** 孩子自己写的一句话（最多 200 字），家长后台直接显示 */
    note?: string;
    /** 出问题的词（希腊语原形），家长可据此停用该词 */
    wordKey?: string;
    /** 报错时孩子页面跑的是哪一版。2026-10-04 起记: 旧页面没刷新会让已修好的题照样被报 */
    v?: string;
  }>;
  /** 家长停用的词（希腊语原形，已归一化）——不再出题 */
  disabled_words?: string[];
  /** 逐题作答流水（仅滚动保留最近 7 天，满 7 天自动淘汰答对流水，高频易错项自动沉淀至 mistake_ledger） */
  answer_log?: Array<{
    d: string;        // 日期 YYYY-MM-DD
    m: string;        // 模块: matching/spelling/quiz/cloze/tf/grzh/zhgr/glossary/grammar_drill/mg_math/mg_greek
    q: string;        // 题目标识（词或题 id）
    ok: boolean;      // 是否答对
    h: boolean;       // 是否看了提示/答案
    ms: number;       // 本题耗时（毫秒）
    t?: number;       // 作答完成的毫秒时间戳（用于日报显示希腊时间起止段）
    a?: string;       // 答对时输入
    w?: string[];     // 错答记录
    s?: boolean;      // 是否跳过
    cs?: boolean;     // 探针1：隔期冷启动裸测（距离首次学习 >= 3 天）
    age?: number;     // 探针1b：距离学习的天数间隔
    fu?: boolean;     // 探针2：错后同类平行追问（测当场一点就透率/接受度）
    bc?: boolean;     // 探针3：<2.5秒盲点异常标记
    ai?: boolean;     // 语义等价宽容判分放行标记
    ret48h?: boolean; // 探针2b：48小时超前新知跨日回访测验标记
    bookCode?: string; // 关联课本页码段如 g4-math:p28-30
    conceptSlug?: string; // 知识点标签
    slips?: number;   // 拼字题中途误触次数（≤1 次且最终独立拼对记为通过但留痕统计）
    forgot?: boolean; // 主动诚实点击「我忘了，先看答案并明日重练」
    fuAttempts?: number; // 错题变式追问实际尝试次数
    extra?: boolean;  // 自由加练区记录（不计入今日正确率进度条与黄金十二宫结算，防止刷简单题稀释分母）
    hg?: boolean;     // 已被「🔄 时空逆转沙漏」撤销重做的失误记录（不计入正确率统计）
    chk?: 1 | 7;      // 错题检查：1=隔天，7=第 7 天（做对即「翻身题」）
    rs?: 'read' | 'rule' | 'slip'; // 孩子自己选的错因：没看懂题 / 规则不会 / 粗心
    nt?: boolean;     // 两轮新题都没过，需要请私教讲
    lv?: 1 | 2 | 3 | 4; // 闯关题的难度级别
    pk?: boolean;     // 综合题看过中文才作答，不算升级
    v?: string;       // 当时页面的版本号
    wk?: { s: number; f: number; i?: number; p: number };  // 看这道题图解的过程（秒、填错、最先卡在第几步、思路排错）
    wk2?: { s: number; f: number; i?: number; p: number }; // 同类题又错时，看同类题图解的过程
    rt?: boolean;     // 答错后「再试一次」做对了没有
  }>;
  /** 永久高频易错与不熟悉题账本（存于 answer_log_mistakes，跨月跨年永久保留） */
  mistake_ledger?: Record<string, MistakeLedgerEntry>;
  /** 每日学习通关系统记录（按 YYYY-MM-DD 索引；活跃近 14 天存于 shared_state，全量按月永久归档于 missions_YYYY_MM） */
  daily_missions?: Record<string, DailyMissionRecord>;
  /** 轻量 SRS 闪卡背词进度（存于 textbook_notes_srs） */
  vocab_srs?: Record<string, VocabSrsEntry>;
  /** 三年级《语言》课本+练习册跳单元强制闯关进度 */
  g3_glossa_progress?: G3GlossaProgressState;
  /** 课本册别记忆、页内圈词笔记（分卷存于 textbook_notes_*）与 Gemini 云缓存（存于 ai_cache_current） */
  textbook_preferences?: TextbookPreferencesState;
  /** /practice 各模块当日做题实时断点进度（按 YYYY-MM-DD -> moduleId 索引，本地同步落盘 + 云端同步） */
  practice_progress?: Record<string, DailyPracticeProgressMap>;
  /** 以题代学顺延池、系统统筹超前指针、48h 回访与 /practice 错题回流状态（独立存于 model_gym_mastery 分片） */
  adaptive_mastery_state?: AdaptiveMasteryState;
  /** 每周综合学情报告邮件推送配置（家长邮箱与自动发信开关） */
  weekly_report_config?: WeeklyReportConfig;
  /** 黄金十二宫专属精准连击与三大圣域道具状态 */
  gold_saint_sanctuary?: GoldSaintSanctuaryState;
  /** 每日一篇阅读：一篇一条，只写有变化的那一篇（点路径更新） */
  daily_reading?: DailyReadingState;
  /** 补卡与请假申请记录（按 YYYY-MM-DD 索引，点路径更新；家长同意后保连胜与 Combo 不中断，不白发积分） */
  makeup_requests?: MakeupCheckInMap;
  /** 仅运行期内存标志（不落库）：全量云端分片是否已完成首次水合，防止刷新自动恢复模块抢跑 */
  _shardsHydrated?: boolean;
}

export const getInitialLocalState = (): SharedState => {
  let unit_study_dates = {};
  let custom_vocab = [];
  let score = 0;
  let completed_date_modules = {};
  let skipped_date_modules = {};
  let daily_rewards_awarded = {};
  let alternative_translations = {};
  let user_feedback = [];
  let page_progress: SharedState['page_progress'] = [];
  let disabled_words: string[] = [];
  let answer_log: SharedState['answer_log'] = [];
  let daily_missions: Record<string, DailyMissionRecord> = {};
  let vocab_srs: Record<string, VocabSrsEntry> = {};
  let g3_glossa_progress: G3GlossaProgressState = {
    completedLessonIds: [],
    completedUnitIds: [],
    dailyCompletedLesson: {},
  };
  let textbook_preferences: TextbookPreferencesState = {};
  let practice_progress: Record<string, DailyPracticeProgressMap> = {};
  let adaptive_mastery_state: AdaptiveMasteryState | undefined = undefined;
  let gold_saint_sanctuary: GoldSaintSanctuaryState | undefined = undefined;
  let shard_manifest: ShardManifest | undefined = undefined;
  let mistake_ledger: Record<string, MistakeLedgerEntry> | undefined = undefined;

  try {
    const ml = localStorage.getItem("leon_mistake_ledger");
    if (ml) mistake_ledger = normalizeMistakeLedger(JSON.parse(ml));
  } catch (e) {}

  try {
    const ams = localStorage.getItem("leon_adaptive_mastery_state");
    if (ams) adaptive_mastery_state = JSON.parse(ams);
  } catch (e) {}

  try {
    const sm = localStorage.getItem("leon_shard_manifest");
    if (sm) shard_manifest = JSON.parse(sm);
  } catch (e) {}

  try {
    const pp2 = localStorage.getItem("leon_practice_progress");
    if (pp2) practice_progress = JSON.parse(pp2);
  } catch (e) {}

  try {
    const g3p = localStorage.getItem("leon_g3_glossa_progress");
    if (g3p) g3_glossa_progress = JSON.parse(g3p);
  } catch (e) {}

  try {
    const gss = localStorage.getItem("leon_gold_saint_sanctuary");
    if (gss) gold_saint_sanctuary = JSON.parse(gss);
  } catch (e) {}

  try {
    const tbp = localStorage.getItem("leon_textbook_preferences");
    if (tbp) textbook_preferences = JSON.parse(tbp);
  } catch (e) {}

  try {
    const dm = localStorage.getItem("leon_daily_missions");
    if (dm) daily_missions = JSON.parse(dm);
  } catch (e) {}

  try {
    const vs = localStorage.getItem("leon_vocab_srs");
    if (vs) vocab_srs = JSON.parse(vs);
  } catch (e) {}

  try {
    const al = localStorage.getItem("leon_answer_log");
    if (al) answer_log = JSON.parse(al);
  } catch (e) {}

  try {
    const dw = localStorage.getItem("leon_disabled_words");
    if (dw) disabled_words = JSON.parse(dw);
  } catch (e) {}

  try {
    const pp = localStorage.getItem("leon_page_progress");
    if (pp) page_progress = JSON.parse(pp);
  } catch (e) {}

  try {
    const dates = localStorage.getItem("leon_unit_study_dates");
    if (dates) unit_study_dates = JSON.parse(dates);
  } catch (e) {}

  try {
    const custom = localStorage.getItem("leon_custom_vocab");
    if (custom) custom_vocab = JSON.parse(custom);
  } catch (e) {}

  try {
    const s = localStorage.getItem("leon_score");
    if (s) score = parseInt(s, 10);
  } catch (e) {}

  try {
    const completed = localStorage.getItem("leon_completed_date_modules");
    if (completed) completed_date_modules = JSON.parse(completed);
  } catch (e) {}

  try {
    const skipped = localStorage.getItem("leon_skipped_date_modules");
    if (skipped) skipped_date_modules = JSON.parse(skipped);
  } catch (e) {}

  try {
    const rewards = localStorage.getItem("leon_daily_rewards_awarded");
    if (rewards) daily_rewards_awarded = JSON.parse(rewards);
  } catch (e) {}

  try {
    const alts = localStorage.getItem("leon_alternative_translations");
    if (alts) alternative_translations = JSON.parse(alts);
  } catch (e) {}

  try {
    const feed = localStorage.getItem("leon_user_feedback");
    if (feed) user_feedback = JSON.parse(feed);
  } catch (e) {}

  let daily_reading: DailyReadingState = {};
  try {
    daily_reading = JSON.parse(localStorage.getItem("leon_daily_reading_state") || "{}") || {};
  } catch (e) {}

  let makeup_requests: MakeupCheckInMap = {};
  try {
    makeup_requests = JSON.parse(localStorage.getItem("leon_makeup_requests") || "{}") || {};
  } catch (e) {}

  return {
    daily_reading,
    makeup_requests,
    ...(shard_manifest ? { shard_manifest } : {}),
    unit_study_dates,
    page_progress,
    disabled_words,
    answer_log,
    ...(mistake_ledger ? { mistake_ledger } : {}),
    custom_vocab,
    score,
    completed_date_modules,
    skipped_date_modules,
    daily_rewards_awarded,
    alternative_translations,
    user_feedback,
    daily_missions,
    vocab_srs,
    g3_glossa_progress,
    textbook_preferences,
    practice_progress,
    ...(gold_saint_sanctuary ? { gold_saint_sanctuary } : {}),
    ...(adaptive_mastery_state ? { adaptive_mastery_state } : {}),
  };
};

export type DbConnectionStatus = 'connecting' | 'connected-server' | 'connected-cache' | 'error';

// ============================================================================
// v2.36.0 多文档自动分仓与按月扩容常量及纯函数工具
// ============================================================================
export const VOCAB_WORDS_PER_SHARD = 1800; // 每卷 ~450 KB (< 1 MiB)，满卷自动开 vocab_bank_1, _2...
export const CIRCLED_PAGES_PER_SHARD = 80; // 每卷 ~150-300 KB (< 1 MiB)，满卷自动开 textbook_notes_1, _2...
export const AI_CACHE_MAX_ENTRIES = 30; // 独立 ai_cache_current 仓仅留最近 30 页（本地浏览器仍缓存 180 页）
export const AI_CACHE_MAX_BYTES = 180_000; // 独立 ai_cache_current 仓上限 180 KB，过期假日包 7 天自动清理
export const PROCESS_RETENTION_DAYS = 7; // 过程流水（几点到几点、绿勾清单、日常答对流水、假日包）统一 7 天滚动清理
export const ACTIVE_HOT_MISSIONS_DAYS = 7; // shared_state 仅保留最近 7 天完整任务，超期自动剥离过程流水仅留连胜与页码
export const MAX_RESOLVED_FEEDBACK_KEEP = 30; // 已处理报错仅保留最近 30 条，未处理 pending 永久保留

const COLLECTION = "leon_greek_coach";

const utf8ByteLen = (s: string): number => {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(s).length;
  }
  return unescape(encodeURIComponent(s)).length;
};

export const estimateFirestoreValueBytes = (val: any): number => {
  if (val === null || val === undefined) return 1;
  const t = typeof val;
  if (t === 'boolean') return 1;
  if (t === 'number') return 8;
  if (t === 'string') return utf8ByteLen(val) + 1;
  if (Array.isArray(val)) {
    let sum = 0;
    for (let i = 0; i < val.length; i++) sum += estimateFirestoreValueBytes(val[i]);
    return sum;
  }
  if (t === 'object') {
    let sum = 0;
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      sum += utf8ByteLen(k) + 1 + estimateFirestoreValueBytes(v);
    }
    return sum;
  }
  return 8;
};

export const monthKeyFromDate = (dateStr: string): string => {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}_${m[2]}` : '';
};

export const prevMonthKey = (monthKey: string): string => {
  const m = String(monthKey || '').match(/^(\d{4})_(\d{2})$/);
  if (!m) return '';
  let y = Number(m[1]);
  let mo = Number(m[2]) - 1;
  if (mo < 1) {
    mo = 12;
    y -= 1;
  }
  return `${y}_${String(mo).padStart(2, '0')}`;
};

const shiftDateKey = (dateStr: string, deltaDays: number): string => {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

const cleanJson = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj)) as T;

/** 将生词列表按固定容量自动切片为 vocab_bank_0, vocab_bank_1, ...（永不删词） */
export const splitVocabIntoShards = (
  words: any[],
  chunkSize: number = VOCAB_WORDS_PER_SHARD
): Array<{ shardId: string; shardIndex: number; words: any[] }> => {
  const list = Array.isArray(words) ? words : [];
  const count = Math.max(1, Math.ceil(list.length / chunkSize));
  const out: Array<{ shardId: string; shardIndex: number; words: any[] }> = [];
  for (let i = 0; i < count; i++) {
    out.push({
      shardId: `vocab_bank_${i}`,
      shardIndex: i,
      words: list.slice(i * chunkSize, (i + 1) * chunkSize),
    });
  }
  return out;
};

/** 将电子课本圈词按页键自动切片为 textbook_notes_0, textbook_notes_1, ...（永不删词） */
export const splitCircledIntoShards = (
  circledMap: Record<string, CircledBookWord[]>,
  pagesPerShard: number = CIRCLED_PAGES_PER_SHARD
): Array<{ shardId: string; shardIndex: number; circledWordsByBookPage: Record<string, CircledBookWord[]> }> => {
  const safe = circledMap && typeof circledMap === 'object' ? circledMap : {};
  const keys = Object.keys(safe).sort();
  const count = Math.max(1, Math.ceil(keys.length / pagesPerShard));
  const out: Array<{
    shardId: string;
    shardIndex: number;
    circledWordsByBookPage: Record<string, CircledBookWord[]>;
  }> = [];
  for (let i = 0; i < count; i++) {
    const sub: Record<string, CircledBookWord[]> = {};
    for (const k of keys.slice(i * pagesPerShard, (i + 1) * pagesPerShard)) {
      sub[k] = safe[k];
    }
    out.push({
      shardId: `textbook_notes_${i}`,
      shardIndex: i,
      circledWordsByBookPage: sub,
    });
  }
  return out;
};

/**
 * 清理独立 `ai_cache_current` 缓存仓：
 * 剔除临时并行分片（`:partA`/`:partB`）、单字查词（`word:`）及 14 天前的过期假日包，
 * 在独立 1 MiB 缓存仓内可安心容纳多达 120 页（≤ 580 KB）课本导读，绝不挤压核心数据。
 */
export const compactAiAssistCache = (
  rawCache: Record<string, any> | undefined,
  todayStr: string = greeceTodayStr(),
  maxEntries: number = AI_CACHE_MAX_ENTRIES,
  maxBytes: number = AI_CACHE_MAX_BYTES
): Record<string, any> => {
  if (!rawCache || typeof rawCache !== 'object') return {};
  if (maxEntries <= 0 || maxBytes <= 0) return {};
  const holidayExpireCutoff = shiftDateKey(todayStr, -(PROCESS_RETENTION_DAYS - 1));

  const filtered = Object.entries(rawCache).filter(([k]) => {
    if (!k || k.startsWith('word:')) return false;
    if (k.endsWith(':partA') || k.endsWith(':partB')) return false;
    if (k.startsWith('holiday_b1_partA:') || k.startsWith('holiday_b1_partB:')) return false;
    const m = k.match(/^holiday_[a-z0-9_]+:v\d+:(\d{4}-\d{2}-\d{2})/);
    if (m && m[1] < holidayExpireCutoff) return false;
    return true;
  });

  const keptReversed: Array<[string, any]> = [];
  let usedBytes = 0;
  for (let i = filtered.length - 1; i >= 0; i--) {
    if (keptReversed.length >= maxEntries) break;
    const [k, v] = filtered[i];
    let sz = 0;
    try {
      sz = utf8ByteLen(k) + utf8ByteLen(JSON.stringify(v ?? null));
    } catch {
      continue;
    }
    if (sz > 65_000) continue;
    if (usedBytes + sz > maxBytes && keptReversed.length > 0) continue;
    keptReversed.push([k, v]);
    usedBytes += sz;
  }
  keptReversed.reverse();
  return Object.fromEntries(keptReversed);
};

/** 剥离超过 7 天的过程流水（几点到几点 sessions、绿勾 checkedItems、导出时间戳、假日逐题作答明细），仅保留轻量连胜与页码摘要 */
export const slimExpiredMissionRecord = (rec: DailyMissionRecord): DailyMissionRecord => {
  const slim = cleanJson(rec);
  delete slim.checkedItems;
  delete slim.reportExportedAt;
  if (slim.blocks) {
    for (const blk of Object.values(slim.blocks)) {
      if (blk && 'sessions' in blk) delete blk.sessions;
    }
  }
  if (slim.vocabTimers) {
    for (const slot of ['morning', 'afternoon', 'night'] as const) {
      if (slim.vocabTimers[slot] && 'sessions' in slim.vocabTimers[slot]) {
        delete slim.vocabTimers[slot].sessions;
      }
    }
  }
  if (slim.oldNotesTimer && 'sessions' in slim.oldNotesTimer) {
    delete slim.oldNotesTimer.sessions;
  }
  if (slim.blockLogs) {
    if (slim.blockLogs.holidayBlock1) delete slim.blockLogs.holidayBlock1.answeredMap;
    if (slim.blockLogs.holidayBlock3) {
      delete slim.blockLogs.holidayBlock3.readingHistoryAnswered;
      delete slim.blockLogs.holidayBlock3.previewAnswered;
    }
    if (Array.isArray(slim.blockLogs.previews)) {
      slim.blockLogs.previews = slim.blockLogs.previews.map((p) => {
        const cp = { ...p };
        delete cp.aiKeyPoints;
        return cp;
      });
    }
  }
  return slim;
};

export type AnswerLogEntry = NonNullable<SharedState['answer_log']>[number];

/** 控制 model_gym_mastery 分片体积恒小于 90 KB，已毕业小节自动清理单题 ID 明细 */
export const compactAdaptiveMasteryState = (raw: AdaptiveMasteryState | undefined): AdaptiveMasteryState => {
  const safe = raw && typeof raw === 'object' ? raw : ({} as AdaptiveMasteryState);
  const slimSections: Record<string, TieredSectionProgress> = {};
  if (safe.tieredSections && typeof safe.tieredSections === 'object') {
    for (const [k, v] of Object.entries(safe.tieredSections)) {
      if (!v || typeof v !== 'object') continue;
      if (v.stage === 'graduated') {
        // 已毕业小节只留毕业标记与日期，清掉 okIds/wrongIds 永不占云端空间
        slimSections[k] = {
          sectionId: v.sectionId || k,
          bookId: v.bookId,
          grade: v.grade,
          subject: v.subject,
          stage: 'graduated',
          preReadDone: true,
          graduatedViaFastProbe: v.graduatedViaFastProbe ? true : undefined,
          graduatedDate: v.graduatedDate,
          ...(v.baseSkipped ? { baseSkipped: true } : {}),
          ...(Array.isArray(v.checkIds) ? { checkIds: v.checkIds.slice(0, 12) } : {}),
          ...(v.checkStart ? { checkStart: v.checkStart } : {}),
          ...(v.masteredDate ? { masteredDate: v.masteredDate } : {}),
          updatedAt: v.updatedAt,
        };
      } else {
        slimSections[k] = {
          ...v,
          okIds: Array.isArray(v.okIds) ? Array.from(new Set(v.okIds)).slice(-40) : [],
          wrongIds: Array.isArray(v.wrongIds) ? Array.from(new Set(v.wrongIds)).slice(-30) : [],
        };
      }
    }
  }
  const slimWarmup: Record<string, string> = {};
  if (safe.g4DailyWarmupByDate && typeof safe.g4DailyWarmupByDate === 'object') {
    for (const k of Object.keys(safe.g4DailyWarmupByDate).sort().slice(-14)) {
      slimWarmup[k] = safe.g4DailyWarmupByDate[k];
    }
  }
  const slimWarmupLocked: NonNullable<AdaptiveMasteryState['g4WarmupLockedByDate']> = {};
  if (safe.g4WarmupLockedByDate && typeof safe.g4WarmupLockedByDate === 'object') {
    for (const k of Object.keys(safe.g4WarmupLockedByDate).sort().slice(-14)) {
      const row = safe.g4WarmupLockedByDate[k];
      if (row && typeof row === 'object') slimWarmupLocked[k] = row;
    }
  }
  const slimLockedProbeWrong: NonNullable<AdaptiveMasteryState['lockedProbeWrong']> = {};
  if (safe.lockedProbeWrong && typeof safe.lockedProbeWrong === 'object') {
    const entries = Object.entries(safe.lockedProbeWrong)
      .filter(([, v]) => v && typeof v === 'object')
      .sort((a, b) => (a[1]?.at || 0) - (b[1]?.at || 0))
      .slice(-20);
    for (const [k, v] of entries) {
      slimLockedProbeWrong[k] = v;
    }
  }
  const slimStats: Record<string, { g3: number; g4: number }> = {};
  if (safe.dailySolvedStats && typeof safe.dailySolvedStats === 'object') {
    for (const k of Object.keys(safe.dailySolvedStats).sort().slice(-21)) {
      const row = safe.dailySolvedStats[k];
      slimStats[k] = { g3: Number(row?.g3) || 0, g4: Number(row?.g4) || 0 };
    }
  }
  return {
    ...safe,
    ...(safe.english ? { english: compactEnglish(safe.english) } : {}),
    ...(safe.englishCore ? { englishCore: compactCore(safe.englishCore) } : {}),
    curriculumFrontier: safe.curriculumFrontier || {},
    tieredSections: slimSections,
    g4DailyWarmupByDate: slimWarmup,
    g4WarmupLockedByDate: slimWarmupLocked,
    lockedProbeWrong: slimLockedProbeWrong,
    dailySolvedStats: slimStats,
    recentOverflowQueue: Array.isArray(safe.recentOverflowQueue) ? safe.recentOverflowQueue.slice(0, 100) : [],
    due48hQueue: Array.isArray(safe.due48hQueue) ? safe.due48hQueue.slice(0, 160) : [],
    practiceBackflowItems: Array.isArray(safe.practiceBackflowItems)
      ? safe.practiceBackflowItems.filter((it) => (it?.consecutiveOk || 0) < 2).slice(-85)
      : [],
    recentPromptHashes: Array.isArray(safe.recentPromptHashes) ? safe.recentPromptHashes.slice(-120) : [],
    completedMockIds: Array.isArray(safe.completedMockIds)
      ? Array.from(new Set(safe.completedMockIds.map((x) => String(x || '').trim()).filter(Boolean))).slice(-3000)
      : [],
    checkedSchoolRangeKeys: Array.isArray(safe.checkedSchoolRangeKeys) ? safe.checkedSchoolRangeKeys.slice(-60) : [],
    tutorList: Array.isArray(safe.tutorList) ? safe.tutorList.slice(-30) : [],
    updatedAt: new Date().toISOString(),
  };
};

/** 裁剪已处理的旧报错：保留全部未处理(pending) + 最近 30 条已处理记录 */
export const compactUserFeedbackList = (list: any[] | undefined): any[] => {
  if (!Array.isArray(list)) return [];
  const pending = list.filter((it) => it?.status === 'pending');
  const resolved = list.filter((it) => it?.status !== 'pending').slice(-MAX_RESOLVED_FEEDBACK_KEEP);
  return [...resolved, ...pending];
};

/** 易错账本的标准钥匙。全站只认这一种写法 */
export const mistakeLedgerKey = (m: string, q: string): string =>
  `${m}:${q}`.replace(/[./$#[\]]/g, '_').slice(0, 80);

/**
 * 把旧格式账本并进标准钥匙（只在读取时做，不改写云端旧条目）。
 * 12 月初的清理脚本写成了 `spelling::词`（双冒号、去重音、日期字段叫 lastWrongDate），
 * 应用只认 `spelling:词`，于是一千多条旧错题答对多少次都销不了账。
 * 重复执行结果不变：标准条目已存在时以它为准，错误次数取较大值而不是相加。
 */
export const normalizeMistakeLedger = (
  raw: Record<string, any> | null | undefined
): Record<string, MistakeLedgerEntry> => {
  const out: Record<string, MistakeLedgerEntry> = {};
  const legacy: any[] = [];
  for (const [k, e] of Object.entries(raw || {})) {
    if (!e || typeof e !== 'object') continue;
    if (!e.lastDate && e.lastWrongDate && e.q && e.m) legacy.push(e);
    else out[k] = e as MistakeLedgerEntry;
  }
  for (const e of legacy) {
    const key = mistakeLedgerKey(String(e.m), String(e.q).trim());
    const cur = out[key];
    out[key] = cur
      ? {
          ...cur,
          wrongCount: Math.max(cur.wrongCount || 0, e.wrongCount || 0),
          hintCount: Math.max(cur.hintCount || 0, e.hintCount || 0),
        }
      : {
          q: String(e.q),
          m: String(e.m),
          wrongCount: e.wrongCount || 0,
          hintCount: e.hintCount || 0,
          lastDate: String(e.lastWrongDate),
          consecutiveOk: e.consecutiveOk || 0,
          ...(e.lastOkDate ? { lastOkDate: e.lastOkDate } : {}),
          ...(e.lastWrongAns ? { lastWrong: String(e.lastWrongAns) } : {}),
        };
  }
  return out;
};

/** 将刷题日志按 7 天窗口滚动过滤，并同时抽取所有易错/不熟悉题（永久留存于 answer_log_mistakes）及示范中学永久进度 */
export const groupAnswerLogByMonth = (
  entries: any[] | undefined,
  todayStr: string = greeceTodayStr(),
  existingLedger?: Record<string, MistakeLedgerEntry> | null
): {
  byMonth: Record<string, any[]>;
  mgOutcomes: Record<string, any>;
  mistakesPatch: Record<string, MistakeLedgerEntry>;
} => {
  const byMonth: Record<string, any[]> = {};
  const mgOutcomes: Record<string, any> = {};
  const mistakesPatch: Record<string, MistakeLedgerEntry> = {};
  if (!Array.isArray(entries)) return { byMonth, mgOutcomes, mistakesPatch };
  const retentionCutoff = shiftDateKey(todayStr, -(PROCESS_RETENTION_DAYS - 1));

  for (const e of entries) {
    if (!e || !e.d) continue;
    const q = String(e.q || '').trim();
    const m = String(e.m || 'other');
    if (q.startsWith('mg_') && !e.fu) {
      mgOutcomes[q] = e;
    }
    // 阅读题不会原题重出；学校英语有自己的错题检查，混进来会被当成希腊语错词
    const key = q && m !== 'reading' && !m.startsWith('english_') ? mistakeLedgerKey(m, q) : '';
    // 高频易错/看提示/跳过的题：永久沉淀进易错账本，绝不因 7 天流水清理而丢失
    if (key && (!e.ok || e.h || e.s)) {
      const base = mistakesPatch[key] || (existingLedger && existingLedger[key] ? { ...existingLedger[key] } : undefined);
      const wrongInc = !e.ok || e.s ? 1 : 0;
      const hintInc = e.h ? 1 : 0;
      const lastWrong = Array.isArray(e.w) && e.w.length > 0 ? String(e.w[e.w.length - 1]) : undefined;
      if (!base) {
        mistakesPatch[key] = {
          q,
          m,
          wrongCount: wrongInc,
          hintCount: hintInc,
          lastDate: String(e.d),
          consecutiveOk: 0,
          ...(lastWrong ? { lastWrong } : {}),
        };
      } else {
        // 若此前已达标销账(consecutiveOk >= 2)却在新日期再次答错，记一次「假懂复发」
        const isNewFailureAfterClear =
          (base.consecutiveOk || 0) >= 2 && String(e.d) > (base.lastOkDate || base.lastDate || '');
        if (!mistakesPatch[key]) {
          // 仅对本批真正发生新变化的旧账累加，避免整段历史日志重复翻倍旧计数
          if (String(e.d) > base.lastDate) {
            mistakesPatch[key] = {
              ...base,
              wrongCount: (base.wrongCount || 0) + wrongInc,
              hintCount: (base.hintCount || 0) + hintInc,
              lastDate: String(e.d),
              consecutiveOk: 0,
              ...(isNewFailureAfterClear ? { relapseCount: (base.relapseCount || 0) + 1 } : {}),
              ...(lastWrong ? { lastWrong } : {}),
            };
          }
        } else {
          mistakesPatch[key].wrongCount += wrongInc;
          mistakesPatch[key].hintCount += hintInc;
          mistakesPatch[key].consecutiveOk = 0;
          if (isNewFailureAfterClear) {
            mistakesPatch[key].relapseCount = (mistakesPatch[key].relapseCount || 0) + 1;
          }
          if (String(e.d) >= mistakesPatch[key].lastDate) {
            mistakesPatch[key].lastDate = String(e.d);
            if (lastWrong) mistakesPatch[key].lastWrong = lastWrong;
          }
        }
      }
    } else if (key && e.ok && !e.h && !e.s && !e.fu) {
      // 曾入易错本的题在后续日期零提示一次答对：累计跨日连续答对次数，满 2 天即标记为「真销账」
      // 单词在更难的题型里答对，同时替更容易题型的旧账销账（会拼写就不必再补判断题）
      const rank = WORD_MODULE_RANK[m];
      const creditKeys = rank === undefined
        ? [key]
        : Object.keys(WORD_MODULE_RANK).filter((x) => WORD_MODULE_RANK[x] <= rank).map((x) => mistakeLedgerKey(x, q));
      for (const ck of creditKeys) {
        const base = mistakesPatch[ck] || (existingLedger && existingLedger[ck] ? { ...existingLedger[ck] } : undefined);
        if (base && String(e.d) > (base.lastOkDate || '') && String(e.d) >= (base.lastDate || '')) {
          mistakesPatch[ck] = {
            ...base,
            consecutiveOk: (base.consecutiveOk || 0) + 1,
            lastOkDate: String(e.d),
          };
        }
      }
    }
    // 常规逐题流水只保留最近 7 天，过期自动淘汰不占空间
    if (String(e.d) < retentionCutoff) continue;
    const mk = monthKeyFromDate(e.d);
    if (!mk) continue;
    if (!byMonth[mk]) byMonth[mk] = [];
    byMonth[mk].push(e);
  }
  return { byMonth, mgOutcomes, mistakesPatch };
};

/** 把几条做题记录并进整份：原有的一条不少、顺序不变；同一题两边都有时合并字段，免得丢掉一边后加的标记 */
const mergeAnswerEntries = (base: any[] | undefined, extra: any[]): any[] => {
  const out = [...(base || [])];
  const at = new Map(out.map((e, i) => [answerLogKey(e), i]));
  for (const e of extra) {
    const i = at.get(answerLogKey(e));
    if (i !== undefined) out[i] = { ...out[i], ...e };
    else at.set(answerLogKey(e), out.push(e) - 1);
  }
  return out;
};

/** 合并多月刷题日志 + 示范中学永久掌握表（去重且按日期正序） */
export const assembleAnswerLog = (
  byMonth: Map<string, any[]>,
  mgOutcomes: Record<string, any> | null
): any[] => {
  const months = Array.from(byMonth.keys()).sort();
  const merged: any[] = [];
  const seenSig = new Set<string>();
  const presentMgIds = new Set<string>();
  const sig = (e: any) => `${e?.d}|${e?.m}|${e?.q}|${e?.ms}`;

  for (const mk of months) {
    const arr = byMonth.get(mk) || [];
    for (const e of arr) {
      if (!e || !e.d) continue;
      const s = sig(e);
      if (seenSig.has(s)) continue;
      seenSig.add(s);
      merged.push(e);
      const q = String(e.q || '');
      if (q.startsWith('mg_')) presentMgIds.add(q);
    }
  }
  // 将更早未加载月份里的示范中学永久进度补充到头部，确保 ModelGymnasiumExamPanel 永远记得已做/错题
  const extraMg: any[] = [];
  if (mgOutcomes && typeof mgOutcomes === 'object') {
    for (const [qid, entry] of Object.entries(mgOutcomes)) {
      if (!presentMgIds.has(qid) && entry && entry.q) {
        extraMg.push(entry);
      }
    }
  }
  return extraMg.length > 0 ? [...extraMg, ...merged] : merged;
};

// ============================================================================
// 每日任务（`daily_missions.<dateStr>`）串行合并变更队列 + 在途快照投影
// ============================================================================
interface PendingMissionMutation {
  id: number;
  createFallback: (d: string) => DailyMissionRecord;
  mutator: (prev: DailyMissionRecord, nowMs: number) => DailyMissionRecord;
  enqueuedAtMs: number;
  resolve: (rec: DailyMissionRecord) => void;
}

let nextMissionMutationId = 1;
const pendingMissionMutationsByDate = new Map<string, PendingMissionMutation[]>();
const drainingMissionDates = new Set<string>();
const confirmedMissionBaseByDate = new Map<string, DailyMissionRecord>();
/** 当服务端异常同步拒绝写入时临时钉住本地最新任务记录，防止回滚快照打断孩子计时 */
const unconfirmedRejectedMissionByDate = new Map<string, DailyMissionRecord>();
/** 事务刚提交但服务端 onSnapshot 尚未送达的短暂窗口内，拦截提交前的旧状态回声，根治按钮亮→灭→亮闪跳 */
const recentlyCommittedMissionByDate = new Map<
  string,
  { rec: DailyMissionRecord; recJson: string; prevServerJson: string; committedAtMs: number }
>();
/** 按日防抖异步镜像到 missions_YYYY_MM 月度永久归档仓 */
const missionArchiveTimers = new Map<string, ReturnType<typeof setTimeout>>();

const sanitizeMissionRecord = (rec: DailyMissionRecord): DailyMissionRecord =>
  JSON.parse(JSON.stringify(rec)) as DailyMissionRecord;

export const projectPendingMissionMutations = (
  rawMissions: Record<string, DailyMissionRecord> | undefined
): Record<string, DailyMissionRecord> => {
  const baseMap: Record<string, DailyMissionRecord> = { ...(rawMissions || {}) };
  const now = Date.now();
  for (const [d, recent] of recentlyCommittedMissionByDate.entries()) {
    const rawRec = baseMap[d];
    const rawJson = rawRec ? stable(rawRec) : ''; // 云端发回来的字段顺序会变，不能逐字比
    if (rawJson === recent.recJson || now - recent.committedAtMs > 4000) {
      recentlyCommittedMissionByDate.delete(d);
    } else if (rawJson === recent.prevServerJson) {
      // 命中提交前的旧快照回声：保持刚提交的新值，绝不回跳闪烁
      baseMap[d] = sanitizeMissionRecord(recent.rec);
    } else {
      // 另一台设备产生了全新变更：立即放行远端新状态
      recentlyCommittedMissionByDate.delete(d);
    }
  }
  for (const [d, pinned] of unconfirmedRejectedMissionByDate.entries()) {
    if (!baseMap[d]) {
      baseMap[d] = sanitizeMissionRecord(pinned);
    }
  }
  for (const [d, rec] of Object.entries(baseMap)) {
    if (!pendingMissionMutationsByDate.get(d)?.length && !unconfirmedRejectedMissionByDate.has(d)) {
      confirmedMissionBaseByDate.set(d, rec);
    }
  }
  // 还在排队的点击，一律从「点之前的样子」起，每下只算一遍。
  // 不能从传进来的记录起：那里面（本机存档、云端回声）往往已经算过这一下，再算一遍，
  // 「有课 → 无课」又变回「有课」，「开始」又变成「暂停」，孩子就觉得点了没反应，要等云端存完才变。
  // 别的设备同时改的内容，这批点击存上云端时会一并合进来。
  for (const [dateStr, queue] of pendingMissionMutationsByDate.entries()) {
    if (!queue || queue.length === 0) continue;
    const before = confirmedMissionBaseByDate.get(dateStr) || baseMap[dateStr];
    let cur: DailyMissionRecord = before ? sanitizeMissionRecord(before) : queue[0].createFallback(dateStr);
    for (const item of queue) {
      cur = sanitizeMissionRecord(item.mutator(cur, item.enqueuedAtMs));
    }
    baseMap[dateStr] = cur;
  }
  return baseMap;
};

const persistUpdatesToLocalStorage = (updates: Partial<SharedState>) => {
  try {
    if (updates.shard_manifest) {
      setLocal("leon_shard_manifest", JSON.stringify(updates.shard_manifest));
    }
    if (updates.unit_study_dates) {
      setLocal("leon_unit_study_dates", JSON.stringify(updates.unit_study_dates));
    }
    if (updates.page_progress) {
      setLocal("leon_page_progress", JSON.stringify(updates.page_progress));
    }
    if (updates.disabled_words) {
      setLocal("leon_disabled_words", JSON.stringify(updates.disabled_words));
    }
    if (updates.answer_log) {
      setLocal("leon_answer_log", JSON.stringify(updates.answer_log));
    }
    if (updates.custom_vocab) {
      setLocal("leon_custom_vocab", JSON.stringify(updates.custom_vocab));
    }
    if (updates.score !== undefined) {
      setLocal("leon_score", updates.score.toString());
    }
    if (updates.completed_date_modules) {
      setLocal("leon_completed_date_modules", JSON.stringify(updates.completed_date_modules));
    }
    if (updates.skipped_date_modules) {
      setLocal("leon_skipped_date_modules", JSON.stringify(updates.skipped_date_modules));
    }
    if (updates.daily_rewards_awarded) {
      setLocal("leon_daily_rewards_awarded", JSON.stringify(updates.daily_rewards_awarded));
    }
    if (updates.alternative_translations) {
      setLocal("leon_alternative_translations", JSON.stringify(updates.alternative_translations));
    }
    if (updates.user_feedback) {
      setLocal("leon_user_feedback", JSON.stringify(updates.user_feedback));
    }
    if (updates.daily_missions) {
      setLocal("leon_daily_missions", JSON.stringify(updates.daily_missions));
    }
    if (updates.vocab_srs) {
      setLocal("leon_vocab_srs", JSON.stringify(updates.vocab_srs));
    }
    if (updates.g3_glossa_progress) {
      setLocal("leon_g3_glossa_progress", JSON.stringify(updates.g3_glossa_progress));
    }
    if (updates.textbook_preferences) {
      let prevPrefs: Record<string, any> = {};
      try {
        prevPrefs = JSON.parse(localStorage.getItem("leon_textbook_preferences") || "{}") || {};
      } catch {}
      setLocal(
        "leon_textbook_preferences",
        JSON.stringify({ ...prevPrefs, ...updates.textbook_preferences })
      );
    }
    if (updates.practice_progress) {
      setLocal("leon_practice_progress", JSON.stringify(updates.practice_progress));
    }
    if (updates.adaptive_mastery_state) {
      setLocal("leon_adaptive_mastery_state", JSON.stringify(updates.adaptive_mastery_state));
    }
    if (updates.daily_reading) {
      const prev = JSON.parse(localStorage.getItem("leon_daily_reading_state") || "{}") || {};
      setLocal("leon_daily_reading_state", JSON.stringify({ ...prev, ...updates.daily_reading }));
    }
    if (updates.makeup_requests) {
      const prev = JSON.parse(localStorage.getItem("leon_makeup_requests") || "{}") || {};
      setLocal("leon_makeup_requests", JSON.stringify({ ...prev, ...updates.makeup_requests }));
    }
    if (updates.gold_saint_sanctuary) {
      setLocal("leon_gold_saint_sanctuary", JSON.stringify(updates.gold_saint_sanctuary));
    }
    if (updates.mistake_ledger) {
      setLocal("leon_mistake_ledger", JSON.stringify(updates.mistake_ledger));
    }
  } catch (e) {}
};

const PENDING_COMPLETED_STORAGE_KEY = "leon_pending_completed_modules";
const PENDING_COMPLETED_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** 计算 model_gym_state outcomes 稳定签名，仅在示范中学题目结果真正变化时才写回云端 */
const computeMgOutcomesSig = (outcomes: Record<string, any> | null | undefined): string => {
  if (!outcomes || typeof outcomes !== 'object') return '';
  const keys = Object.keys(outcomes).sort();
  if (keys.length === 0) return '';
  return keys
    .map((k) => {
      const e = outcomes[k];
      return `${k}:${e?.d || ''}:${e?.ok ? 1 : 0}:${e?.hg ? 1 : 0}:${e?.t || 0}:${e?.extra ? 1 : 0}`;
    })
    .join('|');
};

let lastSyncedMgOutcomesSig = '';

const readPendingCompletedMap = (): Record<string, Record<string, number>> => {
  try {
    const raw = localStorage.getItem(PENDING_COMPLETED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: Record<string, Record<string, number>> = {};
    for (const [d, modMap] of Object.entries(parsed)) {
      if (!modMap || typeof modMap !== 'object') continue;
      const nextMods: Record<string, number> = {};
      for (const [m, ts] of Object.entries(modMap as Record<string, any>)) {
        const t = Number(ts) || 0;
        if (t > 0 && now - t <= PENDING_COMPLETED_TTL_MS) {
          nextMods[m] = t;
        }
      }
      if (Object.keys(nextMods).length > 0) cleaned[d] = nextMods;
    }
    return cleaned;
  } catch {
    return {};
  }
};

const writePendingCompletedMap = (map: Record<string, Record<string, number>>) => {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(PENDING_COMPLETED_STORAGE_KEY);
    } else {
      setLocal(PENDING_COMPLETED_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
};

/** 模块完成瞬间立即写入本地待确认清单，防止刷新页面截断 Firestore 写入后被旧云端快照洗白 */
export const recordLocalCompletedModule = (dateStr: string, modName: string) => {
  if (!dateStr || !modName) return;
  const map = readPendingCompletedMap();
  map[dateStr] = { ...(map[dateStr] || {}), [modName]: Date.now() };
  writePendingCompletedMap(map);
};

/** 家长显式重置某天打卡时同步清理待确认清单，避免旧本地记录复活 */
export const clearPendingCompletedModulesForDate = (dateStr: string) => {
  if (!dateStr) return;
  const map = readPendingCompletedMap();
  if (map[dateStr]) {
    delete map[dateStr];
    writePendingCompletedMap(map);
  }
};

/** 将尚未被云端确认的本地已完成模块并入 completed_date_modules，并返回是否仍有未落云条目 */
export const mergeCompletedModulesWithPending = (
  remoteMap: Record<string, string[]> | undefined
): {
  merged: Record<string, string[]>;
  unconfirmedDates: string[];
} => {
  const pending = readPendingCompletedMap();
  const base: Record<string, string[]> = {};
  for (const [d, list] of Object.entries(remoteMap || {})) {
    base[d] = Array.isArray(list) ? Array.from(new Set(list)) : [];
  }
  const unconfirmedDates: string[] = [];
  for (const [d, modMap] of Object.entries(pending)) {
    const existing = new Set(base[d] || []);
    let added = false;
    for (const m of Object.keys(modMap)) {
      if (!existing.has(m)) {
        existing.add(m);
        added = true;
      }
    }
    if (added) {
      base[d] = Array.from(existing);
      unconfirmedDates.push(d);
    }
  }
  return { merged: base, unconfirmedDates };
};

/** 服务端真实快照到达后，销掉已确认入云的待同步模块 */
const pruneConfirmedPendingCompleted = (serverMap: Record<string, string[]> | undefined) => {
  const pending = readPendingCompletedMap();
  let changed = false;
  for (const [d, modMap] of Object.entries(pending)) {
    const remoteSet = new Set(Array.isArray(serverMap?.[d]) ? serverMap![d] : []);
    for (const m of Object.keys(modMap)) {
      if (remoteSet.has(m)) {
        delete modMap[m];
        changed = true;
      }
    }
    if (Object.keys(modMap).length === 0) {
      delete pending[d];
      changed = true;
    }
  }
  if (changed) writePendingCompletedMap(pending);
};

// ============================================================================
// 每日任务（daily_missions）持久化未落云护栏 + REST 直连兜底（其他进度字段见 lib/saveOutbox.ts）
// ============================================================================
const DIRTY_MISSIONS_STORAGE_KEY = "leon_dirty_mission_dates";
const DIRTY_STATE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** 浏览器存不进东西时，只能先记在当前页面里（刷新就没了，页面会提示先别刷新） */
let dirtyMissionsInMemory: Record<string, number> | null = null;

const readDirtyMissionDates = (): Record<string, number> => {
  if (dirtyMissionsInMemory) return { ...dirtyMissionsInMemory };
  try {
    const raw = localStorage.getItem(DIRTY_MISSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const out: Record<string, number> = {};
    for (const [d, ts] of Object.entries(parsed)) {
      const t = Number(ts) || 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && t > 0 && now - t <= DIRTY_STATE_TTL_MS) {
        out[d] = t;
      }
    }
    return out;
  } catch {
    return {};
  }
};

const writeDirtyMissionDates = (map: Record<string, number>) => {
  try {
    if (Object.keys(map).length === 0) {
      dirtyMissionsInMemory = null;
      localStorage.removeItem(DIRTY_MISSIONS_STORAGE_KEY);
    } else {
      dirtyMissionsInMemory = setLocal(DIRTY_MISSIONS_STORAGE_KEY, JSON.stringify(map)) ? null : map;
    }
  } catch {}
};

const markMissionDateDirty = (dateStr: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
  const map = readDirtyMissionDates();
  map[dateStr] = Date.now();
  writeDirtyMissionDates(map);
};

const clearMissionDateDirty = (dateStr: string) => {
  if (!dateStr) return;
  const map = readDirtyMissionDates();
  if (map[dateStr]) {
    delete map[dateStr];
    writeDirtyMissionDates(map);
  }
};

const racePromiseTimeout = <T,>(promise: Promise<T>, ms: number, tag: string): Promise<T> => {
  let tid: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      tid = setTimeout(() => reject(new Error(tag)), ms);
    }),
  ]).finally(() => {
    if (tid !== undefined) clearTimeout(tid);
  });
};

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${COLLECTION}`;

/** 带登录凭证的直连请求；取凭证也可能卡住，一并算进时限 */
const restFetch = async (path: string, init: { method: string; body?: string }, timeoutMs = 10000): Promise<Response> => {
  const user = auth.currentUser;
  if (!user) throw new Error('NOT_SIGNED_IN');
  const token = await racePromiseTimeout(user.getIdToken(), 6000, 'TOKEN_TIMEOUT');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${FIRESTORE_REST_BASE}/${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
};

type PathPatch = Array<[path: string[], value: any]>;
const dottedToPaths = (patch: Record<string, any>): PathPatch =>
  Object.entries(patch).map(([k, v]) => [k.split('.').filter(Boolean), v]);

/** 带当前家庭登录态的 Firestore REST PATCH 直连兜底（仅更新指定字段路径，绝不整文档覆盖）；任何失败都返回 false，不抛错 */
const restPatchFirestoreDoc = async (docId: string, patch: PathPatch): Promise<boolean> => {
  try {
    // 字段名写在网址里，一次太多会超长，分批发
    for (let i = 0; i < patch.length; i += 20) {
      const { fieldPaths, body } = buildRestPatchPayload(patch.slice(i, i + 20));
      if (fieldPaths.length === 0) continue;
      const qs = fieldPaths.map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`).join('&');
      const resp = await restFetch(`${encodeURIComponent(docId)}?${qs}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!resp.ok) return false;
    }
    void enableNetwork(db).catch(() => {});
    return true;
  } catch {
    return false;
  }
};

/**
 * 本次打开页面后，SDK 是否出现过超时。补传时据此直接走 REST：
 * 每次保存都已经在 SDK 里排过队，再排一次只会越积越多。
 */
let sdkTimedOut = false;

/**
 * 一次保存的结果。held：直连已经送到，但 SDK 里还排着更早的写入，
 * 等它们发出来会把云端改回旧样子，所以待存清单先留着、不划掉（v2.54.2 之后修）。
 */
type SaveResult = false | 'saved' | 'held';
const combineResults = (all: SaveResult[]): SaveResult =>
  !all.every(Boolean) ? false : all.includes('held') ? 'held' : 'saved';

/** 每份文档还有几次写入在 SDK 里排队。排队只在内存里，页面一关就没了 */
const sdkQueue = new Map<string, number>();
let releaseTimer: ReturnType<typeof setTimeout> | null = null;

const trackSdkWrite = <T,>(docId: string, write: Promise<T>): Promise<T> => {
  sdkQueue.set(docId, (sdkQueue.get(docId) || 0) + 1);
  const done = () => {
    const left = (sdkQueue.get(docId) || 1) - 1;
    if (left > 0) sdkQueue.set(docId, left);
    else sdkQueue.delete(docId);
    scheduleHeldRelease();
  };
  write.then(done, done);
  return write;
};

/** 排队的都发完了：云端可能停在旧的那份，把先留着的再存一次。等 1 秒，让云端回执先把已经一致的划掉 */
function scheduleHeldRelease() {
  if (sdkQueue.size > 0 || releaseTimer) return;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (sdkQueue.size > 0) return;
    queuedMissionMarks.clear();
    releaseHeld();
    adoptReleasedMissions();
    if (!hasUnsaved()) return;
    flushTries = 0;
    scheduleOutboxFlush(0);
  }, 1000);
}

/** 云端收到了：没有旧写入在排队就划掉，有就先留着 */
const settleSent = (field: string, sent: ReturnType<typeof pendingEntries>, result: SaveResult) => {
  if (result === 'saved') confirmSent(field, sent);
  else if (result === 'held') {
    holdSent(field, sent);
    scheduleHeldRelease();
  }
};

const writeWithFallback = async (
  docId: string,
  sdkWrite: () => Promise<any>,
  patch: PathPatch,
  timeoutMs: number,
  restOnly: boolean
): Promise<SaveResult> => {
  const direct = async (): Promise<SaveResult> => {
    const behind = sdkQueue.has(docId); // 要在发之前看：发的途中排队的可能刚好发完
    return (await restPatchFirestoreDoc(docId, patch)) && (behind ? 'held' : 'saved');
  };
  if (restOnly) return direct();
  try {
    await racePromiseTimeout(trackSdkWrite(docId, sdkWrite()), timeoutMs, 'SDK_WRITE_TIMEOUT');
    return 'saved';
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code.includes('permission-denied') || code.includes('unauthenticated')) {
      console.error(`写入 ${docId} 没有权限:`, err);
      return false;
    }
    if (err?.message === 'SDK_WRITE_TIMEOUT') sdkTimedOut = true;
    console.warn(`写入 ${docId} 的 SDK 通道超时或失败，改走 REST:`, err);
    return direct();
  }
};

/** SDK updateDoc 带超时保护，WebChannel 卡死时自动切带登录态的 Firestore REST PATCH。值为 FIELD_DELETE 表示删除该字段 */
const updateDocWithRestFallback = (
  docId: string,
  patchObj: Record<string, any>,
  timeoutMs = 8000,
  restOnly = false
): Promise<SaveResult> =>
  writeWithFallback(
    docId,
    () =>
      updateDoc(
        doc(db, COLLECTION, docId),
        Object.fromEntries(Object.entries(patchObj).map(([k, v]) => [k, v === FIELD_DELETE ? deleteField() : v]))
      ),
    dottedToPaths(patchObj),
    timeoutMs,
    restOnly
  );

/** SDK setDoc 带超时保护；mergeField 表示只并入这个字段下的各个键（键名可含点号、斜杠） */
const setDocWithRestFallback = (
  docId: string,
  dataObj: Record<string, any>,
  opts: { timeoutMs?: number; restOnly?: boolean; mergeField?: string } = {}
): Promise<SaveResult> => {
  const { mergeField } = opts;
  const patch: PathPatch = [];
  for (const [k, v] of Object.entries(dataObj)) {
    if (k === mergeField) for (const [k2, v2] of Object.entries(v || {})) patch.push([[k, k2], v2]);
    else patch.push([[k], v]);
  }
  return writeWithFallback(
    docId,
    () =>
      mergeField
        ? setDoc(doc(db, COLLECTION, docId), dataObj, { merge: true })
        : setDoc(doc(db, COLLECTION, docId), dataObj),
    patch,
    opts.timeoutMs ?? 8000,
    Boolean(opts.restOnly)
  );
};

/** 每日任务：还在 SDK 里排队的那几份的短码（按日期） */
const queuedMissionMarks = new Map<string, string[]>();

/** 这一天的任务云端收到了：后面还有这一天更早的在排队，就先留一份，免得关页面后被改回去 */
const settleMission = (d: string, rec: DailyMissionRecord, older: string[]) => {
  const was = older.filter((x) => x !== mark(rec));
  if (was.length === 0) return dropEntry('daily_missions', d);
  holdValue('daily_missions', d, rec, was);
  scheduleHeldRelease();
};

const saveMissionRecord = async (d: string, rec: DailyMissionRecord, timeoutMs: number, restOnly = false): Promise<boolean> => {
  const clean = cleanJson(rec);
  const older = queuedMissionMarks.get(d) || [];
  if (!restOnly) queuedMissionMarks.set(d, [...older, mark(clean)]);
  const result = await updateDocWithRestFallback('shared_state', { [`daily_missions.${d}`]: clean }, timeoutMs, restOnly);
  if (result) settleMission(d, clean, result === 'held' ? older : []);
  return Boolean(result);
};

/** 留着的每日任务要重新补存：放回本机存档，交给原来的 dirty 流程合并后再写 */
const adoptReleasedMissions = (leftover = false) => {
  const dirty = readDirtyMissionDates();
  for (const [d, e] of Object.entries(pendingEntries('daily_missions'))) {
    // 本机这一天还有没存上的改动，一定比留着的那份新，不能拿旧的盖掉
    if (leftover && !dirty[d]) {
      persistUpdatesToLocalStorage({ daily_missions: { ...(getInitialLocalState().daily_missions || {}), [d]: e.v } });
    }
    markMissionDateDirty(d);
    dropEntry('daily_missions', d);
  }
};

// ============================================================================
// 单例多文档实时聚合中心（Singleton Sharded Hub + 齐套门禁）
// ----------------------------------------------------------------------------
// 1) 同标签页内 DailyMissionHall + GlobalTimerWidget 共享唯一一组 Firestore 监听，读写量减半；
// 2) 首次连接必须等核心分片全部就绪才放行 `connected-server`，彻底杜绝多文档先后到达导致的半截数据；
// 3) 兼容未迁移旧库（无 shard_manifest 时自动回退单文档模式）与过渡期双轨运行。
// ============================================================================
interface SubscriberEntry {
  onUpdate: (state: SharedState) => void;
  onStatusChange?: (status: DbConnectionStatus, error?: Error) => void;
  lastSignature: string;
}

/** 直接放在 shared_state 里、又受待存清单保护的字段 */
const MAIN_DOC_FIELDS = [
  'completed_date_modules',
  'skipped_date_modules',
  'practice_progress',
  'daily_reading',
  'gold_saint_sanctuary',
  'g3_glossa_progress',
  'page_progress',
  'unit_study_dates',
  'alternative_translations',
] as const;

/** 把还没存上云端的改动叠加回来：刷新后看到的永远是他自己做到的进度 */
const withPending = (state: SharedState): SharedState => {
  const fields = stagedFields();
  if (fields.length === 0) return state;
  const out: Record<string, any> = { ...state };
  for (const f of fields) {
    if (f === 'circled_words') {
      out.textbook_preferences = {
        ...(out.textbook_preferences || {}),
        circledWordsByBookPage: applyPending(f, out.textbook_preferences?.circledWordsByBookPage),
      };
    } else if (f === 'practice_progress') {
      // 做题断点已和本机记录合并过，这里只需落实「已清除」的
      out[f] = applyPendingDeletes(f, out[f]);
    } else out[f] = applyPending(f, out[f]);
  }
  return out as SharedState;
};

class ShardedStoreHub {
  private subscribers = new Set<SubscriberEntry>();
  private active = false;
  private mainUnsub: Unsubscribe | null = null;
  private shardUnsubs = new Map<string, Unsubscribe>();
  private localEventHandler: (() => void) | null = null;

  private mainDoc: Partial<SharedState> | null = null;
  private mainFromCache = true;
  private mainArrived = false;
  private manifest: ShardManifest | null = null;

  private vocabByShard = new Map<string, any[]>();
  private circledByShard = new Map<string, Record<string, CircledBookWord[]>>();
  private vocabSrsData: Record<string, VocabSrsEntry> | null = null;
  private aiCacheData: Record<string, any> | null = null;
  private answerLogByMonth = new Map<string, any[]>();
  /** 本次打开后补存过的月份：内存里已是最新，迟到的旧读取不能再盖回来 */
  private mergedAnswerMonths = new Set<string>();
  private modelGymOutcomes: Record<string, any> | null = null;
  private adaptiveMasteryData: AdaptiveMasteryState | null = null;
  private mistakeLedgerData: Record<string, MistakeLedgerEntry> | null = null;
  private archivedMissionsByMonth = new Map<string, Record<string, DailyMissionRecord>>();
  private feedbackData: SharedState['user_feedback'] | null = null;

  private loadedShards = new Set<string>();
  private fetchedHistoricalAnswerMonths = new Set<string>();
  private fetchedHistoricalMissionMonths = new Set<string>();
  private resyncingPendingCompleted = false;
  /** 打开页面后每份文档第一次收到的云端内容，只用来对照上次「先留着」的那几条；对完就清空 */
  private firstServerDocs: Map<string, any> | null = new Map();
  private resyncingDirtyMissions = new Set<string>();
  private lastStatus: DbConnectionStatus = 'connecting';
  private lastError: Error | undefined = undefined;

  public getManifest(): ShardManifest | null {
    return this.manifest || this.mainDoc?.shard_manifest || getInitialLocalState().shard_manifest || null;
  }

  public isShardedMode(): boolean {
    const mf = this.getManifest();
    return Boolean(mf && mf.version >= 2);
  }

  /** 上个月那份补存成功，把合并后的整份放进内存 */
  public adoptAnswerMonth(monthKey: string, entries: any[]) {
    this.mergedAnswerMonths.add(monthKey);
    this.answerLogByMonth.set(monthKey, entries);
    this.emitAssembled(true);
  }

  public getMistakeLedger(): Record<string, MistakeLedgerEntry> | null {
    return this.mistakeLedgerData;
  }

  public applyCommittedMission(dateStr: string, committedRec: DailyMissionRecord) {
    if (this.mainDoc) {
      this.mainDoc = {
        ...this.mainDoc,
        daily_missions: {
          ...(this.mainDoc.daily_missions || {}),
          [dateStr]: sanitizeMissionRecord(committedRec),
        },
      };
    }
  }

  public setLocalShardOverride(updates: Partial<SharedState>) {
    // 同步所有轻量主文档字段到内存 mainDoc，避免在 onSnapshot 到达前本地事件触发旧值短暂回弹
    if (this.mainDoc) {
      const nextMain: Partial<SharedState> = { ...this.mainDoc };
      if (updates.score !== undefined) nextMain.score = updates.score;
      if (updates.unit_study_dates !== undefined) nextMain.unit_study_dates = updates.unit_study_dates;
      if (updates.page_progress !== undefined) nextMain.page_progress = updates.page_progress;
      if (updates.disabled_words !== undefined) nextMain.disabled_words = updates.disabled_words;
      if (updates.completed_date_modules !== undefined) {
        nextMain.completed_date_modules = updates.completed_date_modules;
      }
      if (updates.skipped_date_modules !== undefined) {
        nextMain.skipped_date_modules = updates.skipped_date_modules;
      }
      if (updates.daily_rewards_awarded !== undefined) {
        nextMain.daily_rewards_awarded = updates.daily_rewards_awarded;
      }
      if (updates.alternative_translations !== undefined) {
        nextMain.alternative_translations = updates.alternative_translations;
      }
      if (updates.g3_glossa_progress !== undefined) {
        nextMain.g3_glossa_progress = updates.g3_glossa_progress;
      }
      if (updates.practice_progress !== undefined) {
        nextMain.practice_progress = updates.practice_progress;
      }
      if (updates.gold_saint_sanctuary !== undefined) {
        nextMain.gold_saint_sanctuary = updates.gold_saint_sanctuary;
      }
      if (updates.daily_reading !== undefined) {
        nextMain.daily_reading = { ...(nextMain.daily_reading || {}), ...updates.daily_reading };
      }
      if (updates.makeup_requests !== undefined) {
        nextMain.makeup_requests = { ...(nextMain.makeup_requests || {}), ...updates.makeup_requests };
      }
      if (updates.weekly_report_config !== undefined) {
        nextMain.weekly_report_config = updates.weekly_report_config;
      }
      if (updates.daily_missions !== undefined) {
        nextMain.daily_missions = {
          ...(nextMain.daily_missions || {}),
          ...updates.daily_missions,
        };
      }
      this.mainDoc = nextMain;
    }

    if (updates.custom_vocab !== undefined && this.isShardedMode()) {
      const chunks = splitVocabIntoShards(updates.custom_vocab);
      this.vocabByShard.clear();
      for (const ch of chunks) this.vocabByShard.set(ch.shardId, ch.words);
    }
    if (updates.vocab_srs !== undefined && this.isShardedMode()) {
      this.vocabSrsData = updates.vocab_srs;
    }
    if (updates.user_feedback !== undefined && this.isShardedMode()) {
      this.feedbackData = updates.user_feedback;
    }
    if (updates.answer_log !== undefined && this.isShardedMode()) {
      const { byMonth, mgOutcomes, mistakesPatch } = groupAnswerLogByMonth(
        updates.answer_log,
        greeceTodayStr(),
        this.mistakeLedgerData
      );
      const curMonth = monthKeyFromDate(greeceTodayStr());
      for (const [mk, arr] of Object.entries(byMonth)) {
        // 上个月的可能还没读全，页面传来的只能补进去，不能替换
        this.answerLogByMonth.set(mk, mk === curMonth ? arr : mergeAnswerEntries(this.answerLogByMonth.get(mk), arr));
      }
      if (Object.keys(mgOutcomes).length > 0) {
        this.modelGymOutcomes = { ...(this.modelGymOutcomes || {}), ...mgOutcomes };
      }
      if (Object.keys(mistakesPatch).length > 0) {
        this.mistakeLedgerData = { ...(this.mistakeLedgerData || {}), ...mistakesPatch };
        try {
          setLocal("leon_mistake_ledger", JSON.stringify(this.mistakeLedgerData));
        } catch {}
      }
    }
    if (updates.adaptive_mastery_state !== undefined && this.isShardedMode()) {
      this.adaptiveMasteryData = compactAdaptiveMasteryState(updates.adaptive_mastery_state) || null;
    }
    if (updates.textbook_preferences !== undefined && this.isShardedMode()) {
      if (updates.textbook_preferences.circledWordsByBookPage !== undefined) {
        const chunks = splitCircledIntoShards(updates.textbook_preferences.circledWordsByBookPage);
        this.circledByShard.clear();
        for (const ch of chunks) this.circledByShard.set(ch.shardId, ch.circledWordsByBookPage);
      }
      if (updates.textbook_preferences.aiAssistCache !== undefined) {
        this.aiCacheData = updates.textbook_preferences.aiAssistCache;
      }
      if (this.mainDoc) {
        this.mainDoc = {
          ...this.mainDoc,
          textbook_preferences: {
            ...(this.mainDoc.textbook_preferences || {}),
            ...(updates.textbook_preferences.selectedBookBySubject !== undefined
              ? { selectedBookBySubject: updates.textbook_preferences.selectedBookBySubject }
              : {}),
            ...(updates.textbook_preferences.selectedWorkbookBySubject !== undefined
              ? { selectedWorkbookBySubject: updates.textbook_preferences.selectedWorkbookBySubject }
              : {}),
            ...(updates.textbook_preferences.geminiUsageByDate !== undefined
              ? { geminiUsageByDate: updates.textbook_preferences.geminiUsageByDate }
              : {}),
          },
        };
      }
    }
  }

  public updateMainFromServerFetch(data: SharedState) {
    this.mainDoc = data;
    this.mainArrived = true;
    this.mainFromCache = false;
    if (data.shard_manifest?.version && data.shard_manifest.version >= 2) {
      this.manifest = data.shard_manifest;
      this.syncShardListeners();
    }
    this.emitAssembled(true);
  }

  public async loadHistoricalAnswerLogMonth(monthKey: string): Promise<any[]> {
    if (!monthKey) return [];
    if (this.answerLogByMonth.has(monthKey) && this.fetchedHistoricalAnswerMonths.has(monthKey)) {
      return this.answerLogByMonth.get(monthKey) || [];
    }
    this.fetchedHistoricalAnswerMonths.add(monthKey);
    try {
      const snap = await getDoc(doc(db, COLLECTION, `answer_log_${monthKey}`));
      const entries = snap.exists() && Array.isArray(snap.data()?.entries) ? snap.data()!.entries : [];
      if (this.mergedAnswerMonths.has(monthKey)) return this.answerLogByMonth.get(monthKey) || [];
      this.answerLogByMonth.set(monthKey, entries);
      this.emitAssembled(true);
      return entries;
    } catch (err) {
      // 没读到不等于云端是空的：不记成「已读过」，下次云端有动静时再读
      this.fetchedHistoricalAnswerMonths.delete(monthKey);
      console.warn(`loadHistoricalAnswerLogMonth(${monthKey}) failed:`, err);
      return [];
    }
  }

  public async loadHistoricalMissionsMonth(monthKey: string): Promise<Record<string, DailyMissionRecord>> {
    if (!monthKey) return {};
    if (this.archivedMissionsByMonth.has(monthKey) && this.fetchedHistoricalMissionMonths.has(monthKey)) {
      return this.archivedMissionsByMonth.get(monthKey) || {};
    }
    this.fetchedHistoricalMissionMonths.add(monthKey);
    try {
      const snap = await getDoc(doc(db, COLLECTION, `missions_${monthKey}`));
      const missions =
        snap.exists() && snap.data()?.missions && typeof snap.data()?.missions === 'object'
          ? (snap.data()!.missions as Record<string, DailyMissionRecord>)
          : {};
      this.archivedMissionsByMonth.set(monthKey, missions);
      this.emitAssembled(true);
      return missions;
    } catch (err) {
      console.warn(`loadHistoricalMissionsMonth(${monthKey}) failed:`, err);
      return {};
    }
  }

  public subscribe(
    onUpdate: (state: SharedState) => void,
    onStatusChange?: (status: DbConnectionStatus, error?: Error) => void
  ): () => void {
    const initial = this.active && this.mainArrived ? this.buildAssembledState() : withPending(getInitialLocalState());
    let initialSig = '';
    try {
      initialSig = JSON.stringify(initial);
    } catch {}
    const entry: SubscriberEntry = {
      onUpdate,
      onStatusChange,
      lastSignature: initialSig,
    };
    this.subscribers.add(entry);
    onUpdate(initial);
    if (onStatusChange) {
      onStatusChange(this.active ? this.lastStatus : 'connecting', this.lastError);
    }

    if (!this.active) {
      this.start();
    }

    return () => {
      this.subscribers.delete(entry);
      if (this.subscribers.size === 0) {
        this.stop();
      }
    };
  }

  private start() {
    this.active = true;
    this.lastStatus = 'connecting';
    this.lastError = undefined;

    this.localEventHandler = () => {
      const next = this.mainArrived ? this.buildAssembledState(true) : withPending(getInitialLocalState());
      this.broadcastState(next);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('leon-shared-state-updated', this.localEventHandler);
    }

    const mainRef = doc(db, COLLECTION, "shared_state");
    this.mainUnsub = onSnapshot(
      mainRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        // 断网时打开页面，SDK 会先报一次「本机没有这份数据」；那不是云端真的空，不能当真
        if (!snapshot.exists() && snapshot.metadata.fromCache) return;
        // 本机刚写下、云端还没确认时也会来一次快照（hasPendingWrites），绝不能当成已保存
        const confirmed = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
        this.mainArrived = true;
        this.mainFromCache = snapshot.metadata.fromCache;
        if (snapshot.exists()) {
          const data = snapshot.data() as SharedState;
          this.mainDoc = data;
          if (confirmed) {
            this.noteServerDoc('shared_state', data);
            for (const f of [...MAIN_DOC_FIELDS, 'daily_missions'] as const) if (data[f] !== undefined) pruneConfirmed(f, data[f]);
            pruneConfirmedPendingCompleted(data.completed_date_modules);
            const { merged, unconfirmedDates } = mergeCompletedModulesWithPending(
              data.completed_date_modules
            );
            if (unconfirmedDates.length > 0 && !this.resyncingPendingCompleted) {
              this.resyncingPendingCompleted = true;
              void saveSharedState({ completed_date_modules: merged }).finally(() => {
                this.resyncingPendingCompleted = false;
              });
            }
            this.resyncDirtyMissions(data.daily_missions);
          }
          if (data.shard_manifest && data.shard_manifest.version >= 2) {
            this.manifest = data.shard_manifest;
            this.syncShardListeners();
          }
          this.emitAssembled(true);
          if (this.isCoreReady()) scheduleOutboxFlush(300);
        } else {
          this.setStatus(snapshot.metadata.fromCache ? 'connected-cache' : 'connected-server');
        }
      },
      (err) => {
        console.error("Firestore subscription error:", err);
        this.setStatus('error', err);
      }
    );
  }

  /**
   * 上次关页面时，SDK 里排队的旧写入可能只发了一半，把云端停在旧样子上。
   * 每份文档第一次到齐时，拿云端原样（没叠加本机内容的）对照先留着的那几条：退回去的补存，其余划掉。
   */
  private noteServerDoc(docId: string, data: any) {
    const docs = this.firstServerDocs;
    if (!docs || docs.has(docId)) return;
    docs.set(docId, data || {});
    if (docId === 'shared_state') {
      for (const f of MAIN_DOC_FIELDS) settleLeftover(f, data?.[f]);
      settleLeftover('daily_missions', data?.daily_missions);
      adoptReleasedMissions(true);
    } else if (docId === 'textbook_notes_srs') settleLeftover('vocab_srs', data?.vocab_srs);
    else if (docId === 'model_gym_mastery') settleLeftover('adaptive_mastery_state', data?.state);
    else if (docId === 'user_feedback_0') settleLeftover('user_feedback', data?.user_feedback);
    if (!this.manifest || ![...this.getRequiredCoreShardIds(), 'shared_state'].every((id) => docs.has(id))) return;

    // 词库、圈词、做题记录分成好几份存，要等都到了才能对照
    this.firstServerDocs = null;
    const all = (prefix: RegExp) => [...docs].filter(([id]) => prefix.test(id)).map(([, v]) => v);
    settleLeftover('custom_vocab', all(/^vocab_bank_/).flatMap((v) => v.words || []));
    settleLeftover('circled_words', Object.assign({}, ...all(/^textbook_notes_\d/).map((v) => v.circledWordsByBookPage)));
    this.settleLeftoverAnswers(all(/^answer_log_\d/).flatMap((v) => v.entries || []));
  }

  /** 留着的若是上个月的，不用对照，直接改回「没存上」：补存时会先读云端再并进去，已经有的不会重复 */
  private settleLeftoverAnswers(entries: any[]) {
    const curMonth = monthKeyFromDate(greeceTodayStr());
    const past = Object.values(leftoverHeld('answer_log')).map((e) => e.v).filter((e) => e?.d && monthKeyFromDate(e.d) < curMonth);
    stageChange('answer_log', [], past);
    settleLeftover('answer_log', entries);
    if (hasUnsaved() && this.isCoreReady()) scheduleOutboxFlush(300);
  }

  /** 某个分仓收到云端已确认的数据后，把待存清单里已经一致的划掉 */
  private pruneShard(docId: string) {
    if (docId === 'textbook_notes_srs') pruneConfirmed('vocab_srs', this.vocabSrsData);
    else if (docId === 'model_gym_mastery') pruneConfirmed('adaptive_mastery_state', this.adaptiveMasteryData);
    else if (docId === 'user_feedback_0') pruneConfirmed('user_feedback', this.feedbackData);
    // 词库、圈词、做题记录分成好几份存，单份比对会误判，只认写入成功的回执
  }

  /** 补救未落云的本地每日任务（区块通关 + 计时），绝不让旧云端快照在刷新后洗白孩子的努力 */
  public resyncDirtyMissions(serverMissions = this.mainDoc?.daily_missions, retry = false) {
    const dirty = Object.entries(readDirtyMissionDates());
    if (!this.mainArrived || dirty.length === 0) return;
    const localMissions = getInitialLocalState().daily_missions || {};
    for (const [d, stamp] of dirty) {
      if (
        this.resyncingDirtyMissions.has(d) ||
        drainingMissionDates.has(d) ||
        (pendingMissionMutationsByDate.get(d)?.length || 0) > 0
      ) {
        continue;
      }
      const serverRec = serverMissions?.[d];
      const localRec = unconfirmedRejectedMissionByDate.get(d) || localMissions[d];
      const mergedRec = localRec && mergeDailyMissionMonotonic(serverRec, localRec);
      if (!mergedRec || (!retry && stable(mergedRec) === stable(serverRec))) {
        clearMissionDateDirty(d);
        continue;
      }
      this.resyncingDirtyMissions.add(d);
      void saveMissionRecord(d, mergedRec, 8000, retry && sdkTimedOut)
        .then((ok) => {
          // 补传期间又改过的，编号（时间）不同，留给下一次
          if (!ok || readDirtyMissionDates()[d] !== stamp) return;
          clearMissionDateDirty(d);
          unconfirmedRejectedMissionByDate.delete(d);
          this.applyCommittedMission(d, mergedRec);
          scheduleMissionArchiveMirror(d, mergedRec);
        })
        .finally(() => {
          this.resyncingDirtyMissions.delete(d);
        });
    }
  }

  private stop() {
    this.active = false;
    if (this.localEventHandler && typeof window !== 'undefined') {
      window.removeEventListener('leon-shared-state-updated', this.localEventHandler);
      this.localEventHandler = null;
    }
    if (this.mainUnsub) {
      this.mainUnsub();
      this.mainUnsub = null;
    }
    for (const unsub of this.shardUnsubs.values()) {
      unsub();
    }
    this.shardUnsubs.clear();
  }

  private getRequiredCoreShardIds(): string[] {
    if (!this.manifest || this.manifest.version < 2) return [];
    const curMonth = monthKeyFromDate(greeceTodayStr());
    const ids = [
      ...(this.manifest.vocabShards || ['vocab_bank_0']),
      ...(this.manifest.circledShards || ['textbook_notes_0']),
      'textbook_notes_srs',
      'ai_cache_current',
      `answer_log_${curMonth}`,
      'answer_log_mistakes',
      'model_gym_state',
      'model_gym_mastery',
      'user_feedback_0',
    ];
    return Array.from(new Set(ids));
  }

  private syncShardListeners() {
    if (!this.manifest || this.manifest.version < 2) return;
    const curMonth = monthKeyFromDate(greeceTodayStr());
    const prevMonth = prevMonthKey(curMonth);

    const desiredRealtimeIds = new Set(this.getRequiredCoreShardIds());

    // Detach obsolete realtime listeners (e.g. across month rollover)
    for (const [docId, unsub] of this.shardUnsubs.entries()) {
      if (!desiredRealtimeIds.has(docId)) {
        unsub();
        this.shardUnsubs.delete(docId);
      }
    }

    // Attach missing realtime listeners
    for (const docId of desiredRealtimeIds) {
      if (this.shardUnsubs.has(docId)) continue;
      const unsub = onSnapshot(
        doc(db, COLLECTION, docId),
        { includeMetadataChanges: true },
        (snap) => {
          if (!snap.exists() && snap.metadata.fromCache) return;
          const confirmed = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
          const d = snap.exists() ? snap.data() : null;
          if (docId.startsWith('vocab_bank_')) {
            this.vocabByShard.set(docId, Array.isArray(d?.words) ? d!.words : []);
          } else if (docId === 'textbook_notes_srs') {
            this.vocabSrsData = d?.vocab_srs && typeof d.vocab_srs === 'object' ? d.vocab_srs : {};
          } else if (docId.startsWith('textbook_notes_')) {
            this.circledByShard.set(
              docId,
              d?.circledWordsByBookPage && typeof d.circledWordsByBookPage === 'object'
                ? d.circledWordsByBookPage
                : {}
            );
          } else if (docId === 'ai_cache_current') {
            this.aiCacheData = d?.aiAssistCache && typeof d.aiAssistCache === 'object' ? d.aiAssistCache : {};
          } else if (docId === 'answer_log_mistakes') {
            this.mistakeLedgerData = normalizeMistakeLedger(d?.mistakes);
            try {
              setLocal("leon_mistake_ledger", JSON.stringify(this.mistakeLedgerData));
            } catch {}
          } else if (docId.startsWith('answer_log_')) {
            const mk = docId.replace('answer_log_', '');
            const entries = Array.isArray(d?.entries) ? d!.entries : [];
            this.answerLogByMonth.set(mk, entries);
          } else if (docId === 'model_gym_state') {
            const outcomes = d?.outcomes && typeof d.outcomes === 'object' ? d.outcomes : {};
            this.modelGymOutcomes = outcomes;
            if (!snap.metadata.fromCache) {
              lastSyncedMgOutcomesSig = computeMgOutcomesSig(outcomes);
            }
          } else if (docId === 'model_gym_mastery') {
            this.adaptiveMasteryData =
              d?.state && typeof d.state === 'object' ? (d.state as AdaptiveMasteryState) : null;
          } else if (docId === 'user_feedback_0') {
            this.feedbackData = Array.isArray(d?.user_feedback) ? d!.user_feedback : [];
          }

          this.loadedShards.add(docId);
          if (confirmed) {
            this.noteServerDoc(docId, d);
            this.pruneShard(docId);
          }
          this.emitAssembled(true);
          if (this.isCoreReady()) scheduleOutboxFlush(300);
        },
        (err) => {
          console.warn(`Shard listener error (${docId}):`, err);
          // Mark loaded so one non-critical shard failure never permanently blocks UI
          this.loadedShards.add(docId);
          this.emitAssembled(false);
        }
      );
      this.shardUnsubs.set(docId, unsub);
    }

    // One-time lightweight background fetches for previous month's answer_log & recent 2 months' archived missions
    // (guarantees 3-day anti-repeat across month boundary, weekly reports, and 60-day mission streaks!)
    const activeAnsMonths = this.manifest.activeAnswerMonths || [];
    if (prevMonth && activeAnsMonths.includes(prevMonth) && !this.fetchedHistoricalAnswerMonths.has(prevMonth)) {
      void this.loadHistoricalAnswerLogMonth(prevMonth);
    }

    const activeMissionMonths = this.manifest.activeMissionMonths || [];
    for (const mk of [curMonth, prevMonth, prevMonthKey(prevMonth)]) {
      if (mk && activeMissionMonths.includes(mk) && !this.fetchedHistoricalMissionMonths.has(mk)) {
        void this.loadHistoricalMissionsMonth(mk);
      }
    }
  }

  private isCoreReady(): boolean {
    if (!this.mainArrived) return false;
    if (!this.manifest || this.manifest.version < 2) return true;
    const required = this.getRequiredCoreShardIds();
    return required.every((id) => this.loadedShards.has(id));
  }

  private buildAssembledState(preferLocalForPending = false): SharedState {
    const localFallback = getInitialLocalState();
    const m = this.mainDoc || {};
    const sharded = Boolean(this.manifest && this.manifest.version >= 2);

    // 1. custom_vocab
    let customVocab: any[];
    if (sharded) {
      const vocabIds = this.manifest?.vocabShards || ['vocab_bank_0'];
      const allLoaded = vocabIds.every((id) => this.vocabByShard.has(id));
      if (allLoaded) {
        customVocab = [];
        for (const id of vocabIds) {
          customVocab.push(...(this.vocabByShard.get(id) || []));
        }
      } else {
        customVocab = localFallback.custom_vocab || m.custom_vocab || [];
      }
    } else {
      customVocab = m.custom_vocab || localFallback.custom_vocab || [];
    }

    // 2. textbook_preferences (metadata from shared_state + circled from textbook_notes_* + aiCache from ai_cache_current)
    const metaPrefs = m.textbook_preferences || {};
    let circledWords: Record<string, CircledBookWord[]>;
    if (sharded) {
      const cIds = this.manifest?.circledShards || ['textbook_notes_0'];
      const allLoaded = cIds.every((id) => this.circledByShard.has(id));
      if (allLoaded) {
        circledWords = {};
        for (const id of cIds) {
          Object.assign(circledWords, this.circledByShard.get(id) || {});
        }
      } else {
        circledWords =
          localFallback.textbook_preferences?.circledWordsByBookPage ||
          metaPrefs.circledWordsByBookPage ||
          {};
      }
    } else {
      circledWords = metaPrefs.circledWordsByBookPage || {};
    }

    const aiAssistCache = sharded
      ? this.aiCacheData !== null
        ? this.aiCacheData
        : localFallback.textbook_preferences?.aiAssistCache || metaPrefs.aiAssistCache || {}
      : metaPrefs.aiAssistCache || {};

    const textbookPreferences: TextbookPreferencesState = {
      ...(metaPrefs.selectedBookBySubject ? { selectedBookBySubject: metaPrefs.selectedBookBySubject } : {}),
      ...(metaPrefs.selectedWorkbookBySubject
        ? { selectedWorkbookBySubject: metaPrefs.selectedWorkbookBySubject }
        : {}),
      ...(metaPrefs.geminiUsageByDate ? { geminiUsageByDate: metaPrefs.geminiUsageByDate } : {}),
      circledWordsByBookPage: circledWords,
      aiAssistCache,
    };

    // 3. vocab_srs
    const vocabSrs = sharded
      ? this.vocabSrsData !== null
        ? this.vocabSrsData
        : localFallback.vocab_srs || m.vocab_srs || {}
      : m.vocab_srs || {};

    // 4. user_feedback
    const userFeedback = sharded
      ? this.feedbackData !== null
        ? this.feedbackData
        : localFallback.user_feedback || m.user_feedback || []
      : m.user_feedback || [];

    // 5. answer_log (assembled from loaded monthly docs + permanent model_gym_state)
    let answerLog: any[];
    if (sharded) {
      const curMonth = monthKeyFromDate(greeceTodayStr());
      if (this.answerLogByMonth.has(curMonth)) {
        answerLog = assembleAnswerLog(this.answerLogByMonth, this.modelGymOutcomes);
      } else {
        answerLog = localFallback.answer_log || m.answer_log || [];
      }
    } else {
      answerLog = m.answer_log || [];
    }

    // 6. daily_missions (archived monthly history merged under live shared_state.daily_missions + pending local projection)
    const archivedCombined: Record<string, DailyMissionRecord> = {};
    for (const monthMap of this.archivedMissionsByMonth.values()) {
      Object.assign(archivedCombined, monthMap);
    }
    const baseMissions: Record<string, DailyMissionRecord> = {
      ...archivedCombined,
      ...(m.daily_missions || {}),
    };
    const dirtyMissionDates = readDirtyMissionDates();
    for (const d of Object.keys(dirtyMissionDates)) {
      const localRec = localFallback.daily_missions?.[d];
      if (localRec) {
        const mergedRec = mergeDailyMissionMonotonic(baseMissions[d], localRec);
        if (mergedRec) baseMissions[d] = mergedRec;
      }
    }
    const effectiveDailyMissions = projectPendingMissionMutations(
      preferLocalForPending ? { ...baseMissions, ...(localFallback.daily_missions || {}) } : baseMissions
    );

    const vocabShardIds = this.manifest?.vocabShards || ['vocab_bank_0'];
    const circledShardIds = this.manifest?.circledShards || ['textbook_notes_0'];
    const curMonthKey = monthKeyFromDate(greeceTodayStr());
    const shardsHydrated = !sharded
      ? this.mainDoc !== null
      : this.mainDoc !== null &&
        vocabShardIds.every((id) => this.vocabByShard.has(id)) &&
        circledShardIds.every((id) => this.circledByShard.has(id)) &&
        this.vocabSrsData !== null &&
        this.mistakeLedgerData !== null &&
        this.answerLogByMonth.has(curMonthKey);

    const effectiveMistakeLedger = sharded
      ? this.mistakeLedgerData !== null
        ? this.mistakeLedgerData
        : localFallback.mistake_ledger
      : m.mistake_ledger || localFallback.mistake_ledger;

    const rawCompletedModules = m.completed_date_modules || localFallback.completed_date_modules || {};
    const effectiveCompletedModules = mergeCompletedModulesWithPending(rawCompletedModules).merged;

    const assembled: SharedState = {
      ...(this.manifest ? { shard_manifest: this.manifest } : {}),
      _shardsHydrated: shardsHydrated,
      unit_study_dates: m.unit_study_dates || localFallback.unit_study_dates || {},
      page_progress: m.page_progress || localFallback.page_progress || [],
      disabled_words: m.disabled_words || localFallback.disabled_words || [],
      answer_log: answerLog,
      ...(effectiveMistakeLedger ? { mistake_ledger: effectiveMistakeLedger } : {}),
      custom_vocab: customVocab,
      score: m.score !== undefined ? m.score : localFallback.score || 0,
      completed_date_modules: effectiveCompletedModules,
      skipped_date_modules: m.skipped_date_modules || localFallback.skipped_date_modules || {},
      daily_rewards_awarded: m.daily_rewards_awarded || localFallback.daily_rewards_awarded || {},
      alternative_translations: m.alternative_translations || localFallback.alternative_translations || {},
      user_feedback: userFeedback,
      daily_missions: effectiveDailyMissions,
      vocab_srs: vocabSrs,
      g3_glossa_progress: m.g3_glossa_progress ||
        localFallback.g3_glossa_progress || {
          completedLessonIds: [],
          completedUnitIds: [],
          dailyCompletedLesson: {},
        },
      textbook_preferences: textbookPreferences,
      daily_reading: m.daily_reading || localFallback.daily_reading || {},
      makeup_requests: m.makeup_requests || localFallback.makeup_requests || {},
      ...(m.weekly_report_config ? { weekly_report_config: m.weekly_report_config } : {}),
      ...(m.gold_saint_sanctuary || localFallback.gold_saint_sanctuary
        ? {
            gold_saint_sanctuary:
              (preferLocalForPending && localFallback.gold_saint_sanctuary) ||
              m.gold_saint_sanctuary ||
              localFallback.gold_saint_sanctuary,
          }
        : {}),
      practice_progress: mergePracticeProgressMaps(
        getLocalPracticeProgress(),
        m.practice_progress || {},
        effectiveCompletedModules
      ),
      ...(this.adaptiveMasteryData || localFallback.adaptive_mastery_state || m.adaptive_mastery_state
        ? {
            adaptive_mastery_state:
              (preferLocalForPending && localFallback.adaptive_mastery_state) ||
              this.adaptiveMasteryData ||
              localFallback.adaptive_mastery_state ||
              m.adaptive_mastery_state,
          }
        : {}),
    };
    return withPending(assembled);
  }

  private setStatus(status: DbConnectionStatus, err?: Error) {
    this.lastStatus = status;
    this.lastError = err;
    for (const sub of this.subscribers) {
      if (sub.onStatusChange) sub.onStatusChange(status, err);
    }
  }

  private broadcastState(next: SharedState) {
    let signature = '';
    try {
      signature = JSON.stringify(next);
    } catch {
      signature = '';
    }
    for (const sub of this.subscribers) {
      if (!signature || signature !== sub.lastSignature) {
        sub.lastSignature = signature;
        sub.onUpdate(next);
      }
    }
  }

  public getCurrentState(): SharedState {
    return this.mainArrived ? this.buildAssembledState(false) : withPending(getInitialLocalState());
  }

  /** 页面开着跨过月底零点：要换成听新月份那份，否则一直等不到「到齐」，新月份的题传不上去 */
  public followMonth() {
    if (this.active && this.manifest && !this.shardUnsubs.has(`answer_log_${monthKeyFromDate(greeceTodayStr())}`)) {
      this.syncShardListeners();
    }
  }

  /** 云端数据到齐了没有。没到齐时只记清单、不发送：此时手里是本机旧数据，发出去会盖掉云端 */
  public isHydratedFromCloud(): boolean {
    return this.mainDoc !== null && this.mainArrived && this.isCoreReady();
  }

  private emitAssembled(syncToLocalStorage: boolean) {
    const next = this.buildAssembledState(false);
    if (syncToLocalStorage) {
      persistUpdatesToLocalStorage(next);
    }
    this.broadcastState(next);
    if (this.isCoreReady()) {
      this.setStatus(this.mainFromCache ? 'connected-cache' : 'connected-server');
    } else {
      this.setStatus('connecting');
    }
  }
}

const storeHub = new ShardedStoreHub();

export const subscribeToSharedState = (
  onUpdate: (state: SharedState) => void,
  onStatusChange?: (status: DbConnectionStatus, error?: Error) => void
) => {
  return storeHub.subscribe(onUpdate, onStatusChange);
};

/** 读取当前与云端实时聚合同步的最新 SharedState（优先内存已水合云端态，绝不盲信过期 localStorage） */
export const getCurrentSharedState = (): SharedState => storeHub.getCurrentState();

const normGreekVocabDedupKey = (s: string): string =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * 安全增量追加自录生词至云端词库（防空 localStorage / 未水合旧缓存整库覆盖 1,200+ 词）：
 * 若当前尚未完成云端分片水合，先直接从 Firestore 读取现有 vocab_bank 分卷后再合并去重写入。
 */
export const appendCustomVocabSafe = async (
  newItems: any[],
  unitDatesPatch?: Record<string, string>
): Promise<{ added: number; total: number }> => {
  if (!Array.isArray(newItems) || newItems.length === 0) {
    const cur = storeHub.getCurrentState();
    return { added: 0, total: Array.isArray(cur.custom_vocab) ? cur.custom_vocab.length : 0 };
  }

  let baseVocab: any[] = [];
  let baseUnitDates: Record<string, string> = {};

  // 云端还没到齐也没关系：待存清单只记新增的这几个词，到齐后再并进去
  const cur = storeHub.getCurrentState();
  baseVocab = Array.isArray(cur.custom_vocab) ? [...cur.custom_vocab] : [];
  baseUnitDates = { ...(cur.unit_study_dates || {}) };

  const seen = new Set(
    baseVocab.map((w: any) => normGreekVocabDedupKey(w?.word_greek || '')).filter(Boolean)
  );
  const toAdd: any[] = [];
  for (const item of newItems) {
    const k = normGreekVocabDedupKey(item?.word_greek || '');
    if (!k || seen.has(k)) continue;
    seen.add(k);
    toAdd.push(item);
  }
  if (toAdd.length === 0) {
    return { added: 0, total: baseVocab.length };
  }

  const mergedVocab = [...baseVocab, ...toAdd];
  const updates: Partial<SharedState> = { custom_vocab: mergedVocab };
  if (unitDatesPatch && Object.keys(unitDatesPatch).length > 0) {
    updates.unit_study_dates = { ...baseUnitDates, ...unitDatesPatch };
  }
  await saveSharedState(updates);
  return { added: toAdd.length, total: mergedVocab.length };
};

/**
 * 孩子端「一键报错」可靠写入云端 `user_feedback_0`：
 * 1. 先拉取服务端最新队列并按 id 合并（以云端已处理状态为准，防隔夜未刷新页面把已处理项盖回 pending）；
 * 2. SDK 读写带超时保护（读 4 秒 / 写 7 秒），若 Safari/iPad 息屏唤醒后 WebChannel 挂起，
 *    自动切换带当前家庭账号 ID Token 的 Firestore REST GET + PATCH 直连兜底；
 * 3. 还是送不到，就留在待存清单里自动补传，返回 queued，由页面如实告诉孩子「先存在这台设备上」。
 */
export const saveUserFeedbackReliable = async (
  newItem: any,
  localHintList?: any[]
): Promise<{ syncedVia: 'sdk' | 'rest' | 'queued'; mergedList: any[] }> => {
  if (!newItem || typeof newItem !== 'object') {
    throw new Error('报错内容为空，请重试。');
  }
  // 先存在这台设备上：就算马上断网、刷新，孩子写的话也不会丢，之后自动补传
  stageChange('user_feedback', [], [newItem]);
  try {
    return await deliverFeedback([newItem], localHintList);
  } catch (err) {
    console.warn('报错暂时没送到，已留在待存清单:', err);
    const mergedList = mergeUserFeedbackLists(storeHub.getCurrentState().user_feedback, localHintList, newItem);
    persistUpdatesToLocalStorage({ user_feedback: mergedList });
    scheduleOutboxFlush();
    return { syncedVia: 'queued', mergedList };
  }
};

const deliverFeedback = async (
  newItems: any[],
  localHintList?: any[]
): Promise<{ syncedVia: 'sdk' | 'rest'; mergedList: any[] }> => {
  const sent = pendingEntries('user_feedback');
  const user = auth.currentUser;
  if (!user) {
    throw new Error('当前设备登录状态已失效，请刷新页面重新登录后再提交。');
  }

  const curState = storeHub.getCurrentState();
  const baseLocal = Array.isArray(localHintList) && localHintList.length > 0
    ? localHintList
    : Array.isArray(curState.user_feedback)
      ? curState.user_feedback
      : [];
  const fbRef = doc(db, COLLECTION, 'user_feedback_0');
  const nowIso = new Date().toISOString();

  const commitLocal = (mergedList: any[], result: SaveResult = 'saved') => {
    const ids = new Set(newItems.map((it) => String(it?.id)));
    settleSent('user_feedback', Object.fromEntries(Object.entries(sent).filter(([k]) => ids.has(k))), result);
    storeHub.setLocalShardOverride({ user_feedback: mergedList });
    persistUpdatesToLocalStorage({ user_feedback: mergedList });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
    }
  };

  const raceTimeout = <T,>(promise: Promise<T>, ms: number, tag: string): Promise<T> => {
    let tid: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        tid = setTimeout(() => reject(new Error(tag)), ms);
      }),
    ]).finally(() => {
      if (tid !== undefined) clearTimeout(tid);
    });
  };

  try {
    let remoteList: any[] = [];
    try {
      const snap = await raceTimeout(getDocFromServer(fbRef), 4000, 'FIRESTORE_SDK_READ_TIMEOUT');
      if (snap.exists() && Array.isArray(snap.data()?.user_feedback)) {
        remoteList = snap.data()!.user_feedback;
      }
    } catch (readErr: any) {
      if (readErr?.message === 'FIRESTORE_SDK_READ_TIMEOUT') {
        throw readErr;
      }
      // 非超时读错（如文档尚未创建），仍尝试用本地列表合并后走 SDK 写
      remoteList = baseLocal;
    }

    const merged = mergeUserFeedbackLists(remoteList, [...newItems, ...baseLocal]);
    await raceTimeout(
      trackSdkWrite('user_feedback_0', setDoc(fbRef, {
        updatedAt: nowIso,
        user_feedback: cleanJson(merged),
      })),
      7000,
      'FIRESTORE_SDK_WRITE_TIMEOUT'
    );
    commitLocal(merged);
    return { syncedVia: 'sdk', mergedList: merged };
  } catch (sdkErr: any) {
    const code = String(sdkErr?.code || '');
    if (code.includes('permission-denied') || code.includes('unauthenticated')) {
      throw new Error('当前账号没有云端写入权限，请退出后重新登录再试。');
    }
    console.warn('saveUserFeedbackReliable SDK timed out or failed, switching to REST fallback:', sdkErr);

    const token = await user.getIdToken();
    const docUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${COLLECTION}/user_feedback_0`;

    // 1. 先通过 REST GET 拉取云端最新列表，避免覆盖家长/定时任务已处理的记录
    let remoteList: any[] = baseLocal;
    const getCtrl = new AbortController();
    const getTimer = setTimeout(() => getCtrl.abort(), 6000);
    try {
      const getResp = await fetch(docUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: getCtrl.signal,
      });
      if (getResp.ok) {
        const rawDoc = await getResp.json();
        remoteList = parseUserFeedbackRestDoc(rawDoc);
      } else if (getResp.status === 404) {
        remoteList = [];
      }
    } catch {
      // GET 失败时仍用本地列表继续尝试 PATCH，不提前放弃
    } finally {
      clearTimeout(getTimer);
    }

    const merged = mergeUserFeedbackLists(remoteList, [...newItems, ...baseLocal]);
    const { fieldPaths, body } = buildUserFeedbackRestPayload(merged, nowIso);
    const qs = fieldPaths.map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`).join('&');

    const behind = sdkQueue.has('user_feedback_0');
    const patchCtrl = new AbortController();
    const patchTimer = setTimeout(() => patchCtrl.abort(), 10000);
    try {
      const patchResp = await fetch(`${docUrl}?${qs}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        signal: patchCtrl.signal,
      });
      if (!patchResp.ok) {
        if (patchResp.status === 401 || patchResp.status === 403) {
          throw new Error('云端权限验证未通过，请刷新页面重新登录后再试。');
        }
        throw new Error(`云端同步失败（HTTP ${patchResp.status}），你的留言已保留，请稍后重试。`);
      }
      commitLocal(merged, behind ? 'held' : 'saved');
      void enableNetwork(db).catch(() => {});
      return { syncedVia: 'rest', mergedList: merged };
    } catch (restErr: any) {
      if (restErr?.name === 'AbortError') {
        throw new Error('网络连接超时，你的留言还留在弹窗里，请检查网络后点重试。');
      }
      if (restErr instanceof Error && /云端|权限|网络/.test(restErr.message)) {
        throw restErr;
      }
      throw new Error('无法连接到云端服务器，你的留言还留在弹窗里，请检查网络或刷新页面后重试。');
    } finally {
      clearTimeout(patchTimer);
    }
  }
};

/**
 * 安全增量追加题目报错至云端 user_feedback_0（防未水合旧缓存覆盖历史报错队列）。
 */
export const appendUserFeedbackSafe = async (item: any): Promise<void> => {
  if (item) await saveUserFeedbackReliable(item);
};

/** 按需加载历史月份刷题日志（供家长后台翻阅上月/往期每周报告与总复习使用） */
export const loadHistoricalAnswerLogMonth = (monthKey: string): Promise<any[]> => {
  return storeHub.loadHistoricalAnswerLogMonth(monthKey);
};

/** 按需加载历史月份每日打卡与任务完整档案 */
export const loadHistoricalMissionsMonth = (
  monthKey: string
): Promise<Record<string, DailyMissionRecord>> => {
  return storeHub.loadHistoricalMissionsMonth(monthKey);
};

/** 确保 shard_manifest 已登记新的分卷 ID 或新月份（原子更新，绝不覆盖其他并发变更） */
const ensureManifestRegistered = async (patch: {
  vocabShards?: string[];
  circledShards?: string[];
  addAnswerMonth?: string;
  addMissionMonth?: string;
}) => {
  const cur = storeHub.getManifest();
  if (!cur || cur.version < 2) return;
  const needVocab =
    patch.vocabShards &&
    JSON.stringify(patch.vocabShards) !== JSON.stringify(cur.vocabShards || []);
  const needCircled =
    patch.circledShards &&
    JSON.stringify(patch.circledShards) !== JSON.stringify(cur.circledShards || []);
  const needAnsMonth =
    patch.addAnswerMonth && !(cur.activeAnswerMonths || []).includes(patch.addAnswerMonth);
  const needMisMonth =
    patch.addMissionMonth && !(cur.activeMissionMonths || []).includes(patch.addMissionMonth);
  if (!needVocab && !needCircled && !needAnsMonth && !needMisMonth) return;

  const mainRef = doc(db, COLLECTION, "shared_state");
  try {
    await racePromiseTimeout(runTransaction(db, async (tx) => {
      const snap = await tx.get(mainRef);
      if (!snap.exists()) return;
      const existing: ShardManifest = (snap.data() as SharedState).shard_manifest || {
        version: 2,
        vocabShards: ['vocab_bank_0'],
        circledShards: ['textbook_notes_0'],
        activeAnswerMonths: [],
        activeMissionMonths: [],
      };
      const nextManifest: ShardManifest = {
        ...existing,
        vocabShards: patch.vocabShards
          ? Array.from(new Set([...(existing.vocabShards || []), ...patch.vocabShards])).sort()
          : existing.vocabShards || ['vocab_bank_0'],
        circledShards: patch.circledShards
          ? Array.from(new Set([...(existing.circledShards || []), ...patch.circledShards])).sort()
          : existing.circledShards || ['textbook_notes_0'],
        activeAnswerMonths: patch.addAnswerMonth
          ? Array.from(new Set([...(existing.activeAnswerMonths || []), patch.addAnswerMonth])).sort()
          : existing.activeAnswerMonths || [],
        activeMissionMonths: patch.addMissionMonth
          ? Array.from(new Set([...(existing.activeMissionMonths || []), patch.addMissionMonth])).sort()
          : existing.activeMissionMonths || [],
      };
      tx.update(mainRef, { shard_manifest: nextManifest });
    }), 8000, 'MANIFEST_TIMEOUT');
  } catch (err) {
    console.warn("ensureManifestRegistered failed:", err);
  }
};

/**
 * 单飞合并写入队列（Single-Flight Coalescer）：
 * 根治快速连做连连看/判断题时每秒并发轰炸 276KB answer_log_YYYY_MM 导致 Firestore 写入队列积压 2+ 分钟、
 * 刷新页面后整段未发送队列被清零丢失的严重问题。
 * - 同一时刻最多只有 1 批 answer_log 在途写入；
 * - 在途期间的新作答自动合并为最新一份，前一批完成后立即补发；
 * - 仅当 model_gym_state 的 mg_* 结果签名真实变化时才写入 model_gym_state，杜绝普通模块刷题误写示范中学文档。
 */
let answerLogSyncInFlight: Promise<SaveResult> | null = null;
/** 上一批没存上的错题账改动，下一批一起补 */
let unsentMistakes: Record<string, MistakeLedgerEntry> = {};
/** 按月份排队：跨零点时，新月份的那批不能把上个月还没发的那批挤掉 */
const queuedAnswerLogs = new Map<string, {
  entries: any[];
  today: string;
  baseMistakeLedger: Record<string, MistakeLedgerEntry> | null;
  restOnly: boolean;
}>();

const enqueueAnswerLogCloudSync = (
  entries: any[],
  today: string,
  baseMistakeLedger: Record<string, MistakeLedgerEntry> | null,
  restOnly = false
): Promise<SaveResult> => {
  queuedAnswerLogs.set(monthKeyFromDate(today), { entries, today, baseMistakeLedger, restOnly });
  if (answerLogSyncInFlight) return answerLogSyncInFlight;

  const drain = async (): Promise<SaveResult> => {
    /** 每个月份最后一批存上了没有；有一个没存上就都先不划掉 */
    const results = new Map<string, SaveResult>();
    try {
      while (queuedAnswerLogs.size > 0) {
        const [curMonth, batch] = [...queuedAnswerLogs][0];
        queuedAnswerLogs.delete(curMonth);
        const { byMonth, mgOutcomes, mistakesPatch } = groupAnswerLogByMonth(
          batch.entries,
          batch.today,
          batch.baseMistakeLedger
        );
        const nowIso = new Date().toISOString();
        const batchWrites: Array<Promise<SaveResult>> = [];
        const { restOnly } = batch;

        // 这里只整份写当月。更早的月份不一定读全了，由 flushLateAnswers 先读再并进去
        const monthEntries = byMonth[curMonth];
        if (monthEntries) {
          batchWrites.push(
            setDocWithRestFallback(
              `answer_log_${curMonth}`,
              { month: curMonth, updatedAt: nowIso, entries: cleanJson(monthEntries) },
              { restOnly }
            )
          );
          void ensureManifestRegistered({ addAnswerMonth: curMonth });
        }
        const mistakes = { ...unsentMistakes, ...mistakesPatch };
        if (Object.keys(mistakes).length > 0) {
          unsentMistakes = mistakes;
          batchWrites.push(
            setDocWithRestFallback(
              'answer_log_mistakes',
              { updatedAt: nowIso, mistakes: cleanJson(mistakes) },
              { restOnly, mergeField: 'mistakes' }
            ).then((sent) => {
              if (sent) {
                unsentMistakes = Object.fromEntries(
                  Object.entries(unsentMistakes).filter(([mk, v]) => mistakes[mk] !== v)
                );
              }
              return sent;
            })
          );
        }
        if (Object.keys(mgOutcomes).length > 0) {
          const nextMgSig = computeMgOutcomesSig(mgOutcomes);
          if (nextMgSig && nextMgSig !== lastSyncedMgOutcomesSig) {
            batchWrites.push(
              setDocWithRestFallback(
                'model_gym_state',
                { updatedAt: nowIso, outcomes: cleanJson(mgOutcomes) },
                { restOnly, mergeField: 'outcomes' }
              ).then((sent) => {
                if (sent) lastSyncedMgOutcomesSig = nextMgSig;
                return sent;
              })
            );
          }
        }
        results.set(curMonth, combineResults(await Promise.all(batchWrites)));
      }
    } catch (err) {
      results.set('error', false);
      console.error("enqueueAnswerLogCloudSync failed:", err);
    } finally {
      answerLogSyncInFlight = null;
    }
    return combineResults([...results.values()]);
  };

  answerLogSyncInFlight = drain();
  return answerLogSyncInFlight;
};

/**
 * 把几条做题记录并进上个月那份：先读到云端的，再只补这几条，绝不拿本机的整份去盖。
 * 读不到就什么也不写，返回 false，下次再补。读和写之间别的设备改过，也不会写下去。
 */
const mergeIntoAnswerMonth = async (mk: string, entries: any[], restOnly: boolean): Promise<SaveResult> => {
  const docId = `answer_log_${mk}`;
  const behind = sdkQueue.has(docId); // 跨零点前排队的旧整份还没发完，等它发出来会盖掉这次的
  /** 云端已经都有了就不用写 */
  const plan = (data: any) => {
    const server: any[] = Array.isArray(data?.entries) ? data.entries : [];
    const merged = cleanJson(mergeAnswerEntries(server, entries)) as any[];
    return { merged, changed: stable(merged) !== stable(server) };
  };
  const body = (merged: any[]) => ({ month: mk, updatedAt: new Date().toISOString(), entries: merged });

  const viaSdk = () =>
    racePromiseTimeout(
      runTransaction(db, async (tx) => {
        const ref = doc(db, COLLECTION, docId);
        const snap = await tx.get(ref);
        const next = plan(snap.exists() ? snap.data() : null);
        if (next.changed) tx.set(ref, body(next.merged));
        return next;
      }),
      8000,
      'ANSWER_MONTH_TIMEOUT'
    );
  const viaRest = async () => {
    const got = await restFetch(docId, { method: 'GET' });
    if (!got.ok && got.status !== 404) return null;
    const raw = got.ok ? await got.json() : null;
    const next = plan(raw && fromFirestoreRestValue({ mapValue: { fields: raw.fields || {} } }));
    if (!next.changed) return next;
    const payload = buildRestPatchPayload(Object.entries(body(next.merged)).map(([k, v]) => [[k], v]));
    const qs = [
      ...payload.fieldPaths.map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`),
      raw ? `currentDocument.updateTime=${encodeURIComponent(raw.updateTime)}` : 'currentDocument.exists=false',
    ].join('&');
    const put = await restFetch(`${docId}?${qs}`, { method: 'PATCH', body: JSON.stringify(payload.body) });
    return put.ok ? next : null;
  };

  let done: ReturnType<typeof plan> | null = null;
  try {
    done = restOnly ? await viaRest() : await viaSdk().catch(viaRest);
  } catch (err) {
    console.warn(`上个月的做题记录 ${docId} 这次没存上，先留在清单里:`, err);
  }
  if (!done) return false;
  storeHub.adoptAnswerMonth(mk, done.merged);
  void ensureManifestRegistered({ addAnswerMonth: mk });
  return behind ? 'held' : 'saved';
};

/** 清单里属于上个月、又还在 7 天内的做题记录（更早的只进错题本，流水照旧不留） */
const lateAnswers = (today: string): ReturnType<typeof pendingEntries> => {
  const cutoff = shiftDateKey(today, -(PROCESS_RETENTION_DAYS - 1));
  return Object.fromEntries(
    Object.entries(pendingEntries('answer_log')).filter(
      ([, e]) => e.v?.d >= cutoff && monthKeyFromDate(e.v.d) < monthKeyFromDate(today)
    )
  );
};

let lateAnswersInFlight: Promise<void> | null = null;
/** 补存上个月的题。和当月的分开存、分开划掉：上个月那份读不到，不耽误当月的 */
const flushLateAnswers = (late: ReturnType<typeof pendingEntries>, restOnly: boolean): Promise<void> => {
  lateAnswersInFlight ??= (async () => {
    for (const mk of new Set(Object.values(late).map((e) => monthKeyFromDate(e.v.d)))) {
      const part = Object.fromEntries(Object.entries(late).filter(([, e]) => monthKeyFromDate(e.v.d) === mk));
      settleSent('answer_log', part, await mergeIntoAnswerMonth(mk, Object.values(part).map((e) => e.v), restOnly));
    }
  })().finally(() => {
    lateAnswersInFlight = null;
  });
  return lateAnswersInFlight;
};

export const saveSharedState = async (updates: Partial<SharedState>): Promise<void> => {
  const today = greeceTodayStr();
  const normalizedUpdates: Partial<SharedState> = { ...updates };
  if (normalizedUpdates.textbook_preferences?.aiAssistCache) {
    normalizedUpdates.textbook_preferences = {
      ...normalizedUpdates.textbook_preferences,
      aiAssistCache: compactAiAssistCache(
        normalizedUpdates.textbook_preferences.aiAssistCache,
        today
      ),
    };
  }

  // 在本地覆盖更新 mistakeLedgerData 之前先拍一份快照，供 answer_log_mistakes 精准识别新错题增量
  const preOverrideMistakeLedger = storeHub.getMistakeLedger();

  // 0. 先把改动记进待存清单（云端确认后才划掉），再把清单里其他没存上的一起带上
  stageUpdates(normalizedUpdates);

  // 1. 同步立即更新内存分片与 localStorage，确保 0ms 响应且刷新/切后台不丢
  storeHub.setLocalShardOverride(normalizedUpdates);
  persistUpdatesToLocalStorage(normalizedUpdates);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
  }

  storeHub.followMonth();
  // 云端数据还没到齐：进度已记进清单，到齐后自动补传；其余设置类内容等它到齐再发
  if (!storeHub.isHydratedFromCloud()) {
    scheduleOutboxFlush(3000);
    const { textbook_preferences: prefs, ...rest } = normalizedUpdates;
    const others: Partial<SharedState> = Object.fromEntries(Object.entries(rest).filter(([k]) => !SPECS[k]));
    if (prefs) {
      const { circledWordsByBookPage: _staged, ...meta } = prefs;
      if (Object.keys(meta).length > 0) others.textbook_preferences = meta;
    }
    if (Object.keys(others).length === 0) return;
    for (let i = 0; i < 20 && !storeHub.isHydratedFromCloud(); i++) await new Promise((r) => setTimeout(r, 500));
    if (storeHub.isHydratedFromCloud()) await writeFieldsToCloud(others, preOverrideMistakeLedger, false);
    return;
  }
  await writeFieldsToCloud(normalizedUpdates, preOverrideMistakeLedger, false);
  scheduleOutboxFlush();
};

/** 把这次改动记进待存清单，并把清单里同一字段其他没存上的内容并进要发送的数据 */
const stageUpdates = (updates: Partial<SharedState>) => {
  const prev = storeHub.getCurrentState() as Record<string, any>;
  const u = updates as Record<string, any>;
  for (const [key, val] of Object.entries(u)) {
    if (val === undefined || !SPECS[key]) continue;
    let next = val;
    let before = prev[key];
    if (key === 'answer_log') {
      // 云端只留 7 天流水；更早的旧缓存不进清单，免得倒灌回去
      const cutoff = shiftDateKey(greeceTodayStr(), -(PROCESS_RETENTION_DAYS - 1));
      const recent = (list: any) => (Array.isArray(list) ? list.filter((e) => e?.d >= cutoff) : []);
      next = recent(val);
      before = recent(before);
    } else if (key === 'adaptive_mastery_state') {
      next = compactAdaptiveMasteryState(val);
      before = before && compactAdaptiveMasteryState(before);
    }
    stageChange(key, before, next);
    u[key] = applyPending(key, val);
  }
  const circled = updates.textbook_preferences?.circledWordsByBookPage;
  if (circled !== undefined) {
    stageChange('circled_words', prev.textbook_preferences?.circledWordsByBookPage, circled);
    updates.textbook_preferences = {
      ...updates.textbook_preferences,
      circledWordsByBookPage: applyPending('circled_words', circled),
    };
  }
};

/** 做完一题立刻记进清单，不等 2.5 秒后的那次集中保存 */
export const stageAnswerLogEntry = (entry: any) => stageChange('answer_log', [], [entry]);

/** 做题断点：把清单里的逐条发出去，互不覆盖 */
const writePracticeProgress = async (restOnly = false, timeoutMs = 6000): Promise<void> => {
  const sent = pendingEntries('practice_progress');
  const patch = Object.fromEntries(
    Object.entries(sent).map(([k, e]) => [`practice_progress.${splitKey(k).join('.')}`, e.del ? FIELD_DELETE : e.v])
  );
  if (Object.keys(patch).length === 0 || !storeHub.isHydratedFromCloud()) return;
  settleSent('practice_progress', sent, await updateDocWithRestFallback('shared_state', patch, timeoutMs, restOnly));
};

// ── 自动补传：没存上的隔 15、30、60、120 秒重试；恢复联网、切回页面时立刻重试 ──
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushAt = 0;
let flushing = false;
let flushTries = 0;

const hasUnsaved = (): boolean => pendingFields().length > 0 || Object.keys(readDirtyMissionDates()).length > 0;

function scheduleOutboxFlush(delayMs = Math.min(15000 * 2 ** flushTries, 120000)) {
  if (!hasUnsaved()) return;
  const at = Date.now() + delayMs;
  if (flushTimer) {
    if (flushAt <= at) return;
    clearTimeout(flushTimer);
  }
  flushAt = at;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushOutbox();
  }, delayMs);
}

/** 立即补传所有没存上的内容 */
export const flushOutbox = async (): Promise<void> => {
  if (flushing) return;
  storeHub.followMonth();
  if (!storeHub.isHydratedFromCloud()) {
    scheduleOutboxFlush(5000);
    return;
  }
  flushing = true;
  try {
    const restOnly = sdkTimedOut;
    storeHub.resyncDirtyMissions(undefined, true);
    const state = storeHub.getCurrentState() as Record<string, any>;
    const updates: Record<string, any> = {};
    const jobs: Array<Promise<any>> = [];
    for (const f of pendingFields()) {
      if (f === 'practice_progress') jobs.push(writePracticeProgress(restOnly));
      else if (f === 'circled_words') {
        updates.textbook_preferences = { circledWordsByBookPage: state.textbook_preferences?.circledWordsByBookPage || {} };
      } else if (f === 'user_feedback') {
        const items = Object.values(pendingEntries(f)).map((e) => e.v);
        // 孩子新提的报错要先和云端合并再写，免得盖掉家长刚处理完的
        if (items.every((it) => it?.status === 'pending')) jobs.push(deliverFeedback(items));
        else updates[f] = state[f];
      } else if (f === 'daily_reading') {
        updates[f] = applyPending(f, {});
      } else updates[f] = state[f];
    }
    if (Object.keys(updates).length > 0) {
      jobs.push(writeFieldsToCloud(updates as Partial<SharedState>, storeHub.getMistakeLedger(), restOnly));
    }
    await Promise.allSettled(jobs);
  } finally {
    flushing = false;
    flushTries = hasUnsaved() ? flushTries + 1 : 0;
    scheduleOutboxFlush();
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    flushTries = 0;
    scheduleOutboxFlush(500);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      flushTries = 0;
      scheduleOutboxFlush(500);
    }
  });
}

/** 没存上的进度是不是都已写进这台设备；否则一刷新就没了 */
export const isPendingSafeOnDevice = (): boolean => isStorageOk() && dirtyMissionsInMemory === null;

/** 给页面提示用：超过这么久还没存上云端的有哪些 */
export const unsavedLabels = (olderThanMs: number): string[] => {
  const labels = pendingSummary(olderThanMs);
  const now = Date.now();
  if (!labels.includes(SPECS.daily_missions.label) && Object.values(readDirtyMissionDates()).some((t) => now - t >= olderThanMs)) {
    labels.unshift(SPECS.daily_missions.label);
  }
  return labels;
};

const writeFieldsToCloud = async (
  updates: Partial<SharedState>,
  baseMistakeLedger: Record<string, MistakeLedgerEntry> | null,
  restOnly: boolean
): Promise<void> => {
  const mainRef = doc(db, COLLECTION, "shared_state");
  const today = greeceTodayStr();

  // 分仓模式（v2.36.0+）：将大体积字段精准路由到独立 1 MiB 分片仓，彻底解除单文档上限！
  if (storeHub.isShardedMode()) {
    const writes: Array<Promise<any>> = [];
    /** 这个字段的几份写入全部成功，才从待存清单里划掉当时发出去的那几条 */
    const track = (field: string, parts: Array<Promise<SaveResult>>, sent = pendingEntries(field)) => {
      writes.push(
        Promise.all(parts).then((results) => settleSent(field, sent, combineResults(results)))
      );
    };
    const mainPatch: Record<string, any> = {};

    for (const [key, val] of Object.entries(updates)) {
      if (val === undefined) continue;

      if (key === 'custom_vocab' && Array.isArray(val)) {
        const chunks = splitVocabIntoShards(val);
        const nowIso = new Date().toISOString();
        const activeIds = new Set(chunks.map((c) => c.shardId));
        const parts: Array<Promise<SaveResult>> = [];
        for (const ch of chunks) {
          parts.push(
            setDocWithRestFallback(
              ch.shardId,
              { shardIndex: ch.shardIndex, updatedAt: nowIso, words: cleanJson(ch.words) },
              { restOnly }
            )
          );
        }
        // 若删词导致总词数退回更少分卷，清空尾部多余分卷，防止被删词幽灵复活
        for (const oldId of storeHub.getManifest()?.vocabShards || []) {
          if (!activeIds.has(oldId)) {
            const idx = Number(oldId.replace('vocab_bank_', '')) || 0;
            parts.push(
              setDocWithRestFallback(oldId, { shardIndex: idx, updatedAt: nowIso, words: [] }, { restOnly })
            );
          }
        }
        track('custom_vocab', parts);
        writes.push(ensureManifestRegistered({ vocabShards: chunks.map((c) => c.shardId) }));
      } else if (key === 'vocab_srs') {
        track('vocab_srs', [
          setDocWithRestFallback(
            'textbook_notes_srs',
            { updatedAt: new Date().toISOString(), vocab_srs: cleanJson(val) },
            { restOnly }
          ),
        ]);
      } else if (key === 'adaptive_mastery_state' && val) {
        const compacted = compactAdaptiveMasteryState(val as AdaptiveMasteryState);
        if (compacted) {
          track('adaptive_mastery_state', [
            setDocWithRestFallback(
              'model_gym_mastery',
              { updatedAt: new Date().toISOString(), state: cleanJson(compacted) },
              { restOnly }
            ),
          ]);
        }
      } else if (key === 'user_feedback') {
        track('user_feedback', [
          setDocWithRestFallback(
            'user_feedback_0',
            { updatedAt: new Date().toISOString(), user_feedback: cleanJson(compactUserFeedbackList(val as any[])) },
            { restOnly }
          ),
        ]);
      } else if (key === 'answer_log' && Array.isArray(val)) {
        const late = lateAnswers(today);
        const current = Object.fromEntries(Object.entries(pendingEntries('answer_log')).filter(([k]) => !late[k]));
        const saved = enqueueAnswerLogCloudSync(val, today, baseMistakeLedger, restOnly);
        track('answer_log', [saved], current);
        // 错题本先记上，再补上个月的流水，两样都成了才划掉
        if (Object.keys(late).length > 0) writes.push(saved.then((ok) => (ok ? flushLateAnswers(late, restOnly) : undefined)));
      } else if (key === 'textbook_preferences' && val && typeof val === 'object') {
        const prefs = val as TextbookPreferencesState;
        const nowIso = new Date().toISOString();
        if (prefs.circledWordsByBookPage !== undefined) {
          const chunks = splitCircledIntoShards(prefs.circledWordsByBookPage);
          const activeIds = new Set(chunks.map((c) => c.shardId));
          const parts: Array<Promise<SaveResult>> = [];
          for (const ch of chunks) {
            parts.push(
              setDocWithRestFallback(
                ch.shardId,
                {
                  shardIndex: ch.shardIndex,
                  updatedAt: nowIso,
                  circledWordsByBookPage: cleanJson(ch.circledWordsByBookPage),
                },
                { restOnly }
              )
            );
          }
          for (const oldId of storeHub.getManifest()?.circledShards || []) {
            if (!activeIds.has(oldId)) {
              const idx = Number(oldId.replace('textbook_notes_', '')) || 0;
              parts.push(
                setDocWithRestFallback(
                  oldId,
                  { shardIndex: idx, updatedAt: nowIso, circledWordsByBookPage: {} },
                  { restOnly }
                )
              );
            }
          }
          track('circled_words', parts);
          writes.push(ensureManifestRegistered({ circledShards: chunks.map((c) => c.shardId) }));
        }
        if (prefs.aiAssistCache !== undefined) {
          writes.push(
            setDocWithRestFallback(
              'ai_cache_current',
              { updatedAt: nowIso, aiAssistCache: cleanJson(prefs.aiAssistCache) },
              { restOnly }
            )
          );
        }
        // 仅轻量元数据留在 shared_state（点路径更新，绝不把大缓存写回主文档）
        if (prefs.selectedBookBySubject !== undefined) {
          mainPatch['textbook_preferences.selectedBookBySubject'] = cleanJson(
            prefs.selectedBookBySubject
          );
        }
        if (prefs.selectedWorkbookBySubject !== undefined) {
          mainPatch['textbook_preferences.selectedWorkbookBySubject'] = cleanJson(
            prefs.selectedWorkbookBySubject
          );
        }
        if (prefs.geminiUsageByDate !== undefined) {
          mainPatch['textbook_preferences.geminiUsageByDate'] = cleanJson(prefs.geminiUsageByDate);
        }
      } else if (key === 'daily_reading' && val && typeof val === 'object') {
        // 一篇一篇写，另一台设备写的记录不会被整份覆盖
        for (const [id, rec] of Object.entries(val)) mainPatch[`daily_reading.${id}`] = cleanJson(rec);
      } else if (key === 'makeup_requests' && val && typeof val === 'object') {
        // 按日期逐条点路径更新，避免多设备并发修改不同日期互相覆盖
        for (const [dateKey, rec] of Object.entries(val)) mainPatch[`makeup_requests.${dateKey}`] = cleanJson(rec);
      } else {
        mainPatch[key] = cleanJson(val);
      }
    }

    if (Object.keys(mainPatch).length > 0) {
      const sent = MAIN_DOC_FIELDS.filter((f) => f in updates).map((f) => [f, pendingEntries(f)] as const);
      writes.push(
        updateDocWithRestFallback('shared_state', mainPatch, 8000, restOnly).then((ok) => {
          for (const [f, entries] of sent) settleSent(f, entries, ok);
        })
      );
    }

    try {
      await Promise.all(writes);
    } catch (err) {
      console.error("Error updating sharded Firestore docs:", err);
    }
    return;
  }

  // 兼容未迁移旧库（单文档回退路径；同样对 daily_reading / makeup_requests 使用点路径，绝不整表覆盖已有日期）
  const fallbackPatch: Record<string, any> = {};
  for (const [key, val] of Object.entries(updates)) {
    if (val === undefined) continue;
    if (key === 'daily_reading' && val && typeof val === 'object') {
      for (const [id, rec] of Object.entries(val)) fallbackPatch[`daily_reading.${id}`] = cleanJson(rec);
    } else if (key === 'makeup_requests' && val && typeof val === 'object') {
      for (const [dateKey, rec] of Object.entries(val)) fallbackPatch[`makeup_requests.${dateKey}`] = cleanJson(rec);
    } else {
      fallbackPatch[key] = cleanJson(val);
    }
  }
  try {
    await updateDoc(mainRef, fallbackPatch);
  } catch (err: any) {
    if (err?.code === "not-found") {
      try {
        const snapshot = await getDoc(mainRef);
        if (!snapshot.exists()) {
          const fullState = { ...getInitialLocalState(), ...updates };
          await setDoc(mainRef, fullState);
          return;
        }
      } catch (innerErr) {
        console.error("Error creating Firestore doc:", innerErr);
      }
    }
    console.error("Error updating Firestore:", err);
  }
};

/**
 * 补卡申请 / 家长审批专用云端写入：
 * 1. 始终使用点路径更新 `makeup_requests.<YYYY-MM-DD>`，绝不覆盖其它日期；
 * 2. SDK `updateDoc` 设 8 秒超时，若浏览器 WebChannel 卡死（页面显示「同步中…」），自动切到带登录凭证的 Firestore REST PATCH 直连兜底；
 * 3. 若未登录、无权限或真断网，明确抛出可读错误，不再静默吞错或无限转圈。
 */
export const saveMakeupRequestsPatch = async (
  patch: MakeupCheckInMap
): Promise<{ syncedVia: 'sdk' | 'rest' }> => {
  const entries = Object.entries(patch || {}).filter(([, v]) => Boolean(v));
  if (entries.length === 0) return { syncedVia: 'sdk' };

  const user = auth.currentUser;
  if (!user) {
    throw new Error('当前设备登录状态已失效，请刷新页面重新登录后再提交。');
  }

  // 立即更新本地缓存，保证 0ms 响应
  storeHub.setLocalShardOverride({ makeup_requests: patch });
  persistUpdatesToLocalStorage({ makeup_requests: patch });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
  }

  const mainRef = doc(db, COLLECTION, "shared_state");
  const dotPatch: Record<string, any> = {};
  for (const [dateKey, rec] of entries) {
    dotPatch[`makeup_requests.${dateKey}`] = cleanJson(rec);
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      updateDoc(mainRef, dotPatch),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('FIRESTORE_SDK_TIMEOUT')), 8000);
      }),
    ]);
    return { syncedVia: 'sdk' };
  } catch (sdkErr: any) {
    const code = String(sdkErr?.code || '');
    if (code.includes('permission-denied') || code.includes('unauthenticated')) {
      throw new Error('当前账号没有云端写入权限，请退出后重新登录再试。');
    }
    console.warn('saveMakeupRequestsPatch SDK timed out or failed, trying REST fallback:', sdkErr);

    // WebChannel 卡死时直接用当前家庭账号 ID Token 走标准 HTTPS REST PATCH（同样受 firestore.rules 保护）
    const { fieldPaths, body } = buildMakeupRestPatchPayload(patch);
    if (fieldPaths.length === 0) {
      throw new Error('所选补卡日期无效，请重新选择后再提交。');
    }

    const token = await user.getIdToken();
    const qs = fieldPaths.map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`).join('&');
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${COLLECTION}/shared_state?${qs}`;

    const ctrl = new AbortController();
    const restTimer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const resp = await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          throw new Error('云端权限验证未通过，请刷新页面重新登录后再试。');
        }
        throw new Error(`云端同步失败（HTTP ${resp.status}），请检查网络后重试。`);
      }
      // 顺带唤醒 Firestore 实时连接并拉取最新状态
      void enableNetwork(db).catch(() => {});
      void refreshSharedStateFromServer();
      return { syncedVia: 'rest' };
    } catch (restErr: any) {
      if (restErr?.name === 'AbortError') {
        throw new Error('网络连接超时，请检查这台设备的网络或换浏览器重试。');
      }
      if (restErr instanceof Error && /云端|权限|网络/.test(restErr.message)) {
        throw restErr;
      }
      throw new Error('无法连接到云端服务器，请检查网络连接或刷新页面后重试。');
    } finally {
      clearTimeout(restTimer);
    }
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
};

/**
 * 主动向 Firestore 服务端拉取一次最新共享状态（用于 iPad 锁屏唤醒 / 切回前台时立即对齐跨设备计时状态）。
 */
export const refreshSharedStateFromServer = async (): Promise<SharedState | null> => {
  const docRef = doc(db, COLLECTION, "shared_state");
  try {
    void enableNetwork(db).catch(() => {});
    const snapshot = await racePromiseTimeout(
      getDocFromServer(docRef).catch(() => getDoc(docRef)),
      8000,
      'REFRESH_TIMEOUT'
    );
    if (!snapshot.exists()) return null;
    const data = snapshot.data() as SharedState;
    storeHub.updateMainFromServerFetch(data);
    return getInitialLocalState();
  } catch (err) {
    console.warn("refreshSharedStateFromServer failed:", err);
    return null;
  }
};

/** 将某日已落盘任务异步防抖镜像到 missions_YYYY_MM，并自动剥离同月内超过 7 天的过程流水（几点到几点/绿勾/作答明细） */
const scheduleMissionArchiveMirror = (dateStr: string, rec: DailyMissionRecord) => {
  if (!storeHub.isShardedMode()) return;
  const mk = monthKeyFromDate(dateStr);
  if (!mk) return;
  const prevTimer = missionArchiveTimers.get(dateStr);
  if (prevTimer) clearTimeout(prevTimer);
  const timer = setTimeout(() => {
    missionArchiveTimers.delete(dateStr);
    const retentionCutoff = shiftDateKey(dateStr, -(PROCESS_RETENTION_DAYS - 1));
    const docId = `missions_${mk}`;
    const docRef = doc(db, COLLECTION, docId);
    const cleanRec = cleanJson(rec);
    void racePromiseTimeout(getDoc(docRef), 6000, 'MIRROR_GET_TIMEOUT')
      .then((snap) => {
        const existing =
          snap.exists() && snap.data()?.missions && typeof snap.data()?.missions === 'object'
            ? (snap.data()!.missions as Record<string, DailyMissionRecord>)
            : {};
        const nextMissions: Record<string, DailyMissionRecord> = {};
        for (const [d, oldRec] of Object.entries(existing)) {
          if (!oldRec) continue;
          nextMissions[d] = d < retentionCutoff ? slimExpiredMissionRecord(oldRec) : oldRec;
        }
        nextMissions[dateStr] = cleanRec;
        return racePromiseTimeout(
          setDoc(docRef, {
            month: mk,
            updatedAt: new Date().toISOString(),
            missions: nextMissions,
          }),
          6000,
          'MIRROR_SET_TIMEOUT'
        );
      })
      .then(() => ensureManifestRegistered({ addMissionMonth: mk }))
      .catch(async (err) => {
        console.warn(`Mirror ${docId} SDK failed/timed out, trying REST PATCH fallback:`, err);
        await restPatchFirestoreDoc(docId, [
          [['month'], mk],
          [['updatedAt'], new Date().toISOString()],
          [['missions', dateStr], cleanRec],
        ]);
      });
  }, 1200);
  missionArchiveTimers.set(dateStr, timer);
};

const drainMissionMutationQueue = async (dateStr: string): Promise<void> => {
  if (drainingMissionDates.has(dateStr)) return;
  drainingMissionDates.add(dateStr);
  const docRef = doc(db, COLLECTION, "shared_state");

  try {
    while (true) {
      const currentQueue = pendingMissionMutationsByDate.get(dateStr);
      if (!currentQueue || currentQueue.length === 0) break;

      const batch = [...currentQueue];
      const batchLastId = batch[batch.length - 1].id;

      let committedRec: DailyMissionRecord;
      let prevServerJson = '';
      let saved = false;
      let abandoned = false;
      try {
        committedRec = await racePromiseTimeout(
          runTransaction(db, async (tx) => {
            const snap = await tx.get(docRef);
            // 已超时改走直连的旧事务不许再迟到写入，否则同一批改动会执行两遍
            if (abandoned) throw new Error('MISSION_TX_ABANDONED');
            // 计时一律按他点下去的那一刻算（enqueuedAtMs），云端存得慢不能算进学习时间
            if (!snap.exists()) {
              prevServerJson = '';
              let cur = confirmedMissionBaseByDate.get(dateStr) || batch[0].createFallback(dateStr);
              for (const item of batch) {
                cur = sanitizeMissionRecord(item.mutator(cur, item.enqueuedAtMs));
              }
              const nextMissions = {
                ...(getInitialLocalState().daily_missions || {}),
                [dateStr]: cur,
              };
              tx.set(docRef, { ...getInitialLocalState(), daily_missions: nextMissions });
              return cur;
            }

            const data = snap.data() as SharedState;
            const serverMissions = (data.daily_missions || {}) as Record<string, DailyMissionRecord>;
            prevServerJson = serverMissions[dateStr]
              ? stable(serverMissions[dateStr])
              : '';
            let cur: DailyMissionRecord = serverMissions[dateStr]
              ? sanitizeMissionRecord(serverMissions[dateStr])
              : batch[0].createFallback(dateStr);
            for (const item of batch) {
              cur = sanitizeMissionRecord(item.mutator(cur, item.enqueuedAtMs));
            }

            const txPatch: Record<string, any> = {
              [`daily_missions.${dateStr}`]: cur,
            };

            // 分仓模式下，自动将 shared_state 中超过 14 天的已归档任务清理出主文档（全量永久保留在 missions_YYYY_MM）
            if (data.shard_manifest?.version && data.shard_manifest.version >= 2) {
              const hotCutoff = shiftDateKey(dateStr, -(ACTIVE_HOT_MISSIONS_DAYS - 1));
              const archivedMonths = new Set(data.shard_manifest.activeMissionMonths || []);
              for (const oldDate of Object.keys(serverMissions)) {
                if (oldDate === dateStr || oldDate >= hotCutoff) continue;
                const mk = monthKeyFromDate(oldDate);
                if (mk && archivedMonths.has(mk)) {
                  txPatch[`daily_missions.${oldDate}`] = deleteField();
                }
              }
            }

            tx.update(docRef, txPatch);
            return cur;
          }),
          8000,
          'FIRESTORE_MISSION_TX_TIMEOUT'
        );
        saved = true;
        // 事务不排队，可能抢在之前卡住的旧写入前面
        settleMission(dateStr, committedRec, queuedMissionMarks.get(dateStr) || []);
      } catch (err) {
        abandoned = true;
        console.warn("mutateMissionTimersAtomic transaction timed out or failed, trying updateDoc/REST fallback:", err);
        let fallbackCur =
          confirmedMissionBaseByDate.get(dateStr) ||
          getInitialLocalState().daily_missions?.[dateStr] ||
          batch[0].createFallback(dateStr);
        for (const item of batch) {
          fallbackCur = sanitizeMissionRecord(item.mutator(fallbackCur, item.enqueuedAtMs));
        }
        committedRec = fallbackCur;
        saved = await saveMissionRecord(dateStr, committedRec, 6000);
        if (!saved) {
          console.error("mutateMissionTimersAtomic fallback updateDoc & REST both failed");
        }
      }

      confirmedMissionBaseByDate.set(dateStr, committedRec);
      const latestQueue = pendingMissionMutationsByDate.get(dateStr) || [];
      const remaining = latestQueue.filter((m) => m.id > batchLastId);
      if (remaining.length > 0) {
        pendingMissionMutationsByDate.set(dateStr, remaining);
      } else {
        pendingMissionMutationsByDate.delete(dateStr);
      }

      if (saved) {
        if (remaining.length === 0) {
          clearMissionDateDirty(dateStr);
        }
        unconfirmedRejectedMissionByDate.delete(dateStr);
        const recJson = stable(committedRec);
        if (recJson !== prevServerJson) {
          recentlyCommittedMissionByDate.set(dateStr, {
            rec: sanitizeMissionRecord(committedRec),
            recJson,
            prevServerJson,
            committedAtMs: Date.now(),
          });
        }
        storeHub.applyCommittedMission(dateStr, committedRec);
        scheduleMissionArchiveMirror(dateStr, committedRec);
      } else {
        unconfirmedRejectedMissionByDate.set(dateStr, committedRec);
        scheduleOutboxFlush();
      }

      const latestLocalMissions = getInitialLocalState().daily_missions || {};
      const syncedAll = projectPendingMissionMutations({
        ...latestLocalMissions,
        [dateStr]: committedRec,
      });
      persistUpdatesToLocalStorage({ daily_missions: syncedAll });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
      }

      const finalRecForCallers = syncedAll[dateStr] || committedRec;
      for (const item of batch) {
        item.resolve(finalRecForCallers);
      }
    }
  } finally {
    drainingMissionDates.delete(dateStr);
  }
};

/**
 * 跨设备串行原子每日任务更新（Firestore Transaction + 本地排队合并投影 + 刷新防丢护栏 + REST 兜底）：
 * 所有对 `daily_missions.<dateStr>` 的写入（清单勾选、区块日志、科目动作标签、计时器启停/完成/重置、步骤推进）
 * 统一经由此队列串行提交，本地 0ms 乐观生效且绝不被中途快照、卡死连接或刷新页面冲回旧状态。
 */
export const mutateMissionTimersAtomic = async (
  dateStr: string,
  createFallback: (d: string) => DailyMissionRecord,
  mutator: (prev: DailyMissionRecord, nowMs: number) => DailyMissionRecord
): Promise<DailyMissionRecord> => {
  const enqueuedAtMs = Date.now();
  const localBefore = getInitialLocalState();
  const existingQueue = pendingMissionMutationsByDate.get(dateStr) || [];

  if (existingQueue.length === 0 && !confirmedMissionBaseByDate.has(dateStr)) {
    const seed = localBefore.daily_missions?.[dateStr] || createFallback(dateStr);
    confirmedMissionBaseByDate.set(dateStr, sanitizeMissionRecord(seed));
  }

  let resolvePromise!: (rec: DailyMissionRecord) => void;
  const donePromise = new Promise<DailyMissionRecord>((res) => {
    resolvePromise = res;
  });

  const entry: PendingMissionMutation = {
    id: nextMissionMutationId++,
    createFallback,
    mutator,
    enqueuedAtMs,
    resolve: resolvePromise,
  };
  pendingMissionMutationsByDate.set(dateStr, [...existingQueue, entry]);

  const baseRec =
    confirmedMissionBaseByDate.get(dateStr) ||
    localBefore.daily_missions?.[dateStr] ||
    createFallback(dateStr);
  const optimisticAll = projectPendingMissionMutations({
    ...(localBefore.daily_missions || {}),
    [dateStr]: baseRec,
  });
  markMissionDateDirty(dateStr);
  persistUpdatesToLocalStorage({ daily_missions: optimisticAll });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
  }

  void drainMissionMutationQueue(dateStr);
  return donePromise;
};

/**
 * 跨设备原子每日积分结算（Firestore Transaction）：
 * 在云端最新快照上核算尚未入账的每日里程碑与 Combo 倍率加奖，一次性原子写入 `score` 与
 * `daily_rewards_awarded`。
 */
export const settleDailyXpRewardsAtomic = async (
  evaluator: (state: SharedState) => {
    newlyEarnedXp: number;
    nextDailyRewardsAwarded: Record<string, boolean>;
    hasMissingFlag: boolean;
  }
): Promise<{
  newlyEarnedXp: number;
  nextScore: number;
  nextDailyRewardsAwarded: Record<string, boolean>;
} | null> => {
  const docRef = doc(db, COLLECTION, "shared_state");
  /** 在云端最新数据上核算；已经发过的奖励有标记，重复执行不会多发 */
  const settle = (rawServer: SharedState) => {
    const assembled = storeHub.getCurrentState();
    // 分仓模式下 shared_state 主文档不含 answer_log，必须附带已水合的 answer_log 分片供黄金十二宫 A/B/C 轨精准结算
    const res = evaluator({
      ...assembled,
      ...rawServer,
      answer_log:
        Array.isArray(assembled.answer_log) && assembled.answer_log.length > 0
          ? assembled.answer_log
          : rawServer.answer_log || [],
    });
    if (res.newlyEarnedXp <= 0 && !res.hasMissingFlag) return null;
    return {
      newlyEarnedXp: res.newlyEarnedXp,
      nextScore: (rawServer.score || 0) + res.newlyEarnedXp,
      nextDailyRewardsAwarded: JSON.parse(JSON.stringify(res.nextDailyRewardsAwarded)) as Record<string, boolean>,
    };
  };

  let committed: ReturnType<typeof settle> = null;
  let abandoned = false;
  try {
    committed = await racePromiseTimeout(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(docRef);
        if (abandoned) throw new Error('SETTLE_ABANDONED');
        if (!snap.exists()) return null;
        const next = settle(snap.data() as SharedState);
        if (next) tx.update(docRef, { score: next.nextScore, daily_rewards_awarded: next.nextDailyRewardsAwarded });
        return next;
      }),
      8000,
      'SETTLE_TX_TIMEOUT'
    );
  } catch (err) {
    abandoned = true;
    console.warn("settleDailyXpRewardsAtomic transaction fallback:", err);
    // 直连结算：带上读到的版本时间，期间有人改过就不写。只有这种撞车才重来：重新读、重新核算、再写，
    // 最多 3 次，已经发过的奖励有标记，绝不重复加分。其他错误不重试，等主页下次自动结算
    try {
      for (let attempt = 1; ; attempt++) {
        const got = await restFetch('shared_state', { method: 'GET' });
        if (!got.ok) return null;
        const raw = await got.json();
        committed = settle(fromFirestoreRestValue({ mapValue: { fields: raw.fields || {} } }) as SharedState);
        if (!committed) return null;
        const { fieldPaths, body } = buildRestPatchPayload([
          [['score'], committed.nextScore],
          [['daily_rewards_awarded'], committed.nextDailyRewardsAwarded],
        ]);
        const qs = [
          ...fieldPaths.map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`),
          `currentDocument.updateTime=${encodeURIComponent(raw.updateTime)}`,
        ].join('&');
        const put = await restFetch(`shared_state?${qs}`, { method: 'PATCH', body: JSON.stringify(body) });
        if (put.ok) break;
        const status = (await put.json().catch(() => null))?.error?.status;
        if (attempt >= 3 || (status !== 'FAILED_PRECONDITION' && status !== 'ABORTED')) return null;
      }
    } catch (restErr) {
      console.warn("settleDailyXpRewardsAtomic REST failed, will retry later:", restErr);
      return null;
    }
  }

  if (committed) {
    const patch = { score: committed.nextScore, daily_rewards_awarded: committed.nextDailyRewardsAwarded };
    storeHub.setLocalShardOverride(patch);
    persistUpdatesToLocalStorage(patch);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
    }
  }
  return committed;
};

/** 记录最近刚清空的模块进度（同时持久化到 localStorage 10 分钟 TTL），防止刷新后 Firestore 延迟回声把刚清掉的进度复活 */
const CLEARED_PRACTICE_STORAGE_KEY = "leon_cleared_practice_keys";
const CLEARED_PRACTICE_TTL_MS = 10 * 60 * 1000;
const recentlyClearedPracticeKeys = new Map<string, number>();

const loadPersistedClearedKeys = (): Record<string, number> => {
  const now = Date.now();
  const out: Record<string, number> = {};
  try {
    const raw = localStorage.getItem(CLEARED_PRACTICE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const ts = Number(v) || 0;
          if (ts > 0 && now - ts <= CLEARED_PRACTICE_TTL_MS) out[k] = ts;
        }
      }
    }
  } catch {}
  for (const [k, ts] of recentlyClearedPracticeKeys.entries()) {
    if (now - ts <= CLEARED_PRACTICE_TTL_MS) {
      out[k] = Math.max(out[k] || 0, ts);
    } else {
      recentlyClearedPracticeKeys.delete(k);
    }
  }
  return out;
};

const markPracticeKeyCleared = (clearKey: string, ts = Date.now()) => {
  recentlyClearedPracticeKeys.set(clearKey, ts);
  const all = loadPersistedClearedKeys();
  all[clearKey] = ts;
  try {
    setLocal(CLEARED_PRACTICE_STORAGE_KEY, JSON.stringify(all));
  } catch {}
};

const unmarkPracticeKeyCleared = (clearKey: string) => {
  recentlyClearedPracticeKeys.delete(clearKey);
  const all = loadPersistedClearedKeys();
  if (clearKey in all) {
    delete all[clearKey];
    try {
      if (Object.keys(all).length === 0) localStorage.removeItem(CLEARED_PRACTICE_STORAGE_KEY);
      else setLocal(CLEARED_PRACTICE_STORAGE_KEY, JSON.stringify(all));
    } catch {}
  }
};

const pendingPracticeCloudTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** 立即冲刷尚未发出的模块断点进度云端写入（页面隐藏/刷新前调用） */
export const flushPendingPracticeProgress = () => {
  if (pendingPracticeCloudTimers.size === 0) return;
  for (const timer of pendingPracticeCloudTimers.values()) clearTimeout(timer);
  pendingPracticeCloudTimers.clear();
  void writePracticeProgress();
};

export const getLocalPracticeProgress = (): Record<string, DailyPracticeProgressMap> => {
  try {
    const raw = localStorage.getItem("leon_practice_progress");
    if (raw) return JSON.parse(raw) || {};
  } catch (e) {}
  return {};
};

const pruneOldPracticeDates = (
  all: Record<string, DailyPracticeProgressMap>
): Record<string, DailyPracticeProgressMap> => {
  const dates = Object.keys(all).sort();
  if (dates.length <= 3) return all;
  const keep = new Set(dates.slice(-3));
  const next: Record<string, DailyPracticeProgressMap> = {};
  for (const d of dates) {
    if (keep.has(d)) next[d] = all[d];
  }
  return next;
};

const mergeSingleModuleProgress = (
  localEntry: PracticeModuleProgress | ModelGymSessionProgress | undefined,
  remoteEntry: PracticeModuleProgress | ModelGymSessionProgress | undefined
): PracticeModuleProgress | ModelGymSessionProgress | undefined => {
  if (!localEntry) return remoteEntry;
  if (!remoteEntry) return localEntry;
  if ('roundQuestionIds' in localEntry || 'roundQuestionIds' in remoteEntry) {
    return (localEntry.updatedAt || 0) >= (remoteEntry.updatedAt || 0) ? localEntry : remoteEntry;
  }
  const l = localEntry as PracticeModuleProgress;
  const r = remoteEntry as PracticeModuleProgress;
  const newer = (l.updatedAt || 0) >= (r.updatedAt || 0) ? l : r;
  const older = newer === l ? r : l;
  const mergedHourglass = Array.from(new Set([...(r.hourglassIds || []), ...(l.hourglassIds || [])]));
  const hgSet = new Set(mergedHourglass);
  const newerDoneSet = new Set(newer.doneIds || []);
  const newerFailedSet = new Set(newer.failedIds || []);
  const mergedDone = Array.from(new Set([...(r.doneIds || []), ...(l.doneIds || [])])).filter(
    (id) => !hgSet.has(id) || newerDoneSet.has(id)
  );
  const mergedFailed = Array.from(new Set([...(r.failedIds || []), ...(l.failedIds || [])])).filter(
    (id) => !hgSet.has(id) || newerFailedSet.has(id)
  );
  const rewoundByHourglass = (newer.hourglassIds?.length || 0) > (older.hourglassIds?.length || 0);
  const sameIndex = (l.index || 0) === (r.index || 0);
  const mergedMatched =
    sameIndex && (Array.isArray(l.matchedIds) || Array.isArray(r.matchedIds))
      ? Array.from(new Set([...(r.matchedIds || []), ...(l.matchedIds || [])]))
      : newer.matchedIds;
  const mergedPinnedIds =
    (newer.pinnedIds && newer.pinnedIds.length > 0 ? newer.pinnedIds : undefined) ||
    (l.pinnedIds && l.pinnedIds.length > 0 ? l.pinnedIds : undefined) ||
    (r.pinnedIds && r.pinnedIds.length > 0 ? r.pinnedIds : undefined);
  return {
    doneIds: mergedDone,
    index: rewoundByHourglass ? (newer.index || 0) : Math.max(l.index || 0, r.index || 0),
    score: Math.max(l.score || 0, r.score || 0),
    walked: Math.max(l.walked || 0, r.walked || 0),
    ...(mergedPinnedIds ? { pinnedIds: mergedPinnedIds } : {}),
    ...(mergedFailed.length > 0 ? { failedIds: mergedFailed } : {}),
    ...(mergedHourglass.length > 0 ? { hourglassIds: mergedHourglass } : {}),
    ...(mergedMatched !== undefined ? { matchedIds: mergedMatched } : {}),
    updatedAt: Math.max(l.updatedAt || 0, r.updatedAt || 0),
  };
};

export const mergePracticeProgressMaps = (
  localAll: Record<string, DailyPracticeProgressMap>,
  remoteAll: Record<string, DailyPracticeProgressMap>,
  completedByDate?: Record<string, string[]>
): Record<string, DailyPracticeProgressMap> => {
  const clearedMap = loadPersistedClearedKeys();
  const dates = new Set([...Object.keys(localAll || {}), ...Object.keys(remoteAll || {})]);
  const out: Record<string, DailyPracticeProgressMap> = {};
  for (const d of dates) {
    const lDay = localAll?.[d] || {};
    const rDay = remoteAll?.[d] || {};
    const completedSet = new Set(Array.isArray(completedByDate?.[d]) ? completedByDate![d] : []);
    const mods = new Set([...Object.keys(lDay), ...Object.keys(rDay)]);
    const dayMerged: DailyPracticeProgressMap = {};
    for (const m of mods) {
      const clearKey = `${d}:${m}`;
      const clearedAt = clearedMap[clearKey];
      const rEntry = rDay[m];
      const lEntry = lDay[m];
      if (clearedAt && !lEntry && (!rEntry || (rEntry.updatedAt || 0) <= clearedAt)) {
        continue;
      }
      const merged = mergeSingleModuleProgress(lEntry, rEntry);
      if (!merged) continue;
      // 若示范中学双主科当日必做轮已完成，绝不把云端残留的 locked_daily 旧断点复活回来
      if (
        m === 'model_gymnasium' &&
        completedSet.has('writing_speaking') &&
        'roundQuestionIds' in merged &&
        (merged.mode || 'locked_daily') === 'locked_daily'
      ) {
        continue;
      }
      // 若某核心模块当日已完成且无本地新进度，不复活云端旧断点
      if (m !== 'model_gymnasium' && completedSet.has(m) && !lEntry) {
        continue;
      }
      dayMerged[m] = merged;
    }
    if (Object.keys(dayMerged).length > 0) {
      out[d] = dayMerged;
    }
  }
  return pruneOldPracticeDates(out);
};

/**
 * 实时持久化单个刷题模块的断点进度：
 * 1) 同步立即写入 localStorage（防刷新/误退/断网丢失）；
 * 2) 按模块 1.5s 防抖合并局部点路径更新 Firestore `practice_progress.<date>.<moduleId>`，
 *    既绝不覆盖其他模块或跨设备数据，又避免连连看/快答轰炸 698KB 主文档导致队列拥堵。
 */
export const savePracticeModuleProgress = (
  dateStr: string,
  moduleId: string,
  progress: PracticeModuleProgress | ModelGymSessionProgress
) => {
  const key = `${dateStr}:${moduleId}`;
  unmarkPracticeKeyCleared(key);
  const clean = JSON.parse(JSON.stringify(progress)) as PracticeModuleProgress | ModelGymSessionProgress;
  const all = getLocalPracticeProgress();
  const nextAll = pruneOldPracticeDates({
    ...all,
    [dateStr]: {
      ...(all[dateStr] || {}),
      [moduleId]: clean,
    },
  });
  try {
    setLocal("leon_practice_progress", JSON.stringify(nextAll));
  } catch (e) {}

  stageChange('practice_progress', {}, { [dateStr]: { [moduleId]: clean } });
  const prevTimer = pendingPracticeCloudTimers.get(key);
  if (prevTimer) clearTimeout(prevTimer);
  pendingPracticeCloudTimers.set(
    key,
    setTimeout(() => {
      pendingPracticeCloudTimers.delete(key);
      void writePracticeProgress().then(() => scheduleOutboxFlush());
    }, 1500)
  );
};

/**
 * 清除单个刷题模块的断点进度（完成本轮或重置今日打卡时调用）。
 */
export const clearPracticeModuleProgress = (dateStr: string, moduleId: string) => {
  const key = `${dateStr}:${moduleId}`;
  const prevTimer = pendingPracticeCloudTimers.get(key);
  if (prevTimer) {
    clearTimeout(prevTimer);
    pendingPracticeCloudTimers.delete(key);
  }
  markPracticeKeyCleared(key, Date.now());
  const all = getLocalPracticeProgress();
  if (all[dateStr] && all[dateStr][moduleId]) {
    const nextDay = { ...all[dateStr] };
    delete nextDay[moduleId];
    const nextAll = { ...all };
    if (Object.keys(nextDay).length === 0) delete nextAll[dateStr];
    else nextAll[dateStr] = nextDay;
    try {
      setLocal("leon_practice_progress", JSON.stringify(nextAll));
    } catch (e) {}
  }

  stageDelete('practice_progress', [dateStr, moduleId]);
  void writePracticeProgress().then(() => scheduleOutboxFlush());
};

/**
 * 清除指定日期的全部刷题模块断点进度（用于「重置今日打卡」）。
 */
export const clearAllPracticeProgressForDate = (dateStr: string) => {
  clearPendingCompletedModulesForDate(dateStr);
  for (const [k, timer] of pendingPracticeCloudTimers.entries()) {
    if (k.startsWith(`${dateStr}:`)) {
      clearTimeout(timer);
      pendingPracticeCloudTimers.delete(k);
    }
  }
  const all = getLocalPracticeProgress();
  const mods = Object.keys(all[dateStr] || {});
  const now = Date.now();
  mods.forEach((m) => markPracticeKeyCleared(`${dateStr}:${m}`, now));
  if (all[dateStr]) {
    const nextAll = { ...all };
    delete nextAll[dateStr];
    try {
      setLocal("leon_practice_progress", JSON.stringify(nextAll));
    } catch (e) {}
  }

  // 云端可能还有别的设备留下的断点，按云端现有的模块一起清
  const cloudMods = Object.keys(storeHub.getCurrentState().practice_progress?.[dateStr] || {});
  for (const m of new Set([...mods, ...cloudMods])) stageDelete('practice_progress', [dateStr, m]);
  void writePracticeProgress().then(() => scheduleOutboxFlush());
};
