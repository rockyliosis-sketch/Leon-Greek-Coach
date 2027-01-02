import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Headphones,
  Lightbulb,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Target,
  Trophy,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import {
  subscribeToSharedState,
  saveSharedState,
  saveMakeupRequestsPatch,
  refreshSharedStateFromServer,
  getInitialLocalState,
  mutateMissionTimersAtomic,
  settleDailyXpRewardsAtomic,
  saveUserFeedbackReliable,
  type AdaptiveMasteryState,
  type AnswerLogEntry,
  type DailyBlockLogs,
  type DailyMissionBlockState,
  type DailyMissionRecord,
  type DbConnectionStatus,
  type G3ChallengeDailyLog,
  type G3GlossaProgressState,
  type HolidayBlock1Log,
  type HolidayBlock3Log,
  type LongHolidayCampConfig,
  type PreviewSubjectLog,
  type SchoolSubjectTaskLog,
  type SharedState,
  type TextbookPreferencesState,
  type VocabSrsEntry,
  type WorkbookCheckLog,
} from '../../dbService';
import {
  addDaysStr,
  appendTimerSession,
  calculateMissionStreak,
  createDefaultMissionRecord,
  evaluateDailyXpRewards,
  findLastCycleWindow,
  formatDurationMinSec,
  getBlockTimePlan,
  formatElapsedHuman,
  freezeAllRunningTimers,
  getConsecutiveBreakSpan,
  getDayMode,
  getLiveElapsedSec,
  getMondayDateStr,
  getTodayStr,
  getWeekdayLabel,
  getWeeklyNoteUnit,
  normalizeGreekKey,
  resolveActiveDayMode,
  resolveDetailedDayMode,
  stripLeadingArticleParens,
  type DayMode,
  type DetailedDayMode,
} from '../../lib/dailyMissionHelpers';
import { getBookFrontier, makeMarkId } from '../../lib/pageProgress';
import { getScoutLevelInfo, RANK_STAR_URL, SCOUT_LEVELS, type LevelInfo } from '../../lib/levelSystem';
import { getFeaturedSplashPalace } from '../../lib/saintSplashConfig';
import glossaryV2Data from '../../data/glossary_v2.json';
import historyCatalogData from '../../data/history_catalog.json';
import {
  computeHistoryMasteryProgress,
  formatHistoryMasteryLine,
  formatHistoryQuizShortTag,
} from '../../lib/historyQuizEngine';
import { QuickVocabRecorder } from '../../components/QuickVocabRecorder';
import {
  ensureSanctuaryState,
  evaluateGoldSaintDailySummary,
  evaluateGoldSaintXpIncrement,
  syncPalaceRelicGrants,
} from '../../lib/goldSaintSanctuary';
import { DailyFlashcardModal, type VocabSlot } from '../../components/DailyFlashcardModal';
import { DailyStudyReport } from '../../components/DailyStudyReport';
import { primeLockScreenTimerBar, stopLockScreenTimerBar } from '../../lib/lockScreenTimerBar';
import { LevelRulesModal } from '../../components/LevelRulesModal';
import { MakeupCheckInModal } from '../../components/MakeupCheckInModal';
import {
  getPendingMakeupRequests,
  isMakeupApproved,
  type MakeupCheckInMap,
} from '../../lib/makeupCheckIn';
import { GoldSaintSplashOverlay, type SaintSplashMode } from '../../components/GoldSaintSplashOverlay';
import { InteractiveTextbookViewer } from '../../components/InteractiveTextbookViewer';
import { G4GlossaWarmupPanel } from '../../components/G4GlossaWarmupPanel';
import { InlineOnlineVocabDeck } from '../../components/InlineOnlineVocabDeck';
import { HolidayBlock1Panel } from '../../components/HolidayBlock1Panel';
import {
  HolidayPreviewDrillsPanel,
  HolidayReadingHistoryPanel,
} from '../../components/HolidayBlock3Panels';
import { AdaptiveMasteryArena } from '../../components/AdaptiveMasteryArena';
import { EnglishBlockPage } from '../../components/EnglishBlockPage';
import { coreOf, coreWordsDone } from '../../lib/englishCore';
import { ENGLISH_BLOCK_ID, isEnglishRequired } from '../../lib/optionalBlocks';
import { useUnsavedLabels } from '../../lib/useUnsavedLabels';
import { englishNeed, latestEnglishPages } from '../../lib/englishSync';
import { countTurnarounds, evaluateTurnaroundXp } from '../../lib/remedy';
import {
  ensureAdaptiveMasteryState,
  recommendGuidedPreviewTargets,
} from '../../lib/adaptiveMasteryService';
import { getAllIndexedSections } from '../../lib/tieredGraduationEngine';
import { GeminiStarIcon } from '../../components/GeminiBadge';
import { getTutorBookId } from '../../lib/textbookService';
import { APP_VERSION, LONG_AWAY_MS, reloadToBuild, watchForNewVersion } from '../../lib/autoUpdate';

interface WizardStepDef {
  title: string;
  shortLabel: string;
  whyShort: string;
  checklist: string[];
  buttonText: string;
  kind?:
    | 'default'
    | 'school_plan'
    | 'vocab_recorder'
    | 'school_homework'
    | 'weekday_b1_overflow'
    | 'website_drills'
    | 'tutor_prep'
    | 'five_min_scan'
    | 'multi_preview'
    | 'workbook_check'
    | 'weekday_b3_frontier'
    | 'holiday_block1_drills'
    | 'holiday_cycle_clearing'
    | 'holiday_reading_history'
    | 'holiday_preview_drills'
    | 'holiday_mini_mock';
  linkTo?: string;
  linkLabel?: string;
}

const NumberStepper: React.FC<{
  value: number;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
  prefix?: string;
  suffix?: string;
}> = ({ value, min = 0, max = 500, onChange, prefix, suffix }) => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#fff', border: '1.5px solid #cbd5e1', borderRadius: 10, padding: '2px 4px' }}>
    {prefix && <span style={{ fontSize: 12, color: '#64748b', paddingLeft: 4 }}>{prefix}</span>}
    <button
      type="button"
      onClick={() => onChange(Math.max(min, value - 1))}
      style={{
        width: 28,
        height: 28,
        borderRadius: 8,
        border: 'none',
        background: '#f1f5f9',
        color: '#0f172a',
        fontWeight: 800,
        fontSize: 16,
        cursor: 'pointer',
      }}
    >
      −
    </button>
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
      }}
      style={{
        width: 48,
        textAlign: 'center',
        border: 'none',
        outline: 'none',
        fontSize: 15,
        fontWeight: 800,
        color: '#0f172a',
        background: 'transparent',
      }}
    />
    <button
      type="button"
      onClick={() => onChange(Math.min(max, value + 1))}
      style={{
        width: 28,
        height: 28,
        borderRadius: 8,
        border: 'none',
        background: '#eff6ff',
        color: '#0071E3',
        fontWeight: 800,
        fontSize: 16,
        cursor: 'pointer',
      }}
    >
      +
    </button>
    {suffix && <span style={{ fontSize: 12, color: '#64748b', paddingRight: 4 }}>{suffix}</span>}
  </div>
);

const HW_ACTION_OPTIONS = [
  '书面作业全做完',
  '用Gemini看懂了作业题干',
  '独立完成没查词',
  '查词后才做完',
  '朗读了课文',
  '抄写了生词/句子',
  '订正了上次错题',
  '整理了错题本',
  '做了数学计算题',
  '完成了阅读理解',
  '需要明天问老师',
];

const TUTOR_REVIEW_ACTIONS = [
  '遮中文自测了本页圈词',
  '做了本页Gemini随堂小测',
  '口头重做了上节错题',
  '复习了语法变格',
  '复习了动词变位',
  '整理了语法笔记',
  '出声朗读了本单元课文',
  '听了配套录音',
  '复习了重点句型',
];

const TUTOR_PREVIEW_ACTIONS = [
  '按Gemini导读标了重点词',
  '用Gemini看懂了新题干',
  '未来1-2页生词全查懂',
  '每道练习题干都看懂',
  '基础题已用铅笔试填',
  '不会的已画问号待问老师',
  '提前通读了新对话',
];

const OLD_NOTES_REVIEW_ACTIONS = [
  '遮中文考了自己',
  '重读了旧课文与句子',
  '复习了旧语法笔记',
  '擦掉了已记住的标记',
  '圈出了顽固词明天入库',
];

/** 把清单中的【重点词】渲染为大一号、加粗、标红高亮 */
const renderHighlightedText = (text: string) => {
  const parts = text.split(/(【[^】]+】)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('【') && part.endsWith('】')) {
      const inner = part.slice(1, -1);
      return (
        <span
          key={idx}
          style={{
            color: '#dc2626',
            fontWeight: 900,
            fontSize: '1.14em',
            background: '#fef2f2',
            padding: '1px 6px',
            borderRadius: 6,
            margin: '0 2px',
          }}
        >
          {inner}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

const WORKBOOK_CHECK_OPTIONS = [
  '用Gemini讲题看懂了思路',
  '读懂了全部题干',
  '标出了题目指令生词',
  '看懂了选择题要求',
  '看懂了填空题要求',
  '看懂了写作/造句题',
  '发现了较难的大题',
  '提前想好了思路',
  '标记了明天重点听讲题',
];

/** 古希腊专属去 Emoji 图标组件 */
const UiIcon: React.FC<{ name: string; size?: number; style?: React.CSSProperties }> = ({
  name,
  size = 20,
  style,
}) => (
  <img
    src={`/images/ui/${name}.png`}
    alt=""
    style={{
      width: size,
      height: size,
      objectFit: 'contain',
      flexShrink: 0,
      verticalAlign: 'middle',
      ...style,
    }}
  />
);

interface MissionBlockDef {
  id: string;
  iconName: string;
  bgImage: string;
  title: string;
  subtitle: string;
  minutes: number;
  accent: string;
  bg: string;
  steps: WizardStepDef[];
}

const SCHOOL_SUBJECTS = [
  '希腊语 (Γλώσσα)',
  '数学 (Μαθηματικά)',
  '历史 (Ιστορία)',
  '环境学 (Μελέτη Περιβάλλοντος)',
  '英语/其他',
];

const CORE_EXAM_SUBJECTS = new Set(['希腊语 (Γλώσσα)', '数学 (Μαθηματικά)']);

const PREVIEW_ACTIONS = [
  '按Gemini导读抄了重点词',
  '通读了新课文',
  '查并标了重点词',
  '对照核查了课本3要点',
  '听了本课历史故事音频',
  '看懂了大概意思',
  '用中文复述了大意',
  '看了课本插图与词典框',
  '找出了难懂长句子',
  '预习了新语法点',
  '朗读了重点段落',
  '抄写了关键新词',
  '标注了课上重点提问',
];

const DEFAULT_VOCAB_SLOT_SEC = 10 * 60; // 10 minutes per vocab session (30m/day total)

const makePreviewLog = (defaultSubj = ''): PreviewSubjectLog => ({
  id: `pv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  subject: defaultSubj,
  fromPage: 1,
  toPage: 2,
  pages: 'P.1-2',
  actions: [],
  newWordsCount: 0,
  summary: '',
});

const makeWorkbookCheckLog = (defaultBook = '希腊语 (Γλώσσα)'): WorkbookCheckLog => ({
  id: `wb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  bookName: defaultBook,
  fromPage: 1,
  toPage: 2,
  actions: [],
  note: '',
});

function buildBlocksForMode(
  detailedMode: DetailedDayMode,
  record: DailyMissionRecord,
  campConfig?: LongHolidayCampConfig | null
): MissionBlockDef[] {
  const isLight = Boolean(record.lightPreviewMode);
  const isLongHoliday = detailedMode === 'long_holiday';
  const isSingleHoliday = detailedMode === 'single_holiday';

  const blockSchool: MissionBlockDef = isLongHoliday
    ? {
        id: 'block_school',
        iconName: 'icon_block_school',
        bgImage: '/images/ui/bg_block_school.png',
        title: isLight
          ? '区块一：长假远征 · 易错滚动清账与词法巩固（轻享 25 分）'
          : '区块一：长假远征 · 前期错题滚动清账 + 词法强化营',
        subtitle:
          '40 分钟 · 纯先测后教 / 以题代学：先把前期易错题与近期所学过筛清零，做不完自动顺延！',
        minutes: isLight ? 25 : 40,
        accent: '#0f766e',
        bg: '#f0fdfa',
      steps: [
        {
          title: 'Step 1：三年级补课毕业专场 · 希腊语/数学/历史阶梯闯关（先测后教 · 做不完顺延）',
          shortLabel: '专刷三年级语/数/史静态题库（Base ≥85% 解锁 Ext ≥85% · 算准三年级毕业日）',
          whyShort:
            '长假大块时间先把三年级漏掉的希腊语、历史实词和数学底子彻底补齐！答错先动手学会，再换一道新题检验，未做完自动顺延！',
          checklist: [
            '在下方【三年级阶梯毕业专场】按小节推进：语文/历史每节 Base ≥85% 解锁 Extension ≥85%（正确率 ≥80%），数学支持 8 题满分免修',
            '遇到做错的题，跟着小卡一步步自己推出答案，再做对一道【新题】',
            '未做完的题目精确保存到本节第几题，自动顺延到明天继续做',
          ],
          buttonText: '三年级阶梯闯关热身完成，去做近期生词六大题型过筛 →',
          kind: 'holiday_cycle_clearing',
        },
        {
          title: 'Step 2：近期生词与课本知识点 · 六大题型综合考场（6 × 10 = 60 题）',
          shortLabel: '连连看/拼字/判断/互译/写句各 10 题，彻底夯实词库',
          whyShort: '把近期积累的大量生词在网页上多维提取，防止长假遗忘！',
          checklist: [
            '依次推进【连连看】【拼字】【判断】【希译中】【中译希】【语法写句】',
            '时间未满 40 分钟前保持充实作答，满时长即可顺畅通关',
          ],
          buttonText: '词法过筛完成，去核对补录生词 →',
          kind: 'holiday_block1_drills',
        },
        {
          title: 'Step 3：顺手补录新碰到的生词（选做 · 语音一键填中文）',
          shortLabel: '补录阅读/做题新碰到的生词（无新增可直接点通关）',
          whyShort: '若有新遇到的好词顺手入库；没有新增且时长已满，直接点通关！',
          checklist: [
            '检查是否有今天新遇到的生词需要补充入库，无新增直接点通关',
          ],
          buttonText: '区块一全部通关！',
          kind: 'vocab_recorder',
        },
      ],
    }
    : isSingleHoliday
      ? {
          id: 'block_school',
          iconName: 'icon_block_school',
          bgImage: '/images/ui/bg_block_school.png',
          title: isLight
            ? '区块一：单休/周末 · 三年级补课毕业 + 新词营（轻享 25 分）'
            : '区块一：单休/周末 · 新词强化 + 三年级语/数/史阶梯毕业专场',
          subtitle:
            '40 分钟 · 先过近期新词六大题型，剩余时间全部实打实推进三年级希腊语/数学/历史阶梯毕业（绝不混四年级凑数）',
          minutes: isLight ? 25 : 40,
          accent: '#0f766e',
          bg: '#f0fdfa',
          steps: [
            {
              title: 'Step 1：近期新词与课本知识点 · 六大题型综合考场（6 × 10 = 60 题 · 零选择题）',
              shortLabel: '新词全题型网页闯关：连连看/拼字/判断/互译/写句各 10 题',
              whyShort:
                '工作日每天新增生词量很大！趁周末/单休无学校书面作业，先把本周期新词与基础语法在网页扎实过筛！',
              checklist: [
                '依次完成下方【①新词连连看 10 题】【②拼字大作战 10 题】【③判断对错 10 题】',
                '接着完成【④希译中 10 题】【⑤中译希 10 题】【⑥新语法变形填空与网页写句 10 题】',
                '每题做完仔细阅读【📖 题目讲解】；若遇到卡壳可点提示、报错或跳过，不卡进度',
              ],
              buttonText: '60 道新词题完成，进入三年级阶梯毕业专场 →',
              kind: 'holiday_block1_drills',
            },
            {
              title: 'Step 2：三年级语/数/史阶梯毕业专场（Base 85% → 解锁 Extension 85% · 填满剩余时长）',
              shortLabel: '专攻三年级希腊语/数学/历史直至毕业（实时推算毕业日期 · 做不完顺延）',
              whyShort:
                '把三年级没听懂过的希腊语、历史一节不落刷透（≥85%题量+≥80%正确率），数学支持 8 题满分免修，做错先动手学会再往下走！',
              checklist: [
                '在下方【三年级阶梯毕业专场】按小节扎实闯关（查看顶部三年级毕业进度条与预计毕业日期）',
                '答错跟着小卡学会，再做对一道【新题】，做不完自动保存顺延明日',
              ],
              buttonText: '三年级专场推进完成，去核对补录生词 →',
              kind: 'holiday_cycle_clearing',
            },
            {
              title: 'Step 3：顺手补录假日新碰到的生词（选做 · 语音一键填中文）',
              shortLabel: '补录私教/课外阅读新生词（无新增可直接点通关）',
              whyShort: '假日如果有私教课或阅读新碰到的单词，顺手录进词库；没有新增直接点通关即可！',
              checklist: [
                '检查今天是否有私教课笔记或阅读新遇到的生词需要补充入库',
                '若有新词点【✦ Gemini 一键自动填中文】核对入库；若无新增直接点下方通关按钮',
              ],
              buttonText: '区块一全部通关！',
              kind: 'vocab_recorder',
            },
          ],
        }
      : {
          id: 'block_school',
          iconName: 'icon_block_school',
          bgImage: '/images/ui/bg_block_school.png',
          title: '区块一：学校当天日常 + 三年级复习毕业专场',
          subtitle: '40 分钟 · 当天排雷/真生词/书面作业 + 专门 10–25 分钟推进三年级语/数/史阶梯毕业（无需凑录旧单词！）',
          minutes: isLight ? 25 : 40,
          accent: '#0f766e',
          bg: '#f0fdfa',
          steps: [
            {
              title: 'Step 1：学校当天课本复习排雷（对照互动电子课本）',
              shortLabel: '选科目页码展开电子课本：点词标黄入库 + Gemini 重点小测',
              whyShort: '纸质书对照下方电子课本：不懂的词直接点选即听发音、看变形并入库，写作业再也不卡壳！（若今天学校没开新课可直接点下一步）',
              checklist: [
                '点选今天上过的学校科目、分册与页码（选了英语，今天的英语题在区块四），点开下方【电子课本页码条】（希腊语、数学、历史、英语均已内置电子书，环境学翻纸质书）',
                '对照纸质书逐段过一遍：遇到不熟的词【直接点网页课文里的词】，听发音、在右侧悬浮小窗点【圈为重点并入库】，同时用铅笔把中文标在纸质书上并写今天日期',
                '点上方【✦ Gemini 提炼本页重点 + 3道随堂小测】（或用【🙈 遮住中文考自己】），检验今天重点是否真听懂',
                '把今天新接触的重点句子和刚圈出的生词【出声朗读 3 遍】',
              ],
              buttonText: '当天课本排雷完成，去核对补录生词',
              kind: 'school_plan',
            },
            {
              title: 'Step 2：补录当天真生词（不凑数、不重复劳动！）',
              shortLabel: '只录今天真正新碰到的生词（录完直接去下一步刷题，不用凑录单词！）',
              whyShort: '刚才在电子课本里点选入库的词已自动列在最下方！这里只录今天真正值得背的新词（将自动进入每日 3 次背词与 Practice），没新词直接下一步！',
              checklist: [
                '先看一眼最下方【今日已入库词表】：确认刚才在电子课本点选的生词已经自动存好',
                '若有课堂笔记本真生词，用语音念进左边希腊语框并点【✦ Gemini 一键自动填中文】入库；若今天无其他新词，直接点下一步！',
              ],
              buttonText: '生词核对完毕，去写学校作业',
              kind: 'vocab_recorder',
            },
            {
              title: 'Step 3：完成今日学校书面作业',
              shortLabel: '完成各科书面作业（作业少或无作业可快速进入 Step 4 三年级毕业专场）',
              whyShort: '学校书面作业不多时快速高质量写完，把省下的 15–25 分钟全部投入下一步【三年级语/数/史阶梯毕业专场】！',
              checklist: [
                '一口气认真完成今天各科的【全部书面作业】',
                '若遇到看不懂希腊语题干的题，可回看上方课本的【关联练习册 · ✦ Gemini 讲题思路】，看懂要求后自己动笔做',
                '真拿不准的题在纸质本上【画 ?】明天问老师，并在下方逐科点选完成项',
              ],
              buttonText: '作业完成，进入三年级语/数/史毕业专场 →',
              kind: 'school_homework',
            },
            {
              title: 'Step 4：三年级复习毕业专场 · 希腊语 / 数学 / 历史（Base 85% → 解锁 Extension 85%）',
              shortLabel: '专刷三年级语/数/史直至毕业（10–25分钟 · 答错必读5秒讲解 · 做不完顺延明日）',
              whyShort:
                '专门把三年级没听懂过的希腊语、历史及数学漏洞一节不落补齐毕业（绝不混四年级题凑数）！满 40 分钟后未做完的题自动精准顺延到明天！',
              checklist: [
                '在下方【🎓 三年级毕业专场】扎实闯关：先刷本节 Base（完成 ≥85% 且正确率 ≥80%）→ 解锁本节 Extension 拔高（完成 ≥85% 且 ≥80% 毕业）；三年级数学支持 8 题满分免修',
                '任何一题答错，都要跟着小卡自己推出答案，再换一道【新题】检验；隔天和第 7 天还会再考',
                '做到本区块满 40 分钟（或自主做完当前小节）即可点右下角通关，剩余进度精确顺延明天继续',
              ],
              buttonText: '区块一全部通关！',
              kind: 'weekday_b1_overflow',
            },
          ],
        };

  // 区块二：平日与假日 100% 保持原样不变（因为假日也会有私教课，且 /practice 刷题不变）
  const blockWebTutor: MissionBlockDef = {
    id: 'block_web',
    iconName: 'icon_block_web',
    bgImage: '/images/ui/bg_block_web_tutor.png',
      title: isLight
        ? '区块二：网站刷题 + 希腊语私教课（轻享 25 分）'
        : '区块二：网站刷题 + 希腊语私教课',
      subtitle: '40 分钟 · 内置矢量精排《私教 B 册》与 Gemini 讲题助学',
      minutes: isLight ? 25 : 40,
      accent: '#0071E3',
      bg: '#eff6ff',
      steps: [
        {
          title: 'Step 1：完成今日网站九大模块刷题',
          shortLabel: '完成今日网站九大模块日常刷题',
          whyShort: '听、说、拼、译四维反复提取（含你在电子课本点选入库的生词），记忆效率翻 3 倍！',
          checklist: [
            '点下方按钮进入刷题中心，完成今日九大模块（含示范中学双主科 8 题专项）',
            '认真看清每道题并关注下方实时正确率条',
            '刷完返回首页，继续推进私教课清单',
          ],
          buttonText: '网站刷题完成，去做私教课',
          kind: 'website_drills',
          linkTo: '/practice',
          linkLabel: '去刷题 →',
        },
        {
          title: 'Step 2：希腊语私教课（互动《B 册》复习、页码推进与补充内容记录）',
          shortLabel: '对照互动版《B 册》复习自测，记录本次私教课学习内容与额外补充，并同步推进页码',
          whyShort: '把每次私教课学到的《B 册》进度与老师额外补充的语法/内容完整记录下来，复习更有条理！',
          checklist: [
            '选好今天私教课模式（只复习 / 预习 + 复习），对照《B 册》电子书完成语法与生词复习',
            '把本次私教课学到的内容和老师额外补充的知识点写进下方记录框',
            '如有推进《B 册》页码，点「同步推进页码」更新学习进度；若今日主讲额外补充内容则勾选页码暂未推进',
          ],
          buttonText: '区块二全部通关！',
          kind: 'tutor_prep',
        },
      ],
  };

  const blockPreview: MissionBlockDef = isLongHoliday
    ? {
        id: 'block_preview',
        iconName: 'icon_block_preview',
        bgImage: '/images/ui/bg_block_preview.png',
        title: isLight
          ? '区块三：长假四年级以题代学超前营（轻享 25 分）'
          : '区块三：100% 纯四年级 · 先读课本认词 + 阶梯以题代学远征 + 双主科模考',
        subtitle:
          '40 分钟 · 严守纯四年级：前沿课文认词热身 → 希腊语&数学双主科 Base/Extension 阶梯超前推进 → 结营模考',
        minutes: isLight ? 25 : 40,
        accent: '#7c3aed',
        bg: '#f5f3ff',
        steps: [
          {
            title: 'Step 1：四年级《希腊语》前沿课文认词 & 热身探路（不计正确率 · 完成即解锁）',
            shortLabel: '通读四年级前沿课文认清生词 + 完成探路热身（预习不考正确率）',
            whyShort: '先认清四年级新单元核心词汇、读通原版课文，放心试错看懂讲解，再开启以题代学超前探索！',
            checklist: [
              '点听本节核心生词（陌生词点「+ 入库」直接送进每日 3 次背词与 Practice），并展开四年级电子课本通读',
              '完成下方【本课基石探路热身】（预习不考正确率，看懂讲解即可解锁下一步！）',
            ],
            buttonText: '四年级热身完成，进入四年级双主科超前探索主阵地 →',
            kind: 'five_min_scan',
          },
          {
            title: 'Step 2：四年级以题代学超前主阵地 · 希腊语 & 数学（先看课本认词 → Base 85% → Extension 85% · 不计正确率）',
            shortLabel: '一路超前探索四年级希腊语&数学（预习不考正确率 · 错题看懂讲解与追问即可推进）',
            whyShort:
              '每进新节先看对应课本页认清生词 → 扎实练完 Base 与 Extension（超前预习不计入正确率考核，放心思考试错，读懂讲解就是最大收获）！',
            checklist: [
              '新小节先在【📖 新课前哨卡】阅读对应原版课本页、认清重点词后再开题',
              '按【Base 基石探索 → Extension 拔高探索】稳步推进；预习不考正确率，答错跟着小卡学会，再做一道新题',
              '题量充沛，未做完自动保存顺延明日；收官日可开启结营双主科迷你模拟考',
            ],
            buttonText: campConfig?.miniMockActive
              ? '进入结营示范中学双主科迷你模拟考 →'
              : '进入希腊语精读与历史问答巩固 →',
            kind: 'weekday_b3_frontier',
          },
          campConfig?.miniMockActive
            ? {
                title: 'Step 3：结营 BOSS 验收 · 示范中学双主科迷你模拟考（数学 6 题 + 希腊语 6 题）',
                shortLabel: '三、四年级难度 · 仿示范中学考法',
                whyShort: '用 12 道高含金量双主科实战题检验本轮长假超前推进的真实战力！',
                checklist: [
                  '独立完成 6 道数学思维题 + 6 道希腊语深层语感题',
                  '做错的题跟着小卡学会，再做一道新题，全部吃透后结块通关',
                ],
                buttonText: '区块三全部通关！',
                kind: 'holiday_mini_mock',
              }
            : {
                title: 'Step 3：希腊语阅读理解 & 希腊历史专题（希腊语作答 + 深度讲解）',
                shortLabel: '希腊语阅读理解 5 题 + 历史专题 5 题（全希腊语实战）',
                whyShort: '锻炼示范中学必考的长文信息定位与全希腊语书面表达能力！',
                checklist: [
                  '完成阅读理解与历史专题问答，对照每题中文拆解与原文依据复盘后通关',
                ],
                buttonText: '区块三全部通关！',
                kind: 'holiday_reading_history',
              },
        ],
      }
    : isSingleHoliday
      ? {
          id: 'block_preview',
          iconName: 'icon_block_preview',
          bgImage: '/images/ui/bg_block_preview.png',
          title: isLight
            ? '区块三：四年级预习与以题代学超前营（轻享 25 分）'
            : '区块三：100% 纯四年级 · 课文认词探索 + 阅读历史 + 双主科超前专场（预习不计正确率）',
          subtitle:
            '40 分钟 · 纯四年级预习与超前体系（不计入正确率考核）：课文热身 + 阅读历史 + 下周探路 + 四年级语/数超前专场',
          minutes: isLight ? 25 : 40,
          accent: '#7c3aed',
          bg: '#f5f3ff',
          steps: [
            {
              title: 'Step 1：四年级《希腊语》前沿课文认词 & 6 题热身探路（不计正确率 · 完成即解锁）',
              shortLabel: '通读四年级前沿课文认清生词 + 完成探路热身（预习不考正确率）',
              whyShort: '彻底聚焦四年级预习！先认清前沿单元重点词汇并读通课文，放心试错、看懂讲解即解锁下一步！',
              checklist: [
                '点听本节重点生词（陌生词点「+ 入库」），展开四年级课本页通读课文',
                '完成最下方【本课基石探路热身】（预习不考正确率，看懂讲解即可解锁下一步！）',
              ],
              buttonText: '四年级热身完成，去做阅读理解与历史问答 →',
              kind: 'five_min_scan',
            },
            {
              title: 'Step 2：希腊语阅读理解 & 希腊历史专题（希腊语出题 · 希腊语答题 · 不计正确率）',
              shortLabel: '希腊语阅读理解 5 题 + 历史专题 5 题（有提示试错 + 深度讲解）',
              whyShort: '全希腊语读题、在网页用希腊语作答，重点是每做完一题精读弹出的「中文拆解 + 原文依据 + 语法史实讲解」！',
              checklist: [
                '先读【📘 简易希腊语阅读理解】短文，用希腊语在网页回答 5 道题，【每做完一题认真读完下方题目深度讲解】',
                '切换到【🏛️ 希腊历史专题问答】，结合核心历史术语卡，用希腊语回答 5 道历史问题',
                '仔细对照每题结算后的【①题干拆解 ②标准答句 ③原文依据 ④语法与历史精讲】彻底吃透',
              ],
              buttonText: '阅读与历史精讲完成，去做下周新课探路题 →',
              kind: 'holiday_reading_history',
            },
            {
              title: 'Step 3：下周新课轻预习 & 少许网页预习探路题（6 题 · 不计正确率）',
              shortLabel: '展开下周新课电子课本 + 网页完成 6 道预习探路题',
              whyShort: '自动顺延下周新课页码，先看 30 秒中文导读，再直接在网页完成 6 道探路题并看懂讲解！',
              checklist: [
                '核对上方自动顺延的下周新课科目与页码，点开【电子课本页码条】浏览新课文（不懂的词直接点选）',
                '看一遍【🎬 新课导读】，可点右上角按钮一键把 6 个预习核心新词收入词库',
                '在网页直接完成【6 道非选择题预习探路题】，逐题看懂讲解',
              ],
              buttonText: '探路完成，进入四年级双主科超前探索专场 →',
              kind: 'holiday_preview_drills',
            },
            {
              title: 'Step 4：四年级语/数以题代学超前专场（先读课本认词 → Base 85% → Extension 85% · 不计正确率）',
              shortLabel: '以题代学超前探索四年级希腊语&数学（预习不考正确率 · 满40分钟通关）',
              whyShort:
                '先看对应原版课本页认词，再按 Base → Extension 两级阶梯轻松推进四年级双主科；超前预习不计入正确率考核，放心思考试错！',
              checklist: [
                '新小节先看【📖 新课前哨卡】读课本认生词，再依次探索 Base 与 Extension（完成 ≥85% 题量即推进，不考正确率）',
                '答错跟着小卡学会，再做一道新题；时长达标即可通关，未做完自动保存顺延',
              ],
              buttonText: '区块三全部通关！',
              kind: 'weekday_b3_frontier',
            },
          ],
        }
      : {
          id: 'block_preview',
          iconName: 'icon_block_preview',
          bgImage: '/images/ui/bg_block_preview.png',
          title: isLight
            ? '区块三：四年级课文热身 + 预习与超前（轻享 20 分）'
            : '区块三：100% 纯四年级 · 课文认词热身 + 明日预习 + 双主科超前专场（预习不计正确率）',
          subtitle: isLight
            ? '20 分钟轻享 · 四年级前沿课文认词热身 + 重点预习 1 科 + 超前探索（不计正确率）'
            : '40 分钟 · 纯四年级预习与超前（不计入正确率考核）：前沿课文热身 + 明日新课预习 + 语/数超前专场',
          minutes: isLight ? 20 : 40,
          accent: '#7c3aed',
          bg: '#f5f3ff',
          steps: [
            {
              title: 'Step 1：四年级《希腊语》前沿课文认词 & 6 题热身探路（不计正确率 · 完成即解锁）',
              shortLabel: '通读四年级前沿课文认清生词 + 完成探路热身（预习不考正确率）',
              whyShort: '三年级复习已全部归入区块一！区块三 100% 聚焦四年级预习与超前：先读通前沿课文认生词，完成热身看懂讲解即解锁下一步（不计入正确率）！',
              checklist: [
                '点听上方【本课重点词】（陌生词点「+ 入库」直接进每日 3 次背词与 Practice），并展开四年级电子课本通读课文',
                '完成最下方的【本课基石探路热身】（预习不考正确率，看懂讲解即解锁下一步！）',
              ],
              buttonText: '四年级热身完成，去预习明天新课 →',
              kind: 'five_min_scan',
            },
            {
              title: 'Step 2：预习明天学校新课（至少 2 科 · 对照导读往书上做记号）',
              shortLabel: '预习明天至少 2 科：Gemini 抄书导读、通读、写大意核对要点',
              whyShort: '提前把重点生词标在纸质书上、搞懂课文讲什么，明天听课像开卷！（可一键套用系统统筹推荐下一页，告别重复点同两页！）',
              checklist: [
                '选好明天要预习的【科目、分册和页码】（建议优先选「希腊语 + 数学」两大核心主科；可点下方系统领航条一键填入推荐下一页）',
                '语言/历史/英语：点【✦ Gemini 预习导读 & 抄书指南】，把推荐重点词和自己点选的不懂词【用铅笔标在纸质书上】（核心词也可顺手圈重点入库）',
                '展开电子书页对照纸质书【出声通读 1 遍】（历史课可顺手点听对应的历史故事音频！）',
                '合上书在下方写出【中文大意】，立即对照自动解锁的【课本 3 条真实要点】自查理解是否准确',
              ],
              buttonText: '新课预习完成，去扫练习册',
              kind: 'multi_preview',
            },
            {
              title: 'Step 3：预习明天对应练习册（Gemini 助你提前看懂每道题干！）',
              shortLabel: '展开练习册页码，结合 Gemini 讲题读懂题干要求并标指令词',
              whyShort: '不要求提前做完，但必须把每道题的希腊语要求（划线/填空/改写）看懂标好，明天课堂动笔稳准快！',
              checklist: [
                '选好明天对应练习册与页码（支持多本，数学 4 册练习册已全部内置；环境学直接翻纸质练习册）',
                '展开练习册页或点【✦ Gemini 翻译本页题干 & 讲讲怎么做】，把看不懂的指令词【用铅笔标在纸质练习册上】',
                '勾选下方预习发现项，把明天最想重点听老师讲的题记一句备注',
              ],
              buttonText: '练习册扫读完成，进入四年级语/数以题代学超前专场 →',
              kind: 'workbook_check',
            },
            {
              title: 'Step 4：四年级希腊语 & 数学 · 以题代学超前预习专场（先读课本认词 → Base 85% → Extension 85% · 不计正确率）',
              shortLabel: '10–15分钟以上阶梯超前探索四年级语&数（预习不考正确率 · 答错看讲解与追问即可推进）',
              whyShort:
                '按「先读对应原版课本页认清生词 → 探索 Base 与 Extension」稳扎稳打往前推；超前预习不计入正确率考核，放心思考试错！',
              checklist: [
                '每进入四年级新小节，先在【📖 新课前哨卡】看懂对应电子课本页、把陌生词收进词库后再开题',
                '完成 Base 与 Extension 探索（各完成 ≥85% 题量即推进，不考正确率）；答错跟着小卡学会，再做一道新题',
                '做到本区块满 40 分钟即可随时通关，当前小节未做完进度精确顺延明天继续',
              ],
              buttonText: '区块三全部通关！',
              kind: 'weekday_b3_frontier',
            },
          ],
        };

  // 无论平日、单休还是长假，始终完整展示三大板块，绝不缺失板块一！
  return [blockSchool, blockWebTutor, blockPreview];
}

const DailyMissionHall: React.FC = () => {
  // Reactive Greek date (Europe/Athens): automatically flips at 00:00 Greek time even if iPad tab stays open overnight!
  const [todayStr, setTodayStr] = useState<string>(() => getTodayStr());
  const actualMode = useMemo(() => getDayMode(todayStr), [todayStr]);

  const [sharedState, setSharedState] = useState<SharedState>(() => getInitialLocalState());
  const sharedStateRef = useRef<SharedState>(sharedState);
  sharedStateRef.current = sharedState;

  const [dbStatus, setDbStatus] = useState<DbConnectionStatus>('connecting');

  // Global wall-clock tick (only active when at least one timer is running)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Active wizard state (restored across browser refresh via sessionStorage)
  const [activeBlockId, setActiveBlockId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(`leon_active_wizard_${getTodayStr()}`) || null;
    } catch {
      return null;
    }
  });
  const [earlyFinishMsg, setEarlyFinishMsg] = useState<string | null>(null);
  const [g3GateWarn, setG3GateWarn] = useState<string | null>(null);
  // 仅记录当前正在「浏览」的步骤索引，与云端已达进度 currentStep 解耦：回看上一步绝不倒退进度或重置已完成状态
  const [viewingStepByBlock, setViewingStepByBlock] = useState<Record<string, number>>({});

  const setActiveWizardBlock = (blockId: string | null) => {
    setActiveBlockId(blockId);
    try {
      const key = `leon_active_wizard_${todayStr}`;
      if (blockId) {
        sessionStorage.setItem(key, blockId);
      } else {
        sessionStorage.removeItem(key);
      }
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('leon:wizard-block-changed'));
    }
  };

  useEffect(() => {
    const onOpenWizard = (ev: Event) => {
      const blockId = (ev as CustomEvent<string>).detail;
      if (blockId) {
        setNowMs(Date.now());
        setActiveWizardBlock(blockId);
      }
    };
    window.addEventListener('leon:open-wizard-block', onOpenWizard);
    return () => window.removeEventListener('leon:open-wizard-block', onOpenWizard);
  }, [todayStr]);

  // Modals & collapsible panels
  const [showQuickRecorder, setShowQuickRecorder] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showMakeupModal, setShowMakeupModal] = useState(false);

  const pendingMakeupRequests = useMemo(
    () => getPendingMakeupRequests(sharedState.makeup_requests),
    [sharedState.makeup_requests]
  );

  const todayMakeupApproved = useMemo(
    () => isMakeupApproved(sharedState.makeup_requests, todayStr),
    [sharedState.makeup_requests, todayStr]
  );

  const handleSaveMakeupPatch = useCallback(async (patch: MakeupCheckInMap) => {
    if (!patch || Object.keys(patch).length === 0) return;
    const prevMakeup = sharedStateRef.current.makeup_requests;
    setSharedState((prev) => {
      const next: SharedState = {
        ...prev,
        makeup_requests: {
          ...(prev.makeup_requests || {}),
          ...patch,
        },
      };
      sharedStateRef.current = next;
      return next;
    });
    try {
      await saveMakeupRequestsPatch(patch);
    } catch (err) {
      setSharedState((prev) => {
        const reverted: SharedState = {
          ...prev,
          makeup_requests: prevMakeup || {},
        };
        sharedStateRef.current = reverted;
        return reverted;
      });
      throw err;
    }
  }, []);
  const [activeFlashcardSlot, setActiveFlashcardSlot] = useState<VocabSlot | null>(null);
  const [selectedGlossaryBook, setSelectedGlossaryBook] = useState<'glossary-a2' | 'glossary-b1'>('glossary-a2');
  const [showGlossaryPicker, setShowGlossaryPicker] = useState(false);
  const [glossarySearch, setGlossarySearch] = useState('');
  const [glossarySavedMsg, setGlossarySavedMsg] = useState<string | null>(null);
  const [historyGradeFilter, setHistoryGradeFilter] = useState<3 | 4>(4);
  const [historySyncMsg, setHistorySyncMsg] = useState<string | null>(null);
  const [sanctuaryToast, setSanctuaryToast] = useState<string | null>(null);

  const goldSummary = useMemo(
    () => evaluateGoldSaintDailySummary(todayStr, sharedState),
    [todayStr, sharedState]
  );

  // 晋级黄金十二宫各宫时自动发放对应圣域道具礼包（每宫精确发放一次，可永久累积）
  // 必须等云端分片真正连通且水合后再核验，绝不拿未加载的 localStorage 空壳覆盖云端沙漏/护盾余额
  useEffect(() => {
    if (dbStatus !== 'connected-server' || !sharedState._shardsHydrated) return;
    if ((sharedState.score || 0) < 3401) return;
    const res = syncPalaceRelicGrants(sharedState.score || 0, sharedState.gold_saint_sanctuary);
    if (res.newlyClaimedPalaces.length > 0) {
      saveSharedState({ gold_saint_sanctuary: res.nextSanctuary });
      setSharedState((prev) => ({ ...prev, gold_saint_sanctuary: res.nextSanctuary }));
      const partsMsg = [
        `时空逆转沙漏 +${res.grantedTotals.hourglass}`,
        `黄金圣衣护盾 +${res.grantedTotals.shield}`,
        ...(res.grantedTotals.flame > 0 ? [`雅典娜续命火种 +${res.grantedTotals.flame}`] : []),
      ];
      setSanctuaryToast(
        `🎁 黄金第 ${res.newlyClaimedPalaces.join('/')} 宫圣域礼包已自动入包：${partsMsg.join('、')}！`
      );
    }
  }, [dbStatus, sharedState._shardsHydrated, sharedState.score, sharedState.gold_saint_sanctuary]);

  // Subscribe to Firebase shared_state
  useEffect(() => {
    const unsub = subscribeToSharedState(
      (next) => {
        sharedStateRef.current = next;
        setSharedState(next);
      },
      (status) => setDbStatus(status)
    );
    return () => unsub();
  }, []);

  // Greek Midnight (00:00 Europe/Athens) Auto-Reset:
  // Even if iPad Safari stays open overnight or wakes from sleep, clear all in-memory progress & switch to a clean 0% new day.
  useEffect(() => {
    const checkGreekDayRollover = () => {
      const currentGreekDate = getTodayStr();
      if (currentGreekDate !== todayStr) {
        try {
          sessionStorage.removeItem(`leon_active_wizard_${todayStr}`);
        } catch {}
        setTodayStr(currentGreekDate);
        setActiveBlockId(null);
        setViewingStepByBlock({});
        setEarlyFinishMsg(null);
        setShowQuickRecorder(false);
        setActiveFlashcardSlot(null);
        setShowGlossaryPicker(false);
        setHistorySyncMsg(null);
        setNowMs(Date.now());
      }
    };
    const intervalId = window.setInterval(checkGreekDayRollover, 30_000);
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        checkGreekDayRollover();
      }
    };
    const onFocus = () => {
      setNowMs(Date.now());
      checkGreekDayRollover();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onFocus);
    };
  }, [todayStr]);

  const todayMission: DailyMissionRecord = useMemo(() => {
    const saved = sharedState.daily_missions?.[todayStr];
    if (saved) return saved;
    return createDefaultMissionRecord(todayStr);
  }, [sharedState.daily_missions, todayStr]);

  const campConfig = sharedState.adaptive_mastery_state?.longHolidayCamp;
  const detailedMode: DetailedDayMode = useMemo(
    () => resolveDetailedDayMode(todayStr, todayMission, campConfig),
    [todayStr, todayMission, campConfig]
  );
  const activeMode: DayMode = useMemo(
    () => resolveActiveDayMode(todayStr, todayMission, campConfig),
    [todayStr, todayMission, campConfig]
  );
  const breakSpanInfo = useMemo(() => getConsecutiveBreakSpan(todayStr), [todayStr]);
  const cycleWindowInfo = useMemo(
    () => findLastCycleWindow(todayStr, sharedState.daily_missions),
    [todayStr, sharedState.daily_missions]
  );
  const guidedPreviewRecs = useMemo(
    () => recommendGuidedPreviewTargets(sharedState, todayStr),
    [sharedState, todayStr]
  );

  const blocks = useMemo(
    () => buildBlocksForMode(detailedMode, todayMission, campConfig),
    [detailedMode, todayMission, campConfig]
  );

  // Compute Block Time Carry-Over (if block N finished or paused short of target, carry deficit to block N+1!)
  const blockCarryOverMap = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    let pendingCarrySec = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      map[b.id] = pendingCarrySec;
      const st = todayMission.blocks?.[b.id];
      const baseTargetSec = b.minutes * 60 + pendingCarrySec;
      // Carry over deficit only if this block was explicitly worked on & marked done (or paused with partial time)
      // Specifically: if a block is done or in_progress with elapsedSec > 0 and elapsedSec < baseTargetSec,
      // and the user moved on, carry the remaining deficit forward so total 120m stays intact!
      if (st && st.status === 'done' && st.elapsedSec > 0 && st.elapsedSec < baseTargetSec) {
        pendingCarrySec = baseTargetSec - st.elapsedSec;
      } else {
        pendingCarrySec = 0;
      }
    }
    return map;
  }, [blocks, todayMission.blocks]);

  // Compute Vocab 3x Timer Carry-Over (each default 10m; deficit from morning -> afternoon -> night!)
  const vocabTimers = useMemo(() => {
    const raw = todayMission.vocabTimers || {
      morning: { elapsedSec: 0, completed: Boolean(todayMission.vocabChecks?.morning) },
      afternoon: { elapsedSec: 0, completed: Boolean(todayMission.vocabChecks?.afternoon) },
      night: { elapsedSec: 0, completed: Boolean(todayMission.vocabChecks?.night) },
    };
    const MAX_VOCAB_SLOT_SEC = 25 * 60; // 防止锁屏忘停计时器导致单段漂移至 80 分钟
    const mLive = Math.min(MAX_VOCAB_SLOT_SEC, getLiveElapsedSec(raw.morning?.elapsedSec, raw.morning?.runningSinceMs, nowMs));
    const aLive = Math.min(MAX_VOCAB_SLOT_SEC, getLiveElapsedSec(raw.afternoon?.elapsedSec, raw.afternoon?.runningSinceMs, nowMs));
    const nLive = Math.min(MAX_VOCAB_SLOT_SEC, getLiveElapsedSec(raw.night?.elapsedSec, raw.night?.runningSinceMs, nowMs));

    const mTarget = DEFAULT_VOCAB_SLOT_SEC;
    const mDeficit =
      raw.morning.completed && mLive < mTarget
        ? mTarget - mLive
        : 0;

    const aTarget = DEFAULT_VOCAB_SLOT_SEC + mDeficit;
    const aDeficit =
      raw.afternoon.completed && aLive < aTarget
        ? aTarget - aLive
        : 0;

    const nTarget = DEFAULT_VOCAB_SLOT_SEC + aDeficit;

    return {
      morning: { ...raw.morning, elapsedSec: mLive, isRunning: Boolean(raw.morning?.runningSinceMs), targetSec: mTarget, carrySec: 0 },
      afternoon: { ...raw.afternoon, elapsedSec: aLive, isRunning: Boolean(raw.afternoon?.runningSinceMs), targetSec: aTarget, carrySec: mDeficit },
      night: { ...raw.night, elapsedSec: nLive, isRunning: Boolean(raw.night?.runningSinceMs), targetSec: nTarget, carrySec: aDeficit },
    };
  }, [todayMission.vocabTimers, todayMission.vocabChecks, nowMs]);

  const activeBlock = useMemo(
    () => blocks.find((b) => b.id === activeBlockId) || null,
    [blocks, activeBlockId]
  );

  const todayWebCompleted = useMemo(() => {
    return sharedState.completed_date_modules?.[todayStr] || [];
  }, [sharedState.completed_date_modules, todayStr]);

  const todayWords = useMemo(() => {
    return (sharedState.custom_vocab || []).filter(
      (w: any) =>
        w?.note_date === todayStr &&
        w?.source !== 'history_story' &&
        w?.book_id !== '历史故事词汇'
    );
  }, [sharedState.custom_vocab, todayStr]);

  const streak = useMemo(
    () => calculateMissionStreak(sharedState.daily_missions, todayStr, sharedState.makeup_requests),
    [sharedState.daily_missions, todayStr, sharedState.makeup_requests]
  );

  const currentLevel = useMemo(
    () => getScoutLevelInfo(sharedState.score || 0),
    [sharedState.score]
  );

  const featuredSaintSplash = useMemo(
    () => getFeaturedSplashPalace(sharedState.score || 0),
    [sharedState.score]
  );

  const [activeSaintSplash, setActiveSaintSplash] = useState<{
    palace: LevelInfo;
    mode: SaintSplashMode;
    isPreview: boolean;
    isPromotion?: boolean;
    autoCloseDaily: boolean;
  } | null>(null);

  // Auto-play Gold Saint welcome splash on site open (>= 3,401 XP) & full awakening coronation on live palace promotion
  useEffect(() => {
    if (currentLevel.tier !== 'gold_saint') return;
    if (typeof window === 'undefined') return;
    const palaceNo = currentLevel.palaceNo || 1;
    const promotionKey = 'leon_gold_saint_last_palace_v1';
    const sessionKey = `leon_gold_saint_daily_splash_v2_${todayStr}`;

    try {
      const prevRaw = window.localStorage.getItem(promotionKey);
      const prevPalace = prevRaw ? Number(prevRaw) : 0;
      if (prevPalace > 0 && palaceNo > prevPalace) {
        window.localStorage.setItem(promotionKey, String(palaceNo));
        window.sessionStorage.setItem(sessionKey, currentLevel.id);
        setActiveSaintSplash({
          palace: currentLevel,
          mode: 'awakening',
          isPreview: false,
          isPromotion: true,
          autoCloseDaily: false,
        });
        return;
      }
      if (!prevRaw) {
        window.localStorage.setItem(promotionKey, String(palaceNo));
      }
      if (window.sessionStorage.getItem(sessionKey)) return;
      window.sessionStorage.setItem(sessionKey, currentLevel.id);
    } catch {
      // Ignore storage restrictions
    }

    setActiveSaintSplash({
      palace: currentLevel,
      mode: 'daily',
      isPreview: false,
      isPromotion: false,
      autoCloseDaily: true,
    });
  }, [currentLevel, todayStr]);

  // Paper glossary progress
  const glossaryList = useMemo(() => {
    const key = selectedGlossaryBook === 'glossary-b1' ? 'B1' : 'A2';
    return (((glossaryV2Data as any).lists || {})[key] || []) as Array<{
      idx: number;
      word_greek: string;
      word_chinese: string;
      unit?: number;
    }>;
  }, [selectedGlossaryBook]);

  const glossaryFrontier = useMemo(() => {
    return getBookFrontier(sharedState.page_progress || [], selectedGlossaryBook);
  }, [sharedState.page_progress, selectedGlossaryBook]);

  const b1Frontier = useMemo(() => {
    return getBookFrontier(sharedState.page_progress || [], 'b1') || 36;
  }, [sharedState.page_progress]);

  const currentFrontierWord = useMemo(() => {
    if (!glossaryFrontier) return null;
    return glossaryList.find((w) => w.idx === glossaryFrontier) || glossaryList[glossaryFrontier - 1] || null;
  }, [glossaryList, glossaryFrontier]);

  const glossaryCandidates = useMemo(() => {
    const q = glossarySearch.trim();
    if (q) {
      const normQ = normalizeGreekKey(q);
      const numQ = Number(q);
      return glossaryList
        .filter((w) => {
          if (Number.isFinite(numQ) && numQ > 0 && w.idx === numQ) return true;
          if (normQ && normalizeGreekKey(w.word_greek).includes(normQ)) return true;
          if (w.word_chinese.includes(q)) return true;
          return false;
        })
        .slice(0, 24);
    }
    const startIdx = Math.max(0, glossaryFrontier);
    return glossaryList.slice(startIdx, startIdx + 24);
  }, [glossaryList, glossaryFrontier, glossarySearch]);

  const targetBlockTotalSec = useMemo(
    () => blocks.reduce((sum, b) => sum + b.minutes * 60, 0),
    [blocks]
  );

  const englishWordsDone = coreWordsDone(coreOf(sharedState.adaptive_mastery_state), todayStr);
  const dailyXpBreakdown = useMemo(() => {
    return evaluateDailyXpRewards({
      todayStr,
      mission: todayMission,
      completedModules: todayWebCompleted,
      dailyRewardsAwarded: sharedState.daily_rewards_awarded,
      blockIds: blocks.map((b) => b.id),
      targetBlockTotalSec,
      nowMs,
      makeupRequests: sharedState.makeup_requests,
      englishWordsDone,
    }).breakdown;
  }, [todayStr, todayMission, todayWebCompleted, englishWordsDone, sharedState.daily_rewards_awarded, sharedState.makeup_requests, blocks, targetBlockTotalSec, nowMs]);

  const dailyRewardClaimed = dailyXpBreakdown.fullScoreReached;

  // 清除昨日未暂停计时器的 runningSinceMs，防止跨夜误算挂机时长，仅按昨日实际已落盘 elapsedSec 补结算
  const stripRunningTimersForPastDay = (rec: DailyMissionRecord): DailyMissionRecord => {
    const cleanBlocks: Record<string, DailyMissionBlockState> = {};
    for (const [k, b] of Object.entries(rec.blocks || {})) {
      if (!b) continue;
      cleanBlocks[k] = b.runningSinceMs ? { ...b, runningSinceMs: null } : b;
    }
    const vt = rec.vocabTimers;
    const cleanVocabTimers = vt
      ? {
          morning: vt.morning?.runningSinceMs ? { ...vt.morning, runningSinceMs: null } : vt.morning,
          afternoon: vt.afternoon?.runningSinceMs ? { ...vt.afternoon, runningSinceMs: null } : vt.afternoon,
          night: vt.night?.runningSinceMs ? { ...vt.night, runningSinceMs: null } : vt.night,
        }
      : undefined;
    return {
      ...rec,
      blocks: cleanBlocks,
      ...(cleanVocabTimers ? { vocabTimers: cleanVocabTimers } : {}),
    };
  };

  // 统一评估昨日（跨夜/离线兜底补结算）与今日的未入账每日里程碑及 Combo 标记
  const evaluatePendingDailyRewards = useCallback(
    (state: SharedState, currentDateStr: string, evalNowMs: number) => {
      const baseRewards = state.daily_rewards_awarded || {};
      let rollingRewards: Record<string, boolean> = { ...baseRewards };
      let totalNewlyEarnedXp = 0;

      // 正确率奖改为全天收尾才结算后，隔一两天没打开网站也不能漏发：先按日期从早到晚补结前天、大前天
      for (const back of [3, 2]) {
        const d = addDaysStr(currentDateStr, -back);
        if (!state.daily_missions?.[d]) continue;
        const gs = evaluateGoldSaintXpIncrement(d, state, rollingRewards, true);
        totalNewlyEarnedXp += gs.newlyEarnedXp;
        rollingRewards = gs.nextDailyRewardsAwarded;
      }

      const yesterdayStr = addDaysStr(currentDateStr, -1);
      const datesToCheck: Array<{ date: string; isPast: boolean }> = [
        { date: yesterdayStr, isPast: true },
        { date: currentDateStr, isPast: false },
      ];

      for (const { date, isPast } of datesToCheck) {
        const rawMission = state.daily_missions?.[date];
        const completedMods = state.completed_date_modules?.[date] || [];
        if (isPast && !rawMission && completedMods.length === 0) continue;

        const missionForEval = rawMission
          ? isPast
            ? stripRunningTimersForPastDay(rawMission)
            : rawMission
          : createDefaultMissionRecord(date);
        const modeForDate = resolveDetailedDayMode(
          date,
          missionForEval,
          state.adaptive_mastery_state?.longHolidayCamp
        );
        const blocksForDate = buildBlocksForMode(
          modeForDate,
          missionForEval,
          state.adaptive_mastery_state?.longHolidayCamp
        );
        const targetSecForDate = blocksForDate.reduce((sum, b) => sum + b.minutes * 60, 0);

        const res = evaluateDailyXpRewards({
          todayStr: date,
          mission: missionForEval,
          completedModules: completedMods,
          dailyRewardsAwarded: rollingRewards,
          blockIds: blocksForDate.map((b) => b.id),
          targetBlockTotalSec: targetSecForDate,
          nowMs: evalNowMs,
          makeupRequests: state.makeup_requests,
          englishWordsDone: coreWordsDone(coreOf(state.adaptive_mastery_state), date),
        });

        totalNewlyEarnedXp += res.newlyEarnedXp;
        rollingRewards = res.nextDailyRewardsAwarded;

        // 黄金十二宫（>=3,401 XP）专属精准连击 A/B/C 三轨增量结算
        const dayFinished =
          isPast ||
          (Boolean(rollingRewards[`${date}:drills`]) &&
            blocksForDate.every((b) => missionForEval.blocks?.[b.id]?.status === 'done'));
        const gsInc = evaluateGoldSaintXpIncrement(date, state, rollingRewards, dayFinished);
        totalNewlyEarnedXp += gsInc.newlyEarnedXp;
        rollingRewards = gsInc.nextDailyRewardsAwarded;

        // 翻身题：曾经做错、隔天或第 7 天不看提示做对
        const turn = evaluateTurnaroundXp(date, countTurnarounds(state.answer_log || [], date), rollingRewards);
        totalNewlyEarnedXp += turn.newlyEarnedXp;
        rollingRewards = turn.nextDailyRewardsAwarded;
      }

      const hasMissingFlag = Object.keys(rollingRewards).some(
        (k) => Boolean(rollingRewards[k]) && !baseRewards[k]
      );

      return {
        newlyEarnedXp: totalNewlyEarnedXp,
        nextDailyRewardsAwarded: rollingRewards,
        hasMissingFlag,
      };
    },
    []
  );

  const unsavedNow = useUnsavedLabels();
  const settlingRewardsRef = useRef(false);
  const settleRetryRef = useRef<{ timer?: number; tries: number }>({ tries: 0 });

  const triggerDailyXpSettlement = useCallback(async () => {
    if (settlingRewardsRef.current) return;
    const preCheck = evaluatePendingDailyRewards(sharedStateRef.current, todayStr, Date.now());
    if (preCheck.newlyEarnedXp <= 0 && !preCheck.hasMissingFlag) return;

    settlingRewardsRef.current = true;
    try {
      const committed = await settleDailyXpRewardsAtomic((serverState) =>
        evaluatePendingDailyRewards(serverState, todayStr, Date.now())
      );
      if (committed) {
        setSharedState((prev) => {
          const next: SharedState = {
            ...prev,
            score: committed.nextScore,
            daily_rewards_awarded: committed.nextDailyRewardsAwarded,
          };
          sharedStateRef.current = next;
          return next;
        });
        settleRetryRef.current.tries = 0;
      } else if (settleRetryRef.current.tries < 6) {
        // 没结算成（多半是网络）：半分钟后再来。奖励有发放标记，不会重复加分
        const retry = settleRetryRef.current;
        retry.tries += 1;
        window.clearTimeout(retry.timer);
        retry.timer = window.setTimeout(() => void triggerSettlementRef.current(), 30_000);
      }
    } finally {
      settlingRewardsRef.current = false;
    }
  }, [evaluatePendingDailyRewards, todayStr]);

  const triggerSettlementRef = useRef(triggerDailyXpSettlement);
  useEffect(() => {
    triggerSettlementRef.current = triggerDailyXpSettlement;
  }, [triggerDailyXpSettlement]);
  useEffect(() => {
    const retry = settleRetryRef.current;
    return () => window.clearTimeout(retry.timer);
  }, []);

  // 自动兜底结算：云端同步且全量分片水合就绪后，无论通过背单词打卡、计时暂停、/practice 刷题、使用护盾还是 /history 听故事达标，
  // 甚至跨夜未返回首页导致昨日漏结，均自动原子写入云端 score 与 daily_rewards_awarded，彻底杜绝 Combo 断连与黄金十二宫加分漏结。
  useEffect(() => {
    if (dbStatus !== 'connected-server' || !sharedState._shardsHydrated) return;
    const pending = evaluatePendingDailyRewards(sharedState, todayStr, Date.now());
    if (pending.newlyEarnedXp > 0 || pending.hasMissingFlag) {
      void triggerDailyXpSettlement();
    }
  }, [
    dbStatus,
    todayStr,
    sharedState._shardsHydrated,
    sharedState.daily_missions,
    sharedState.completed_date_modules,
    sharedState.daily_rewards_awarded,
    sharedState.makeup_requests,
    sharedState.answer_log,
    sharedState.gold_saint_sanctuary,
    evaluatePendingDailyRewards,
    triggerDailyXpSettlement,
  ]);

  // Persist helper — 统一走串行原子队列 `mutateMissionTimersAtomic` 更新 `daily_missions.<todayStr>`，
  // 彻底消除 `saveSharedState` 整表覆盖与 `toggleChecklistKey` / 计时器 Transaction 并发互相冲掉已勾选清单的竞态。
  const updateTodayMission = (
    updater: (prev: DailyMissionRecord) => DailyMissionRecord,
    extraUpdates?: Partial<SharedState>
  ) => {
    if (extraUpdates && Object.keys(extraUpdates).length > 0) {
      const latest = sharedStateRef.current;
      const mergedExtra: SharedState = {
        ...latest,
        ...extraUpdates,
      };
      sharedStateRef.current = mergedExtra;
      setSharedState(mergedExtra);
      void saveSharedState(extraUpdates);
    }

    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => updater(prev)).then(() => {
      void triggerDailyXpSettlement();
    });
  };

  const updateBlockLogs = (updater: (prev: DailyBlockLogs) => DailyBlockLogs) => {
    updateTodayMission((prev) => ({
      ...prev,
      blockLogs: updater(prev.blockLogs || {}),
    }));
  };

  // Ensure default 2 preview subject slots exist when entering multi_preview
  const previewLogs: PreviewSubjectLog[] = useMemo(() => {
    const existing = todayMission.blockLogs?.previews;
    if (existing && existing.length >= 2) return existing;
    if (existing && existing.length === 1) return [...existing, makePreviewLog('历史 (Ιστορία)')];
    return [makePreviewLog('希腊语 (Γλώσσα)'), makePreviewLog('历史 (Ιστορία)')];
  }, [todayMission.blockLogs?.previews]);

  const updatePreviewRow = (id: string, patch: Partial<PreviewSubjectLog>) => {
    updateBlockLogs((prev) => {
      const base =
        prev.previews && prev.previews.length >= 2
          ? prev.previews
          : previewLogs;
      return {
        ...prev,
        previews: base.map((p) => {
          if (p.id !== id) return p;
          const subjectChanged =
            patch.subject !== undefined && patch.subject !== p.subject;
          return {
            ...p,
            ...patch,
            ...(subjectChanged
              ? { bookId: undefined, aiKeyPoints: [] }
              : {}),
          };
        }),
      };
    });
  };

  const addPreviewRow = () => {
    updateBlockLogs((prev) => {
      const base =
        prev.previews && prev.previews.length >= 2
          ? prev.previews
          : previewLogs;
      return {
        ...prev,
        previews: [...base, makePreviewLog('环境学 (Μελέτη Περιβάλλοντος)')],
      };
    });
  };

  const removePreviewRow = (id: string) => {
    updateBlockLogs((prev) => {
      const base =
        prev.previews && prev.previews.length >= 2
          ? prev.previews
          : previewLogs;
      if (base.length <= 1) return prev;
      return {
        ...prev,
        previews: base.filter((p) => p.id !== id),
      };
    });
  };

  // Unified wall-clock ticker: runs ONLY while at least one timer has an active runningSinceMs.
  // Because all elapsed times are derived from (baseElapsedSec + (nowMs - runningSinceMs)/1000),
  // refreshing, switching tabs, jumping to /practice, or locking the iPad NEVER loses a single second.
  const hasAnyRunningTimer = useMemo(() => {
    const anyBlock = Object.values(todayMission.blocks || {}).some((b) => Boolean(b?.runningSinceMs));
    const vt = todayMission.vocabTimers;
    const anyVocab = Boolean(
      vt?.morning?.runningSinceMs || vt?.afternoon?.runningSinceMs || vt?.night?.runningSinceMs
    );
    const anyOldNotes = Boolean(todayMission.oldNotesTimer?.runningSinceMs);
    return anyBlock || anyVocab || anyOldNotes;
  }, [todayMission.blocks, todayMission.vocabTimers, todayMission.oldNotesTimer]);

  useEffect(() => {
    if (!hasAnyRunningTimer) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasAnyRunningTimer]);

  // 首页自动无感检测并升级新版本（绝不打断正在运行的计时器、向导或录词弹窗；空闲或切回安全状态时自动换新版）
  const [pendingHomeBuild, setPendingHomeBuild] = useState<string | null>(null);
  useEffect(() => {
    return watchForNewVersion((build, awayMs) => {
      setPendingHomeBuild(build);
      if (awayMs >= LONG_AWAY_MS && !hasAnyRunningTimer) {
        reloadToBuild(build);
      }
    });
  }, [hasAnyRunningTimer]);
  useEffect(() => {
    if (
      pendingHomeBuild &&
      !hasAnyRunningTimer &&
      !activeBlockId &&
      !showQuickRecorder &&
      !activeFlashcardSlot
    ) {
      reloadToBuild(pendingHomeBuild);
    }
  }, [pendingHomeBuild, hasAnyRunningTimer, activeBlockId, showQuickRecorder, activeFlashcardSlot]);

  const handleToggleVocabTimer = (slot: 'morning' | 'afternoon' | 'night') => {
    const now = Date.now();
    setNowMs(now);
    const currentlyRunning = Boolean(todayMission.vocabTimers?.[slot]?.runningSinceMs);
    if (!currentlyRunning) {
      primeLockScreenTimerBar();
    } else {
      stopLockScreenTimerBar(true);
    }

    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
      const prevTimers = prev.vocabTimers || {
        morning: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.morning) },
        afternoon: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.afternoon) },
        night: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.night) },
      };
      const curSlot = prevTimers[slot] || { elapsedSec: 0, runningSinceMs: null, completed: false };
      if (curSlot.runningSinceMs) {
        return freezeAllRunningTimers(prev, serverNow);
      }
      // 先全局单活冻结云端其他所有正在跑的计时器（含区块一/二/三、其他背单词段、旧笔记），再启动本段
      const frozen = freezeAllRunningTimers(prev, serverNow);
      const baseTimers = frozen.vocabTimers || prevTimers;
      const latestSlot = baseTimers[slot] || curSlot;
      return {
        ...frozen,
        vocabTimers: {
          ...baseTimers,
          [slot]: {
            ...latestSlot,
            runningSinceMs: serverNow,
          },
        },
      };
    }).then(() => {
      void triggerDailyXpSettlement();
    });
  };

  const handleFinishVocabSlot = (slot: 'morning' | 'afternoon' | 'night') => {
    const now = Date.now();
    setNowMs(now);
    if (todayMission.vocabTimers?.[slot]?.runningSinceMs) {
      stopLockScreenTimerBar(true);
    }
    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
      const prevTimers = prev.vocabTimers || {
        morning: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.morning) },
        afternoon: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.afternoon) },
        night: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.night) },
      };
      const curSlot = prevTimers[slot] || { elapsedSec: 0, runningSinceMs: null, completed: false };
      return {
        ...prev,
        vocabChecks: {
          ...(prev.vocabChecks || { morning: false, afternoon: false, night: false }),
          [slot]: true,
        },
        vocabTimers: {
          ...prevTimers,
          [slot]: {
            elapsedSec: Math.min(
              25 * 60,
              getLiveElapsedSec(curSlot.elapsedSec, curSlot.runningSinceMs, serverNow)
            ),
            runningSinceMs: null,
            sessions: appendTimerSession(curSlot.sessions, curSlot.runningSinceMs, serverNow),
            completed: true,
          },
        },
      };
    }).then(() => {
      void triggerDailyXpSettlement();
    });
  };

  const handleSelectGlossaryProgress = (word: { idx: number; word_greek: string; word_chinese: string }) => {
    const existing = Array.isArray(sharedState.page_progress) ? sharedState.page_progress : [];
    const filtered = existing.filter(
      (m) => !(m.bookId === selectedGlossaryBook && m.date === todayStr)
    );
    const nextMarks = [
      ...filtered,
      {
        id: makeMarkId(),
        date: todayStr,
        bookId: selectedGlossaryBook,
        upToPage: word.idx,
        note: `Leon自选：背到 #${word.idx} ${word.word_greek}`,
      },
    ];
    setSharedState((prev) => ({ ...prev, page_progress: nextMarks }));
    saveSharedState({ page_progress: nextMarks });
    setGlossarySavedMsg(`✓ 已同步进度到第 ${word.idx} 词（${word.word_greek} = ${word.word_chinese}），刷题词库已自动解锁！`);
    setShowGlossaryPicker(false);
    setGlossarySearch('');
    setTimeout(() => setGlossarySavedMsg(null), 4500);
  };

  const openBlockWizard = (block: MissionBlockDef) => {
    setNowMs(Date.now());
    setActiveWizardBlock(block.id);
    setEarlyFinishMsg(null);
    // 清除上次的临时回看指针，默认定位到该区块当前已达步骤（已完成区块则停在最后一步，随时可点上一步回看且绝不重置）
    setViewingStepByBlock((prev) => {
      if (!(block.id in prev)) return prev;
      const next = { ...prev };
      delete next[block.id];
      return next;
    });
    // 所有计时必须由用户手动点击「开始计时 / 暂停」，进入区块不再自动开启计时，也不擅自改动其他计时器状态
  };

  const handleToggleBlockTimer = (blockId: string) => {
    const now = Date.now();
    setNowMs(now);
    const currentlyRunning = Boolean(todayMission.blocks?.[blockId]?.runningSinceMs);
    if (!currentlyRunning) {
      primeLockScreenTimerBar();
    } else {
      stopLockScreenTimerBar(true);
    }

    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
      const cur = prev.blocks?.[blockId] || {
        status: 'in_progress' as const,
        currentStep: 0,
        elapsedSec: 0,
        runningSinceMs: null,
        extraMinutes: 0,
      };
      if (cur.runningSinceMs) {
        return freezeAllRunningTimers(prev, serverNow);
      }
      // 先全局单活冻结云端其他所有正在跑的计时器（含其他区块、背单词、旧笔记），再开启本区块
      const frozen = freezeAllRunningTimers(prev, serverNow);
      const nextBlocks: Record<string, DailyMissionBlockState> = { ...(frozen.blocks || {}) };
      const latestCur = nextBlocks[blockId] || cur;
      nextBlocks[blockId] = {
        ...latestCur,
        status: latestCur.status === 'idle' ? 'in_progress' : latestCur.status,
        runningSinceMs: serverNow,
      };
      return { ...frozen, blocks: nextBlocks };
    }).then(() => {
      void triggerDailyXpSettlement();
    });
  };

  const handleAddBlockExtraMinutes = (blockId: string, deltaMin: number) => {
    updateTodayMission((prev) => {
      const cur = prev.blocks?.[blockId] || {
        status: 'in_progress' as const,
        currentStep: 0,
        elapsedSec: 0,
        runningSinceMs: null,
        extraMinutes: 0,
      };
      return {
        ...prev,
        blocks: {
          ...(prev.blocks || {}),
          [blockId]: {
            ...cur,
            extraMinutes: Math.max(0, (cur.extraMinutes || 0) + deltaMin),
          },
        },
      };
    });
  };

  const handleToggleOldNotesTimer = () => {
    const now = Date.now();
    setNowMs(now);
    const currentlyRunning = Boolean(todayMission.oldNotesTimer?.runningSinceMs);
    if (!currentlyRunning) {
      primeLockScreenTimerBar();
    } else {
      stopLockScreenTimerBar(true);
    }

    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
      const cur = prev.oldNotesTimer || { elapsedSec: 0, runningSinceMs: null };
      if (cur.runningSinceMs) {
        return freezeAllRunningTimers(prev, serverNow);
      }
      const frozen = freezeAllRunningTimers(prev, serverNow);
      return {
        ...frozen,
        oldNotesTimer: {
          elapsedSec: frozen.oldNotesTimer?.elapsedSec || 0,
          runningSinceMs: serverNow,
        },
      };
    });
  };

  const handleResetOldNotesTimer = () => {
    const cur = todayMission.oldNotesTimer;
    const live = getLiveElapsedSec(cur?.elapsedSec, cur?.runningSinceMs, Date.now());
    if (live >= 30 && !window.confirm(`旧笔记复习已计时 ${formatElapsedHuman(live)}，确定要重置吗？`)) {
      return;
    }
    if (cur?.runningSinceMs) stopLockScreenTimerBar(true);
    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => ({
      ...prev,
      oldNotesTimer: { elapsedSec: 0, runningSinceMs: null },
    }));
  };

  const handleResetBlock = (blockId: string) => {
    if (activeBlockId === blockId) {
      setEarlyFinishMsg(null);
    }
    setViewingStepByBlock((prev) => {
      if (!(blockId in prev)) return prev;
      const next = { ...prev };
      delete next[blockId];
      return next;
    });
    if (todayMission.blocks?.[blockId]?.runningSinceMs) stopLockScreenTimerBar(true);
    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => {
      const nextBlocks = { ...(prev.blocks || {}) };
      delete nextBlocks[blockId];
      // 仅在用户主动确认重置本区块时，清理本区块的清单勾选记录，保留其他区块已划过的清单
      let nextChecked = prev.checkedItems;
      if (prev.checkedItems) {
        const cleaned: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(prev.checkedItems)) {
          if (k.startsWith(`${blockId}_`)) continue;
          if (
            blockId === 'block_web' &&
            (k.startsWith('tutor_rv_') ||
              k.startsWith('tutor_pv_') ||
              k.startsWith('tutor_rev_') ||
              k.startsWith('tutor_pre_'))
          ) {
            continue;
          }
          cleaned[k] = v;
        }
        nextChecked = cleaned;
      }
      return {
        ...prev,
        blocks: nextBlocks,
        ...(nextChecked !== prev.checkedItems ? { checkedItems: nextChecked } : {}),
        ...(blockId === 'block_preview' ? { oldNotesTimer: { elapsedSec: 0, runningSinceMs: null } } : {}),
      };
    });
  };

  const handleResetVocabSlot = (slot: 'morning' | 'afternoon' | 'night', label?: string) => {
    const cur = vocabTimers[slot];
    const msg =
      cur.elapsedSec >= 10
        ? `确定要重置「${label || slot}」吗？当前已累计 ${formatElapsedHuman(cur.elapsedSec)} 将被清空。`
        : `确定要重置「${label || slot}」的打卡状态吗？`;
    if (!window.confirm(msg)) return;
    if (cur.runningSinceMs) stopLockScreenTimerBar(true);
    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => {
      const prevTimers = prev.vocabTimers || {
        morning: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.morning) },
        afternoon: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.afternoon) },
        night: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(prev.vocabChecks?.night) },
      };
      return {
        ...prev,
        vocabChecks: {
          ...(prev.vocabChecks || { morning: false, afternoon: false, night: false }),
          [slot]: false,
        },
        vocabTimers: {
          ...prevTimers,
          [slot]: { elapsedSec: 0, runningSinceMs: null, completed: false },
        },
      };
    });
  };

  const closeBlockWizard = () => {
    // 仅返回首页，不擅自开启或暂停计时（所有计时由孩子手动启停，右下角悬浮条与首页顶栏随时可控）
    setActiveWizardBlock(null);
  };

  const handleCompleteEnglishBlock = () => {
    const now = Date.now();
    setNowMs(now);
    stopLockScreenTimerBar(true);
    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
      const latestBlock = prev.blocks?.[ENGLISH_BLOCK_ID] || {
        status: 'in_progress' as const,
        currentStep: 0,
        elapsedSec: 0,
        runningSinceMs: null,
        extraMinutes: 0,
      };
      const latestElapsed = getLiveElapsedSec(
        latestBlock.elapsedSec,
        latestBlock.runningSinceMs,
        serverNow
      );
      return {
        ...prev,
        blocks: {
          ...(prev.blocks || {}),
          [ENGLISH_BLOCK_ID]: {
            ...latestBlock,
            status: 'done',
            currentStep: 0,
            elapsedSec: latestElapsed,
            runningSinceMs: null,
            sessions: appendTimerSession(latestBlock.sessions, latestBlock.runningSinceMs, serverNow),
            completedAt: latestBlock.completedAt || new Date().toISOString(),
          },
        },
      };
    });
  };

  const handleAdvanceStep = () => {
    if (!activeBlock) return;
    const now = Date.now();
    setNowMs(now);
    const curState: DailyMissionBlockState = todayMission.blocks?.[activeBlock.id] || {
      status: 'in_progress',
      currentStep: 0,
      elapsedSec: 0,
      runningSinceMs: null,
      extraMinutes: 0,
    };
    const liveElapsed = getLiveElapsedSec(curState.elapsedSec, curState.runningSinceMs, now);
    const reachedStep = Math.min(curState.currentStep || 0, activeBlock.steps.length - 1);
    const currentViewStep = Math.min(viewingStepByBlock[activeBlock.id] ?? reachedStep, activeBlock.steps.length - 1);
    const curStepDef = activeBlock.steps[currentViewStep];

    // Mandatory Gate for Block 3 Step 1: Pure Grade 4 Glossa Frontier Warmup (3 Base Qs)!
    if (curStepDef?.kind === 'five_min_scan' && curState.status !== 'done') {
      const mastery = ensureAdaptiveMasteryState(sharedState, todayStr);
      const passedToday = Boolean(mastery.g4DailyWarmupByDate?.[todayStr]);
      const g4GlossaSecs = getAllIndexedSections({ grade: 4, subject: 'glossa' });
      const allG4GlossaGraduated = g4GlossaSecs.every(
        (s) => mastery.tieredSections?.[s.sectionId]?.stage === 'graduated'
      );
      if (!passedToday && !allG4GlossaGraduated) {
        setG3GateWarn(
          '⚠️ 请先完成下方「四年级《希腊语》前沿课文认词 & 热身探路」（预习不考正确率，核验并看懂讲解即可解锁），才能进入下一步哦！'
        );
        return;
      }
    }
    setG3GateWarn(null);

    const nextStep = currentViewStep + 1;

    if (nextStep >= activeBlock.steps.length) {
      // 如果本区块早已通关，只是点开回看清单，直接返回首页，绝不覆写已完成状态与完成时间
      if (curState.status === 'done') {
        setViewingStepByBlock((prev) => {
          const next = { ...prev };
          delete next[activeBlock.id];
          return next;
        });
        setActiveWizardBlock(null);
        return;
      }

      const carrySec = blockCarryOverMap[activeBlock.id] || 0;
      // 只看必做时间；孩子自己加的时间不算，加了也能随时结束
      const deficitSec = getBlockTimePlan({
        minutes: activeBlock.minutes,
        carrySec,
        elapsedSec: liveElapsed,
      }).requiredLeftSec;
      const deficitMin = Math.floor(deficitSec / 60);

      // 区块一（三年级阶梯闯关）与区块三（四年级同步/超前闯关）每日必做至少 10 题方可通关
      const todayLogs = (sharedStateRef.current.answer_log || []).filter(
        (e) => e && e.d === todayStr && !e.fu && !e.s
      );
      if (activeBlock.id === 'block_school') {
        const g3DoneToday = todayLogs.filter((e) =>
          ['adaptive_g3', 'adaptive_b1', 'adaptive_cycle'].includes(String(e.m || ''))
        ).length;
        if (g3DoneToday < 10) {
          setG3GateWarn(
            `📘 三年级阶梯闯关今日任务为至少完成 10 题（当前已完成 ${g3DoneToday} / 10 题，还差 ${10 - g3DoneToday} 题），完成后即可点亮区块一通关徽章！`
          );
          return;
        }
      }
      if (activeBlock.id === 'block_preview') {
        const g4DoneToday = todayLogs.filter(
          (e) => String(e.m || '') === 'adaptive_frontier'
        ).length;
        if (g4DoneToday < 10) {
          setG3GateWarn(
            `🚀 四年级同步超前闯关今日任务为至少完成 10 题（当前已完成 ${g4DoneToday} / 10 题，还差 ${10 - g4DoneToday} 题），完成后即可点亮区块三通关徽章！`
          );
          return;
        }
      }

      // 假日模式下距区块目标时长尚差 >= 3 分钟时提示继续完成当前练习池
      if (
        detailedMode !== 'weekday' &&
        !todayMission.lightPreviewMode &&
        (activeBlock.id === 'block_school' || activeBlock.id === 'block_preview') &&
        deficitSec >= 180
      ) {
        setG3GateWarn(
          `⏳ 本区块的必做时间还差 ${formatDurationMinSec(deficitSec)}，请点「上一步」回去继续闯关，学满就能通关！`
        );
        return;
      }

      stopLockScreenTimerBar(true);
      void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
        const latestBlock = prev.blocks?.[activeBlock.id] || curState;
        const latestElapsed = getLiveElapsedSec(latestBlock.elapsedSec, latestBlock.runningSinceMs, serverNow);
        const nextOldNotes = prev.oldNotesTimer?.runningSinceMs
          ? {
              elapsedSec: getLiveElapsedSec(
                prev.oldNotesTimer.elapsedSec,
                prev.oldNotesTimer.runningSinceMs,
                serverNow
              ),
              runningSinceMs: null,
              sessions: appendTimerSession(
                prev.oldNotesTimer.sessions,
                prev.oldNotesTimer.runningSinceMs,
                serverNow
              ),
            }
          : prev.oldNotesTimer;
        return {
          ...prev,
          ...(nextOldNotes ? { oldNotesTimer: nextOldNotes } : {}),
          blocks: {
            ...(prev.blocks || {}),
            [activeBlock.id]: {
              ...latestBlock,
              status: 'done',
              currentStep: activeBlock.steps.length - 1,
              elapsedSec: latestElapsed,
              runningSinceMs: null,
              sessions: appendTimerSession(latestBlock.sessions, latestBlock.runningSinceMs, serverNow),
              completedAt: latestBlock.completedAt || new Date().toISOString(),
            },
          },
        };
      });

      if (deficitMin >= 2) {
        setEarlyFinishMsg(
          `「${activeBlock.title}」已完成！本区块未足的 ${deficitMin} 分钟已自动顺延叠加到下一个区块。三大区块全部完成且满 ${Math.round(targetBlockTotalSec / 60)} 分钟${isEnglishRequired(todayStr) ? '，再做完区块四英语，' : ''}自动发放 +10 XP！`
        );
      } else {
        setEarlyFinishMsg(
          `太棒了！「${activeBlock.title}」已扎实通关！三大区块全部完成且满 ${Math.round(targetBlockTotalSec / 60)} 分钟${isEnglishRequired(todayStr) ? '，再做完区块四英语，' : ''}自动发放 +10 XP！`
        );
      }
    } else {
      // 推进当前浏览步骤；若本区块已完成或仍在回看已做过的步骤，绝不倒退 status 与 currentStep
      setViewingStepByBlock((prev) => ({ ...prev, [activeBlock.id]: nextStep }));
      if (curState.status !== 'done' && nextStep > (curState.currentStep || 0)) {
        void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => {
          const latestBlock = prev.blocks?.[activeBlock.id] || curState;
          const lockedDone = latestBlock.status === 'done';
          return {
            ...prev,
            blocks: {
              ...(prev.blocks || {}),
              [activeBlock.id]: {
                ...latestBlock,
                status: lockedDone ? 'done' : 'in_progress',
                currentStep: Math.max(latestBlock.currentStep || 0, nextStep),
              },
            },
          };
        });
      }
    }
  };

  const handleSaveVocab = (
    nextCustomVocab: any[],
    nextUnitDates: Record<string, string>,
    _addedCount: number
  ) => {
    // 全局入口强制按归一化希腊语去重，从源头杜绝任何入口把同一单词重复写入 vocab_bank_0
    const seen = new Set<string>();
    const dedupedVocab: any[] = [];
    for (const w of Array.isArray(nextCustomVocab) ? nextCustomVocab : []) {
      const k = normalizeGreekKey(String(w?.word_greek || ''));
      if (!k || seen.has(k)) continue;
      seen.add(k);
      dedupedVocab.push(w);
    }
    const latest = sharedStateRef.current;
    const nextState: SharedState = {
      ...latest,
      custom_vocab: dedupedVocab,
      unit_study_dates: nextUnitDates,
    };
    sharedStateRef.current = nextState;
    setSharedState(nextState);
    saveSharedState({
      custom_vocab: dedupedVocab,
      unit_study_dates: nextUnitDates,
    });
  };

  const handleUpdateSrs = (nextSrs: Record<string, VocabSrsEntry>) => {
    setSharedState((prev) => ({ ...prev, vocab_srs: nextSrs }));
    saveSharedState({ vocab_srs: nextSrs });
  };

  const handleUpdateTextbookPrefs = (nextPrefs: TextbookPreferencesState) => {
    setSharedState((prev) => ({ ...prev, textbook_preferences: nextPrefs }));
    saveSharedState({ textbook_preferences: nextPrefs });
  };

  const handleSaveCloudAiCache = (nextCloudCache: Record<string, any>) => {
    const latestPrefs = sharedStateRef.current.textbook_preferences || {};
    handleUpdateTextbookPrefs({
      ...latestPrefs,
      aiAssistCache: nextCloudCache,
    });
  };

  const handleReportHolidayQuestion = (feedbackEntry: any) => {
    const latest = sharedStateRef.current;
    const nextFeedback = [...(latest.user_feedback || []), feedbackEntry];
    const nextState: SharedState = { ...latest, user_feedback: nextFeedback };
    sharedStateRef.current = nextState;
    setSharedState(nextState);
    void saveUserFeedbackReliable(feedbackEntry, nextFeedback).catch((err) => console.error('报错提交失败:', err));
  };

  const handlePersistMasteryAndLogs = (
    nextMasteryState: AdaptiveMasteryState,
    appendedLogs: AnswerLogEntry[]
  ) => {
    const latest = sharedStateRef.current;
    const mergedLogs =
      appendedLogs.length > 0
        ? [...(latest.answer_log || []), ...appendedLogs.map((e) => ({ ...e, v: e.v || APP_VERSION }))].slice(-8000)
        : latest.answer_log;
    const patch: Partial<SharedState> = {
      adaptive_mastery_state: nextMasteryState,
      ...(appendedLogs.length > 0 ? { answer_log: mergedLogs } : {}),
    };
    const nextState: SharedState = { ...latest, ...patch };
    sharedStateRef.current = nextState;
    setSharedState(nextState);
    void saveSharedState(patch);
  };

  const handlePatchSharedState = (patch: Partial<SharedState>) => {
    const latest = sharedStateRef.current;
    const nextState: SharedState = { ...latest, ...patch };
    sharedStateRef.current = nextState;
    setSharedState(nextState);
    void saveSharedState(patch);
  };

  const handleApplyGuidedPreviews = () => {
    const topTwo = guidedPreviewRecs.slice(0, 2);
    if (topTwo.length === 0) return;
    const nextPreviews: PreviewSubjectLog[] = topTwo.map((rec, idx) => ({
      id: `pv_guided_${todayStr}_${idx}`,
      subject: rec.subject,
      bookId: rec.bookId,
      fromPage: rec.fromPage,
      toPage: rec.toPage,
      pages: `P.${rec.fromPage}${rec.toPage > rec.fromPage ? `-${rec.toPage}` : ''}`,
      actions: [],
      newWordsCount: 0,
      summary: '',
    }));
    const nextWbs: WorkbookCheckLog[] = topTwo
      .filter((r) => Boolean(r.wbBookId))
      .map((rec, idx) => ({
        id: `wb_guided_${todayStr}_${idx}`,
        bookName: rec.subject,
        bookId: rec.wbBookId,
        fromPage: rec.wbFrom || 1,
        toPage: rec.wbTo || 2,
        actions: [],
        note: rec.unitTitle ? `对应：${rec.unitTitle}` : '',
      }));

    updateBlockLogs((prev) => ({
      ...prev,
      previews: nextPreviews,
      ...(nextWbs.length > 0 ? { workbookChecks: nextWbs } : {}),
    }));
  };

  const handleToggleHolidayRestDay = () => {
    const baseMastery = ensureAdaptiveMasteryState(sharedStateRef.current, todayStr);
    const prevCamp: LongHolidayCampConfig = baseMastery.longHolidayCamp || {
      active: true,
      startDate: breakSpanInfo.startDate || todayStr,
      endDate: breakSpanInfo.endDate || addDaysStr(todayStr, 4),
      pausedDates: [],
    };
    const paused = new Set(prevCamp.pausedDates || []);
    if (paused.has(todayStr)) {
      paused.delete(todayStr);
    } else {
      paused.add(todayStr);
    }
    handlePersistMasteryAndLogs(
      {
        ...baseMastery,
        longHolidayCamp: {
          ...prevCamp,
          pausedDates: Array.from(paused).sort(),
        },
        updatedAt: todayStr,
      },
      []
    );
  };

  const handleToggleCampMiniMock = () => {
    const baseMastery = ensureAdaptiveMasteryState(sharedStateRef.current, todayStr);
    const prevCamp: LongHolidayCampConfig = baseMastery.longHolidayCamp || {
      active: true,
      startDate: breakSpanInfo.startDate || todayStr,
      endDate: breakSpanInfo.endDate || addDaysStr(todayStr, 4),
      pausedDates: [],
    };
    handlePersistMasteryAndLogs(
      {
        ...baseMastery,
        longHolidayCamp: {
          ...prevCamp,
          miniMockActive: !prevCamp.miniMockActive,
        },
        updatedAt: todayStr,
      },
      []
    );
  };

  const handleUpdateHolidayB1Log = (updater: (prev: HolidayBlock1Log) => HolidayBlock1Log) => {
    updateBlockLogs((prev) => ({
      ...prev,
      holidayBlock1: updater(prev.holidayBlock1 || {}),
    }));
  };

  const handleUpdateHolidayB3Log = (updater: (prev: HolidayBlock3Log) => HolidayBlock3Log) => {
    updateBlockLogs((prev) => ({
      ...prev,
      holidayBlock3: updater(prev.holidayBlock3 || {}),
    }));
  };

  const handlePassG3Lesson = (
    nextG3Progress: G3GlossaProgressState,
    dailyLog: G3ChallengeDailyLog
  ) => {
    setG3GateWarn(null);
    setSharedState((prev) => ({ ...prev, g3_glossa_progress: nextG3Progress }));
    saveSharedState({ g3_glossa_progress: nextG3Progress });
    updateBlockLogs((prev) => ({
      ...prev,
      g3Challenge: dailyLog,
    }));
  };

  const handleCompleteFlashcardSlot = (slot: VocabSlot, reviewedCount: number) => {
    if (slot !== 'quick_scan') {
      handleFinishVocabSlot(slot);
    }
    if (reviewedCount === 0) setActiveFlashcardSlot(null);
  };

  const handleReportPngExported = () => {
    const exportedAt = new Date().toISOString();
    void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => ({
      ...prev,
      reportExportedAt: prev.reportExportedAt || exportedAt,
    })).then(() => {
      void triggerDailyXpSettlement();
    });
  };

  // Overall progress (含「导出今日高清 PNG 日报」收尾必做项)
  const totalCheckUnits = 3 + 1 + blocks.length + 1; // 3 vocab + 1 history + 3 blocks + 1 PNG report
  const doneCheckUnits =
    (todayMission.vocabChecks?.morning ? 1 : 0) +
    (todayMission.vocabChecks?.afternoon ? 1 : 0) +
    (todayMission.vocabChecks?.night ? 1 : 0) +
    (todayMission.historyLog?.listened ? 1 : 0) +
    blocks.filter((b) => todayMission.blocks?.[b.id]?.status === 'done').length +
    (dailyXpBreakdown.reportExported ? 1 : 0);
  const progressPct = Math.round((doneCheckUnits / Math.max(1, totalCheckUnits)) * 100);

  // ==========================
  // ACTIVE WIZARD FOCUS VIEW
  // ==========================
  if (activeBlockId === ENGLISH_BLOCK_ID) {
    return (
      <EnglishBlockPage
        todayStr={todayStr}
        isWeekday={detailedMode === 'weekday'}
        sharedState={sharedState}
        blockState={todayMission.blocks?.[ENGLISH_BLOCK_ID]}
        nowMs={nowMs}
        onToggleTimer={() => handleToggleBlockTimer(ENGLISH_BLOCK_ID)}
        onDone={handleCompleteEnglishBlock}
        onClose={closeBlockWizard}
        onPersist={handlePersistMasteryAndLogs}
        onReport={handleReportHolidayQuestion}
      />
    );
  }

  if (activeBlock) {
    const blockState: DailyMissionBlockState = todayMission.blocks?.[activeBlock.id] || {
      status: 'in_progress' as const,
      currentStep: 0,
      elapsedSec: 0,
      runningSinceMs: null,
      extraMinutes: 0,
    };
    const isBlockRunning = Boolean(blockState.runningSinceMs);
    const isBlockDone = blockState.status === 'done';
    const liveElapsedSec = getLiveElapsedSec(blockState.elapsedSec, blockState.runningSinceMs, nowMs);
    const blockExtraMinutes = blockState.extraMinutes || 0;
    const reachedStep = isBlockDone
      ? activeBlock.steps.length - 1
      : Math.min(blockState.currentStep || 0, activeBlock.steps.length - 1);
    const stepIndex = Math.min(viewingStepByBlock[activeBlock.id] ?? reachedStep, activeBlock.steps.length - 1);
    const stepDef = activeBlock.steps[stepIndex];
    const checkedItems = todayMission.checkedItems || {};
    const carrySec = blockCarryOverMap[activeBlock.id] || 0;
    const timePlan = getBlockTimePlan({
      minutes: activeBlock.minutes,
      carrySec,
      extraMinutes: blockExtraMinutes,
      elapsedSec: liveElapsedSec,
    });
    const totalTargetSec = timePlan.plannedSec;
    const remainingSec = timePlan.plannedLeftSec;
    const requiredLeftSec = timePlan.requiredLeftSec;
    // 必做时间已满，剩下的是孩子自己加的
    const inOwnExtraTime = !isBlockDone && blockExtraMinutes > 0 && requiredLeftSec <= 0 && remainingSec > 0;
    const isOvertime = liveElapsedSec > totalTargetSec;

    const schoolLog = todayMission.blockLogs?.school || { subjects: [], pages: '', summary: '', items: [] };
    const schoolItems: SchoolSubjectTaskLog[] =
      schoolLog.items && schoolLog.items.length > 0
        ? schoolLog.items
        : (schoolLog.subjects || []).map((s) => ({
            subject: s,
            fromPage: 1,
            toPage: 2,
            hwActions: [],
            questionMarks: 0,
            note: '',
          }));

    const syncSchoolItems = (nextItems: SchoolSubjectTaskLog[], nextSummary?: string) => {
      const subjects = nextItems.map((i) => i.subject);
      const pagesSummary = nextItems
        .map((i) => `${i.subject.split(' ')[0]} P.${i.fromPage}${i.toPage > i.fromPage ? `-${i.toPage}` : ''}`)
        .join('、');
      updateBlockLogs((prev) => ({
        ...prev,
        school: {
          subjects,
          pages: pagesSummary,
          summary: nextSummary !== undefined ? nextSummary : (prev.school?.summary || ''),
          items: nextItems,
        },
      }));
    };

    const tutorLog = todayMission.blockLogs?.tutor || {
      mode: 'review' as const,
      book: 'B 本 (Ελληνικά Β΄)',
      unitNo: 1,
      fromPage: Math.max(1, b1Frontier - 2),
      toPage: b1Frontier,
      pages: `B本 P.${Math.max(1, b1Frontier - 2)}-${b1Frontier}`,
      questionMarks: 0,
      actions: [],
      summary: '',
      previewBook: 'B 本 (Ελληνικά Β΄)',
      previewFromPage: b1Frontier + 1,
      previewToPage: b1Frontier + 2,
      previewQuestionMarks: 0,
      previewActions: [],
      previewSummary: '',
    };
    const effectiveTutorMode: 'review' | 'both' =
      tutorLog.mode === 'both' || tutorLog.mode === 'preview' ? 'both' : 'review';

    const workbookChecks: WorkbookCheckLog[] =
      todayMission.blockLogs?.workbookChecks && todayMission.blockLogs.workbookChecks.length > 0
        ? todayMission.blockLogs.workbookChecks
        : todayMission.blockLogs?.workbookCheck
          ? [{ id: 'wb_legacy', ...todayMission.blockLogs.workbookCheck }]
          : [makeWorkbookCheckLog(previewLogs[0]?.subject || '希腊语 (Γλώσσα)')];

    const syncWorkbookChecks = (nextList: WorkbookCheckLog[]) => {
      updateBlockLogs((prev) => ({
        ...prev,
        workbookChecks: nextList,
        workbookCheck: nextList[0]
          ? {
              bookName: nextList[0].bookName,
              fromPage: nextList[0].fromPage,
              toPage: nextList[0].toPage,
              actions: nextList[0].actions,
              note: nextList[0].note,
            }
          : undefined,
      }));
    };

    const effectiveBlockMin = Math.round(totalTargetSec / 60);
    const proportionalScanMin = Math.max(8, Math.min(25, Math.round(effectiveBlockMin / 3)));
    const ot = todayMission.oldNotesTimer || { elapsedSec: 0, runningSinceMs: null };
    const oldNotesRunning = Boolean(ot.runningSinceMs);
    const oldNotesElapsed = getLiveElapsedSec(ot.elapsedSec, ot.runningSinceMs, nowMs);
    const oldNotesRemSec = Math.max(0, proportionalScanMin * 60 - oldNotesElapsed);

    const oldNotesReview = todayMission.blockLogs?.oldNotesReview || {
      subject: '希腊语 (Γλώσσα)',
      fromPage: 1,
      toPage: 5,
      actions: [],
      note: '',
    };

    const toggleChecklistKey = (key: string) => {
      const targetChecked = !Boolean(checkedItems[key]);
      void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev) => {
        const prevChecked = prev.checkedItems || {};
        return {
          ...prev,
          checkedItems: {
            ...prevChecked,
            [key]: targetChecked,
          },
        };
      });
    };

    return (
      <div style={{ minHeight: '100vh', background: '#f5f7fb', padding: '20px 16px 64px' }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>
          {/* Sticky Timer Header */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: 20,
              padding: '16px 20px',
              boxShadow: '0 8px 24px rgba(15, 23, 42, 0.06)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 14,
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 18,
              border: `1.5px solid ${activeBlock.accent}33`,
            }}
          >
            <button
              type="button"
              onClick={closeBlockWizard}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '9px 14px',
                borderRadius: 12,
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#334155',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={16} />
              保存并返回首页
            </button>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>
                  {isOvertime
                    ? '已超出计划（可点右侧延时）'
                    : isBlockRunning
                      ? '正在计时 · 跨设备实时同步'
                      : liveElapsedSec > 0
                        ? '已暂停（进度已云端保存）'
                        : '尚未开始计时 · 请点击右侧手动开启'}
                  {carrySec >= 60 ? ` · 含顺延 +${Math.floor(carrySec / 60)}分` : ''}
                  {blockExtraMinutes > 0 ? ` · 延时 +${blockExtraMinutes}分` : ''}
                  （已用 {formatElapsedHuman(liveElapsedSec)}）
                </div>
                <div
                  style={{
                    fontSize: 32,
                    fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                    color: isOvertime ? '#dc2626' : activeBlock.accent,
                    lineHeight: 1.1,
                  }}
                >
                  {formatDurationMinSec(remainingSec)}
                </div>
                {inOwnExtraTime && (
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: '#047857', marginTop: 2 }}>
                    必做时间已满，这是你自己加的时间，随时可以结束
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleToggleBlockTimer(activeBlock.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '10px 14px',
                  borderRadius: 12,
                  border: 'none',
                  background: isBlockRunning ? '#f59e0b' : activeBlock.accent,
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer',
                }}
              >
                {isBlockRunning ? <Pause size={16} /> : <Play size={16} />}
                {isBlockRunning ? '暂停计时' : liveElapsedSec > 0 ? '继续计时' : '开始计时'}
              </button>
              <button
                type="button"
                onClick={() => handleAddBlockExtraMinutes(activeBlock.id, 5)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: '1.5px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                +5 分
              </button>
              <button
                type="button"
                onClick={() => handleAddBlockExtraMinutes(activeBlock.id, 10)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: '1.5px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                +10 分
              </button>
              <button
                type="button"
                onClick={() => {
                  const msg =
                    liveElapsedSec >= 10
                      ? `确定要重置「${activeBlock.title}」吗？当前已累计 ${formatElapsedHuman(liveElapsedSec)} 的计时与完成状态将被清空！`
                      : `确定要重置「${activeBlock.title}」的计时与完成状态吗？`;
                  if (window.confirm(msg)) {
                    handleResetBlock(activeBlock.id);
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: '1px solid #fecaca',
                  background: '#fef2f2',
                  color: '#b91c1c',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
                title="重置本区块计时与状态"
              >
                <RotateCcw size={14} />
                重置
              </button>
            </div>
          </div>

          {/* Step progress bar */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
            {activeBlock.steps.map((st, idx) => {
              const isStepCompleted = isBlockDone || idx < reachedStep;
              const isViewing = idx === stepIndex;
              return (
                <button
                  key={st.title}
                  type="button"
                  onClick={() => {
                    setEarlyFinishMsg(null);
                    setViewingStepByBlock((prev) => ({ ...prev, [activeBlock.id]: idx }));
                  }}
                  style={{
                    flex: 1,
                    height: isViewing ? 10 : 8,
                    borderRadius: 999,
                    border: isViewing && isStepCompleted ? `2px solid ${activeBlock.accent}` : 'none',
                    cursor: 'pointer',
                    background: isStepCompleted
                      ? '#10b981'
                      : isViewing || idx === reachedStep
                        ? activeBlock.accent
                        : '#e2e8f0',
                  }}
                  title={st.title}
                />
              );
            })}
          </div>

          {earlyFinishMsg ? (
            <div
              style={{
                background: '#ffffff',
                borderRadius: 24,
                padding: '44px 28px',
                textAlign: 'center',
                boxShadow: '0 12px 32px rgba(16, 185, 129, 0.12)',
                border: '2px solid #a7f3d0',
              }}
            >
              <img src="/images/ui/icon_trophy.png" alt="" style={{ width: 64, height: 64, objectFit: "contain", marginBottom: 10 }} />
              <h2 style={{ margin: '0 0 12px', fontSize: 26, color: '#047857' }}>区块通关成功！</h2>
              <p style={{ margin: '0 0 28px', fontSize: 17, color: '#334155', lineHeight: 1.6 }}>
                {earlyFinishMsg}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEarlyFinishMsg(null);
                  setActiveBlockId(null);
                }}
                style={{
                  padding: '15px 34px',
                  borderRadius: 16,
                  border: 'none',
                  background: '#10b981',
                  color: '#fff',
                  fontSize: 18,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                返回首页看今日学习报告
              </button>
            </div>
          ) : (
            <div
              data-timer-guard-zone={`wizard:${activeBlock.id}`}
              data-timer-guard-target={`block:${activeBlock.id}`}
              style={{
                background: '#ffffff',
                borderRadius: 24,
                padding: '26px 24px',
                boxShadow: '0 12px 32px rgba(15, 23, 42, 0.06)',
                border: '1px solid #e2e8f0',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 13,
                  fontWeight: 800,
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: activeBlock.bg,
                  color: activeBlock.accent,
                  marginBottom: 10,
                }}
              >
                <UiIcon name={activeBlock.iconName} size={18} />
                {activeBlock.title} · 第 {stepIndex + 1} / {activeBlock.steps.length} 步
              </span>

              <h2 style={{ margin: '4px 0 16px', fontSize: 25, color: '#0f172a', lineHeight: 1.3 }}>
                {stepDef.title}
              </h2>

              {/* Crisp 1-Line Highlighted Why + High-Contrast Interactive Pilot Checklist */}
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: 14,
                  background: '#fffbeb',
                  border: '1.5px solid #fcd34d',
                  color: '#92400e',
                  fontSize: 15,
                  fontWeight: 800,
                  lineHeight: 1.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 16,
                }}
              >
                <Lightbulb size={18} color="#d97706" style={{ flexShrink: 0 }} />
                <span>{stepDef.whyShort}</span>
              </div>

              <div
                style={{
                  padding: '16px 18px',
                  borderRadius: 18,
                  background: '#f8fafc',
                  border: `2px solid ${activeBlock.accent}44`,
                  marginBottom: 22,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 800, color: activeBlock.accent, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Target size={15} /> 本步操作清单（做完一条点掉一条）
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {stepDef.checklist.map((itemText, ci) => {
                    const ckKey = `${activeBlock.id}_${stepIndex}_${ci}`;
                    const isCk = Boolean(checkedItems[ckKey]);
                    return (
                      <button
                        key={ckKey}
                        type="button"
                        onClick={() => toggleChecklistKey(ckKey)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          textAlign: 'left',
                          padding: '12px 14px',
                          borderRadius: 12,
                          border: isCk ? '1.5px solid #10b981' : '1.5px solid #cbd5e1',
                          background: isCk ? '#ecfdf5' : '#ffffff',
                          color: isCk ? '#047857' : '#0f172a',
                          fontSize: 16,
                          fontWeight: 700,
                          lineHeight: 1.45,
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 7,
                            border: isCk ? 'none' : `2px solid ${activeBlock.accent}`,
                            background: isCk ? '#10b981' : '#fff',
                            color: '#fff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 14,
                            fontWeight: 800,
                            flexShrink: 0,
                          }}
                        >
                          {isCk ? '✓' : ci + 1}
                        </span>
                        <span style={{ textDecoration: isCk ? 'line-through' : 'none', opacity: isCk ? 0.78 : 1 }}>
                          {renderHighlightedText(itemText)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Interactive Content Capture Widgets per Step */}
              {stepDef.kind === 'school_plan' && (
                <div style={{ marginBottom: 22, padding: 18, borderRadius: 16, background: '#f0fdfa', border: '1px solid #99f6e4' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#0f766e', marginBottom: 10 }}>
                    点选今天要处理的学校科目，直接点按选择每个科目的页码区间：
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                    {SCHOOL_SUBJECTS.map((subj) => {
                      const active = schoolItems.some((it) => it.subject === subj);
                      const isCore = CORE_EXAM_SUBJECTS.has(subj);
                      return (
                        <button
                          key={subj}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? schoolItems.filter((it) => it.subject !== subj)
                              : [...schoolItems, { subject: subj, ...(subj === '英语/其他' ? latestEnglishPages(sharedState, todayStr) : { fromPage: 1, toPage: 2 }), hwActions: [], questionMarks: 0, note: '' }];
                            syncSchoolItems(next);
                          }}
                          style={{
                            padding: '8px 14px',
                            borderRadius: 999,
                            border: active ? '2px solid #0f766e' : isCore ? '1.5px solid #f59e0b' : '1px solid #cbd5e1',
                            background: active ? '#ccfbf1' : isCore ? '#fffbeb' : '#fff',
                            color: active ? '#0f766e' : isCore ? '#92400e' : '#334155',
                            fontWeight: 700,
                            fontSize: 14,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <span>{active ? '✓ ' : '+ '}{subj}</span>
                          {isCore && (
                            <span style={{ fontSize: 10.5, fontWeight: 900, padding: '1px 6px', borderRadius: 999, background: active ? '#0f766e' : '#f59e0b', color: '#fff' }}>
                              核心主科
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {schoolItems.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {schoolItems.map((it) => (
                        <div
                          key={it.subject}
                          style={{
                            padding: '12px 14px',
                            borderRadius: 14,
                            background: '#ffffff',
                            border: '1px solid #99f6e4',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                            }}
                          >
                            <strong style={{ fontSize: 15, color: '#0f766e' }}>{it.subject}</strong>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                              <NumberStepper
                                prefix="第"
                                suffix="页"
                                min={1}
                                max={300}
                                value={it.fromPage}
                                onChange={(v) => {
                                  const next = schoolItems.map((x) =>
                                    x.subject === it.subject
                                      ? { ...x, fromPage: v, toPage: Math.max(v, x.toPage) }
                                      : x
                                  );
                                  syncSchoolItems(next);
                                }}
                              />
                              <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>至</span>
                              <NumberStepper
                                prefix="第"
                                suffix="页"
                                min={it.fromPage}
                                max={300}
                                value={it.toPage}
                                onChange={(v) => {
                                  const next = schoolItems.map((x) =>
                                    x.subject === it.subject ? { ...x, toPage: Math.max(x.fromPage, v) } : x
                                  );
                                  syncSchoolItems(next);
                                }}
                              />
                            </div>
                          </div>

                          <InteractiveTextbookViewer
                            mode="review"
                            subject={it.subject}
                            explicitBookId={it.bookId || undefined}
                            fromPage={it.fromPage}
                            toPage={it.toPage}
                            todayStr={todayStr}
                            customVocab={sharedState.custom_vocab || []}
                            unitStudyDates={sharedState.unit_study_dates || {}}
                            textbookPrefs={sharedState.textbook_preferences}
                            onSelectBookId={(bkId) => {
                              const next = schoolItems.map((x) =>
                                x.subject === it.subject ? { ...x, bookId: bkId || undefined } : x
                              );
                              syncSchoolItems(next);
                            }}
                            onSaveVocab={handleSaveVocab}
                            onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, color: '#64748b' }}>点一下上面的科目，就会出现对应的页码选择器！</div>
                  )}
                </div>
              )}

              {stepDef.kind === 'vocab_recorder' && (
                <div style={{ marginBottom: 22 }}>
                  <QuickVocabRecorder
                    todayStr={todayStr}
                    customVocab={sharedState.custom_vocab || []}
                    unitStudyDates={sharedState.unit_study_dates || {}}
                    defaultCategory="school"
                    onSaveVocab={handleSaveVocab}
                  />
                </div>
              )}

              {stepDef.kind === 'school_homework' && (
                <div style={{ marginBottom: 22, padding: 18, borderRadius: 16, background: '#f0fdfa', border: '1px solid #99f6e4', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#0f766e' }}>
                    ✓ 逐科点选今天作业完成情况（点一点就行，备注选填）：
                  </div>
                  {schoolItems.length === 0 ? (
                    <div style={{ fontSize: 13, color: '#64748b' }}>
                      还没有选科目，可以点「上一步」选科目，或直接在下方点选科目：
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                        {SCHOOL_SUBJECTS.map((subj) => (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => syncSchoolItems([...schoolItems, { subject: subj, fromPage: 1, toPage: 2, hwActions: [], questionMarks: 0, note: '' }])}
                            style={{ padding: '6px 12px', borderRadius: 999, border: '1px solid #99f6e4', background: '#fff', color: '#0f766e', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
                          >
                            + {subj}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    schoolItems.map((it) => (
                      <div
                        key={it.subject}
                        style={{
                          padding: '12px 14px',
                          borderRadius: 14,
                          background: '#ffffff',
                          border: '1px solid #99f6e4',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 9,
                        }}
                      >
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 14.5, color: '#0f766e' }}>
                            {it.subject}（P.{it.fromPage}{it.toPage > it.fromPage ? `-${it.toPage}` : ''}）
                          </strong>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>画了几个 ?：</span>
                            <NumberStepper
                              min={0}
                              max={30}
                              value={it.questionMarks || 0}
                              onChange={(v) => {
                                syncSchoolItems(
                                  schoolItems.map((x) => (x.subject === it.subject ? { ...x, questionMarks: v } : x))
                                );
                              }}
                            />
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {HW_ACTION_OPTIONS.map((act) => {
                            const checked = (it.hwActions || []).includes(act);
                            return (
                              <button
                                key={act}
                                type="button"
                                onClick={() => {
                                  const shouldHave = !checked;
                                  updateBlockLogs((prev) => {
                                    const curItems =
                                      prev.school?.items && prev.school.items.length > 0
                                        ? prev.school.items
                                        : schoolItems;
                                    const nextItems = curItems.map((x) => {
                                      if (x.subject !== it.subject) return x;
                                      const baseActs = x.hwActions || [];
                                      const nextActs = shouldHave
                                        ? baseActs.includes(act)
                                          ? baseActs
                                          : [...baseActs, act]
                                        : baseActs.filter((a) => a !== act);
                                      return { ...x, hwActions: nextActs };
                                    });
                                    const subjects = nextItems.map((i) => i.subject);
                                    const pagesSummary = nextItems
                                      .map(
                                        (i) =>
                                          `${i.subject.split(' ')[0]} P.${i.fromPage}${i.toPage > i.fromPage ? `-${i.toPage}` : ''}`
                                      )
                                      .join('、');
                                    return {
                                      ...prev,
                                      school: {
                                        subjects,
                                        pages: pagesSummary,
                                        summary: prev.school?.summary || '',
                                        items: nextItems,
                                      },
                                    };
                                  });
                                }}
                                style={{
                                  padding: '6px 11px',
                                  borderRadius: 999,
                                  border: checked ? '1.5px solid #0f766e' : '1px solid #cbd5e1',
                                  background: checked ? '#ccfbf1' : '#f8fafc',
                                  color: checked ? '#0f766e' : '#475569',
                                  fontSize: 12.5,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                {checked ? '✓ ' : '+ '}
                                {act}
                              </button>
                            );
                          })}
                        </div>

                        <input
                          type="text"
                          placeholder="选填一句简短备注（例如：第3题不太确定，明天问老师）"
                          value={it.note || ''}
                          onChange={(e) => {
                            syncSchoolItems(
                              schoolItems.map((x) => (x.subject === it.subject ? { ...x, note: e.target.value } : x))
                            );
                          }}
                          style={{ width: '100%', boxSizing: 'border-box', padding: '8px 11px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 13.5 }}
                        />
                      </div>
                    ))
                  )}
                </div>
              )}

              {stepDef.kind === 'website_drills' && (
                <div
                  style={{
                    marginBottom: 22,
                    padding: 20,
                    borderRadius: 18,
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 16,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 14, color: '#1e40af', fontWeight: 700 }}>
                      今日网站刷题实时进度
                    </div>
                    <div style={{ fontSize: 26, fontWeight: 800, color: '#0f172a', marginTop: 4 }}>
                      已完成 {todayWebCompleted.length} / 9 个模块
                    </div>
                  </div>
                  <Link
                    to="/practice"
                    data-timer-guard-ignore="true"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '13px 22px',
                      borderRadius: 14,
                      background: '#0071E3',
                      color: '#fff',
                      textDecoration: 'none',
                      fontWeight: 800,
                      fontSize: 16,
                    }}
                  >
                    进入网站刷题中心
                    <ChevronRight size={18} />
                  </Link>
                </div>
              )}

              {stepDef.kind === 'tutor_prep' && (
                <div style={{ marginBottom: 22, padding: 18, borderRadius: 16, background: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#1d4ed8' }}>
                    私教课模式选择（当前《B 册》已学至第 {b1Frontier} 页 · 只有「只复习」或「预习 + 复习」）：
                  </div>

                  {/* Only 2 modes: Review Only OR Preview + Review */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {(
                      [
                        { id: 'review' as const, label: '只复习（课后复习）' },
                        { id: 'both' as const, label: '预习 + 复习（两者都做）' },
                      ]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: m.id },
                          }))
                        }
                        style={{
                          padding: '10px 18px',
                          borderRadius: 999,
                          border: effectiveTutorMode === m.id ? '2px solid #0071E3' : '1px solid #cbd5e1',
                          background: effectiveTutorMode === m.id ? '#dbeafe' : '#fff',
                          color: effectiveTutorMode === m.id ? '#1d4ed8' : '#334155',
                          fontWeight: 800,
                          fontSize: 14.5,
                          cursor: 'pointer',
                        }}
                      >
                        {effectiveTutorMode === m.id ? '✓ ' : ''}
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Highlighted Review Checklist (Always shown) */}
                  <div style={{ padding: '14px 16px', borderRadius: 14, background: '#fff', border: '2px solid #ea580c' }}>
                    <div style={{ fontSize: 15, fontWeight: 800, color: '#c2410c', marginBottom: 8 }}>
                      复习必做清单（自己复习才能省出上课时间学新课！大单元可分多次）
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                      {[
                        '选好今天复习的页码并点开下方电子版《B 本》，对照【🔍 语法放大镜卡片】把变格/变位和重点句过一遍',
                        '开启【🙈 遮住中文考自己】抽查本页圈词，并盖住纸质书答案把上次【错题口头重做一遍】',
                        '点【✦ Gemini 提炼重点 + 3道随堂小测】检验掌握度，并把课文对话【出声朗读 1 遍】',
                      ].map((line, i) => {
                        const k = `tutor_rv_${i}`;
                        const ck = Boolean(checkedItems[k]);
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => toggleChecklistKey(k)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              textAlign: 'left',
                              padding: '9px 12px',
                              borderRadius: 10,
                              border: ck ? '1.5px solid #10b981' : '1px solid #fed7aa',
                              background: ck ? '#ecfdf5' : '#fff7ed',
                              color: ck ? '#047857' : '#0f172a',
                              fontSize: 14.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <span style={{ fontWeight: 800, color: ck ? '#10b981' : '#ea580c' }}>{ck ? '✓' : `${i + 1}.`}</span>
                            <span style={{ textDecoration: ck ? 'line-through' : 'none' }}>{renderHighlightedText(line)}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Review Content Recorder */}
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#c2410c', marginBottom: 8 }}>
                      记录今日私教课【复习内容】：
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                      <select
                        value={tutorLog.book || 'B 本 (Ελληνικά Β΄)'}
                        onChange={(e) => {
                          const bk = e.target.value;
                          const fp = tutorLog.fromPage ?? Math.max(1, b1Frontier - 2);
                          const tp = tutorLog.toPage ?? b1Frontier;
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: effectiveTutorMode, book: bk, pages: `${bk.split(' ')[0]} P.${fp}-${tp}` },
                          }));
                        }}
                        style={{ padding: '8px 10px', borderRadius: 10, border: '1.5px solid #cbd5e1', fontSize: 14, fontWeight: 700, background: '#f8fafc' }}
                      >
                        <option value="B 本 (Ελληνικά Β΄)">B 册 (Ελληνικά Β΄) · 在学</option>
                        <option value="私教补充讲义">私教补充讲义 / 老师额外拓展</option>
                      </select>

                      <NumberStepper
                        prefix="第"
                        suffix="单元"
                        min={1}
                        max={30}
                        value={tutorLog.unitNo ?? 1}
                        onChange={(v) =>
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: effectiveTutorMode, unitNo: v },
                          }))
                        }
                      />

                      <NumberStepper
                        prefix="第"
                        suffix="页"
                        min={1}
                        max={400}
                        value={tutorLog.fromPage ?? Math.max(1, b1Frontier - 2)}
                        onChange={(v) => {
                          const tp = Math.max(v, tutorLog.toPage ?? v);
                          const bk = (tutorLog.book || 'B本').split(' ')[0];
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: effectiveTutorMode, fromPage: v, toPage: tp, pages: `${bk} P.${v}-${tp}` },
                          }));
                        }}
                      />
                      <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>至</span>
                      <NumberStepper
                        prefix="第"
                        suffix="页"
                        min={tutorLog.fromPage ?? 1}
                        max={400}
                        value={tutorLog.toPage ?? b1Frontier}
                        onChange={(v) => {
                          const fp = tutorLog.fromPage ?? Math.max(1, b1Frontier - 2);
                          const bk = (tutorLog.book || 'B本').split(' ')[0];
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: effectiveTutorMode, toPage: Math.max(fp, v), pages: `${bk} P.${fp}-${Math.max(fp, v)}` },
                          }));
                        }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
                      {TUTOR_REVIEW_ACTIONS.map((act) => {
                        const checked = (tutorLog.actions || []).includes(act);
                        return (
                          <button
                            key={act}
                            type="button"
                            onClick={() => {
                              const shouldHave = !checked;
                              updateBlockLogs((prev) => {
                                const baseTutor = prev.tutor || tutorLog;
                                const baseActs = baseTutor.actions || [];
                                const nextActs = shouldHave
                                  ? baseActs.includes(act)
                                    ? baseActs
                                    : [...baseActs, act]
                                  : baseActs.filter((a) => a !== act);
                                return {
                                  ...prev,
                                  tutor: { ...baseTutor, mode: effectiveTutorMode, actions: nextActs },
                                };
                              });
                            }}
                            style={{
                              padding: '7px 12px',
                              borderRadius: 999,
                              border: checked ? '1.5px solid #ea580c' : '1px solid #cbd5e1',
                              background: checked ? '#ffedd5' : '#fff',
                              color: checked ? '#c2410c' : '#475569',
                              fontSize: 13,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {checked ? '✓ ' : '+ '}
                            {act}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      placeholder="选填一句复习备注（例如：复习了第4单元过去时变位，错题都会做了）"
                      value={tutorLog.summary || ''}
                      onChange={(e) =>
                        updateBlockLogs((prev) => ({
                          ...prev,
                          tutor: { ...tutorLog, mode: effectiveTutorMode, summary: e.target.value },
                        }))
                      }
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 14, background: '#fff', marginBottom: 10 }}
                    />

                    {/* 本次私教课学习内容与老师额外补充 + 同步推进 B 册页码 */}
                    <div style={{ padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1.5px solid #93c5fd', marginBottom: 10 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#1e40af', marginBottom: 6 }}>
                        📝 本次私教课学习内容与老师额外补充（页码未推进时也请记在这里）：
                      </div>
                      <textarea
                        rows={2}
                        placeholder="输入今天私教课学了什么、老师额外补充了哪些语法/句型/课外练习（支持 iPad 语音输入）…"
                        value={tutorLog.extraContent || ''}
                        onChange={(e) =>
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: effectiveTutorMode, extraContent: e.target.value },
                          }))
                        }
                        style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 14, background: '#fff', resize: 'vertical', marginBottom: 8 }}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(tutorLog.noPageAdvance)}
                            onChange={(e) =>
                              updateBlockLogs((prev) => ({
                                ...prev,
                                tutor: { ...tutorLog, mode: effectiveTutorMode, noPageAdvance: e.target.checked },
                              }))
                            }
                          />
                          今日老师主讲额外拓展内容，《B 册》页码暂未推进
                        </label>
                        {!tutorLog.noPageAdvance && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetPg = Math.max(b1Frontier, tutorLog.toPage ?? b1Frontier);
                              if (targetPg > b1Frontier) {
                                const prevMarks = Array.isArray(sharedStateRef.current.page_progress)
                                  ? [...sharedStateRef.current.page_progress]
                                  : [];
                                const newMark = {
                                  id: makeMarkId(),
                                  bookId: 'b1',
                                  upToPage: targetPg,
                                  date: todayStr,
                                  note: '私教课推进',
                                };
                                const nextMarks = [...prevMarks, newMark];
                                saveSharedState({ page_progress: nextMarks });
                                setSharedState((prev) => ({ ...prev, page_progress: nextMarks }));
                              }
                              updateBlockLogs((prev) => ({
                                ...prev,
                                tutor: {
                                  ...tutorLog,
                                  mode: effectiveTutorMode,
                                  advancedToPage: targetPg,
                                  noPageAdvance: false,
                                },
                              }));
                            }}
                            style={{
                              padding: '6px 12px',
                              borderRadius: 9,
                              border: 'none',
                              background: '#2563eb',
                              color: '#fff',
                              fontSize: 12.5,
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            📘 同步推进《B 册》进度至第 {Math.max(b1Frontier, tutorLog.toPage ?? b1Frontier)} 页
                            {tutorLog.advancedToPage ? `（已同步至 P.${tutorLog.advancedToPage} ✓）` : ''}
                          </button>
                        )}
                      </div>
                    </div>

                    {getTutorBookId(tutorLog.book || 'B 本 (Ελληνικά Β΄)') && (
                      <InteractiveTextbookViewer
                        mode="review"
                        subject="私教希腊语"
                        explicitBookId={getTutorBookId(tutorLog.book || 'B 本 (Ελληνικά Β΄)')}
                        fromPage={tutorLog.fromPage ?? Math.max(1, b1Frontier - 2)}
                        toPage={tutorLog.toPage ?? b1Frontier}
                        todayStr={todayStr}
                        customVocab={sharedState.custom_vocab || []}
                        unitStudyDates={sharedState.unit_study_dates || {}}
                        textbookPrefs={sharedState.textbook_preferences}
                        onSaveVocab={handleSaveVocab}
                        onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                      />
                    )}
                  </div>

                  {/* Highlighted Preview Checklist + Separate Preview Recorder (Shown when '预习 + 复习' is selected) */}
                  {effectiveTutorMode === 'both' && (
                    <div style={{ padding: '14px 16px', borderRadius: 14, background: '#fff', border: '2px solid #0071E3' }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#005bb5', marginBottom: 8 }}>
                        课前预习必做清单（核心：看懂未来 1–2 页所有内容和题干！）
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                        {[
                          '点开下方【未来 1–2 页】电子书：用【✦ Gemini 预习导读 & 抄书指南】把关键生词【铅笔标在纸质书上】（不懂的词随时点选听读）',
                          '点【✦ Gemini 翻译本页题干 & 讲讲怎么做】，把未来 1–2 页练习题的【每道题干要求看懂】',
                          '会做的基础题先用铅笔试填，真不会的地方【画大 ?】上课直接问老师',
                        ].map((line, i) => {
                          const k = `tutor_pv_${i}`;
                          const ck = Boolean(checkedItems[k]);
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => toggleChecklistKey(k)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                textAlign: 'left',
                                padding: '9px 12px',
                                borderRadius: 10,
                                border: ck ? '1.5px solid #10b981' : '1px solid #bfdbfe',
                                background: ck ? '#ecfdf5' : '#f0f9ff',
                                color: ck ? '#047857' : '#0f172a',
                                fontSize: 14.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <span style={{ fontWeight: 800, color: ck ? '#10b981' : '#0071E3' }}>{ck ? '✓' : `${i + 1}.`}</span>
                              <span style={{ textDecoration: ck ? 'line-through' : 'none' }}>{renderHighlightedText(line)}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div style={{ fontSize: 13, fontWeight: 800, color: '#005bb5', marginBottom: 8 }}>
                        记录今日私教课【预习内容】：
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                        <select
                          value={tutorLog.previewBook || tutorLog.book || 'B 本 (Ελληνικά Β΄)'}
                          onChange={(e) =>
                            updateBlockLogs((prev) => ({
                              ...prev,
                              tutor: { ...tutorLog, mode: 'both', previewBook: e.target.value },
                            }))
                          }
                          style={{ padding: '8px 10px', borderRadius: 10, border: '1.5px solid #cbd5e1', fontSize: 14, fontWeight: 700, background: '#f8fafc' }}
                        >
                          <option value="B 本 (Ελληνικά Β΄)">B 本 (Ελληνικά Β΄) · 在学</option>
                          <option value="A2 (ΚΛΙΚ Α2)">A2 (ΚΛΙΚ Α2)</option>
                          <option value="私教补充讲义">私教补充讲义</option>
                        </select>

                        <NumberStepper
                          prefix="第"
                          suffix="页"
                          min={1}
                          max={400}
                          value={tutorLog.previewFromPage ?? b1Frontier + 1}
                          onChange={(v) => {
                            const tp = Math.max(v, tutorLog.previewToPage ?? v + 1);
                            updateBlockLogs((prev) => ({
                              ...prev,
                              tutor: { ...tutorLog, mode: 'both', previewFromPage: v, previewToPage: tp },
                            }));
                          }}
                        />
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>至</span>
                        <NumberStepper
                          prefix="第"
                          suffix="页"
                          min={tutorLog.previewFromPage ?? 1}
                          max={400}
                          value={tutorLog.previewToPage ?? b1Frontier + 2}
                          onChange={(v) => {
                            const fp = tutorLog.previewFromPage ?? b1Frontier + 1;
                            updateBlockLogs((prev) => ({
                              ...prev,
                              tutor: { ...tutorLog, mode: 'both', previewToPage: Math.max(fp, v) },
                            }));
                          }}
                        />

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>预习标了几个 ?：</span>
                          <NumberStepper
                            min={0}
                            max={50}
                            value={tutorLog.previewQuestionMarks ?? tutorLog.questionMarks ?? 0}
                            onChange={(v) =>
                              updateBlockLogs((prev) => ({
                                ...prev,
                                tutor: { ...tutorLog, mode: 'both', previewQuestionMarks: v, questionMarks: v },
                              }))
                            }
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
                        {TUTOR_PREVIEW_ACTIONS.map((act) => {
                          const checked = (tutorLog.previewActions || []).includes(act);
                          return (
                            <button
                              key={act}
                              type="button"
                              onClick={() => {
                                const shouldHave = !checked;
                                updateBlockLogs((prev) => {
                                  const baseTutor = prev.tutor || tutorLog;
                                  const baseActs = baseTutor.previewActions || [];
                                  const nextActs = shouldHave
                                    ? baseActs.includes(act)
                                      ? baseActs
                                      : [...baseActs, act]
                                    : baseActs.filter((a) => a !== act);
                                  return {
                                    ...prev,
                                    tutor: { ...baseTutor, mode: 'both', previewActions: nextActs },
                                  };
                                });
                              }}
                              style={{
                                padding: '7px 12px',
                                borderRadius: 999,
                                border: checked ? '1.5px solid #0071E3' : '1px solid #cbd5e1',
                                background: checked ? '#dbeafe' : '#fff',
                                color: checked ? '#1d4ed8' : '#475569',
                                fontSize: 13,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {checked ? '✓ ' : '+ '}
                              {act}
                            </button>
                          );
                        })}
                      </div>

                      <input
                        type="text"
                        placeholder="选填一句预习备注（例如：第97页第3道语法填空画了?，明天上课问老师）"
                        value={tutorLog.previewSummary || ''}
                        onChange={(e) =>
                          updateBlockLogs((prev) => ({
                            ...prev,
                            tutor: { ...tutorLog, mode: 'both', previewSummary: e.target.value },
                          }))
                        }
                        style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 14, background: '#fff' }}
                      />

                      {getTutorBookId(tutorLog.previewBook || tutorLog.book || 'B 本 (Ελληνικά Β΄)') && (
                        <InteractiveTextbookViewer
                          mode="preview"
                          subject="私教希腊语"
                          explicitBookId={getTutorBookId(tutorLog.previewBook || tutorLog.book || 'B 本 (Ελληνικά Β΄)')}
                          fromPage={tutorLog.previewFromPage ?? b1Frontier + 1}
                          toPage={tutorLog.previewToPage ?? b1Frontier + 2}
                          todayStr={todayStr}
                          customVocab={sharedState.custom_vocab || []}
                          unitStudyDates={sharedState.unit_study_dates || {}}
                          textbookPrefs={sharedState.textbook_preferences}
                          studentSummary={tutorLog.previewSummary || ''}
                          onSaveVocab={handleSaveVocab}
                          onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {stepDef.kind === 'five_min_scan' && (
                <div style={{ marginBottom: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <G4GlossaWarmupPanel
                    todayStr={todayStr}
                    sharedState={sharedState}
                    onSaveVocab={handleSaveVocab}
                    onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                    onLockFirstAttempt={handlePersistMasteryAndLogs}
                    onPassWarmup={(nextMasteryState, passedSectionId, newLogEntries) => {
                      setG3GateWarn(null);
                      handlePersistMasteryAndLogs(nextMasteryState, newLogEntries || []);
                      updateBlockLogs((prev) => ({
                        ...prev,
                        g3Challenge: {
                          unitId: passedSectionId,
                          unitTitle: '四年级前沿热身',
                          lessonId: passedSectionId,
                          lessonTitle: `四年级前沿热身 · ${passedSectionId}`,
                          tbBookId: 'g4-glossa-a',
                          tbPages: '',
                          wbBookId: 'g4-glossa-wb-a',
                          wbPages: '',
                          quizPassed: true,
                          wordsAdded: 0,
                        },
                      }));
                    }}
                  />

                  {g3GateWarn && (
                    <div
                      style={{
                        padding: '12px 16px',
                        borderRadius: 12,
                        background: '#fef2f2',
                        border: '2px solid #ef4444',
                        color: '#b91c1c',
                        fontSize: 14,
                        fontWeight: 800,
                      }}
                    >
                      {g3GateWarn}
                    </div>
                  )}
                </div>
              )}

              {stepDef.kind === 'workbook_check' && (
                <div style={{ marginBottom: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#5b21b6' }}>
                    记录今天扫了哪几本练习册、第几页，以及发现了什么问题（支持添加多本，自动写入今日报告）：
                  </div>

                  {workbookChecks.map((wb, wbIdx) => (
                    <div
                      key={wb.id}
                      style={{
                        padding: 16,
                        borderRadius: 16,
                        background: '#f5f3ff',
                        border: '1.5px solid #ddd6fe',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 14, color: '#5b21b6' }}>练习册 {wbIdx + 1}</strong>
                        {workbookChecks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => syncWorkbookChecks(workbookChecks.filter((x) => x.id !== wb.id))}
                            style={{ border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}
                          >
                            <Trash2 size={14} /> 移除
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid #ddd6fe' }}>
                        <select
                          value={wb.bookName}
                          onChange={(e) =>
                            syncWorkbookChecks(
                              workbookChecks.map((x) =>
                                x.id === wb.id ? { ...x, bookName: e.target.value, bookId: undefined } : x
                              )
                            )
                          }
                          style={{ padding: '8px 10px', borderRadius: 10, border: '1.5px solid #cbd5e1', fontSize: 14, fontWeight: 700, background: '#f8fafc' }}
                        >
                          {SCHOOL_SUBJECTS.map((s) => (
                            <option key={s} value={s}>{CORE_EXAM_SUBJECTS.has(s) ? `★ ${s}` : s} 练习册</option>
                          ))}
                        </select>

                        <NumberStepper
                          prefix="第"
                          suffix="页"
                          min={1}
                          max={300}
                          value={wb.fromPage}
                          onChange={(v) =>
                            syncWorkbookChecks(
                              workbookChecks.map((x) =>
                                x.id === wb.id ? { ...x, fromPage: v, toPage: Math.max(v, x.toPage) } : x
                              )
                            )
                          }
                        />
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>至</span>
                        <NumberStepper
                          prefix="第"
                          suffix="页"
                          min={wb.fromPage}
                          max={300}
                          value={wb.toPage}
                          onChange={(v) =>
                            syncWorkbookChecks(
                              workbookChecks.map((x) =>
                                x.id === wb.id ? { ...x, toPage: Math.max(x.fromPage, v) } : x
                              )
                            )
                          }
                        />
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                        {WORKBOOK_CHECK_OPTIONS.map((act) => {
                          const checked = (wb.actions || []).includes(act);
                          return (
                            <button
                              key={act}
                              type="button"
                              onClick={() => {
                                const shouldHave = !checked;
                                updateBlockLogs((prev) => {
                                  const curWbs =
                                    prev.workbookChecks && prev.workbookChecks.length > 0
                                      ? prev.workbookChecks
                                      : workbookChecks;
                                  const nextList = curWbs.map((x) => {
                                    if (x.id !== wb.id) return x;
                                    const baseActs = x.actions || [];
                                    const nextActs = shouldHave
                                      ? baseActs.includes(act)
                                        ? baseActs
                                        : [...baseActs, act]
                                      : baseActs.filter((a) => a !== act);
                                    return { ...x, actions: nextActs };
                                  });
                                  return {
                                    ...prev,
                                    workbookChecks: nextList,
                                    workbookCheck: nextList[0]
                                      ? {
                                          bookName: nextList[0].bookName,
                                          fromPage: nextList[0].fromPage,
                                          toPage: nextList[0].toPage,
                                          actions: nextList[0].actions,
                                          note: nextList[0].note,
                                        }
                                      : undefined,
                                  };
                                });
                              }}
                              style={{
                                padding: '7px 12px',
                                borderRadius: 999,
                                border: checked ? '1.5px solid #7c3aed' : '1px solid #cbd5e1',
                                background: checked ? '#ede9fe' : '#fff',
                                color: checked ? '#5b21b6' : '#475569',
                                fontSize: 12.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {checked ? '✓ ' : '+ '}
                              {act}
                            </button>
                          );
                        })}
                      </div>

                      <input
                        type="text"
                        placeholder="选填一句：明天上课最想重点听老师讲哪道题 / 哪个问题？"
                        value={wb.note || ''}
                        onChange={(e) =>
                          syncWorkbookChecks(
                            workbookChecks.map((x) => (x.id === wb.id ? { ...x, note: e.target.value } : x))
                          )
                        }
                        style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 14, background: '#fff' }}
                      />

                      <InteractiveTextbookViewer
                        mode="workbook"
                        subject={wb.bookName}
                        isWorkbook={true}
                        explicitBookId={wb.bookId || undefined}
                        fromPage={wb.fromPage}
                        toPage={wb.toPage}
                        todayStr={todayStr}
                        customVocab={sharedState.custom_vocab || []}
                        unitStudyDates={sharedState.unit_study_dates || {}}
                        textbookPrefs={sharedState.textbook_preferences}
                        onSelectBookId={(bkId) =>
                          syncWorkbookChecks(
                            workbookChecks.map((x) =>
                              x.id === wb.id ? { ...x, bookId: bkId || undefined } : x
                            )
                          )
                        }
                        onSaveVocab={handleSaveVocab}
                        onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                      />
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      syncWorkbookChecks([
                        ...workbookChecks,
                        makeWorkbookCheckLog(previewLogs[1]?.subject || '历史 (Ιστορία)'),
                      ])
                    }
                    style={{
                      alignSelf: 'flex-start',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '9px 16px',
                      borderRadius: 12,
                      border: '1.5px dashed #a78bfa',
                      background: '#f5f3ff',
                      color: '#6d28d9',
                      fontWeight: 700,
                      fontSize: 14,
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={16} />
                    再增加一本练习册
                  </button>
                </div>
              )}

              {stepDef.kind === 'multi_preview' && (
                <div style={{ marginBottom: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {guidedPreviewRecs.length > 0 && (
                    <div
                      style={{
                        padding: '13px 16px',
                        borderRadius: 15,
                        background: 'linear-gradient(90deg, #eff6ff 0%, #f5f3ff 100%)',
                        border: '1.5px solid #a78bfa',
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div style={{ flex: '1 1 320px' }}>
                        <div style={{ fontWeight: 900, fontSize: 14, color: '#4c1d95', marginBottom: 4 }}>
                          🧭 系统统筹预习领航推荐（紧接已学进度自动往后推，防重复手点同两页！）
                        </div>
                        <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
                          {guidedPreviewRecs.slice(0, 3).map((rec, i) => (
                            <span key={rec.bookId} style={{ marginRight: 12, display: 'inline-block' }}>
                              <strong>{i + 1}. {rec.bookTitle}</strong> P.{rec.fromPage}-{rec.toPage}
                              {rec.wbTitle ? `（配 ${rec.wbTitle} P.${rec.wbFrom}-${rec.wbTo}）` : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyGuidedPreviews}
                        style={{
                          padding: '9px 16px',
                          borderRadius: 11,
                          border: 'none',
                          background: '#6d28d9',
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 13,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        ⚡ 一键套用双主科推荐页码与练习册
                      </button>
                    </div>
                  )}
                  {previewLogs.map((pv, idx) => (
                    <div
                      key={pv.id}
                      style={{
                        padding: 16,
                        borderRadius: 16,
                        background: '#f5f3ff',
                        border: '1.5px solid #ddd6fe',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <strong style={{ fontSize: 15, color: '#5b21b6' }}>
                          预习科目 {idx + 1}
                        </strong>
                        {previewLogs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removePreviewRow(pv.id)}
                            style={{ border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}
                          >
                            <Trash2 size={14} /> 删除此科
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 10, padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid #ede9fe' }}>
                        <select
                          value={pv.subject}
                          onChange={(e) => updatePreviewRow(pv.id, { subject: e.target.value, bookId: undefined })}
                          style={{ padding: '8px 10px', borderRadius: 10, border: '1.5px solid #cbd5e1', fontSize: 14, fontWeight: 700, background: '#f8fafc' }}
                        >
                          <option value="">选择科目...</option>
                          {SCHOOL_SUBJECTS.map((s) => (
                            <option key={s} value={s}>{CORE_EXAM_SUBJECTS.has(s) ? `★ ${s}（核心主科）` : s}</option>
                          ))}
                        </select>

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <NumberStepper
                            prefix="第"
                            suffix="页"
                            min={1}
                            max={300}
                            value={pv.fromPage ?? 1}
                            onChange={(v) => {
                              const tp = Math.max(v, pv.toPage ?? v + 1);
                              updatePreviewRow(pv.id, { fromPage: v, toPage: tp, pages: `P.${v}${tp > v ? `-${tp}` : ''}` });
                            }}
                          />
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>至</span>
                          <NumberStepper
                            prefix="第"
                            suffix="页"
                            min={pv.fromPage ?? 1}
                            max={300}
                            value={pv.toPage ?? 2}
                            onChange={(v) => {
                              const fp = pv.fromPage ?? 1;
                              const tp = Math.max(fp, v);
                              updatePreviewRow(pv.id, { toPage: tp, pages: `P.${fp}${tp > fp ? `-${tp}` : ''}` });
                            }}
                          />
                        </div>

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>新学词数：</span>
                          <NumberStepper
                            min={0}
                            max={100}
                            suffix="词"
                            value={pv.newWordsCount || 0}
                            onChange={(v) => updatePreviewRow(pv.id, { newWordsCount: v })}
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                        {PREVIEW_ACTIONS.map((act) => {
                          const checked = (pv.actions || []).includes(act);
                          return (
                            <button
                              key={act}
                              type="button"
                              onClick={() => {
                                const shouldHave = !checked;
                                updateBlockLogs((prev) => {
                                  const base =
                                    prev.previews && prev.previews.length >= 2
                                      ? prev.previews
                                      : previewLogs;
                                  return {
                                    ...prev,
                                    previews: base.map((p) => {
                                      if (p.id !== pv.id) return p;
                                      const baseActs = p.actions || [];
                                      const nextActs = shouldHave
                                        ? baseActs.includes(act)
                                          ? baseActs
                                          : [...baseActs, act]
                                        : baseActs.filter((a) => a !== act);
                                      return { ...p, actions: nextActs };
                                    }),
                                  };
                                });
                              }}
                              style={{
                                padding: '6px 11px',
                                borderRadius: 999,
                                border: checked ? '1.5px solid #7c3aed' : '1px solid #cbd5e1',
                                background: checked ? '#ede9fe' : '#fff',
                                color: checked ? '#5b21b6' : '#475569',
                                fontSize: 12.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {checked ? '✓ ' : '+ '}
                              {act}
                            </button>
                          );
                        })}
                      </div>

                      {pv.subject && (
                        <div style={{ marginBottom: 12 }}>
                          <InteractiveTextbookViewer
                            mode="preview"
                            subject={pv.subject}
                            explicitBookId={pv.bookId || undefined}
                            fromPage={pv.fromPage ?? 1}
                            toPage={pv.toPage ?? 2}
                            todayStr={todayStr}
                            customVocab={sharedState.custom_vocab || []}
                            unitStudyDates={sharedState.unit_study_dates || {}}
                            textbookPrefs={sharedState.textbook_preferences}
                            studentSummary={pv.summary || ''}
                            onSelectBookId={(bkId) => updatePreviewRow(pv.id, { bookId: bkId || undefined })}
                            onSaveVocab={handleSaveVocab}
                            onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                            onPreviewKeyPointsReady={(pts) => {
                              if (JSON.stringify(pv.aiKeyPoints || []) === JSON.stringify(pts)) return;
                              updatePreviewRow(pv.id, { aiKeyPoints: pts });
                            }}
                          />
                        </div>
                      )}

                      <div>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#5b21b6', marginBottom: 4 }}>
                          用语音/文字写一句中文大意（这篇课文大概讲了个什么事？写完即可对照课本真实要点）：
                        </label>
                        <textarea
                          rows={2}
                          placeholder="合上书，用中文讲一遍这篇课文讲了什么（会自动放进今日学习报告给爸妈看）..."
                          value={pv.summary}
                          onChange={(e) => updatePreviewRow(pv.id, { summary: e.target.value })}
                          style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1.5px solid #cbd5e1', fontSize: 14, background: '#fff', resize: 'vertical' }}
                        />
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={addPreviewRow}
                    style={{
                      alignSelf: 'flex-start',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '9px 16px',
                      borderRadius: 12,
                      border: '1.5px dashed #a78bfa',
                      background: '#f5f3ff',
                      color: '#6d28d9',
                      fontWeight: 700,
                      fontSize: 14,
                      cursor: 'pointer',
                    }}
                  >
                    <Plus size={16} />
                    再增加一个预习科目
                  </button>
                </div>
              )}

              {stepDef.kind === 'holiday_block1_drills' && (
                <HolidayBlock1Panel
                  todayStr={todayStr}
                  sharedState={sharedState}
                  holidayLog={todayMission.blockLogs?.holidayBlock1}
                  onUpdateHolidayLog={handleUpdateHolidayB1Log}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                />
              )}

              {stepDef.kind === 'holiday_reading_history' && (
                <HolidayReadingHistoryPanel
                  todayStr={todayStr}
                  sharedState={sharedState}
                  holidayLog={todayMission.blockLogs?.holidayBlock3}
                  onUpdateHolidayLog={handleUpdateHolidayB3Log}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                />
              )}

              {stepDef.kind === 'holiday_preview_drills' && (
                <HolidayPreviewDrillsPanel
                  todayStr={todayStr}
                  sharedState={sharedState}
                  holidayLog={todayMission.blockLogs?.holidayBlock3}
                  onUpdateHolidayLog={handleUpdateHolidayB3Log}
                  onSaveVocab={handleSaveVocab}
                  onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                />
              )}

              {stepDef.kind === 'weekday_b1_overflow' && (
                <AdaptiveMasteryArena
                  scene="g3_graduation"
                  todayStr={todayStr}
                  sharedState={sharedState}
                  remainingBlockSec={requiredLeftSec}
                  accentColor={activeBlock.accent}
                  onPersistMasteryAndLogs={handlePersistMasteryAndLogs}
                  onPatchSharedState={handlePatchSharedState}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                  onSaveVocab={handleSaveVocab}
                  onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                />
              )}

              {stepDef.kind === 'holiday_cycle_clearing' && (
                <AdaptiveMasteryArena
                  scene="g3_graduation"
                  todayStr={todayStr}
                  sharedState={sharedState}
                  remainingBlockSec={requiredLeftSec}
                  accentColor={activeBlock.accent}
                  titleOverride={`🎓 三年级语/数/史阶梯毕业专场（${cycleWindowInfo.label} 假日集中推进）`}
                  onPersistMasteryAndLogs={handlePersistMasteryAndLogs}
                  onPatchSharedState={handlePatchSharedState}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                  onSaveVocab={handleSaveVocab}
                  onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                />
              )}

              {stepDef.kind === 'weekday_b3_frontier' && (
                <AdaptiveMasteryArena
                  scene="g4_frontier"
                  todayStr={todayStr}
                  sharedState={sharedState}
                  remainingBlockSec={requiredLeftSec}
                  accentColor={activeBlock.accent}
                  onPersistMasteryAndLogs={handlePersistMasteryAndLogs}
                  onPatchSharedState={handlePatchSharedState}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                  onSaveVocab={handleSaveVocab}
                  onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                />
              )}

              {stepDef.kind === 'holiday_mini_mock' && (
                <AdaptiveMasteryArena
                  scene="mini_mock"
                  todayStr={todayStr}
                  sharedState={sharedState}
                  remainingBlockSec={requiredLeftSec}
                  accentColor="#b45309"
                  onPersistMasteryAndLogs={handlePersistMasteryAndLogs}
                  onPatchSharedState={handlePatchSharedState}
                  onSaveCloudCache={handleSaveCloudAiCache}
                  onReportQuestion={handleReportHolidayQuestion}
                  onSaveVocab={handleSaveVocab}
                  onUpdateTextbookPrefs={handleUpdateTextbookPrefs}
                />
              )}

              {g3GateWarn && stepDef.kind !== 'five_min_scan' && (
                <div
                  style={{
                    padding: '12px 16px',
                    borderRadius: 14,
                    background: '#fef2f2',
                    border: '1.5px solid #fca5a5',
                    color: '#991b1b',
                    fontWeight: 800,
                    fontSize: 14,
                    marginBottom: 10,
                  }}
                >
                  {g3GateWarn}
                </div>
              )}

              {/* Footer buttons */}
              <div
                data-timer-guard-ignore="true"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 10 }}
              >
                {stepIndex > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setViewingStepByBlock((prev) => ({
                        ...prev,
                        [activeBlock.id]: Math.max(0, stepIndex - 1),
                      }))
                    }
                    style={{
                      padding: '13px 18px',
                      borderRadius: 14,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#475569',
                      fontWeight: 700,
                      fontSize: 15,
                      cursor: 'pointer',
                    }}
                  >
                    上一步
                  </button>
                ) : (
                  <span />
                )}

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {detailedMode === 'weekday' &&
                      !isBlockDone &&
                      requiredLeftSec <= 0 &&
                      (stepDef.kind === 'school_homework' || stepDef.kind === 'workbook_check') && (
                        <button
                          type="button"
                          onClick={() => {
                            stopLockScreenTimerBar(true);
                            void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (prev, serverNow) => {
                              const latestBlock = prev.blocks?.[activeBlock.id] || blockState;
                              const latestElapsed = getLiveElapsedSec(
                                latestBlock.elapsedSec,
                                latestBlock.runningSinceMs,
                                serverNow
                              );
                              return {
                                ...prev,
                                blocks: {
                                  ...(prev.blocks || {}),
                                  [activeBlock.id]: {
                                    ...latestBlock,
                                    status: 'done',
                                    currentStep: activeBlock.steps.length - 1,
                                    elapsedSec: latestElapsed,
                                    runningSinceMs: null,
                                    sessions: appendTimerSession(
                                      latestBlock.sessions,
                                      latestBlock.runningSinceMs,
                                      serverNow
                                    ),
                                    completedAt: latestBlock.completedAt || new Date().toISOString(),
                                  },
                                },
                              };
                            });
                            setEarlyFinishMsg(
                              `太棒了！「${activeBlock.title}」时长已满且核心任务已扎实完成，直接通关！`
                            );
                          }}
                          style={{
                            padding: '15px 20px',
                            borderRadius: 16,
                            border: '2px solid #10b981',
                            background: '#ecfdf5',
                            color: '#047857',
                            fontWeight: 800,
                            fontSize: 16,
                            cursor: 'pointer',
                          }}
                        >
                          ✓ 本块时长已满 · 直接通关
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={handleAdvanceStep}
                      style={{
                        padding: '15px 28px',
                        borderRadius: 16,
                        border: 'none',
                        background: isBlockDone && stepIndex === activeBlock.steps.length - 1 ? '#10b981' : activeBlock.accent,
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 18,
                        cursor: 'pointer',
                        boxShadow: `0 8px 20px ${activeBlock.accent}40`,
                      }}
                    >
                      {isBlockDone && stepIndex === activeBlock.steps.length - 1
                        ? '✓ 本区块已通关 · 返回首页'
                        : isBlockDone
                          ? '查看下一步 →'
                          : stepDef.buttonText}
                    </button>
                  </div>
              </div>
            </div>
          )}
        </div>

        {/* Allow launching 5-min Flashcard Quick Scan directly from inside Wizard */}
        {activeFlashcardSlot && (
          <DailyFlashcardModal
            slot={activeFlashcardSlot}
            todayStr={todayStr}
            customVocab={sharedState.custom_vocab || []}
            vocabSrs={sharedState.vocab_srs || {}}
            glossaryFrontier={glossaryFrontier}
            onUpdateSrs={handleUpdateSrs}
            onCompleteSlot={handleCompleteFlashcardSlot}
            onClose={() => setActiveFlashcardSlot(null)}
          />
        )}
      </div>
    );
  }

  // ==========================
  // MAIN HOMEPAGE DASHBOARD
  // ==========================
  const allSaved = unsavedNow.length === 0;
  const dotColor =
    dbStatus === 'connected-server' && !allSaved
      ? '#FF9500'
      : dbStatus === 'connected-server'
      ? '#34C759'
      : dbStatus === 'connected-cache'
        ? '#FF9500'
        : dbStatus === 'connecting'
          ? '#007AFF'
          : '#FF3B30';
  const statusText =
    dbStatus === 'connected-server' && !allSaved
      ? '有进度待补存'
      : dbStatus === 'connected-server'
      ? '已同步'
      : dbStatus === 'connected-cache'
        ? '同步中…'
        : dbStatus === 'connecting'
          ? '连接中'
          : '离线/未同步';

  return (
    <div className="mission-root" style={{ minHeight: '100vh', background: '#f5f7fb', paddingBottom: 64 }}>
      <style>{`
        .mission-container {
          max-width: 1100px;
          margin: 0 auto;
          padding: 20px 24px 0;
          box-sizing: border-box;
        }
        .mission-navbar-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: nowrap;
        }
        .mission-hero {
          background-color: #0b4f9c;
          background-image: linear-gradient(90deg, rgba(0, 86, 184, 0.72) 0%, rgba(11, 79, 156, 0.35) 56%, rgba(11, 79, 156, 0.05) 100%), url('/images/ui/banner_hero_greece.jpg');
          background-size: cover;
          background-position: right center;
          border-radius: 26px;
          padding: 28px 32px 22px;
          color: #FFFFFF;
          box-shadow: 0 12px 34px rgba(0, 113, 227, 0.18);
          margin-bottom: 20px;
          position: relative;
          overflow: hidden;
        }
        .mission-entry-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }
        .mission-vocab-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }
        .mission-blocks-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 16px;
        }
        .mission-rank-slot {
          margin-right: 140px;
        }
        @media (max-width: 1024px) {
          .mission-container {
            padding: 16px 18px 0;
          }
          .mission-blocks-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .mission-navbar-container .score-label {
            display: none !important;
          }
          .mission-rank-slot {
            margin-right: 48px;
          }
        }
        @media (max-width: 767px) {
          .mission-rank-slot {
            margin-right: 0;
            width: 100%;
          }
          .mission-container {
            padding: 14px 12px 0;
          }
          .mission-hero {
            padding: 20px 16px 16px;
            border-radius: 20px;
          }
          .mission-hero .welcome-banner-decor {
            display: none !important;
          }
          .mission-entry-grid,
          .mission-vocab-grid,
          .mission-blocks-grid {
            grid-template-columns: 1fr;
          }
          .mission-navbar-right {
            flex-wrap: wrap !important;
            gap: 8px !important;
          }
          .mission-navbar-actions {
            width: 100%;
            justify-content: flex-end;
          }
        }
      `}</style>

      {/* Classic Top Navbar — uses exact .navbar-container for crisp alignment across all widths */}
      <nav className="navbar">
        <div className="navbar-container mission-navbar-container">
          <div className="navbar-left" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="navbar-brand">Leon Greek Coach</span>
            <button
              type="button"
              onClick={() => void refreshSharedStateFromServer()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                fontWeight: 600,
                color: '#64748b',
                background: 'rgba(0,0,0,0.04)',
                border: 'none',
                padding: '4px 9px',
                borderRadius: 999,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
              title="学习进度实时云端同步状态（若显示同步中，点此立即重连刷新）"
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: dotColor, display: 'inline-block' }} />
              <span>{statusText}</span>
            </button>
          </div>

          <div className="navbar-right mission-navbar-right">
            <div className="navbar-stats-row">
              <span className="score-label">
                <span>学习总积分</span>
                <span className="score-label-gr">Συνολικοί Πόντοι</span>
              </span>
              <div className="score-badge">
                <Trophy size={13} />
                <span>{sharedState.score || 0} XP</span>
              </div>
            </div>

            <div className="mission-navbar-actions">
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className="rules-button"
                style={{
                  margin: 0,
                  background: 'rgba(245, 158, 11, 0.1)',
                  color: '#b45309',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                <Trophy size={13} />
                <span>积分规则 &amp; 十二宫</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQuickRecorder((v) => !v)}
                className="rules-button"
                style={{
                  margin: 0,
                  background: showQuickRecorder ? '#0f172a' : 'rgba(0, 113, 227, 0.1)',
                  color: showQuickRecorder ? '#fff' : '#0071E3',
                  border: '1px solid rgba(0, 113, 227, 0.25)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                <Mic size={13} />
                <span>语音录词 ({todayWords.length})</span>
              </button>
              <Link
                to="/admin"
                className="rules-button"
                style={{
                  margin: 0,
                  background: 'rgba(255, 149, 0, 0.08)',
                  color: '#FF9500',
                  border: '1px solid rgba(255, 149, 0, 0.2)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontWeight: 600,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                <Settings size={13} />
                <span>家长通道</span>
              </Link>
            </div>
          </div>
        </div>
      </nav>

      <div className="mission-container">
        {/* Classic Welcome Banner with Custom Greek Flag Backdrop + Leon Real Photo + Rank Card */}
        <div className="mission-hero">
          <div style={{ position: 'relative', zIndex: 2 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                <Link to="/admin" title="点击进入家长控制后台">
                  <img
                    src="/leon_avatar.png"
                    alt="Leon Scout Avatar"
                    className="welcome-avatar"
                    style={{ width: 82, height: 82, borderRadius: '50%', border: '3px solid rgba(255,255,255,0.85)', objectFit: 'cover' }}
                  />
                </Link>
                <div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, background: 'rgba(255,255,255,0.2)', padding: '3px 10px', borderRadius: 999 }}>
                      {todayStr} · {getWeekdayLabel(todayStr)}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, background: 'rgba(255,255,255,0.2)', padding: '3px 10px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Flame size={12} /> 连续通关 {streak} 天
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMakeupModal(true)}
                      style={{
                        fontSize: 12,
                        fontWeight: 800,
                        background:
                          pendingMakeupRequests.length > 0
                            ? 'rgba(254, 243, 199, 0.96)'
                            : todayMakeupApproved
                              ? 'rgba(209, 250, 229, 0.95)'
                              : 'rgba(255, 255, 255, 0.24)',
                        color:
                          pendingMakeupRequests.length > 0
                            ? '#92400e'
                            : todayMakeupApproved
                              ? '#065f46'
                              : '#ffffff',
                        border:
                          pendingMakeupRequests.length > 0
                            ? '1px solid rgba(245, 158, 11, 0.65)'
                            : todayMakeupApproved
                              ? '1px solid rgba(16, 185, 129, 0.6)'
                              : '1px solid rgba(255, 255, 255, 0.42)',
                        padding: '3px 11px',
                        borderRadius: 999,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        cursor: 'pointer',
                      }}
                      title="童军活动、外出或生病无法练习时，点此申请补卡（家长后台同意后保连胜与 Combo）"
                    >
                      <CalendarCheck2 size={12} />
                      {pendingMakeupRequests.length > 0
                        ? `补卡待家长同意 (${pendingMakeupRequests.length})`
                        : todayMakeupApproved
                          ? '今日已批准补卡 · 查看'
                          : '申请补卡'}
                    </button>
                  </div>
                  <h1 style={{ margin: '2px 0 4px', fontSize: 28, fontWeight: 800 }}>
                    Leon 的希腊语学习通关中心
                  </h1>
                  <p style={{ margin: 0, fontSize: 13.5, opacity: 0.92 }}>
                    Κέντρο Εκμάθησης Ελληνικών του Leon · 3×40分向导攻坚 · 语音录词 · 自动生成今日学习报告
                  </p>
                </div>
              </div>

              {/* Dedicated Gold Saint / Rank Showcase Card + Matching Gemini AI Live Token Card */}
              {(() => {
                const scoreVal = sharedState.score || 0;
                const nextIdx = SCOUT_LEVELS.findIndex((l) => l.id === currentLevel.id) + 1;
                const nextLvl = nextIdx < SCOUT_LEVELS.length ? SCOUT_LEVELS[nextIdx] : null;
                const span = Math.max(1, currentLevel.maxPoints - currentLevel.minPoints + 1);
                const rankPct =
                  currentLevel.maxPoints >= 999999
                    ? 100
                    : Math.min(100, Math.max(5, Math.round(((scoreVal - currentLevel.minPoints) / span) * 100)));

                const todayGemini = sharedState.textbook_preferences?.geminiUsageByDate?.[todayStr] || {
                  totalTokens: 0,
                  promptTokens: 0,
                  outputTokens: 0,
                  calls: 0,
                };
                const cachedGuideCount = Object.keys(sharedState.textbook_preferences?.aiAssistCache || {}).length;

                return (
                  <div className="mission-rank-slot" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: 12 }}>
                    <button
                      type="button"
                      onClick={() => setShowRulesModal(true)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '12px 16px',
                        borderRadius: 18,
                        background: 'rgba(15, 23, 42, 0.28)',
                        backdropFilter: 'blur(12px)',
                        border: '1.5px solid rgba(255, 255, 255, 0.32)',
                        color: '#fff',
                        cursor: 'pointer',
                        textAlign: 'left',
                        minWidth: 235,
                      }}
                      title="点击查看黄金十二宫完整天梯与积分规则"
                    >
                      <img
                        src={currentLevel.badgeUrl}
                        alt={currentLevel.name}
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 14,
                          objectFit: 'cover',
                          border: '2px solid #fbbf24',
                          background: 'rgba(255,255,255,0.12)',
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11, opacity: 0.88, fontWeight: 700 }}>
                          当前段位 · {scoreVal} XP
                        </div>
                        <div style={{ fontSize: 15, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <span>{currentLevel.name}</span>
                          {currentLevel.stars && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                              {Array.from({ length: Math.min(currentLevel.stars, 5) }).map((_, i) => (
                                <img key={i} src={RANK_STAR_URL} alt="" style={{ width: 12, height: 12, objectFit: 'contain' }} />
                              ))}
                            </span>
                          )}
                        </div>
                        <div style={{ height: 5, borderRadius: 999, background: 'rgba(255,255,255,0.25)', overflow: 'hidden', marginTop: 5 }}>
                          <div style={{ height: '100%', width: `${rankPct}%`, background: '#fde047', borderRadius: 999 }} />
                        </div>
                        {nextLvl && (
                          <div style={{ fontSize: 10.5, opacity: 0.88, marginTop: 3 }}>
                            距下一阶还差 {Math.max(0, nextLvl.minPoints - scoreVal)} XP →
                          </div>
                        )}
                      </div>
                    </button>

                    {/* Gold Saint Splash & Next-Palace Keyframe Preview Quick Trigger */}
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSaintSplash({
                          palace: featuredSaintSplash.level,
                          mode: 'awakening',
                          isPreview: featuredSaintSplash.access !== 'unlocked',
                          isPromotion: false,
                          autoCloseDaily: false,
                        })
                      }
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 14px',
                        borderRadius: 18,
                        background:
                          featuredSaintSplash.access === 'unlocked'
                            ? 'linear-gradient(135deg, rgba(217, 119, 6, 0.42), rgba(245, 158, 11, 0.28))'
                            : 'linear-gradient(135deg, rgba(159, 18, 57, 0.36), rgba(217, 119, 6, 0.34))',
                        backdropFilter: 'blur(12px)',
                        border: '1.5px solid rgba(253, 224, 71, 0.52)',
                        color: '#fef9c3',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                      title={
                        featuredSaintSplash.access === 'unlocked'
                          ? '重播当前宫位黄金圣斗士觉醒大片'
                          : '抢先预览下一宫觉醒原画（升级解锁完整开屏视频）'
                      }
                    >
                      <img
                        src={featuredSaintSplash.level.badgeUrl}
                        alt={featuredSaintSplash.level.saintTitle || featuredSaintSplash.level.name}
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '2px solid #fde047',
                          flexShrink: 0,
                        }}
                      />
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 800, color: '#fde047', letterSpacing: '0.03em' }}>
                          {featuredSaintSplash.access === 'unlocked' ? '黄金圣衣开屏大片' : '圣域预告 · 觉醒原画'}
                        </div>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#ffffff', marginTop: 2 }}>
                          {featuredSaintSplash.access === 'unlocked'
                            ? `重播第 ${featuredSaintSplash.level.palaceNo} 宫大片 ▶`
                            : `预览第 ${featuredSaintSplash.level.palaceNo} 宫原画 ✨`}
                        </div>
                      </div>
                    </button>

                    {/* Matching Frosted-Glass Gemini AI Status & Daily Real Token Usage Card */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '12px 16px',
                        borderRadius: 18,
                        background: 'rgba(15, 23, 42, 0.28)',
                        backdropFilter: 'blur(12px)',
                        border: '1.5px solid rgba(255, 255, 255, 0.32)',
                        color: '#fff',
                        minWidth: 235,
                      }}
                      title={`今日实时统计（跨设备云端同步）\n输入 Prompt: ${todayGemini.promptTokens.toLocaleString()} Tokens\n输出 Output: ${todayGemini.outputTokens.toLocaleString()} Tokens\n今日调用: ${todayGemini.calls} 次｜云端已缓存讲义: ${cachedGuideCount} 份`}
                    >
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 14,
                          background: 'rgba(255, 255, 255, 0.94)',
                          border: '2px solid rgba(196, 181, 253, 0.9)',
                          boxShadow: '0 4px 14px rgba(139, 92, 246, 0.28)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <GeminiStarIcon size={26} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 800 }}>
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: '50%',
                              background: '#34d399',
                              boxShadow: '0 0 0 3px rgba(52, 211, 153, 0.28)',
                              display: 'inline-block',
                            }}
                          />
                          <span style={{ opacity: 0.95 }}>网站已接入 Gemini AI</span>
                        </div>
                        <div
                          style={{
                            fontSize: 15,
                            fontWeight: 900,
                            marginTop: 2,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          今日 {todayGemini.totalTokens.toLocaleString()} <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.9 }}>Tokens</span>
                        </div>
                        <div style={{ fontSize: 10.5, opacity: 0.88, marginTop: 3, whiteSpace: 'nowrap' }}>
                          调用 {todayGemini.calls} 次 · 云端已缓存 {cachedGuideCount} 页
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Progress bar */}
            <div style={{ marginTop: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                <span>
                  今日总通关进度（满分 {dailyXpBreakdown.maxDaily} XP
                  {dailyXpBreakdown.comboMultiplier > 1
                    ? ` · 连续第 ${dailyXpBreakdown.comboDay} 天 ${dailyXpBreakdown.comboMultiplier.toFixed(1)}× Combo`
                    : ' · 连续满分次日起 1.1× 起递增至 2.0×'}
                  ）
                </span>
                <span>
                  {progressPct}%（{doneCheckUnits} / {totalCheckUnits}）· 今日已获 {dailyXpBreakdown.earnedToday} / {dailyXpBreakdown.maxDaily} XP
                </span>
              </div>
              <div style={{ height: 10, borderRadius: 999, background: 'rgba(255,255,255,0.24)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${progressPct}%`,
                    background: '#34d399',
                    borderRadius: 999,
                    transition: 'width 0.35s ease',
                  }}
                />
              </div>
            </div>

            {/* Mode toggles: Light mode available ALL WEEK! */}
            <div
              style={{
                marginTop: 14,
                paddingTop: 12,
                borderTop: '1px solid rgba(255,255,255,0.2)',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 10,
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  onClick={() =>
                    updateTodayMission((prev) => ({
                      ...prev,
                      lightPreviewMode: !prev.lightPreviewMode,
                    }))
                  }
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 13px',
                    borderRadius: 999,
                    border: '1px solid rgba(255,255,255,0.45)',
                    background: todayMission.lightPreviewMode ? '#fde047' : 'rgba(255,255,255,0.14)',
                    color: todayMission.lightPreviewMode ? '#713f12' : '#fff',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <UiIcon name="icon_bolt" size={16} />
                  {todayMission.lightPreviewMode
                    ? '已开启忙碌日轻享模式（已减负）'
                    : '忙碌日切轻享模式（外出/时间紧时点我）'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateTodayMission((prev) => ({
                      ...prev,
                      hasTutorClass: !prev.hasTutorClass,
                    }))
                  }
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 13px',
                    borderRadius: 999,
                    border: '1px solid rgba(255,255,255,0.4)',
                    background: todayMission.hasTutorClass ? '#ffffff' : 'rgba(255,255,255,0.12)',
                    color: todayMission.hasTutorClass ? '#0b4f9c' : '#fff',
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <UiIcon name="icon_block_tutor" size={16} />
                  {todayMission.hasTutorClass ? '今天有私教课（90分）' : '今天无私教课'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, opacity: 0.9, fontWeight: 700 }}>今日模式：</span>
                {(
                  [
                    { key: 'weekday' as const, overrideVal: 'weekday' as const, label: '平日' },
                    { key: 'single_holiday' as const, overrideVal: 'holiday' as const, label: '单休/周末清账' },
                    { key: 'long_holiday' as const, overrideVal: 'long_holiday' as const, label: '长假先测后教' },
                  ] as const
                ).map((item) => {
                  const isSelected = detailedMode === item.key;
                  const defaultDetailed = resolveDetailedDayMode(todayStr, undefined, campConfig);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        updateTodayMission((prev) => ({
                          ...prev,
                          dayModeOverride: item.key === defaultDetailed ? undefined : item.overrideVal,
                        }))
                      }
                      style={{
                        padding: '5px 12px',
                        borderRadius: 9,
                        border: isSelected ? '1.5px solid #ffffff' : '1px solid rgba(255,255,255,0.28)',
                        background: isSelected ? 'rgba(255,255,255,0.96)' : 'rgba(255,255,255,0.16)',
                        color: isSelected ? '#0b4f9c' : '#fff',
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {detailedMode === 'single_holiday' && (
              <div
                style={{
                  marginTop: 12,
                  padding: '9px 14px',
                  borderRadius: 12,
                  background: 'rgba(15, 23, 42, 0.32)',
                  border: '1px solid rgba(255,255,255,0.24)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span>
                  🔄 单休/周末周期清账模式：自动锁定上一周期（{cycleWindowInfo.label}）所学课本、练习册与错题进行集中过筛！
                </span>
                <span style={{ opacity: 0.92 }}>⏳ 题池充沛 · 未做完自动顺延</span>
              </div>
            )}

            {detailedMode === 'long_holiday' && (
              <div
                style={{
                  marginTop: 12,
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: 'rgba(15, 23, 42, 0.38)',
                  border: '1px solid rgba(253, 224, 71, 0.5)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div>
                  🧭 长假远征（{breakSpanInfo.reason || '连休长假'}
                  {breakSpanInfo.totalDays >= 3 ? ` · 第 ${breakSpanInfo.dayIndex}/${breakSpanInfo.totalDays} 天` : ''}）：
                  纯「先测后教 / 以题代学」一路前推四年级全册，练示范中学的考法！
                  {(campConfig?.pausedDates || []).includes(todayStr) && (
                    <span style={{ marginLeft: 8, color: '#fde047', fontWeight: 900 }}>
                      【🏖️ 今日已标记出游休整 · 进度已无损顺延一天】
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleToggleHolidayRestDay}
                    style={{
                      padding: '5px 11px',
                      borderRadius: 999,
                      border: '1px solid rgba(255,255,255,0.45)',
                      background: (campConfig?.pausedDates || []).includes(todayStr)
                        ? '#fde047'
                        : 'rgba(255,255,255,0.16)',
                      color: (campConfig?.pausedDates || []).includes(todayStr) ? '#713f12' : '#fff',
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {(campConfig?.pausedDates || []).includes(todayStr)
                      ? '🏖️ 已顺延休整（点我恢复今日推进）'
                      : '🏖️ 今日出游/休整 · 一键顺延一天'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleCampMiniMock}
                    style={{
                      padding: '5px 11px',
                      borderRadius: 999,
                      border: '1px solid rgba(255,255,255,0.45)',
                      background: campConfig?.miniMockActive ? '#10b981' : 'rgba(255,255,255,0.16)',
                      color: '#fff',
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {campConfig?.miniMockActive
                      ? '🏆 已开启区块三结营双主科迷你模拟考'
                      : '🏆 开启结营示范中学双主科迷你模拟考'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Standalone Multi-Row Voice Vocab Recorder */}
        {showQuickRecorder && (
          <div style={{ marginBottom: 20 }}>
            <QuickVocabRecorder
              todayStr={todayStr}
              customVocab={sharedState.custom_vocab || []}
              unitStudyDates={sharedState.unit_study_dates || {}}
              defaultCategory="school"
              onSaveVocab={handleSaveVocab}
            />
          </div>
        )}

        {/* Two Big Core Entry Cards: Daily Practice & History Story Hall (with Watermark Backdrops & Custom Icons) */}
        <section className="mission-entry-grid">
          <Link
            to="/practice"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              padding: '20px 22px',
              borderRadius: 20,
              backgroundColor: '#f5f9ff',
              backgroundImage: 'url(/images/ui/bg_card_practice.png)',
              backgroundSize: 'cover',
              backgroundPosition: 'right bottom',
              border: '2px solid #93c5fd',
              color: '#0b4f9c',
              textDecoration: 'none',
              boxShadow: '0 8px 20px rgba(0, 113, 227, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <UiIcon name="icon_practice" size={44} />
              <div>
                <strong style={{ display: 'block', fontSize: 20, color: '#0f172a', marginBottom: 4 }}>
                  每日网站刷题训练
                </strong>
                <div style={{ fontSize: 13, color: '#475569' }}>
                  九大模块智能出题 · 含今日语音录入生词、7 天必练与示范中学双主科
                </div>
                <div style={{ marginTop: 8, display: 'inline-block', fontSize: 12, fontWeight: 800, padding: '4px 10px', borderRadius: 999, background: 'rgba(219, 234, 254, 0.92)', color: '#1d4ed8' }}>
                  今日进度：{todayWebCompleted.length} / 9 模块
                </div>
              </div>
            </div>
            <ChevronRight size={24} color="#0071E3" style={{ flexShrink: 0 }} />
          </Link>

          <Link
            to="/history"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              padding: '20px 22px',
              borderRadius: 20,
              backgroundColor: '#f1f7f4',
              backgroundImage: 'url(/images/ui/bg_card_history.png)',
              backgroundSize: 'cover',
              backgroundPosition: 'right bottom',
              border: '2px solid #a7d3c0',
              color: '#224943',
              textDecoration: 'none',
              boxShadow: '0 8px 20px rgba(34, 73, 67, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <UiIcon name="icon_history" size={44} />
              <div>
                <strong style={{ display: 'block', fontSize: 20, color: '#13312c', marginBottom: 4 }}>
                  希腊历史故事馆
                </strong>
                <div style={{ fontSize: 13, color: '#3b645c' }}>
                  三年级神话 · 四年级古希腊 · 全 91 课双语音频与点读词卡
                </div>
                <div style={{ marginTop: 8, display: 'inline-block', fontSize: 12, fontWeight: 800, padding: '4px 10px', borderRadius: 999, background: 'rgba(215, 235, 226, 0.92)', color: '#1f4b43' }}>
                  区块外自由收听 · 睡前磨耳朵 &amp; 历史预习
                </div>
              </div>
            </div>
            <ChevronRight size={24} color="#224943" style={{ flexShrink: 0 }} />
          </Link>
        </section>

        {/* Outside-the-3-Blocks Section A: Daily 3x Paper Vocab with Watermark Backdrop */}
        <section
          style={{
            backgroundColor: '#fffdf5',
            backgroundImage: 'url(/images/ui/bg_card_vocab.png)',
            backgroundSize: 'cover',
            backgroundPosition: 'right bottom',
            borderRadius: 20,
            padding: 20,
            marginBottom: 16,
            border: '1px solid #e2e8f0',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.04)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <UiIcon name="icon_vocab_morning" size={28} />
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: '#0f172a' }}>
                  区块外日常 1：每日 3 次背单词（独立计时 + 未足自动顺延 + 纸质词表自选）
                </h2>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b' }}>
                  默认每次 10 分钟（共 30 分钟）；如果第 1 次没背满，未足时间会自动顺延加到第 2 次、第 3 次
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveFlashcardSlot('morning')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 999,
                border: '1px solid #bfdbfe',
                background: 'rgba(239, 246, 255, 0.95)',
                color: '#1d4ed8',
                fontWeight: 700,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              <UiIcon name="icon_flashcard" size={16} />
              顺便刷生词电子闪卡
            </button>
          </div>

          <div className="mission-vocab-grid">
            {(
              [
                { slot: 'morning' as const, iconName: 'icon_vocab_morning', label: '第 1 次（早/午）', desc: '复习昨天旧词 + 开今日新词' },
                { slot: 'afternoon' as const, iconName: 'icon_vocab_afternoon', label: '第 2 次（下午）', desc: '遮中文快过一遍今日新词' },
                { slot: 'night' as const, iconName: 'icon_vocab_night', label: '第 3 次（睡前）', desc: '睡前总抽查今日新词与难词' },
              ]
            ).map((item) => {
              const vt = vocabTimers[item.slot];
              const isRunning = vt.isRunning;
              const remSec = Math.max(0, vt.targetSec - vt.elapsedSec);
              const carryMin = Math.floor(vt.carrySec / 60);

              return (
                <div
                  key={item.slot}
                  style={{
                    padding: '14px 16px',
                    borderRadius: 16,
                    border: vt.completed ? '2px solid #10b981' : isRunning ? '2px solid #0071E3' : '1.5px solid #e2e8f0',
                    background: vt.completed ? 'rgba(236, 253, 245, 0.94)' : isRunning ? 'rgba(239, 246, 255, 0.94)' : 'rgba(255, 255, 255, 0.88)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 15, color: vt.completed ? '#047857' : '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <UiIcon name={item.iconName} size={20} />
                      {item.label}
                    </strong>
                    <span style={{ fontSize: 18, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: isRunning ? '#0071E3' : '#334155' }}>
                      {formatDurationMinSec(remSec)}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {item.desc}
                    {carryMin > 0 && (
                      <span style={{ display: 'block', color: '#d97706', fontWeight: 700, marginTop: 2 }}>
                        含上次未足顺延 +{carryMin} 分钟（本次目标 {Math.round(vt.targetSec / 60)} 分）
                      </span>
                    )}
                    {vt.elapsedSec > 0 && (
                      <span style={{ display: 'block', color: '#475569', marginTop: 2 }}>
                        已背：{formatElapsedHuman(vt.elapsedSec)}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    <button
                      type="button"
                      onClick={() => handleToggleVocabTimer(item.slot)}
                      style={{
                        flex: 1,
                        padding: '7px 10px',
                        borderRadius: 10,
                        border: 'none',
                        background: isRunning ? '#f59e0b' : '#0071E3',
                        color: '#fff',
                        fontWeight: 700,
                        fontSize: 12.5,
                        cursor: 'pointer',
                      }}
                    >
                      {isRunning ? '暂停' : vt.elapsedSec > 0 ? '继续计时' : '开始计时'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFinishVocabSlot(item.slot)}
                      style={{
                        padding: '7px 10px',
                        borderRadius: 10,
                        border: '1px solid #10b981',
                        background: vt.completed ? '#10b981' : '#fff',
                        color: vt.completed ? '#fff' : '#047857',
                        fontWeight: 700,
                        fontSize: 12.5,
                        cursor: 'pointer',
                      }}
                    >
                      {vt.completed ? '已完成' : '结束打卡'}
                    </button>
                    {(vt.elapsedSec > 0 || vt.completed) && (
                      <button
                        type="button"
                        onClick={() => handleResetVocabSlot(item.slot, item.label)}
                        style={{
                          padding: '7px 8px',
                          borderRadius: 10,
                          border: '1px solid #fecaca',
                          background: '#fff',
                          color: '#dc2626',
                          cursor: 'pointer',
                        }}
                        title="重置本次背词计时与状态"
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* v3.0 每日三次背单词融合：线下纸质单词书 + Leon 线上录入/圈出的重点生词精选（早/下午/睡前递进展示） */}
          <InlineOnlineVocabDeck
            slot={
              vocabTimers.night.isRunning
                ? 'night'
                : vocabTimers.afternoon.isRunning
                  ? 'afternoon'
                  : vocabTimers.morning.isRunning
                    ? 'morning'
                    : !vocabTimers.morning.completed
                      ? 'morning'
                      : !vocabTimers.afternoon.completed
                        ? 'afternoon'
                        : 'night'
            }
            todayStr={todayStr}
            customVocab={sharedState.custom_vocab || []}
            circledWordsByBookPage={sharedState.textbook_preferences?.circledWordsByBookPage}
            vocabSrs={sharedState.vocab_srs || {}}
            mistakeLedger={sharedState.mistake_ledger}
            onUpdateSrs={handleUpdateSrs}
          />

          {/* Paper Glossary Progress Self-Update Bar */}
          <div
            style={{
              marginTop: 14,
              padding: '14px 16px',
              borderRadius: 16,
              background: '#f8fafc',
              border: '1px solid #dbe4ef',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>纸质单词表进度：</span>
                <div style={{ display: 'inline-flex', gap: 4 }}>
                  {(
                    [
                      { id: 'glossary-a2' as const, label: 'A2 词表' },
                      { id: 'glossary-b1' as const, label: 'B 词表' },
                    ]
                  ).map((bk) => (
                    <button
                      key={bk.id}
                      type="button"
                      onClick={() => {
                        setSelectedGlossaryBook(bk.id);
                        setGlossarySearch('');
                      }}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 8,
                        border: selectedGlossaryBook === bk.id ? '1.5px solid #0071E3' : '1px solid #cbd5e1',
                        background: selectedGlossaryBook === bk.id ? '#eff6ff' : '#fff',
                        color: selectedGlossaryBook === bk.id ? '#005bb5' : '#475569',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      {bk.label}
                    </button>
                  ))}
                </div>
                <span style={{ fontSize: 13, color: '#334155' }}>
                  {currentFrontierWord
                    ? <>当前已背到 <strong>第 {glossaryFrontier} 词：{currentFrontierWord.word_greek}</strong>（{currentFrontierWord.word_chinese}）</>
                    : '尚未标记进度'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowGlossaryPicker((v) => !v)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: 'none',
                  background: showGlossaryPicker ? '#334155' : '#0071E3',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {showGlossaryPicker ? '收起词表选择' : '选择今天背到哪里 →'}
              </button>
            </div>

            {glossarySavedMsg && (
              <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10, background: '#ecfdf5', color: '#047857', fontSize: 13, fontWeight: 700 }}>
                {glossarySavedMsg}
              </div>
            )}

            {showGlossaryPicker && (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px dashed #cbd5e1' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                  <input
                    type="text"
                    placeholder="语音或输入你背到的最后一个词（希腊语 / 中文 / 序号），或直接点下方紧接的词"
                    value={glossarySearch}
                    onChange={(e) => setGlossarySearch(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 220,
                      padding: '9px 12px',
                      borderRadius: 10,
                      border: '1.5px solid #cbd5e1',
                      fontSize: 14,
                    }}
                  />
                  {glossarySearch && (
                    <button
                      type="button"
                      onClick={() => setGlossarySearch('')}
                      style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 13 }}
                    >
                      清空
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
                  {glossaryCandidates.map((w) => (
                    <button
                      key={w.idx}
                      type="button"
                      onClick={() => handleSelectGlossaryProgress(w)}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#0071E3', fontWeight: 700 }}>#{w.idx}</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>{w.word_greek}</div>
                      <div style={{ fontSize: 12, color: '#475569' }}>{w.word_chinese}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Outside-the-3-Blocks Section B: Daily History Story Check-in (Multi-Select Episode Picker!) */}
        {(() => {
          const catalog = historyCatalogData as Array<{
            id: string;
            grade: number;
            unit: number;
            lesson: number;
            titleZh: string;
          }>;
          const selectedIds = todayMission.historyLog?.episodeIds || [];
          const selectedEpisodes = selectedIds
            .map((id) => catalog.find((c) => c.id === id))
            .filter(Boolean) as typeof catalog;
          const trackCompletion = todayMission.historyLog?.trackCompletion || {};

          // 按年级动态汇总全馆历史故事累计通关进度（支持三年级、四年级及未来五年级）
          const historyMastery = computeHistoryMasteryProgress(sharedState.daily_missions, catalog);
          const masteryLine = formatHistoryMasteryLine(historyMastery);
          const nextRecommendedEp =
            catalog.find((c) => c.grade === historyGradeFilter && !historyMastery.completedSet.has(c.id)) ||
            catalog.find((c) => !historyMastery.completedSet.has(c.id)) ||
            catalog.find((c) => c.grade === historyGradeFilter) ||
            catalog[0];

          const inProgressEntries = Object.entries(trackCompletion).filter(
            ([epId, tc]) => tc && (tc.zh || tc.el || tc.quizPassed) && !selectedIds.includes(epId)
          );

          return (
            <section
              style={{
                backgroundColor: '#eef6f2',
                backgroundImage: 'url(/images/ui/bg_card_story_daily.png)',
                backgroundSize: 'cover',
                backgroundPosition: 'right bottom',
                borderRadius: 20,
                padding: '16px 20px',
                marginBottom: 22,
                border: '1.5px solid #c9ddd4',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#13312c', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <UiIcon name="icon_history" size={24} />
                  区块外日常 2：听希腊语历史故事（中/希 1.0× 原速 + 本集练习册小测自动点亮）
                </div>
                <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  {([3, 4] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setHistoryGradeFilter(g)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 9,
                        border: historyGradeFilter === g ? '1.5px solid #224943' : '1px solid #a7d3c0',
                        background: historyGradeFilter === g ? '#224943' : '#fff',
                        color: historyGradeFilter === g ? '#fff' : '#224943',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      {g === 4 ? '四年级' : '三年级'}
                    </button>
                  ))}
                  <Link
                    to={nextRecommendedEp ? `/history?lesson=${encodeURIComponent(nextRecommendedEp.id)}` : '/history'}
                    style={{
                      padding: '8px 16px',
                      borderRadius: 10,
                      border: 'none',
                      background: '#0f766e',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 13.5,
                      textDecoration: 'none',
                    }}
                  >
                    🎧 去故事馆听今日故事 →
                  </Link>
                </div>
              </div>

              {masteryLine && (
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f766e', marginBottom: 8 }}>
                  🏆 全馆累计通关：{masteryLine}
                  {historyMastery.allGraduated ? ' · 每日任选一集复听+做题巩固打卡（静待五年级上线）' : ''}
                </div>
              )}

              {nextRecommendedEp && selectedEpisodes.length === 0 && (
                <div style={{ fontSize: 13, color: '#134e4a', fontWeight: 700, background: 'rgba(255,255,255,0.82)', padding: '9px 12px', borderRadius: 11, border: '1px solid #a7d3c0' }}>
                  📖 {historyMastery.allGraduated ? '今日复听巩固推荐' : '推荐今日新故事'}：<strong>{nextRecommendedEp.grade}年级 U{nextRecommendedEp.unit}L{nextRecommendedEp.lesson}《{nextRecommendedEp.titleZh}》</strong>（完成「中文版 100% + 希腊语版 100% + 本集练习册小测」三步自动点亮）
                </div>
              )}

              {inProgressEntries.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {inProgressEntries.map(([epId, tc]) => {
                    const ep = catalog.find((c) => c.id === epId);
                    if (!ep) return null;
                    return (
                      <Link
                        key={epId}
                        to={`/history?lesson=${encodeURIComponent(epId)}`}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 10,
                          background: '#fffbeb',
                          border: '1px solid #fcd34d',
                          color: '#92400e',
                          fontSize: 12.5,
                          fontWeight: 700,
                          textDecoration: 'none',
                        }}
                      >
                        ⏳ 进行中：{ep.grade}年级 U{ep.unit}L{ep.lesson}《{ep.titleZh}》 · 中文版{tc.zh ? ' ✅' : ' 未完'} · 希腊语版{tc.el ? ' ✅' : ' 未完'} · 练习题{tc.quizPassed ? ' ✅' : ' 待完成'}（点此继续 →）
                      </Link>
                    );
                  })}
                </div>
              )}

              {selectedEpisodes.length > 0 && (
                <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: '#047857' }}>
                    ✓ 今日已完成双语听读 + 练习册小测（{selectedEpisodes.length} 集）：
                  </span>
                  {selectedEpisodes.map((ep) => {
                    const quizTag = formatHistoryQuizShortTag(trackCompletion[ep.id]);
                    return (
                      <span
                        key={ep.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '5px 10px',
                          borderRadius: 999,
                          background: '#ffffff',
                          border: '1px solid #86efac',
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#13312c',
                        }}
                      >
                        {ep.grade}年级 U{ep.unit}L{ep.lesson} · {ep.titleZh}（中/希 100%{quizTag ? ` · ${quizTag}` : ''}）
                      </span>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}

        {/* 黄金十二宫 · 今日精准连击与三大圣域道具看板 */}
        {(() => {
          const sanctuary = ensureSanctuaryState(sharedState.gold_saint_sanctuary);
          const shieldableParts = goldSummary.parts.filter(
            (p) => p.eligible && !p.shielded && p.rawAccPct < 100
          );
          const canUseFlameToday =
            goldSummary.unlocked &&
            sanctuary.items.flame > 0 &&
            !goldSummary.flameSavedToday &&
            goldSummary.precisionStreakDays >= 1 &&
            goldSummary.overallAccPct !== null &&
            goldSummary.overallAccPct < 80;

          const handleApplyShield = (partKey: string, partLabel: string) => {
            if (sanctuary.items.shield <= 0) return;
            const prevList = sanctuary.shieldedPartsByDate[todayStr] || [];
            if (prevList.includes(partKey)) return;
            const nextSanctuary = {
              ...sanctuary,
              items: { ...sanctuary.items, shield: sanctuary.items.shield - 1 },
              shieldedPartsByDate: {
                ...sanctuary.shieldedPartsByDate,
                [todayStr]: [...prevList, partKey],
              },
            };
            saveSharedState({ gold_saint_sanctuary: nextSanctuary });
            setSharedState((prev) => ({ ...prev, gold_saint_sanctuary: nextSanctuary }));
            setSanctuaryToast(`🛡️ 已为「${partLabel}」启动黄金圣衣护盾，该部分正确率已提升 +5%！`);
            setTimeout(() => void triggerDailyXpSettlement(), 300);
          };

          const handleApplyFlame = () => {
            if (!canUseFlameToday) return;
            const nextSanctuary = {
              ...sanctuary,
              items: { ...sanctuary.items, flame: sanctuary.items.flame - 1 },
              flameSavedDates: Array.from(new Set([...sanctuary.flameSavedDates, todayStr])),
            };
            saveSharedState({ gold_saint_sanctuary: nextSanctuary });
            setSharedState((prev) => ({ ...prev, gold_saint_sanctuary: nextSanctuary }));
            setSanctuaryToast(`🔥 雅典娜续命火种已点燃！你当前的 80% 精准连胜纪录已成功保级不断档！`);
          };

          return (
            <section
              style={{
                borderRadius: 20,
                padding: '15px 18px',
                marginBottom: 20,
                background: goldSummary.unlocked
                  ? 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)'
                  : 'linear-gradient(135deg, #f8fafc 0%, #fffbeb 100%)',
                border: goldSummary.unlocked ? '2px solid #f59e0b' : '1.5px solid #fde68a',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <div style={{ fontSize: 15.5, fontWeight: 900, color: '#92400e', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>⚔️ 黄金十二宫 · 今日精准连击与圣域道具</span>
                  <span
                    style={{
                      padding: '2px 9px',
                      borderRadius: 999,
                      background: goldSummary.unlocked ? '#b45309' : '#64748b',
                      color: '#fff',
                      fontSize: 11.5,
                      fontWeight: 800,
                    }}
                  >
                    {goldSummary.unlocked
                      ? `已觉醒（第 ${goldSummary.palaceNo} 宫 · 按现在的成绩今日可得 +${goldSummary.totalGoldXpToday} XP）`
                      : `3,401 XP 觉醒解锁（当前 ${sharedState.score || 0} XP）`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRulesModal(true)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: 9,
                    border: '1px solid #f59e0b',
                    background: '#fff',
                    color: '#92400e',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  查看完整黄金加分规则 →
                </button>
              </div>

              {sanctuaryToast && (
                <div style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46', fontSize: 12.5, fontWeight: 800 }}>
                  {sanctuaryToast}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: 10 }}>
                <div style={{ padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid #fde68a' }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748b' }}>A 轨 · 今日 ≥75% 达标部分</div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: '#b45309', marginTop: 2 }}>
                    {goldSummary.passed75Count} 个达标 {goldSummary.unlocked ? `(+${goldSummary.trackAXp} / 5 XP)` : ''}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#78350f', marginTop: 2 }}>
                    {goldSummary.nextAMilestone
                      ? `还差 ${goldSummary.nextAMilestone.target - goldSummary.passed75Count} 个部分触发 ${goldSummary.nextAMilestone.target} 连击 (+${goldSummary.nextAMilestone.reward} XP)`
                      : '🎉 今日 10 连击已全部达成！'}
                  </div>
                </div>

                <div style={{ padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid #fde68a' }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748b' }}>B 轨 · 全天综合正确率</div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: (goldSummary.overallAccPct ?? 0) >= 80 ? '#059669' : '#0f172a', marginTop: 2 }}>
                    {goldSummary.overallAccPct === null ? '待作答' : `${goldSummary.overallAccPct}%`}{' '}
                    {goldSummary.unlocked ? `(+${goldSummary.trackBXp} / 5 XP)` : ''}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                    ≥80% 奖 +2 XP · ≥88% 再奖 +3 XP（已做 {goldSummary.totalQuestions} 题 · 全天做完后按最终成绩发）
                  </div>
                </div>

                <div style={{ padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid #fde68a' }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748b' }}>C 轨 · 80% 精准连胜 Combo</div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: '#dc2626', marginTop: 2 }}>
                    连续 {goldSummary.precisionStreakDays} 天 {goldSummary.unlocked && goldSummary.trackCXp > 0 ? `(+${goldSummary.trackCXp} XP)` : ''}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                    连续 2 天起 +2/天，最高 +20 XP/天
                  </div>
                </div>

                <div style={{ padding: '10px 12px', borderRadius: 12, background: '#fff', border: '1px solid #fde68a' }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748b' }}>🎁 圣域道具背包（可永久累积）</div>
                  <div style={{ fontSize: 13.5, fontWeight: 900, color: '#0f172a', marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <span title="单题重做卡">🔄 沙漏 {sanctuary.items.hourglass}</span>
                    <span title="单部分正确率 +5%">🛡️ 护盾 {sanctuary.items.shield}</span>
                    <span title="80%精准连胜保级">🔥 火种 {sanctuary.items.flame}</span>
                  </div>
                  {canUseFlameToday && (
                    <button
                      type="button"
                      onClick={handleApplyFlame}
                      style={{
                        marginTop: 6,
                        padding: '4px 10px',
                        borderRadius: 999,
                        border: 'none',
                        background: '#ea580c',
                        color: '#fff',
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      🔥 用续命火种保住今日精准连胜
                    </button>
                  )}
                </div>
              </div>

              {goldSummary.parts.length > 0 && (
                <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  {goldSummary.parts.map((p) => (
                    <span
                      key={p.key}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '4px 9px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 700,
                        background: p.passed75 ? '#dcfce7' : p.eligible ? '#fff7ed' : '#f1f5f9',
                        color: p.passed75 ? '#166534' : p.eligible ? '#9a3412' : '#475569',
                        border: `1px solid ${p.passed75 ? '#86efac' : p.eligible ? '#fdba74' : '#cbd5e1'}`,
                      }}
                    >
                      {p.label} {p.effectiveAccPct}%（{p.correct}/{p.total}）{p.shielded ? '🛡️' : ''}
                      {goldSummary.unlocked && sanctuary.items.shield > 0 && shieldableParts.some((sp) => sp.key === p.key) && !p.passed75 && (
                        <button
                          type="button"
                          onClick={() => handleApplyShield(p.key, p.label)}
                          style={{
                            marginLeft: 2,
                            padding: '1px 6px',
                            borderRadius: 999,
                            border: 'none',
                            background: '#d97706',
                            color: '#fff',
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                          title="消耗 1 枚黄金圣衣护盾，将该部分正确率提升 +5%"
                        >
                          🛡️+5%
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </section>
          );
        })()}

        {/* Main 120-Minute Blocks (3 x 40m with Auto Time Carry-Over & Visible Checklists) */}
        <section style={{ marginBottom: 24 }}>
          {(() => {
            const runningBlock = blocks.find((b) => Boolean(todayMission.blocks?.[b.id]?.runningSinceMs));
            const englishRunning = !runningBlock && Boolean(todayMission.blocks?.[ENGLISH_BLOCK_ID]?.runningSinceMs);
            if (!runningBlock && !englishRunning) return null;
            const rbId = runningBlock ? runningBlock.id : ENGLISH_BLOCK_ID;
            const rbTitle = runningBlock ? runningBlock.title : '区块四：英语';
            const rbState = todayMission.blocks?.[rbId];
            const rbLiveSec = getLiveElapsedSec(rbState?.elapsedSec, rbState?.runningSinceMs, nowMs);
            return (
              <div
                style={{
                  marginBottom: 14,
                  padding: '12px 16px',
                  borderRadius: 16,
                  background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
                  border: '2px solid #3b82f6',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#1e3a8a', fontWeight: 800, fontSize: 14.5 }}>
                  <Clock size={18} color="#2563eb" />
                  <span>
                    「{rbTitle}」正在计时 · 已用 {formatDurationMinSec(rbLiveSec)}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => (runningBlock ? openBlockWizard(runningBlock) : setActiveWizardBlock(ENGLISH_BLOCK_ID))}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 10,
                      border: 'none',
                      background: '#2563eb',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    {runningBlock ? '回到该区块继续 →' : '回到英语页'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleBlockTimer(rbId)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: '1px solid #93c5fd',
                      background: '#fff',
                      color: '#1d4ed8',
                      fontWeight: 700,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    暂停计时
                  </button>
                </div>
              </div>
            );
          })()}

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 20, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={20} color="#0071E3" />
              {activeMode === 'weekday'
                ? '今日三大攻坚区块（3 × 40 分钟 = 120 分钟 · 未足时长自动顺延）'
                : '今日假日三大强化区块（3 × 40 分钟 · 新词全题型 + 阅读历史精讲 + 轻预习）'}
            </h2>
          </div>

          <div className="mission-blocks-grid">
            {blocks.map((block) => {
              const st = todayMission.blocks?.[block.id];
              const isDone = st?.status === 'done';
              const isInProgress = st?.status === 'in_progress';
              const isRunning = Boolean(st?.runningSinceMs);
              const elapsed = getLiveElapsedSec(st?.elapsedSec, st?.runningSinceMs, nowMs);
              const carrySec = blockCarryOverMap[block.id] || 0;
              const carryMin = Math.floor(carrySec / 60);
              const effectiveMinutes = block.minutes + carryMin + (st?.extraMinutes || 0);

              return (
                <div
                  key={block.id}
                  style={{
                    backgroundColor: '#ffffff',
                    backgroundImage: `url(${block.bgImage})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'right bottom',
                    borderRadius: 22,
                    padding: 20,
                    border: isDone ? '2px solid #10b981' : isRunning ? '2px solid #2563eb' : `1.5px solid ${block.accent}33`,
                    boxShadow: '0 8px 22px rgba(15, 23, 42, 0.05)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 14,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 14,
                          background: 'rgba(255, 255, 255, 0.9)',
                          border: `1px solid ${block.accent}33`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <UiIcon name={block.iconName} size={34} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 800,
                            padding: '5px 10px',
                            borderRadius: 999,
                            background: isDone ? '#ecfdf5' : isRunning ? '#dbeafe' : isInProgress ? '#fffbeb' : 'rgba(241, 245, 249, 0.92)',
                            color: isDone ? '#047857' : isRunning ? '#1d4ed8' : isInProgress ? '#b45309' : '#64748b',
                          }}
                        >
                          {isDone
                            ? `已通关 · ${formatElapsedHuman(elapsed)}`
                            : isRunning
                              ? `计时中 · ${formatDurationMinSec(elapsed)}`
                              : isInProgress
                                ? `已暂停 · ${formatElapsedHuman(elapsed)}（第 ${(st?.currentStep || 0) + 1}/${block.steps.length} 步）`
                                : `目标 ${effectiveMinutes} 分钟`}
                        </span>
                        {(isDone || isInProgress || elapsed > 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              const msg =
                                elapsed >= 10
                                  ? `确定要重置「${block.title}」吗？当前已累计 ${formatElapsedHuman(elapsed)} 的计时与完成状态将被清空！`
                                  : `确定要重置「${block.title}」的计时与完成状态吗？`;
                              if (window.confirm(msg)) {
                                handleResetBlock(block.id);
                              }
                            }}
                            style={{
                              padding: '5px 7px',
                              borderRadius: 8,
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#dc2626',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                            }}
                            title="重置本区块"
                          >
                            <RotateCcw size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Clear Domain Scope Tags — Zero Emoji, Custom Icons */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                      {block.id === 'block_school' && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 6, background: '#ccfbf1', color: '#0f766e' }}>
                          <UiIcon name="icon_block_school" size={14} />{' '}
                          {activeMode === 'holiday' ? '假日新词强化 · 六大题型' : '学校课业 · 复习与作业'}
                        </span>
                      )}
                      {block.id === 'block_web' && (
                        <>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 6, background: '#dbeafe', color: '#1d4ed8' }}>
                            <UiIcon name="icon_block_web" size={14} /> 网站刷题
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 6, background: '#ffedd5', color: '#c2410c' }}>
                            <UiIcon name="icon_block_tutor" size={14} /> 希腊语私教课
                          </span>
                        </>
                      )}
                      {block.id === 'block_preview' && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 6, background: '#ede9fe', color: '#6d28d9' }}>
                          <UiIcon name="icon_block_preview" size={14} />{' '}
                          {activeMode === 'holiday'
                            ? '三年级闯关 · 阅读历史精讲 · 轻预习'
                            : '三年级闯关 · 下节课预习与练习册'}
                        </span>
                      )}
                    </div>

                    <h3 style={{ margin: '0 0 6px', fontSize: 18, color: '#0f172a' }}>{block.title}</h3>
                    <p style={{ margin: '0 0 10px', fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>{block.subtitle}</p>

                    {carryMin > 0 && (
                      <div style={{ marginBottom: 10, fontSize: 12, fontWeight: 800, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', padding: '6px 10px', borderRadius: 10 }}>
                        已自动顺延上一区块未足的 +{carryMin} 分钟（本次总计 {effectiveMinutes} 分钟）
                      </div>
                    )}

                    {/* Visible Checklist with Direct Links — translucent card over watermark */}
                    <div
                      style={{
                        background: 'rgba(255, 255, 255, 0.86)',
                        backdropFilter: 'blur(4px)',
                        borderRadius: 14,
                        padding: '10px 12px',
                        border: '1px solid #e2e8f0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b' }}>
                        本区块详细清单（点下方按钮可看方法与原理）
                      </div>
                      {block.steps.map((step, idx) => {
                        const stepDone = isDone || (isInProgress && idx < (st?.currentStep || 0));
                        const stepActive = isInProgress && idx === (st?.currentStep || 0);
                        return (
                          <div
                            key={step.title}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              justifyContent: 'space-between',
                              gap: 8,
                              fontSize: 13,
                              lineHeight: 1.45,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, flex: 1 }}>
                              <span
                                style={{
                                  flexShrink: 0,
                                  marginTop: 1,
                                  fontWeight: 800,
                                  color: stepDone ? '#10b981' : stepActive ? block.accent : '#94a3b8',
                                }}
                              >
                                {stepDone ? <CheckCircle2 size={14} color="#10b981" style={{ verticalAlign: -2 }} /> : stepActive ? '●' : `${idx + 1}.`}
                              </span>
                              <span
                                style={{
                                  color: stepDone ? '#047857' : stepActive ? '#0f172a' : '#334155',
                                  fontWeight: stepActive ? 700 : 500,
                                  textDecoration: stepDone ? 'line-through' : 'none',
                                  opacity: stepDone ? 0.85 : 1,
                                }}
                              >
                                {step.shortLabel}
                                {step.kind === 'website_drills' && (
                                  <span style={{ marginLeft: 4, color: '#0071E3', fontWeight: 700 }}>
                                    ({todayWebCompleted.length}/9)
                                  </span>
                                )}
                                {step.kind === 'vocab_recorder' && todayWords.length > 0 && (
                                  <span style={{ marginLeft: 4, color: '#0f766e', fontWeight: 700 }}>
                                    (已录{todayWords.length}词)
                                  </span>
                                )}
                                {step.kind === 'five_min_scan' &&
                                  Boolean(
                                    sharedState.adaptive_mastery_state?.g4DailyWarmupByDate?.[todayStr]
                                  ) && (
                                    <span style={{ marginLeft: 4, color: '#047857', fontWeight: 800 }}>
                                      (今日四年级热身已通关 ✓)
                                    </span>
                                  )}
                                {step.kind === 'holiday_block1_drills' &&
                                  (todayMission.blockLogs?.holidayBlock1?.totalDone || 0) > 0 && (
                                    <span style={{ marginLeft: 4, color: '#0f766e', fontWeight: 800 }}>
                                      (已做 {todayMission.blockLogs?.holidayBlock1?.totalDone}/60 题)
                                    </span>
                                  )}
                                {step.kind === 'holiday_reading_history' &&
                                  ((todayMission.blockLogs?.holidayBlock3?.readingDone || 0) > 0 ||
                                    (todayMission.blockLogs?.holidayBlock3?.historyDone || 0) > 0) && (
                                    <span style={{ marginLeft: 4, color: '#6d28d9', fontWeight: 800 }}>
                                      (阅读 {todayMission.blockLogs?.holidayBlock3?.readingDone || 0}/5 · 历史{' '}
                                      {todayMission.blockLogs?.holidayBlock3?.historyDone || 0}/5)
                                    </span>
                                  )}
                                {step.kind === 'holiday_preview_drills' &&
                                  (todayMission.blockLogs?.holidayBlock3?.previewDone || 0) > 0 && (
                                    <span style={{ marginLeft: 4, color: '#6d28d9', fontWeight: 800 }}>
                                      (预习 {todayMission.blockLogs?.holidayBlock3?.previewDone}/6 题)
                                    </span>
                                  )}
                              </span>
                            </div>

                            {step.linkTo && (
                              <Link
                                to={step.linkTo}
                                style={{
                                  flexShrink: 0,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: block.accent,
                                  background: '#ffffff',
                                  border: `1px solid ${block.accent}44`,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  textDecoration: 'none',
                                }}
                              >
                                {step.linkLabel || '直达'}
                                <ExternalLink size={11} />
                              </Link>
                            )}
                            {step.kind === 'vocab_recorder' && (
                              <button
                                type="button"
                                onClick={() => setShowQuickRecorder(true)}
                                style={{
                                  flexShrink: 0,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: '#0071E3',
                                  background: '#ffffff',
                                  border: '1px solid #93c5fd',
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  cursor: 'pointer',
                                }}
                              >
                                <UiIcon name="icon_mic" size={13} />
                                录词
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openBlockWizard(block)}
                    style={{
                      width: '100%',
                      padding: '13px 16px',
                      borderRadius: 14,
                      border: 'none',
                      background: isDone ? '#ecfdf5' : block.accent,
                      color: isDone ? '#047857' : '#ffffff',
                      fontWeight: 800,
                      fontSize: 15,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    {isDone ? '查看/补充本区块记录' : isInProgress ? '继续向导通关 →' : '开始计时并进入详细指导 →'}
                  </button>
                </div>
              );
            })}
          </div>

          {(() => {
            const engState = todayMission.blocks?.[ENGLISH_BLOCK_ID];
            const engDone = engState?.status === 'done';
            const engRunning = Boolean(engState?.runningSinceMs);
            const engElapsed = getLiveElapsedSec(engState?.elapsedSec, engState?.runningSinceMs, nowMs);
            const engSchoolNeed = englishNeed(
              sharedState,
              todayStr,
              detailedMode === 'weekday' ? 'b1' : 'b3'
            );
            return (
              <div
                data-english-block-card="true"
                style={{
                  marginTop: 16,
                  borderRadius: 22,
                  padding: '18px 20px',
                  background: '#ffffff',
                  border: engDone
                    ? '2px solid #10b981'
                    : engRunning
                      ? '2px solid #2563eb'
                      : '1.5px solid #f9a8d4',
                  boxShadow: '0 8px 22px rgba(15, 23, 42, 0.05)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: '#0f172a' }}>
                      区块四：英语（约 30 分钟 · 每天必做）
                    </h3>
                    <span
                      data-english-card-status="true"
                      style={{
                        fontSize: 12,
                        fontWeight: 800,
                        padding: '4px 10px',
                        borderRadius: 999,
                        background: engDone
                          ? '#ecfdf5'
                          : engRunning
                            ? '#dbeafe'
                            : engElapsed > 0
                              ? '#fffbeb'
                              : '#f1f5f9',
                        color: engDone
                          ? '#047857'
                          : engRunning
                            ? '#1d4ed8'
                            : engElapsed > 0
                              ? '#b45309'
                              : '#64748b',
                      }}
                    >
                      {engDone
                        ? `已完成 · ${formatElapsedHuman(engElapsed)}`
                        : engRunning
                          ? `计时中 · ${formatDurationMinSec(engElapsed)}`
                          : engElapsed > 0
                            ? `已用 ${formatDurationMinSec(engElapsed)}`
                            : '未开始 · 已用 00:00'}
                    </span>
                    {engSchoolNeed.need && (
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 800,
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: engSchoolNeed.done ? '#ecfdf5' : '#fdf2f8',
                          color: engSchoolNeed.done ? '#047857' : '#be185d',
                        }}
                      >
                        {engSchoolNeed.done ? '学校英语已完成' : '含今天学校英语 6 题'}
                      </span>
                    )}
                  </div>
                  <div data-english-words-status={englishWordsDone ? 'done' : 'todo'} style={{ fontSize: 13.5, color: engDone ? '#047857' : '#b45309', fontWeight: 700 }}>
                    {engDone
                      ? '今天的英语做完了'
                      : `${englishWordsDone ? '单词背完了，还有练习没做' : '今天的英语还没做完'}${isEnglishRequired(todayStr) ? '。做完才有区块的 10 分，今天才算通关' : ''}`}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {engRunning && (
                    <button
                      type="button"
                      onClick={() => handleToggleBlockTimer(ENGLISH_BLOCK_ID)}
                      style={{
                        padding: '11px 16px',
                        minHeight: 44,
                        borderRadius: 12,
                        border: '1.5px solid #93c5fd',
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        fontWeight: 800,
                        fontSize: 14,
                        cursor: 'pointer',
                      }}
                    >
                      暂停计时
                    </button>
                  )}
                  <button
                    type="button"
                    data-open-english-block="true"
                    onClick={() => {
                      setNowMs(Date.now());
                      setActiveWizardBlock(ENGLISH_BLOCK_ID);
                    }}
                    style={{
                      padding: '11px 20px',
                      minHeight: 44,
                      borderRadius: 12,
                      border: 'none',
                      background: '#be185d',
                      color: '#ffffff',
                      fontWeight: 800,
                      fontSize: 15,
                      cursor: 'pointer',
                    }}
                  >
                    进去学英语
                  </button>
                </div>
              </div>
            );
          })()}
        </section>

        {/* Bottom Section: Rich Daily Study Report (with PNG & PDF Export!) */}
        <DailyStudyReport
          todayStr={todayStr}
          mission={todayMission}
          dailyMissions={sharedState.daily_missions || {}}
          todayWebCompleted={todayWebCompleted}
          todayWords={todayWords}
          pageProgress={sharedState.page_progress || []}
          answerLog={(sharedState as any).answer_log || []}
          dailyReading={sharedState.daily_reading}
          englishWordsDone={englishWordsDone}
          vocabSrs={sharedState.vocab_srs || {}}
          customVocab={sharedState.custom_vocab || []}
          score={sharedState.score || 0}
          streak={streak}
          reportExported={dailyXpBreakdown.reportExported}
          earnedBaseToday={dailyXpBreakdown.earnedBaseToday}
          comboBonusXp={dailyXpBreakdown.comboBonusXp}
          onReportExported={handleReportPngExported}
        />
      </div>

      {/* Makeup Check-In Request Modal (native <dialog>) */}
      <MakeupCheckInModal
        open={showMakeupModal}
        onClose={() => setShowMakeupModal(false)}
        todayStr={todayStr}
        dailyMissions={sharedState.daily_missions}
        dailyRewardsAwarded={sharedState.daily_rewards_awarded}
        makeupRequests={sharedState.makeup_requests}
        onSaveMakeupPatch={handleSaveMakeupPatch}
      />

      {/* Level & 12 Gold Saints Rules Modal */}
      {showRulesModal && (
        <LevelRulesModal
          score={sharedState.score || 0}
          dailyRewardClaimedToday={dailyRewardClaimed}
          dailyXpBreakdown={dailyXpBreakdown}
          onWatchPalaceCinema={(palace, isPreview) => {
            setShowRulesModal(false);
            setActiveSaintSplash({
              palace,
              mode: 'awakening',
              isPreview,
              autoCloseDaily: false,
            });
          }}
          onClose={() => setShowRulesModal(false)}
        />
      )}

      {/* Gold Saint Opening Splash & Awakening Cinema Fullscreen Overlay */}
      {activeSaintSplash && (
        <GoldSaintSplashOverlay
          palace={activeSaintSplash.palace}
          score={sharedState.score || 0}
          streak={streak}
          initialMode={activeSaintSplash.mode}
          isPreview={activeSaintSplash.isPreview}
          isPromotion={activeSaintSplash.isPromotion}
          autoCloseDaily={activeSaintSplash.autoCloseDaily}
          onClose={() => setActiveSaintSplash(null)}
        />
      )}

      {/* Optional Electronic Flashcard Modal */}
      {activeFlashcardSlot && (
        <DailyFlashcardModal
          slot={activeFlashcardSlot}
          todayStr={todayStr}
          customVocab={sharedState.custom_vocab || []}
          vocabSrs={sharedState.vocab_srs || {}}
          glossaryFrontier={glossaryFrontier}
          onUpdateSrs={handleUpdateSrs}
          onCompleteSlot={handleCompleteFlashcardSlot}
          onClose={() => setActiveFlashcardSlot(null)}
        />
      )}
    </div>
  );
};

export default DailyMissionHall;
