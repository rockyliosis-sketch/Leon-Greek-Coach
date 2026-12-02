import { doc, onSnapshot, setDoc, getDoc, updateDoc, runTransaction, deleteField } from "firebase/firestore";
import { db } from "./firebase";

export interface DailyMissionBlockState {
  status: 'idle' | 'in_progress' | 'done';
  currentStep: number;
  elapsedSec: number;
  /** 正在计时时的墙钟起始毫秒时间戳（Date.now()）；null/undefined 表示已暂停 */
  runningSinceMs?: number | null;
  extraMinutes?: number;
  subject?: string;
  wordsAdded?: number;
  completedAt?: string;
}

export interface VocabSlotTimerState {
  elapsedSec: number;
  /** 正在计时时的墙钟起始毫秒时间戳（Date.now()）；null/undefined 表示已暂停 */
  runningSinceMs?: number | null;
  completed: boolean;
}

export interface OldNotesTimerState {
  elapsedSec: number;
  runningSinceMs?: number | null;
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

export interface DailyMissionRecord {
  date: string;
  /** 用户手动切换「平日 / 假日」并跨设备同步；未设置时周六日默认 holiday，周一至周五默认 weekday */
  dayModeOverride?: 'weekday' | 'holiday';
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
  };
  blockLogs?: DailyBlockLogs;
  /** 当日各板块操作清单的勾选状态（跨设备云端持久化，避免刷新/切页/回看时重置） */
  checkedItems?: Record<string, boolean>;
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
  /** 连连看专属：当前组内已配对成功的词 ID */
  matchedIds?: number[];
  /** 最后更新时间（毫秒时间戳） */
  updatedAt: number;
}

export interface ModelGymSessionProgress {
  subject: 'math' | 'greek';
  syncMode: 'progress' | 'all';
  gradeFilter: 'all' | 3 | 4;
  tierFilter: 'all' | 'A' | 'B';
  seedBump: number;
  roundQuestionIds: string[];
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

export interface SharedState {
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
  /** 逐题作答记录（用于每周正确率报告）。字段刻意用短名，控制体积 */
  answer_log?: Array<{
    d: string;        // 日期 YYYY-MM-DD
    m: string;        // 模块: spelling/quiz/tf/grzh/zhgr/glossary/matching
    q: string;        // 题目标识（词或题 id）
    ok: boolean;      // 是否答对
    h: boolean;       // 是否看了提示/答案
    ms: number;       // 本题耗时（毫秒）
    v?: string;       // 当时页面的版本号（2026-10-04 起）
  }>;
  /** 每日学习通关系统记录（按 YYYY-MM-DD 索引） */
  daily_missions?: Record<string, DailyMissionRecord>;
  /** 轻量 SRS 闪卡背词进度（按归一化希腊语词索引） */
  vocab_srs?: Record<string, VocabSrsEntry>;
  /** 三年级《语言》课本+练习册跳单元强制闯关进度 */
  g3_glossa_progress?: G3GlossaProgressState;
  /** 课本册别记忆与页内圈词笔记 */
  textbook_preferences?: TextbookPreferencesState;
  /** /practice 各模块当日做题实时断点进度（按 YYYY-MM-DD -> moduleId 索引，本地同步落盘 + 云端同步） */
  practice_progress?: Record<string, DailyPracticeProgressMap>;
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
  let g3_glossa_progress: G3GlossaProgressState = { completedLessonIds: [], completedUnitIds: {}, dailyCompletedLesson: {} } as any;
  g3_glossa_progress = { completedLessonIds: [], completedUnitIds: [], dailyCompletedLesson: {} };
  let textbook_preferences: TextbookPreferencesState = {};
  let practice_progress: Record<string, DailyPracticeProgressMap> = {};

  try {
    const pp2 = localStorage.getItem("leon_practice_progress");
    if (pp2) practice_progress = JSON.parse(pp2);
  } catch (e) {}

  try {
    const g3p = localStorage.getItem("leon_g3_glossa_progress");
    if (g3p) g3_glossa_progress = JSON.parse(g3p);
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

  return {
    unit_study_dates,
    page_progress,
    disabled_words,
    answer_log,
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
  };
};

export type DbConnectionStatus = 'connecting' | 'connected-server' | 'connected-cache' | 'error';

/**
 * 每日任务（`daily_missions.<dateStr>`）串行合并变更队列：
 * 根治以下两类竞态导致「清单点成绿色后自动跳回白色」的问题：
 * 1) 连续快速点击多条清单（或后台 Gemini 自动缓存/日志更新并发写入）时，前一笔 Transaction 返回的旧快照
 *    把后一笔尚未落盘的本地乐观状态覆盖回未勾选；
 * 2) Transaction 网络往返期间，任意其他字段（`textbook_preferences`、`custom_vocab`、`score` 等）触发
 *    `onSnapshot` 回推尚未包含本笔变更的快照，直接冲掉本地刚点绿的清单。
 */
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
const inFlightCandidateByDate = new Map<string, { upToId: number; recJson: string }>();

const sanitizeMissionRecord = (rec: DailyMissionRecord): DailyMissionRecord =>
  JSON.parse(JSON.stringify(rec)) as DailyMissionRecord;

/**
 * 将某日尚未在云端确认完成的本地待提交变更按序投影到快照之上，
 * 确保任何中途到达的 `onSnapshot` 都不会抹掉用户刚刚点绿的清单或刚操作的计时器。
 */
const projectPendingMissionMutations = (
  rawMissions: Record<string, DailyMissionRecord> | undefined
): Record<string, DailyMissionRecord> => {
  const baseMap: Record<string, DailyMissionRecord> = { ...(rawMissions || {}) };
  for (const [d, rec] of Object.entries(baseMap)) {
    if (!pendingMissionMutationsByDate.get(d)?.length) {
      confirmedMissionBaseByDate.set(d, rec);
    }
  }
  for (const [dateStr, queue] of pendingMissionMutationsByDate.entries()) {
    if (!queue || queue.length === 0) continue;
    const rawRec = baseMap[dateStr];
    const cand = inFlightCandidateByDate.get(dateStr);
    const rawJson = rawRec ? JSON.stringify(rawRec) : '';
    // 若快照已经包含了正在提交的批次（例如本地写缓存快照先于 await runTransaction 返回），只重放该批次之后的新点击
    const minIdToApply = cand && rawJson === cand.recJson ? cand.upToId : 0;
    let cur: DailyMissionRecord = rawRec
      ? sanitizeMissionRecord(rawRec)
      : queue[0].createFallback(dateStr);
    for (const item of queue) {
      if (item.id <= minIdToApply) continue;
      cur = sanitizeMissionRecord(item.mutator(cur, item.enqueuedAtMs));
    }
    baseMap[dateStr] = cur;
  }
  return baseMap;
};

export const subscribeToSharedState = (
  onUpdate: (state: SharedState) => void,
  onStatusChange?: (status: DbConnectionStatus, error?: Error) => void
) => {
  const docRef = doc(db, "leon_greek_coach", "shared_state");

  // Call onUpdate immediately with local state to avoid blank/zero UI during connection
  const localCache = getInitialLocalState();
  onUpdate(localCache);
  if (onStatusChange) onStatusChange('connecting');

  // 上一次真正推给页面的内容指纹。
  // Firestore 每写一次就会回声一次快照(本地待写 + 服务端确认各一次),
  // 从前每回声一次就 onUpdate 一次全新对象, 页面所有 useMemo 全部重算 ——
  // 于是选择题的选项当场重新洗牌、拼字模块把已经敲进去的字母清空。
  // 内容没变就不再往上推, 这些「自己写自己触发」的重算全部消失。
  let lastSignature = '';

  const onLocalUpdate = () => {
    const next = getInitialLocalState();
    let signature = '';
    try { signature = JSON.stringify(next); } catch (e) { signature = ''; }
    if (!signature || signature !== lastSignature) {
      lastSignature = signature;
      onUpdate(next);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('leon-shared-state-updated', onLocalUpdate);
  }

  const unsubSnapshot = onSnapshot(
    docRef,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data() as SharedState;
        const effectiveDailyMissions = projectPendingMissionMutations(data.daily_missions || {});
        // Sync back to localStorage as a cache/backup
        try {
          localStorage.setItem("leon_unit_study_dates", JSON.stringify(data.unit_study_dates || {}));
          localStorage.setItem("leon_page_progress", JSON.stringify(data.page_progress || []));
          localStorage.setItem("leon_disabled_words", JSON.stringify(data.disabled_words || []));
          localStorage.setItem("leon_answer_log", JSON.stringify(data.answer_log || []));
          localStorage.setItem("leon_custom_vocab", JSON.stringify(data.custom_vocab || []));
          localStorage.setItem("leon_score", (data.score || 0).toString());
          localStorage.setItem("leon_completed_date_modules", JSON.stringify(data.completed_date_modules || {}));
          localStorage.setItem("leon_skipped_date_modules", JSON.stringify(data.skipped_date_modules || {}));
          localStorage.setItem("leon_daily_rewards_awarded", JSON.stringify(data.daily_rewards_awarded || {}));
          localStorage.setItem("leon_alternative_translations", JSON.stringify(data.alternative_translations || {}));
          localStorage.setItem("leon_user_feedback", JSON.stringify(data.user_feedback || []));
          localStorage.setItem("leon_daily_missions", JSON.stringify(effectiveDailyMissions));
          localStorage.setItem("leon_vocab_srs", JSON.stringify(data.vocab_srs || {}));
          if (data.g3_glossa_progress) {
            localStorage.setItem("leon_g3_glossa_progress", JSON.stringify(data.g3_glossa_progress));
          }
          if (data.textbook_preferences) {
            localStorage.setItem("leon_textbook_preferences", JSON.stringify(data.textbook_preferences));
          }
          if (data.practice_progress) {
            const mergedPP = mergePracticeProgressMaps(getLocalPracticeProgress(), data.practice_progress);
            localStorage.setItem("leon_practice_progress", JSON.stringify(mergedPP));
          }
        } catch (e) {}
        
        const next: SharedState = {
          unit_study_dates: data.unit_study_dates || {},
          page_progress: data.page_progress || [],
          disabled_words: data.disabled_words || [],
          answer_log: data.answer_log || [],
          custom_vocab: data.custom_vocab || [],
          score: data.score || 0,
          completed_date_modules: data.completed_date_modules || {},
          skipped_date_modules: data.skipped_date_modules || {},
          daily_rewards_awarded: data.daily_rewards_awarded || {},
          alternative_translations: data.alternative_translations || {},
          user_feedback: data.user_feedback || [],
          daily_missions: effectiveDailyMissions,
          vocab_srs: data.vocab_srs || {},
          g3_glossa_progress: data.g3_glossa_progress || { completedLessonIds: [], completedUnitIds: [], dailyCompletedLesson: {} },
          textbook_preferences: data.textbook_preferences || {},
          practice_progress: mergePracticeProgressMaps(getLocalPracticeProgress(), data.practice_progress || {}),
        };

        // 内容一模一样就不往上推(见上面 lastSignature 的说明)
        let signature = '';
        try { signature = JSON.stringify(next); } catch (e) { signature = ''; }
        if (!signature || signature !== lastSignature) {
          lastSignature = signature;
          onUpdate(next);
        }

        if (onStatusChange) {
          onStatusChange(snapshot.metadata.fromCache ? 'connected-cache' : 'connected-server');
        }
      } else {
        // If Firestore document doesn't exist, we don't automatically create it from the iPad 
        // to avoid overwriting with empty/default state.
        // Instead, we just notify that we are connected but the document is empty.
        if (onStatusChange) {
          onStatusChange(snapshot.metadata.fromCache ? 'connected-cache' : 'connected-server');
        }
      }
    },
    (err) => {
      console.error("Firestore subscription error:", err);
      if (onStatusChange) {
        onStatusChange('error', err);
      }
    }
  );

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('leon-shared-state-updated', onLocalUpdate);
    }
    unsubSnapshot();
  };
};

const persistUpdatesToLocalStorage = (updates: Partial<SharedState>) => {
  try {
    if (updates.unit_study_dates) {
      localStorage.setItem("leon_unit_study_dates", JSON.stringify(updates.unit_study_dates));
    }
    if (updates.page_progress) {
      localStorage.setItem("leon_page_progress", JSON.stringify(updates.page_progress));
    }
    if (updates.disabled_words) {
      localStorage.setItem("leon_disabled_words", JSON.stringify(updates.disabled_words));
    }
    if (updates.answer_log) {
      localStorage.setItem("leon_answer_log", JSON.stringify(updates.answer_log));
    }
    if (updates.custom_vocab) {
      localStorage.setItem("leon_custom_vocab", JSON.stringify(updates.custom_vocab));
    }
    if (updates.score !== undefined) {
      localStorage.setItem("leon_score", updates.score.toString());
    }
    if (updates.completed_date_modules) {
      localStorage.setItem("leon_completed_date_modules", JSON.stringify(updates.completed_date_modules));
    }
    if (updates.skipped_date_modules) {
      localStorage.setItem("leon_skipped_date_modules", JSON.stringify(updates.skipped_date_modules));
    }
    if (updates.daily_rewards_awarded) {
      localStorage.setItem("leon_daily_rewards_awarded", JSON.stringify(updates.daily_rewards_awarded));
    }
    if (updates.alternative_translations) {
      localStorage.setItem("leon_alternative_translations", JSON.stringify(updates.alternative_translations));
    }
    if (updates.user_feedback) {
      localStorage.setItem("leon_user_feedback", JSON.stringify(updates.user_feedback));
    }
    if (updates.daily_missions) {
      localStorage.setItem("leon_daily_missions", JSON.stringify(updates.daily_missions));
    }
    if (updates.vocab_srs) {
      localStorage.setItem("leon_vocab_srs", JSON.stringify(updates.vocab_srs));
    }
    if (updates.g3_glossa_progress) {
      localStorage.setItem("leon_g3_glossa_progress", JSON.stringify(updates.g3_glossa_progress));
    }
    if (updates.textbook_preferences) {
      localStorage.setItem("leon_textbook_preferences", JSON.stringify(updates.textbook_preferences));
    }
    if (updates.practice_progress) {
      localStorage.setItem("leon_practice_progress", JSON.stringify(updates.practice_progress));
    }
  } catch (e) {}
};

export const saveSharedState = async (updates: Partial<SharedState>) => {
  // 1. 同步立即写入 localStorage，防止刷新/关闭标签/切后台导致未落盘丢失
  persistUpdatesToLocalStorage(updates);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
  }

  const docRef = doc(db, "leon_greek_coach", "shared_state");
  try {
    await updateDoc(docRef, updates as any);
  } catch (err: any) {
    // 仅当文档尚不存在时回退 setDoc
    if (err?.code === "not-found") {
      try {
        const snapshot = await getDoc(docRef);
        if (!snapshot.exists()) {
          const fullState = { ...getInitialLocalState(), ...updates };
          await setDoc(docRef, fullState);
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
 * 主动向 Firestore 服务端拉取一次最新共享状态（用于 iPad 锁屏唤醒 / 切回前台时立即对齐跨设备计时状态）。
 */
export const refreshSharedStateFromServer = async (): Promise<SharedState | null> => {
  const docRef = doc(db, "leon_greek_coach", "shared_state");
  try {
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists()) return null;
    const data = snapshot.data() as SharedState;
    const effectiveDailyMissions = projectPendingMissionMutations(data.daily_missions || {});
    const mergedData: SharedState = {
      ...data,
      daily_missions: effectiveDailyMissions,
    };
    persistUpdatesToLocalStorage(mergedData);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
    }
    return {
      ...getInitialLocalState(),
      ...mergedData,
    };
  } catch (err) {
    console.warn("refreshSharedStateFromServer failed:", err);
    return null;
  }
};

const drainMissionMutationQueue = async (dateStr: string): Promise<void> => {
  if (drainingMissionDates.has(dateStr)) return;
  drainingMissionDates.add(dateStr);
  const docRef = doc(db, "leon_greek_coach", "shared_state");

  try {
    while (true) {
      const currentQueue = pendingMissionMutationsByDate.get(dateStr);
      if (!currentQueue || currentQueue.length === 0) break;

      // 将当前排队的所有待提交变更打包为一笔原子 Transaction 顺序执行
      const batch = [...currentQueue];
      const batchLastId = batch[batch.length - 1].id;

      let committedRec: DailyMissionRecord;
      try {
        committedRec = await runTransaction(db, async (tx) => {
          const snap = await tx.get(docRef);
          const execNow = Date.now();
          if (!snap.exists()) {
            let cur = confirmedMissionBaseByDate.get(dateStr) || batch[0].createFallback(dateStr);
            for (const item of batch) {
              cur = sanitizeMissionRecord(item.mutator(cur, execNow));
            }
            const nextMissions = {
              ...(getInitialLocalState().daily_missions || {}),
              [dateStr]: cur,
            };
            inFlightCandidateByDate.set(dateStr, {
              upToId: batchLastId,
              recJson: JSON.stringify(cur),
            });
            tx.set(docRef, { ...getInitialLocalState(), daily_missions: nextMissions });
            return cur;
          }

          const data = snap.data() as SharedState;
          const serverMissions = (data.daily_missions || {}) as Record<string, DailyMissionRecord>;
          let cur: DailyMissionRecord = serverMissions[dateStr]
            ? sanitizeMissionRecord(serverMissions[dateStr])
            : batch[0].createFallback(dateStr);
          for (const item of batch) {
            cur = sanitizeMissionRecord(item.mutator(cur, execNow));
          }
          inFlightCandidateByDate.set(dateStr, {
            upToId: batchLastId,
            recJson: JSON.stringify(cur),
          });
          tx.update(docRef, {
            [`daily_missions.${dateStr}`]: cur,
          });
          return cur;
        });
      } catch (err) {
        console.warn("mutateMissionTimersAtomic transaction fallback:", err);
        let fallbackCur =
          confirmedMissionBaseByDate.get(dateStr) || batch[0].createFallback(dateStr);
        const execNow = Date.now();
        for (const item of batch) {
          fallbackCur = sanitizeMissionRecord(item.mutator(fallbackCur, execNow));
        }
        committedRec = fallbackCur;
        try {
          await updateDoc(docRef, {
            [`daily_missions.${dateStr}`]: committedRec,
          });
        } catch (fallbackErr) {
          console.error("mutateMissionTimersAtomic fallback updateDoc failed:", fallbackErr);
        }
      } finally {
        inFlightCandidateByDate.delete(dateStr);
      }

      // 更新已确认基线，仅弹出本批次已提交的变更，保留本批次飞行期间新点击的后续变更并重投影
      confirmedMissionBaseByDate.set(dateStr, committedRec);
      const latestQueue = pendingMissionMutationsByDate.get(dateStr) || [];
      const remaining = latestQueue.filter((m) => m.id > batchLastId);
      if (remaining.length > 0) {
        pendingMissionMutationsByDate.set(dateStr, remaining);
      } else {
        pendingMissionMutationsByDate.delete(dateStr);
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
 * 跨设备串行原子每日任务更新（Firestore Transaction + 本地排队合并投影）：
 * 所有对 `daily_missions.<dateStr>` 的写入（清单勾选、区块日志、科目动作标签、计时器启停/完成/重置、步骤推进）
 * 统一经由此队列串行提交，本地 0ms 乐观生效且绝不被中途快照或前序请求回声冲回旧状态。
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

  // 立即在已确认基线上重放全部排队变更，0ms 同步写入 localStorage 与 UI
  const baseRec =
    confirmedMissionBaseByDate.get(dateStr) ||
    localBefore.daily_missions?.[dateStr] ||
    createFallback(dateStr);
  const optimisticAll = projectPendingMissionMutations({
    ...(localBefore.daily_missions || {}),
    [dateStr]: baseRec,
  });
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
 * `daily_rewards_awarded`，彻底杜绝：
 * 1) 背单词打卡/计时停止/历史听完/刷题归来等路径未触发 `updateTodayMission` 导致漏发与次日 Combo 断连；
 * 2) MacBook 与 iPad 同时打开时重复加分。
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
  const docRef = doc(db, "leon_greek_coach", "shared_state");
  try {
    const committed = await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) return null;
      const serverState = snap.data() as SharedState;
      const res = evaluator(serverState);
      if (res.newlyEarnedXp <= 0 && !res.hasMissingFlag) {
        return null;
      }
      const nextScore = (serverState.score || 0) + res.newlyEarnedXp;
      const cleanRewards = JSON.parse(
        JSON.stringify(res.nextDailyRewardsAwarded)
      ) as Record<string, boolean>;
      tx.update(docRef, {
        score: nextScore,
        daily_rewards_awarded: cleanRewards,
      });
      return {
        newlyEarnedXp: res.newlyEarnedXp,
        nextScore,
        nextDailyRewardsAwarded: cleanRewards,
      };
    });

    if (committed) {
      persistUpdatesToLocalStorage({
        score: committed.nextScore,
        daily_rewards_awarded: committed.nextDailyRewardsAwarded,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
      }
    }
    return committed;
  } catch (err) {
    console.warn("settleDailyXpRewardsAtomic transaction fallback:", err);
    try {
      const localState = getInitialLocalState();
      const res = evaluator(localState);
      if (res.newlyEarnedXp <= 0 && !res.hasMissingFlag) return null;
      const nextScore = (localState.score || 0) + res.newlyEarnedXp;
      const cleanRewards = JSON.parse(
        JSON.stringify(res.nextDailyRewardsAwarded)
      ) as Record<string, boolean>;
      persistUpdatesToLocalStorage({
        score: nextScore,
        daily_rewards_awarded: cleanRewards,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('leon-shared-state-updated'));
      }
      await updateDoc(docRef, {
        score: nextScore,
        daily_rewards_awarded: cleanRewards,
      });
      return {
        newlyEarnedXp: res.newlyEarnedXp,
        nextScore,
        nextDailyRewardsAwarded: cleanRewards,
      };
    } catch (fallbackErr) {
      console.error("settleDailyXpRewardsAtomic fallback failed:", fallbackErr);
      return null;
    }
  }
};

/** 记录最近刚清空的模块进度，防止 Firestore 延迟回声把刚清掉的进度复活 */
const recentlyClearedPracticeKeys = new Map<string, number>();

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
  // ModelGymSessionProgress: 以更新时间戳较新者为准
  if ('roundQuestionIds' in localEntry || 'roundQuestionIds' in remoteEntry) {
    return (localEntry.updatedAt || 0) >= (remoteEntry.updatedAt || 0) ? localEntry : remoteEntry;
  }
  const l = localEntry as PracticeModuleProgress;
  const r = remoteEntry as PracticeModuleProgress;
  const mergedDone = Array.from(new Set([...(r.doneIds || []), ...(l.doneIds || [])]));
  const newer = (l.updatedAt || 0) >= (r.updatedAt || 0) ? l : r;
  const sameIndex = (l.index || 0) === (r.index || 0);
  const mergedMatched =
    sameIndex && (Array.isArray(l.matchedIds) || Array.isArray(r.matchedIds))
      ? Array.from(new Set([...(r.matchedIds || []), ...(l.matchedIds || [])]))
      : newer.matchedIds;
  return {
    doneIds: mergedDone,
    index: Math.max(l.index || 0, r.index || 0),
    score: Math.max(l.score || 0, r.score || 0),
    walked: Math.max(l.walked || 0, r.walked || 0),
    ...(mergedMatched !== undefined ? { matchedIds: mergedMatched } : {}),
    updatedAt: Math.max(l.updatedAt || 0, r.updatedAt || 0),
  };
};

export const mergePracticeProgressMaps = (
  localAll: Record<string, DailyPracticeProgressMap>,
  remoteAll: Record<string, DailyPracticeProgressMap>
): Record<string, DailyPracticeProgressMap> => {
  const dates = new Set([...Object.keys(localAll || {}), ...Object.keys(remoteAll || {})]);
  const out: Record<string, DailyPracticeProgressMap> = {};
  for (const d of dates) {
    const lDay = localAll?.[d] || {};
    const rDay = remoteAll?.[d] || {};
    const mods = new Set([...Object.keys(lDay), ...Object.keys(rDay)]);
    const dayMerged: DailyPracticeProgressMap = {};
    for (const m of mods) {
      const clearKey = `${d}:${m}`;
      const clearedAt = recentlyClearedPracticeKeys.get(clearKey);
      const rEntry = rDay[m];
      const lEntry = lDay[m];
      if (clearedAt && !lEntry && (!rEntry || (rEntry.updatedAt || 0) <= clearedAt)) {
        continue;
      }
      const merged = mergeSingleModuleProgress(lEntry, rEntry);
      if (merged) dayMerged[m] = merged;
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
 * 2) 局部点路径异步更新 Firestore `practice_progress.<date>.<moduleId>`，绝不覆盖其他模块或跨设备数据。
 */
export const savePracticeModuleProgress = (
  dateStr: string,
  moduleId: string,
  progress: PracticeModuleProgress | ModelGymSessionProgress
) => {
  recentlyClearedPracticeKeys.delete(`${dateStr}:${moduleId}`);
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
    localStorage.setItem("leon_practice_progress", JSON.stringify(nextAll));
  } catch (e) {}

  const docRef = doc(db, "leon_greek_coach", "shared_state");
  updateDoc(docRef, {
    [`practice_progress.${dateStr}.${moduleId}`]: clean,
  }).catch((err) => {
    console.warn("savePracticeModuleProgress updateDoc failed:", err);
  });
};

/**
 * 清除单个刷题模块的断点进度（完成本轮或重置今日打卡时调用）。
 */
export const clearPracticeModuleProgress = (dateStr: string, moduleId: string) => {
  recentlyClearedPracticeKeys.set(`${dateStr}:${moduleId}`, Date.now());
  const all = getLocalPracticeProgress();
  if (all[dateStr] && all[dateStr][moduleId]) {
    const nextDay = { ...all[dateStr] };
    delete nextDay[moduleId];
    const nextAll = { ...all };
    if (Object.keys(nextDay).length === 0) delete nextAll[dateStr];
    else nextAll[dateStr] = nextDay;
    try {
      localStorage.setItem("leon_practice_progress", JSON.stringify(nextAll));
    } catch (e) {}
  }

  const docRef = doc(db, "leon_greek_coach", "shared_state");
  updateDoc(docRef, {
    [`practice_progress.${dateStr}.${moduleId}`]: deleteField(),
  }).catch((err) => {
    console.warn("clearPracticeModuleProgress updateDoc failed:", err);
  });
};

/**
 * 清除指定日期的全部刷题模块断点进度（用于「重置今日打卡」）。
 */
export const clearAllPracticeProgressForDate = (dateStr: string) => {
  const all = getLocalPracticeProgress();
  const mods = Object.keys(all[dateStr] || {});
  const now = Date.now();
  mods.forEach((m) => recentlyClearedPracticeKeys.set(`${dateStr}:${m}`, now));
  if (all[dateStr]) {
    const nextAll = { ...all };
    delete nextAll[dateStr];
    try {
      localStorage.setItem("leon_practice_progress", JSON.stringify(nextAll));
    } catch (e) {}
  }

  const docRef = doc(db, "leon_greek_coach", "shared_state");
  updateDoc(docRef, {
    [`practice_progress.${dateStr}`]: deleteField(),
  }).catch((err) => {
    console.warn("clearAllPracticeProgressForDate updateDoc failed:", err);
  });
};
