import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Flag,
  Lock,
  RotateCw,
  SkipForward,
  Sparkles,
  Unlock,
  Volume2,
  XCircle,
} from 'lucide-react';
import mathBankRaw from '../data/model_gymnasium_math.json';
import greekBankRaw from '../data/model_gymnasium_greek.json';
import {
  appendCustomVocabSafe,
  clearPracticeModuleProgress,
  getCurrentSharedState,
  getLocalPracticeProgress,
  savePracticeModuleProgress,
  type AdaptiveMasteryQuestion,
  type ModelGymSessionProgress,
  type SharedState,
} from '../dbService';
import {
  getTodayStr,
  getWeeklyNoteUnit,
  validateNewVocabEntry,
} from '../lib/dailyMissionHelpers';
import { speakTextbookWord } from '../lib/textbookService';
import { loadModelGymExtension, MODEL_GYM_EXT_PREFIX } from '../lib/modelGymExtension';
import { LiveAccuracyBar } from './LiveAccuracyBar';
import { MathWalkthrough } from './MathWalkthrough';
import type { MathVisual, WalkStats } from '../lib/mathVisual';
import { RemedyCoach, clearRemedyProgress } from './RemedyCoach';
import { getModelGymRemedySiblings, toRemedyFromBank } from '../lib/adaptiveMasteryService';
import {
  computeMgChecks,
  mgCheckStage,
  pickSameTopicVariant,
  variantFromFollowUp,
  type MgCheckState,
  type RemedyQuestion,
  type RemedyResult,
} from '../lib/remedy';

export interface ModelGymQuestion {
  id: string;
  subject: 'math' | 'greek';
  grade: number;
  bookId: string;
  pageRange: [number, number];
  unitTitle: string;
  topic: string;
  tier: 'A' | 'B';
  greekStem: string;
  zhStem: string;
  keyTerms: Array<{ el: string; zh: string }>;
  options: string[];
  answerIndex: number;
  svgDiagram?: string;
  /** 大题库接进来的题自带变式 */
  followUp?: AdaptiveMasteryQuestion['followUp'] & { visual?: MathVisual };
  /** 数学图解：答对答错都要看完，过了思路确认才有下一题 */
  visual?: MathVisual;
  explanation: {
    zhBreakdown: string;
    trapWarning: string;
    stepByStep: string[];
    wrongOptionsNote: string;
    takeaway: string;
  };
}

const MATH_BANK = mathBankRaw as ModelGymQuestion[];
const GREEK_BANK = greekBankRaw as ModelGymQuestion[];
const ROUND_SIZE = 5;
const DAILY_LOCKED_ROUND_SIZE = 8; // 4道数学（3四年级+1三年级） + 4道希腊语（3四年级+1三年级）

export interface ModelGymAttemptMeta {
  ms: number;
  hintUsed: boolean;
  skipped?: boolean;
  coldStart?: boolean;
  extra?: boolean;
  /** 错题检查：1=隔天，7=第 7 天 */
  chk?: 1 | 7;
  /** 他选的答案 */
  answer?: string;
}

interface ModelGymnasiumExamPanelProps {
  onBack: () => void;
  isDailyCompleted?: boolean;
  savedProgress?: ModelGymSessionProgress | null;
  todayLockedLogs?: Array<{ ok: boolean }>;
  hourglassCount?: number;
  onUseHourglass?: (qId: string, subject: 'math' | 'greek') => boolean;
  onAwardPoints: (
    delta: number,
    isCorrect: boolean,
    qId: string,
    subject: 'math' | 'greek',
    meta?: ModelGymAttemptMeta
  ) => void;
  /** 答错后学完一轮（含换新题结果） */
  onRemedyDone?: (q: ModelGymQuestion, result: RemedyResult, extra: boolean) => void;
  /** 答对后看完图解 */
  onWalked?: (q: ModelGymQuestion, stats: WalkStats) => void;
  onRoundComplete?: (
    roundCorrect: number,
    totalQuestions: number,
    isMandatoryRound?: boolean
  ) => void | Promise<void>;
  onReportQuestion: (qId: string, prompt: string, detail: string) => void;
}

function mgDailyHash(str: string, seed: number): number {
  let h = seed ^ 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 从云端 daily_missions 与 textbook_preferences 提取 Leon 当前数学与语文的真实最高页码 */
function detectLeonSubjectProgress(state: SharedState): {
  mathGrade: number;
  mathMaxPage: number;
  greekGrade: number;
  greekMaxPage: number;
  summaryText: string;
} {
  let g4MathMax = 0;
  let g3MathMax = 0;
  let g4GreekMax = 0;
  let g3GreekMax = 0;

  const missions = state.daily_missions || {};
  for (const m of Object.values(missions)) {
    const schoolItems = (m as any)?.schoolItems || [];
    for (const it of schoolItems) {
      const subj = String(it?.subject || '');
      const bid = String(it?.bookId || '');
      const tp = Number(it?.toPage || it?.fromPage || 0);
      if (subj.includes('数学') || bid.includes('-math')) {
        if (bid.startsWith('g3-')) g3MathMax = Math.max(g3MathMax, tp);
        else g4MathMax = Math.max(g4MathMax, tp);
      } else if (subj.includes('希腊语') || bid.includes('-glossa')) {
        if (bid.startsWith('g3-')) g3GreekMax = Math.max(g3GreekMax, tp);
        else g4GreekMax = Math.max(g4GreekMax, tp);
      }
    }
    const pvRows = (m as any)?.previewLogs || [];
    for (const pv of pvRows) {
      const subj = String(pv?.subject || '');
      const bid = String(pv?.bookId || '');
      const tp = Number(pv?.toPage || pv?.fromPage || 0);
      if (subj.includes('数学') || bid.includes('-math')) {
        if (bid.startsWith('g3-')) g3MathMax = Math.max(g3MathMax, tp);
        else g4MathMax = Math.max(g4MathMax, tp);
      } else if (subj.includes('希腊语') || bid.includes('-glossa')) {
        if (bid.startsWith('g3-')) g3GreekMax = Math.max(g3GreekMax, tp);
        else g4GreekMax = Math.max(g4GreekMax, tp);
      }
    }
  }

  // Fallback defaults for Leon (currently Grade 4 student, Grade 3 completed/in review)
  const mathGrade = g4MathMax > 0 ? 4 : g3MathMax > 0 ? 3 : 4;
  const mathMaxPage = g4MathMax > 0 ? g4MathMax : g3MathMax > 0 ? g3MathMax : 60;
  const greekGrade = g4GreekMax > 0 ? 4 : g3GreekMax > 0 ? 3 : 4;
  const greekMaxPage = g4GreekMax > 0 ? g4GreekMax : g3GreekMax > 0 ? g3GreekMax : 65;

  const summaryText = `已同步学情：数学 ${mathGrade} 年级（约 P.${mathMaxPage}）· 希腊语 ${greekGrade} 年级（约 P.${greekMaxPage}）`;
  return { mathGrade, mathMaxPage, greekGrade, greekMaxPage, summaryText };
}

function selectAdaptiveRound(
  bank: ModelGymQuestion[],
  subject: 'math' | 'greek',
  syncMode: 'progress' | 'all',
  gradeFilter: 'all' | 3 | 4,
  tierFilter: 'all' | 'A' | 'B',
  progressInfo: ReturnType<typeof detectLeonSubjectProgress>,
  doneIds: Set<string>,
  wrongIds: Set<string>,
  seedBump: number
): ModelGymQuestion[] {
  let pool = bank.slice();

  if (gradeFilter !== 'all') {
    pool = pool.filter((q) => q.grade === gradeFilter);
  }
  if (tierFilter !== 'all') {
    pool = pool.filter((q) => q.tier === tierFilter);
  }

  if (syncMode === 'progress' && gradeFilter === 'all') {
    const curGrade = subject === 'math' ? progressInfo.mathGrade : progressInfo.greekGrade;
    const curPage = subject === 'math' ? progressInfo.mathMaxPage : progressInfo.greekMaxPage;
    // Allow all prior grade questions + current grade up to currentPage + 20 buffer
    const aligned = pool.filter(
      (q) => q.grade < curGrade || (q.grade === curGrade && q.pageRange[0] <= curPage + 20)
    );
    if (aligned.length >= ROUND_SIZE) {
      pool = aligned;
    }
  }

  // Rank: 1) previously wrong (review first) -> 2) never done -> 3) already done
  const score = (q: ModelGymQuestion, idx: number) => {
    const jitter = ((idx * 37 + seedBump * 17) % 13) * 0.01;
    if (wrongIds.has(q.id)) return 0 + jitter;
    if (!doneIds.has(q.id)) return (q.id.startsWith(MODEL_GYM_EXT_PREFIX) ? 2 : 1) + jitter;
    return 3 + jitter;
  };

  const sorted = pool
    .map((q, idx) => ({ q, s: score(q, idx) }))
    .sort((a, b) => a.s - b.s)
    .map((x) => x.q);

  return sorted.slice(0, ROUND_SIZE);
}

/**
 * 每日必做双主科锁单选题器（6 题固定结构，杜绝挑简单单科/低年级题混过关）：
 * - 数学思维 3 题：2 道四年级 + 1 道三年级
 * - 现代希腊语 3 题：2 道四年级 + 1 道三年级
 * 每个槽位内优先：1) 历史错题重考 -> 2) 当前进度内未做新题 -> 3) 同年级未做题 -> 4) 按日期哈希轮换复习
 */
function selectLockedDaily6Round(
  progressInfo: ReturnType<typeof detectLeonSubjectProgress>,
  doneIds: Set<string>,
  wrongIds: Set<string>,
  todayStr: string,
  seedBump: number,
  extBank: ModelGymQuestion[],
  checks: Map<string, MgCheckState>
): ModelGymQuestion[] {
  const dateSeed = mgDailyHash(todayStr, 20261204 + seedBump * 97);
  const pickedIds = new Set<string>();

  const pickBucket = (
    bank: ModelGymQuestion[],
    grade: 3 | 4,
    count: number,
    curMaxPage: number
  ): ModelGymQuestion[] => {
    const candidates = bank.filter((q) => q.grade === grade && !pickedIds.has(q.id));
    const rankOf = (q: ModelGymQuestion) => {
      if (wrongIds.has(q.id)) return 0; // 错题优先清剿
      if (mgCheckStage(checks.get(q.id), todayStr) === 7) return 0.5; // 隔天做对过的，第 7 天再考一次
      const inFrontier = grade === 3 || q.pageRange[0] <= curMaxPage + 25;
      if (!doneIds.has(q.id) && q.id.startsWith(MODEL_GYM_EXT_PREFIX)) return 3; // 启蒙题做完了，接大题库拔高题
      if (!doneIds.has(q.id) && inFrontier) return 1;
      if (!doneIds.has(q.id)) return 2;
      return 4;
    };
    const sorted = candidates
      .map((q) => ({
        q,
        rank: rankOf(q),
        h: mgDailyHash(q.id, dateSeed + grade * 31),
      }))
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.h - b.h))
      .map((x) => x.q);

    const chosen = sorted.slice(0, count);
    chosen.forEach((c) => pickedIds.add(c.id));
    return chosen;
  };

  const mathBank = [...MATH_BANK, ...extBank.filter((q) => q.subject === 'math')];
  const greekBank = [...GREEK_BANK, ...extBank.filter((q) => q.subject === 'greek')];
  const mathG4 = pickBucket(mathBank, 4, 3, progressInfo.mathMaxPage);
  const mathG3 = pickBucket(mathBank, 3, 1, 999);
  const greekG4 = pickBucket(greekBank, 4, 3, progressInfo.greekMaxPage);
  const greekG3 = pickBucket(greekBank, 3, 1, 999);

  return [...mathG4, ...mathG3, ...greekG4, ...greekG3].slice(0, DAILY_LOCKED_ROUND_SIZE);
}

/** 从全部作答记录里读出做对过 / 仍做错的示范中学题 */
function collectMgOutcomes(sharedState: SharedState): { doneIds: Set<string>; wrongIds: Set<string> } {
  const done = new Set<string>();
  const wrong = new Set<string>();
  const log = (sharedState as any).answer_log;
  const entries: any[] = Array.isArray(log)
    ? log
    : log && typeof log === 'object'
      ? Object.values(log).flat()
      : [];
  for (const e of entries) {
    const qid = String(e?.q || '');
    if (!qid.startsWith('mg_')) continue;
    if (e?.ok) {
      done.add(qid);
      wrong.delete(qid);
    } else if (!e?.s) {
      wrong.add(qid);
    }
  }
  return { doneIds: done, wrongIds: wrong };
}

/** 做到一半时题库更新、断点里的题已停用：原位换成同科四年级没做过的题，题数和位置不变 */
function replaceRetiredPins(saved: ModelGymSessionProgress, extBank: ModelGymQuestion[]): ModelGymSessionProgress {
  const known = new Set([...MATH_BANK, ...GREEK_BANK, ...extBank].map((q) => q.id));
  const ids = saved.roundQuestionIds;
  if (ids.every((id) => known.has(id))) return saved;
  const { doneIds } = collectMgOutcomes(getCurrentSharedState());
  const used = new Set(ids);
  const next = ids.map((id) => {
    if (known.has(id)) return id;
    const pool = (/math/.test(id) ? MATH_BANK : GREEK_BANK).filter((q) => q.grade === 4 && !used.has(q.id));
    const sub = pool.find((q) => !doneIds.has(q.id)) || pool[0];
    used.add(sub.id);
    return sub.id;
  });
  const curChanged = next[saved.qIdx] !== ids[saved.qIdx];
  return { ...saved, roundQuestionIds: next, selectedOpt: curChanged ? null : saved.selectedOpt };
}

/** 启蒙题快做完时先把 16 册大题库的拔高题取来，再打开答题面板；取不到（断网）就照旧只用启蒙题。 */
export const ModelGymnasiumExamPanel: React.FC<ModelGymnasiumExamPanelProps> = (props) => {
  const [extBank, setExtBank] = useState<ModelGymQuestion[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const state = getCurrentSharedState();
    const local = getLocalPracticeProgress()[getTodayStr()]?.model_gymnasium as ModelGymSessionProgress | undefined;
    loadModelGymExtension({
      bank: [...MATH_BANK, ...GREEK_BANK],
      ...collectMgOutcomes(state),
      sharedState: state,
      todayStr: getTodayStr(),
      pinnedIds: [...(props.savedProgress?.roundQuestionIds || []), ...(local?.roundQuestionIds || [])],
    })
      .catch(() => [])
      .then((qs) => { if (!cancelled) setExtBank(qs); });
    return () => { cancelled = true; };
    // 只在打开面板时取一次，做题途中绝不换题
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!extBank) {
    return <div style={{ padding: 48, textAlign: 'center', color: '#475569', fontWeight: 700 }}>正在准备今天的题目…</div>;
  }
  return <ModelGymnasiumExamPanelInner {...props} extBank={extBank} />;
};

const ModelGymnasiumExamPanelInner: React.FC<ModelGymnasiumExamPanelProps & { extBank: ModelGymQuestion[] }> = ({
  extBank,
  onBack,
  isDailyCompleted = false,
  savedProgress = null,
  todayLockedLogs = [],
  hourglassCount = 0,
  onUseHourglass,
  onAwardPoints,
  onRemedyDone,
  onWalked,
  onRoundComplete,
  onReportQuestion,
}) => {
  const initialSaved = useMemo<ModelGymSessionProgress | null>(() => {
    const localEntry = getLocalPracticeProgress()[getTodayStr()]?.model_gymnasium;
    const candidate =
      savedProgress &&
      'roundQuestionIds' in savedProgress &&
      Array.isArray(savedProgress.roundQuestionIds) &&
      savedProgress.roundQuestionIds.length > 0 &&
      !savedProgress.roundDone
        ? savedProgress
        : localEntry &&
            'roundQuestionIds' in localEntry &&
            Array.isArray(localEntry.roundQuestionIds) &&
            localEntry.roundQuestionIds.length > 0 &&
            !localEntry.roundDone
          ? (localEntry as ModelGymSessionProgress)
          : null;
    if (!candidate) return null;
    // 今日必做轮已完成时，绝不恢复过期的 locked_daily 断点
    if (isDailyCompleted && (candidate.mode || 'locked_daily') === 'locked_daily') {
      return null;
    }
    return replaceRetiredPins(candidate, extBank);
  }, []);

  const [mode, setMode] = useState<'locked_daily' | 'free'>(() => {
    if (initialSaved?.mode) return initialSaved.mode;
    return isDailyCompleted ? 'free' : 'locked_daily';
  });
  const [subject, setSubject] = useState<'math' | 'greek'>(() => initialSaved?.subject || 'math');
  const [syncMode, setSyncMode] = useState<'progress' | 'all'>(() => initialSaved?.syncMode || 'progress');
  const [gradeFilter, setGradeFilter] = useState<'all' | 3 | 4>(() => initialSaved?.gradeFilter ?? 'all');
  const [tierFilter, setTierFilter] = useState<'all' | 'A' | 'B'>(() => initialSaved?.tierFilter ?? 'all');
  const [seedBump, setSeedBump] = useState(() => initialSaved?.seedBump ?? 0);
  const [pinnedQuestionIds, setPinnedQuestionIds] = useState<string[] | null>(() =>
    initialSaved ? initialSaved.roundQuestionIds : null
  );
  const [skippedIds, setSkippedIds] = useState<string[]>(() => initialSaved?.skippedIds || []);
  const [hourglassIds, setHourglassIds] = useState<string[]>(() => initialSaved?.hourglassIds || []);

  const [qIdx, setQIdx] = useState(() => initialSaved?.qIdx ?? 0);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(() => initialSaved?.selectedOpt ?? null);
  const [pendingOpt, setPendingOpt] = useState<number | null>(null);
  const [combo, setCombo] = useState(() => initialSaved?.combo ?? 0);
  const [roundCorrect, setRoundCorrect] = useState(() => initialSaved?.roundCorrect ?? 0);
  const [roundDone, setRoundDone] = useState(false);
  const [cloudSyncState, setCloudSyncState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [showZhHint, setShowZhHint] = useState(false);
  const [walkedKey, setWalkedKey] = useState('');
  const [savedTerms, setSavedTerms] = useState<Record<string, boolean>>({});
  const [reportedIds, setReportedIds] = useState<Record<string, boolean>>({});
  const [makeupNotice, setMakeupNotice] = useState<string | null>(null);
  const [wrongReadUnlockAt, setWrongReadUnlockAt] = useState<number>(0);
  const [zhHintUnlockAt, setZhHintUnlockAt] = useState<number>(() => Date.now() + 10000);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const qShownAtRef = React.useRef<number>(Date.now());
  const qTransitionLockUntilRef = React.useRef<number>(0);
  const didMountPersistRef = React.useRef<boolean>(false);

  // 若页面刚刷新时云端已完成状态晚一拍到达，自动切入「自由加练区」，绝不误显示「第 1/8 题一题未做」
  useEffect(() => {
    if (isDailyCompleted && mode === 'locked_daily' && !roundDone && qIdx === 0 && selectedOpt === null) {
      setMode('free');
      setPinnedQuestionIds(null);
      setSkippedIds([]);
      setHourglassIds([]);
    }
  }, [isDailyCompleted, mode, roundDone, qIdx, selectedOpt]);

  useEffect(() => {
    const needTick = wrongReadUnlockAt > Date.now() || zhHintUnlockAt > Date.now();
    if (!needTick) return;
    const t = setInterval(() => setNowTick(Date.now()), 300);
    return () => clearInterval(t);
  }, [wrongReadUnlockAt, zhHintUnlockAt]);

  const sharedState = useMemo(() => getCurrentSharedState(), [seedBump, subject, mode]);
  const progressInfo = useMemo(() => detectLeonSubjectProgress(sharedState), [sharedState]);

  const { doneIds, wrongIds } = useMemo(() => collectMgOutcomes(sharedState), [sharedState]);
  const checks = useMemo(() => computeMgChecks(sharedState.answer_log || [], getTodayStr()), [sharedState]);

  const roundQuestions = useMemo(() => {
    if (pinnedQuestionIds && pinnedQuestionIds.length > 0) {
      const byId = new Map([...MATH_BANK, ...GREEK_BANK, ...extBank].map((q) => [q.id, q]));
      const restored = pinnedQuestionIds.map((id) => byId.get(id)).filter(Boolean) as ModelGymQuestion[];
      if (restored.length > 0) return restored;
    }
    if (mode === 'locked_daily') {
      return selectLockedDaily6Round(progressInfo, doneIds, wrongIds, getTodayStr(), seedBump, extBank, checks);
    }
    const bank = [...(subject === 'math' ? MATH_BANK : GREEK_BANK), ...extBank.filter((q) => q.subject === subject)];
    return selectAdaptiveRound(
      bank,
      subject,
      syncMode,
      gradeFilter,
      tierFilter,
      progressInfo,
      doneIds,
      wrongIds,
      seedBump
    );
  }, [mode, subject, syncMode, gradeFilter, tierFilter, progressInfo, doneIds, wrongIds, seedBump, pinnedQuestionIds, extBank, checks]);

  const curQ = roundQuestions[qIdx];
  // 答错后学会才显示完整讲解与答案
  const isWrongPick = Boolean(curQ && selectedOpt !== null && selectedOpt !== curQ.answerIndex);
  const curCheck = curQ ? mgCheckStage(checks.get(curQ.id), getTodayStr()) : undefined;
  const remedyKey = curQ ? `mg:${curQ.id}@${getTodayStr()}:${qIdx}:${hourglassIds.includes(curQ.id) ? 1 : 0}` : '';
  const remedyCtx = useMemo(() => {
    if (!curQ) return null;
    const siblings = getModelGymRemedySiblings(curQ.id, curQ.grade);
    const question: RemedyQuestion = toRemedyFromBank(curQ, curQ.subject === 'math' ? 'math' : 'glossa');
    const variant = curQ.followUp
      ? variantFromFollowUp(question, curQ.followUp)
      : pickSameTopicVariant(question, siblings, new Set(roundQuestions.map((q) => q.id)), doneIds);
    return variant ? { question, siblings, variant } : null;
    // 只随题目变，做到一半不能换
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curQ?.id]);
  const remedyFinishedRef = React.useRef<string>('');

  useEffect(() => {
    qShownAtRef.current = Date.now();
    setWrongReadUnlockAt(0);
    setPendingOpt(null);
  }, [curQ?.id, qIdx]);

  useEffect(() => {
    const today = getTodayStr();
    if (roundDone) {
      clearPracticeModuleProgress(today, 'model_gymnasium');
      return;
    }
    // 首次挂载仅回显已有断点，避免刚打开页面/刷新就无故重写云端 shared_state
    if (!didMountPersistRef.current) {
      didMountPersistRef.current = true;
      return;
    }
    if (roundQuestions.length > 0 && (qIdx > 0 || selectedOpt !== null || skippedIds.length > 0 || hourglassIds.length > 0)) {
      savePracticeModuleProgress(today, 'model_gymnasium', {
        mode,
        subject,
        syncMode,
        gradeFilter,
        tierFilter,
        seedBump,
        roundQuestionIds: roundQuestions.map((q) => q.id),
        skippedIds,
        hourglassIds,
        qIdx,
        selectedOpt,
        combo,
        roundCorrect,
        roundDone,
        updatedAt: Date.now(),
      });
    }
  }, [mode, subject, syncMode, gradeFilter, tierFilter, seedBump, roundQuestions, skippedIds, hourglassIds, qIdx, selectedOpt, combo, roundCorrect, roundDone]);

  const resetRound = (nextSeed = seedBump + 1, nextMode: 'locked_daily' | 'free' = mode) => {
    qTransitionLockUntilRef.current = Date.now() + 400;
    setMode(nextMode);
    setPinnedQuestionIds(null);
    setSkippedIds([]);
    setHourglassIds([]);
    setMakeupNotice(null);
    setSeedBump(nextSeed);
    setQIdx(0);
    setSelectedOpt(null);
    setPendingOpt(null);
    setRoundCorrect(0);
    setRoundDone(false);
    setCloudSyncState('idle');
    setShowZhHint(false);
    setWrongReadUnlockAt(0);
    setZhHintUnlockAt(Date.now() + 10000);
    clearPracticeModuleProgress(getTodayStr(), 'model_gymnasium');
  };

  const handlePickOption = (optIdx: number) => {
    if (!curQ || selectedOpt !== null) return;
    if (Date.now() < qTransitionLockUntilRef.current) return;
    setPendingOpt(optIdx);
  };

  const handleConfirmOption = () => {
    if (!curQ || selectedOpt !== null || pendingOpt === null) return;
    if (Date.now() < qTransitionLockUntilRef.current) return;
    const optIdx = pendingOpt;
    setSelectedOpt(optIdx);
    const elapsedMs = Math.max(200, Math.min(Date.now() - (qShownAtRef.current || Date.now()), 600000));
    const wasColdStart = doneIds.has(curQ.id) || wrongIds.has(curQ.id);
    const ok = optIdx === curQ.answerIndex;
    const isFreeExtra = mode === 'free';
    // 若本题是此前暂跳后回来作答的，作答后即销掉跳过欠账
    setSkippedIds((prev) => prev.filter((id) => id !== curQ.id));
    if (ok) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setRoundCorrect((c) => c + 1);
      const pts = (curQ.tier === 'B' ? 15 : 10) + (nextCombo >= 3 ? 5 : 0);
      onAwardPoints(pts, true, curQ.id, curQ.subject, {
        ms: elapsedMs,
        hintUsed: showZhHint,
        coldStart: wasColdStart,
        extra: isFreeExtra,
        chk: curCheck,
        answer: curQ.options[optIdx],
      });
    } else {
      setCombo(0);
      onAwardPoints(0, false, curQ.id, curQ.subject, {
        ms: elapsedMs,
        hintUsed: showZhHint,
        coldStart: wasColdStart,
        extra: isFreeExtra,
        chk: curCheck,
        answer: curQ.options[optIdx],
      });
    }
  };

  // 答对的数学题：图解没看完、思路没确认，就没有「下一题」
  const mustWalk = Boolean(curQ?.visual && selectedOpt !== null && walkedKey !== remedyKey);

  const handleRemedyDone = (r: RemedyResult) => {
    if (!curQ || remedyFinishedRef.current === remedyKey) return;
    remedyFinishedRef.current = remedyKey;
    const doneQ = curQ;
    const isExtra = mode === 'free';
    const pendingSkipped =
      mode === 'locked_daily' ? skippedIds.filter((id) => !reportedIds[id]) : [];
    const isFinishingRound = qIdx + 1 >= roundQuestions.length && pendingSkipped.length === 0;
    clearRemedyProgress(remedyKey);
    if (isFinishingRound) {
      onRemedyDone?.(doneQ, r, isExtra);
      handleNext();
      return;
    }
    handleNext();
    // 先让浏览器把下一题渲染上屏，下一帧再写入重学日志与请私教讲清单（Modern Web Guidance: break-up-long-tasks）
    setTimeout(() => {
      onRemedyDone?.(doneQ, r, isExtra);
    }, 0);
  };

  const handleNext = () => {
    qTransitionLockUntilRef.current = Date.now() + 400;
    setPendingOpt(null);
    if (qIdx + 1 >= roundQuestions.length) {
      // 若在今日必做锁单轮中仍有未作答且未报错的暂跳题，自动排到本轮末尾补完再给通关绿勾
      const pendingSkipped =
        mode === 'locked_daily' ? skippedIds.filter((id) => !reportedIds[id]) : [];
      if (pendingSkipped.length > 0) {
        const nextIds = [...roundQuestions.map((q) => q.id), ...pendingSkipped];
        setPinnedQuestionIds(nextIds);
        setSkippedIds([]);
        setMakeupNotice(`📌 还有 ${pendingSkipped.length} 道刚才暂跳的必做题，认真答完即可点亮今日双主科通关章！`);
        setQIdx(roundQuestions.length);
        setSelectedOpt(null);
        setShowZhHint(false);
        setZhHintUnlockAt(Date.now() + 10000);
        return;
      }
      setRoundDone(true);
      setMakeupNotice(null);
      setCloudSyncState('saving');
      Promise.resolve(onRoundComplete?.(roundCorrect, roundQuestions.length, mode === 'locked_daily'))
        .then(() => setCloudSyncState('saved'))
        .catch(() => setCloudSyncState('saved'));
    } else {
      setQIdx((i) => i + 1);
      setSelectedOpt(null);
      setShowZhHint(false);
      setZhHintUnlockAt(Date.now() + 10000);
    }
  };

  const handleSkip = () => {
    if (curQ) {
      const elapsedMs = Math.max(200, Math.min(Date.now() - (qShownAtRef.current || Date.now()), 600000));
      onAwardPoints(0, false, curQ.id, curQ.subject, {
        ms: elapsedMs,
        hintUsed: showZhHint,
        skipped: true,
        extra: mode === 'free',
      });
      if (mode === 'locked_daily' && !reportedIds[curQ.id]) {
        setSkippedIds((prev) => (prev.includes(curQ.id) ? prev : [...prev, curQ.id]));
      }
    }
    setCombo(0);
    // 跳过时直接调用下一题推进，但在最后一题时若刚加入 skippedIds 需同步检查
    if (curQ && qIdx + 1 >= roundQuestions.length && mode === 'locked_daily' && !reportedIds[curQ.id]) {
      const pending = Array.from(new Set([...skippedIds, curQ.id])).filter((id) => !reportedIds[id]);
      if (pending.length > 0) {
        qTransitionLockUntilRef.current = Date.now() + 400;
        const nextIds = [...roundQuestions.map((q) => q.id), ...pending];
        setPinnedQuestionIds(nextIds);
        setSkippedIds([]);
        setMakeupNotice(`📌 刚才暂跳的 ${pending.length} 道必做题已排回队尾，答完即可完成今日必做轮（如有题错可点左下角报错放行）！`);
        setQIdx(roundQuestions.length);
        setSelectedOpt(null);
        setPendingOpt(null);
        setShowZhHint(false);
        setZhHintUnlockAt(Date.now() + 10000);
        return;
      }
    }
    handleNext();
  };

  const handleSaveTermToVocab = (el: string, zh: string) => {
    const cleanEl = el.split('/')[0].trim();
    const cleanZh = zh.split('/')[0].trim();
    const vRes = validateNewVocabEntry(cleanEl, cleanZh);
    if (!vRes.ok) return;
    void appendCustomVocabSafe([
      {
        id: `mg_term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        word_greek: vRes.greek,
        word_chinese: vRes.chinese,
        book_id: '今日生词笔记',
        unit: getWeeklyNoteUnit(getTodayStr()),
        date_added: getTodayStr(),
        source: (curQ?.subject || subject) === 'math' ? '示范中学数学词' : '示范中学语文词',
      },
    ]);
    setSavedTerms((prev) => ({ ...prev, [el]: true }));
  };

  const masteredMath = useMemo(
    () => MATH_BANK.filter((q) => doneIds.has(q.id)).length,
    [doneIds]
  );
  const masteredGreek = useMemo(
    () => GREEK_BANK.filter((q) => doneIds.has(q.id)).length,
    [doneIds]
  );

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', padding: '16px 14px 48px' }}>
      {/* Header Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <button
          type="button"
          data-timer-guard-ignore="true"
          onClick={onBack}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            borderRadius: 10,
            border: '1.5px solid #cbd5e1',
            background: '#fff',
            color: '#334155',
            fontWeight: 800,
            fontSize: 13.5,
            cursor: 'pointer',
          }}
        >
          <ArrowLeft size={16} /> 返回练习大厅
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {combo >= 2 && (
            <span
              style={{
                padding: '5px 12px',
                borderRadius: 999,
                background: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)',
                color: '#fff',
                fontWeight: 900,
                fontSize: 13,
              }}
            >
              🔥 {combo} 连击 Combo!
            </span>
          )}
          <span
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              background: '#eff6ff',
              color: '#1d4ed8',
              fontWeight: 800,
              fontSize: 12.5,
              border: '1px solid #bfdbfe',
            }}
          >
            🏛️ 示范中学启蒙题 · 数学 + 希腊语
          </span>
        </div>
      </div>

      {/* Locked Daily Banner OR Unlocked Free Practice Switcher */}
      {mode === 'locked_daily' ? (
        <div
          style={{
            background: 'linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)',
            borderRadius: 16,
            padding: 16,
            border: '1.5px solid #bfdbfe',
            marginBottom: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 900, fontSize: 15, color: '#1e3a8a' }}>
              <Lock size={16} color="#2563eb" />
              今日必做双主科锁单（共 8 题：数学 4 题 + 希腊语 4 题）
            </div>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
              完成本轮 8 题自动点亮今日通关章（对 6/8 即 75% 达标）并解锁自由加练区
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {roundQuestions.map((rq, idx) => {
              const isCurrent = !roundDone && idx === qIdx;
              const isPast = roundDone || idx < qIdx;
              const tag = `${rq.subject === 'math' ? '📐数学' : '📘语文'}·${rq.grade}年级`;
              return (
                <span
                  key={`${rq.id}_${idx}`}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 800,
                    background: isCurrent ? '#2563eb' : isPast ? '#dcfce7' : '#fff',
                    color: isCurrent ? '#fff' : isPast ? '#15803d' : '#64748b',
                    border: isCurrent ? '1.5px solid #1d4ed8' : isPast ? '1px solid #86efac' : '1px solid #cbd5e1',
                  }}
                >
                  {idx + 1}. {tag} {isPast ? '✓' : ''}
                </span>
              );
            })}
          </div>

          {makeupNotice && (
            <div style={{ fontSize: 12.5, fontWeight: 800, color: '#b45309', background: '#fffbeb', padding: '6px 10px', borderRadius: 8, border: '1px solid #fde68a' }}>
              {makeupNotice}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            background: '#fff',
            borderRadius: 16,
            padding: 16,
            border: '1.5px solid #e2e8f0',
            marginBottom: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 900, color: '#15803d' }}>
              <Unlock size={15} /> 今日必做 8 题已锁账 · 自由加练区（巩固提升 · 不计入今日正确率进度条与黄金十二宫连击）
            </div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>
              已掌握：数学 {masteredMath}/{MATH_BANK.length} · 希腊语 {masteredGreek}/{GREEK_BANK.length}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button
              type="button"
              onClick={() => {
                setSubject('math');
                resetRound(seedBump + 1, 'free');
              }}
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                border: subject === 'math' ? '2px solid #d97706' : '1.5px solid #e2e8f0',
                background: subject === 'math' ? '#fffbeb' : '#f8fafc',
                color: subject === 'math' ? '#92400e' : '#475569',
                fontWeight: 900,
                fontSize: 14.5,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div>📐 数学思维专项（Μαθηματικά）</div>
              <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 3, opacity: 0.85 }}>
                已掌握 {masteredMath} / {MATH_BANK.length} 题 · 三/四年级全单元 + SVG图示
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubject('greek');
                resetRound(seedBump + 1, 'free');
              }}
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                border: subject === 'greek' ? '2px solid #2563eb' : '1.5px solid #e2e8f0',
                background: subject === 'greek' ? '#eff6ff' : '#f8fafc',
                color: subject === 'greek' ? '#1e40af' : '#475569',
                fontWeight: 900,
                fontSize: 14.5,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div>📘 现代希腊语专项（Νεοελληνική Γλώσσα）</div>
              <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 3, opacity: 0.85 }}>
                已掌握 {masteredGreek} / {GREEK_BANK.length} 题 · 词族/变位/句法/修辞
              </div>
            </button>
          </div>

          {/* Sync & Filter Controls */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f766e', background: '#f0fdfa', padding: '5px 10px', borderRadius: 8, border: '1px solid #99f6e4' }}>
              🎯 {progressInfo.summaryText}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                onClick={() => {
                  setSyncMode((m) => (m === 'progress' ? 'all' : 'progress'));
                  resetRound(seedBump + 1, 'free');
                }}
                style={{
                  padding: '5px 10px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: syncMode === 'progress' ? '#0f766e' : '#fff',
                  color: syncMode === 'progress' ? '#fff' : '#334155',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {syncMode === 'progress' ? '✓ 跟随当前进度' : '自由全库练习'}
              </button>
              {(['all', 3, 4] as const).map((g) => (
                <button
                  key={String(g)}
                  type="button"
                  onClick={() => {
                    setGradeFilter(g);
                    resetRound(seedBump + 1, 'free');
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: gradeFilter === g ? '#1e293b' : '#fff',
                    color: gradeFilter === g ? '#fff' : '#334155',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {g === 'all' ? '全部年级' : `${g} 年级`}
                </button>
              ))}
              {(['all', 'A', 'B'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTierFilter(t);
                    resetRound(seedBump + 1, 'free');
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: tierFilter === t ? '#7c3aed' : '#fff',
                    color: tierFilter === t ? '#fff' : '#334155',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {t === 'all' ? 'Α+Β全档' : t === 'A' ? 'Α΄ 基础(2分)' : 'Β΄ 拔高(3分)'}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Round Complete Summary */}
      {roundDone ? (
        <div
          style={{
            background: '#fff',
            borderRadius: 18,
            padding: 28,
            border: '2px solid #86efac',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <Sparkles size={42} color="#16a34a" />
          <h2 style={{ margin: 0, fontSize: 22, color: '#0f172a' }}>
            {mode === 'locked_daily'
              ? '🎉 今日示范中学双主科必做 8 题（4数+4语锁单）全部通关并锁账！'
              : `🎉 本轮示范中学${subject === 'math' ? '数学思维' : '现代希腊语'}自由加练完成！`}
          </h2>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#15803d' }}>
            答对 {roundCorrect} / {roundQuestions.length} 题 · 错题已自动排入下次优先复练
          </div>
          {cloudSyncState !== 'idle' && (
            <div
              style={{
                fontSize: 13,
                fontWeight: 800,
                padding: '6px 14px',
                borderRadius: 999,
                background: cloudSyncState === 'saving' ? '#fffbeb' : '#ecfdf5',
                color: cloudSyncState === 'saving' ? '#b45309' : '#047857',
                border: `1px solid ${cloudSyncState === 'saving' ? '#fde68a' : '#a7f3d0'}`,
              }}
            >
              {cloudSyncState === 'saving'
                ? '⏳ 正在将本轮成绩与通关章同步至云端，请稍等 1 秒再刷新…'
                : '☁️ 本轮成绩与通关章已安全同步至云端，刷新或换设备均不会丢失'}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => {
                setSubject('math');
                resetRound(seedBump + 1, 'free');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '11px 20px',
                borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                color: '#fff',
                fontWeight: 900,
                fontSize: 14.5,
                cursor: 'pointer',
              }}
            >
              <RotateCw size={16} /> 进入自由加练区（📐 数学 5 题）
            </button>
            <button
              type="button"
              onClick={() => {
                setSubject('greek');
                resetRound(seedBump + 1, 'free');
              }}
              style={{
                padding: '11px 20px',
                borderRadius: 12,
                border: '1.5px solid #cbd5e1',
                background: '#fff',
                color: '#0f172a',
                fontWeight: 800,
                fontSize: 14.5,
                cursor: 'pointer',
              }}
            >
              进入自由加练区（📘 现代希腊语 5 题）
            </button>
          </div>
        </div>
      ) : curQ ? (
        <div
          style={{
            background: '#fff',
            borderRadius: 18,
            padding: 20,
            border: '1.5px solid #e2e8f0',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.05)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* Question Meta */}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <span style={{ padding: '3px 9px', borderRadius: 999, background: '#0f172a', color: '#fff', fontSize: 12, fontWeight: 900 }}>
                第 {qIdx + 1} / {roundQuestions.length} 题
              </span>
              <span
                style={{
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: curQ.subject === 'math' ? '#fef3c7' : '#dbeafe',
                  color: curQ.subject === 'math' ? '#92400e' : '#1e40af',
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {curQ.subject === 'math' ? '📐 数学思维' : '📘 现代希腊语'} · {curQ.grade}年级
              </span>
              <span
                style={{
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: curQ.tier === 'B' ? '#f3e8ff' : '#e0f2fe',
                  color: curQ.tier === 'B' ? '#7e22ce' : '#0369a1',
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {curQ.tier === 'B' ? 'Β΄ ΟΜΑΔΑ · 3分拔高' : 'Α΄ ΟΜΑΔΑ · 2分基础'}
              </span>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>
                {curQ.grade}年级 · {curQ.topic}（P.{curQ.pageRange[0]}–{curQ.pageRange[1]}）
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                onClick={() => speakTextbookWord(curQ.greekStem, false)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '5px 10px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={14} /> 听读题干
              </button>
              {(() => {
                const zhLockLeftSec =
                  selectedOpt === null && !showZhHint
                    ? Math.max(0, Math.ceil((zhHintUnlockAt - nowTick) / 1000))
                    : 0;
                const zhLocked = zhLockLeftSec > 0;
                return (
                  <button
                    type="button"
                    disabled={zhLocked}
                    onClick={() => setShowZhHint((v) => !v)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 8,
                      border: `1px solid ${zhLocked ? '#cbd5e1' : '#fcd34d'}`,
                      background: zhLocked ? '#f1f5f9' : showZhHint ? '#fef3c7' : '#fffbeb',
                      color: zhLocked ? '#64748b' : '#92400e',
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: zhLocked ? 'not-allowed' : 'pointer',
                    }}
                    title="先自己读一遍希腊语原题，10 秒后开放中文题意辅助"
                  >
                    {showZhHint
                      ? '隐藏题意辅助'
                      : zhLocked
                        ? `🔒 先读希腊语题干 (${zhLockLeftSec}s)`
                        : '💡 帮我看懂题干'}
                  </button>
                );
              })()}
            </div>
          </div>

          {/* Greek Stem */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 12,
              background: '#f8fafc',
              border: '1.5px solid #e2e8f0',
              fontSize: 16.5,
              lineHeight: 1.65,
              color: '#0f172a',
              fontWeight: 700,
            }}
          >
            {curQ.greekStem}
          </div>

          {/* Optional Chinese Reading Support (Does NOT reveal answer!) */}
          {showZhHint && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                background: '#fffbeb',
                border: '1px solid #fde68a',
                fontSize: 13.5,
                color: '#78350f',
                lineHeight: 1.6,
              }}
            >
              <strong>🗣️ 中文题意辅助：</strong>
              {curQ.zhStem}
            </div>
          )}

          {/* Key Terms Chips (Tap to listen & save to daily vocab!) */}
          {!curCheck && !isWrongPick && curQ.keyTerms && curQ.keyTerms.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#64748b' }}>关键词：</span>
              {curQ.keyTerms.map((kt, i) => (
                <span
                  key={i}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 9px',
                    borderRadius: 999,
                    background: '#f1f5f9',
                    border: '1px solid #cbd5e1',
                    fontSize: 12,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => speakTextbookWord(kt.el, false)}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                  >
                    <Volume2 size={12} color="#2563eb" />
                  </button>
                  <strong style={{ color: '#0f172a' }}>{kt.el}</strong>
                  <span style={{ color: '#475569' }}>{kt.zh}</span>
                  {savedTerms[kt.el] ? (
                    <span style={{ color: '#16a34a', fontWeight: 800, fontSize: 11 }}>✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSaveTermToVocab(kt.el, kt.zh)}
                      style={{
                        border: 'none',
                        borderRadius: 4,
                        background: '#2563eb',
                        color: '#fff',
                        fontSize: 10.5,
                        fontWeight: 800,
                        padding: '1px 5px',
                        cursor: 'pointer',
                      }}
                    >
                      +入库
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          {/* Precise Vector SVG Diagram (Math Geometry / Tables / Number Line / Balance Scale) */}
          {curQ.svgDiagram && (
            <div
              style={{
                padding: 10,
                borderRadius: 12,
                background: '#ffffff',
                border: '1px solid #e2e8f0',
              }}
              dangerouslySetInnerHTML={{ __html: curQ.svgDiagram }}
            />
          )}

          {/* 4 Options（答错后由下面的学习流程接手，不重复显示） */}
          <div style={{ display: isWrongPick && remedyCtx ? 'none' : 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
            {curQ.options.map((opt, idx) => {
              const letters = ['Α', 'Β', 'Γ', 'Δ'];
              const isSelected = selectedOpt === idx;
              const isDraft = selectedOpt === null && pendingOpt === idx;
              const isCorrect = idx === curQ.answerIndex;
              let bg = '#fff';
              let border = '#cbd5e1';
              let color = '#0f172a';
              if (selectedOpt !== null) {
                if (isCorrect && !isWrongPick) {
                  bg = '#dcfce7';
                  border = '#16a34a';
                  color = '#14532d';
                } else if (isSelected && !isCorrect) {
                  bg = '#fee2e2';
                  border = '#dc2626';
                  color = '#7f1d1d';
                }
              } else if (isDraft) {
                bg = '#eff6ff';
                border = '#2563eb';
                color = '#1e3a8a';
              }
              const badgeBg =
                selectedOpt !== null && isCorrect && !isWrongPick
                  ? '#16a34a'
                  : isDraft
                    ? '#2563eb'
                    : '#e2e8f0';
              const badgeColor =
                (selectedOpt !== null && isCorrect && !isWrongPick) || isDraft
                  ? '#fff'
                  : '#334155';
              return (
                <button
                  key={idx}
                  type="button"
                  aria-pressed={selectedOpt !== null ? isSelected : isDraft}
                  disabled={selectedOpt !== null}
                  onClick={() => handlePickOption(idx)}
                  style={{
                    padding: '13px 14px',
                    minHeight: 48,
                    borderRadius: 12,
                    border: `2px solid ${border}`,
                    background: bg,
                    color,
                    fontWeight: 800,
                    fontSize: 15,
                    textAlign: 'left',
                    cursor: selectedOpt !== null ? 'default' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    transition: 'all 0.14s ease',
                  }}
                >
                  <span
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 999,
                      background: badgeBg,
                      color: badgeColor,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 13,
                      fontWeight: 900,
                      flexShrink: 0,
                    }}
                  >
                    {letters[idx]}
                  </span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>

          {selectedOpt === null && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {pendingOpt === null && (
                <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>
                  先点选上方一项，再点「确认提交」
                </span>
              )}
              <button
                type="button"
                data-primary-action
                disabled={pendingOpt === null}
                onClick={handleConfirmOption}
                style={{
                  padding: '11px 26px',
                  minHeight: 48,
                  borderRadius: 12,
                  border: 'none',
                  background:
                    pendingOpt === null
                      ? '#94a3b8'
                      : 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#fff',
                  fontWeight: 900,
                  fontSize: 15,
                  cursor: pendingOpt === null ? 'not-allowed' : 'pointer',
                  transition: 'all 0.14s ease',
                }}
              >
                确认提交
              </button>
            </div>
          )}

          {/* Ultra-Detailed Multi-Layer Explanation Card (Shown Immediately After Answering!) */}
          {isWrongPick && remedyCtx && (
            <RemedyCoach
              key={remedyKey}
              progressKey={remedyKey}
              question={remedyCtx.question}
              variant={remedyCtx.variant}
              siblings={remedyCtx.siblings}
              doneIds={doneIds}
              wrongChoice={selectedOpt}
              onDone={handleRemedyDone}
              onSkip={() => {
                clearRemedyProgress(remedyKey);
                handleNext();
              }}
              onReport={(a) => {
                clearRemedyProgress(remedyKey);
                setReportedIds((p) => ({ ...p, [curQ.id]: true }));
                onReportQuestion(curQ.id, curQ.greekStem, `示范中学${curQ.subject === 'math' ? '数学' : '语文'}题报错${a ? `，他的答案：${a}` : ''}`);
                handleNext();
              }}
            />
          )}

          {selectedOpt !== null && !(isWrongPick && remedyCtx) && (
            <div
              style={{
                marginTop: 4,
                padding: 16,
                borderRadius: 14,
                background: selectedOpt === curQ.answerIndex ? '#f0fdf4' : '#fef2f2',
                border: `1.5px solid ${selectedOpt === curQ.answerIndex ? '#86efac' : '#fca5a5'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15.5, fontWeight: 900, color: selectedOpt === curQ.answerIndex ? '#15803d' : '#b91c1c' }}>
                {selectedOpt === curQ.answerIndex ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
                {selectedOpt === curQ.answerIndex
                  ? `回答正确！+${curQ.tier === 'B' ? 15 : 10} 积分`
                  : `答错了，没关系！正确答案是：${curQ.options[curQ.answerIndex]}`}
              </div>

              {mustWalk && curQ.visual && (
                <MathWalkthrough key={remedyKey} id={curQ.id} visual={curQ.visual} ownSvg={curQ.svgDiagram} onDone={(stats) => { onWalked?.(curQ, stats); setWalkedKey(remedyKey); }} />
              )}

              {!mustWalk && <>
              {curQ.visual && <div style={{ fontSize: 15, fontWeight: 900, color: '#15803d' }}>思路说对了。再看一眼完整讲解，就可以做下一题。</div>}
              <div style={{ fontSize: 13.5, color: '#0f172a', lineHeight: 1.6 }}>
                <strong>📖 题干完整中文拆解：</strong>
                {curQ.explanation.zhBreakdown}
              </div>

              <div style={{ fontSize: 13, color: '#92400e', background: '#fffbeb', padding: '8px 11px', borderRadius: 8, lineHeight: 1.55 }}>
                <strong>⚠️ 审题避坑点：</strong>
                {curQ.explanation.trapWarning}
              </div>

              <div style={{ fontSize: 13.5, color: '#0f172a', background: '#fff', padding: '10px 12px', borderRadius: 10, border: '1px solid #e2e8f0' }}>
                <strong style={{ color: '#1d4ed8' }}>🔍 完整分步精讲：</strong>
                <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.65 }}>
                  {curQ.explanation.stepByStep.map((s, si) => (
                    <li key={si}>{s}</li>
                  ))}
                </ol>
              </div>

              {curQ.explanation.wrongOptionsNote && (
                <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.55 }}>
                  <strong>❌ 干扰项排错：</strong>
                  {curQ.explanation.wrongOptionsNote}
                </div>
              )}

              {curQ.explanation.takeaway && (
              <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f766e', background: '#f0fdfa', padding: '8px 11px', borderRadius: 8 }}>
                <strong>💎 举一反三口诀：</strong>
                {curQ.explanation.takeaway}
              </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                {(() => {
                  const waitSec =
                    selectedOpt !== curQ.answerIndex
                      ? Math.max(0, Math.ceil((wrongReadUnlockAt - nowTick) / 1000))
                      : 0;
                  const locked = waitSec > 0;
                  return (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={handleNext}
                      style={{
                        padding: '10px 22px',
                        borderRadius: 12,
                        border: 'none',
                        background: locked
                          ? '#94a3b8'
                          : 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                        color: '#fff',
                        fontWeight: 900,
                        fontSize: 14.5,
                        cursor: locked ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {locked
                        ? `📖 请先细读上方错因拆解（${waitSec}s）`
                        : qIdx + 1 >= roundQuestions.length
                          ? '查看本轮成绩 →'
                          : selectedOpt !== curQ.answerIndex
                            ? '✓ 我已看懂错因，下一题 →'
                            : '下一题 →'}
                    </button>
                  );
                })()}
              </div>
              </>}
            </div>
          )}

          {/* Universal Non-Blocking Footer (Rule B: Report without revealing answer + Skip) */}
          <div style={{ display: isWrongPick && remedyCtx ? 'none' : 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px dashed #e2e8f0' }}>
            <button
              type="button"
              disabled={reportedIds[curQ.id]}
              onClick={() => {
                setReportedIds((p) => ({ ...p, [curQ.id]: true }));
                onReportQuestion(curQ.id, curQ.greekStem, `示范中学${curQ.subject === 'math' ? '数学' : '语文'}题报错`);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 11px',
                borderRadius: 8,
                border: '1px solid #fecaca',
                background: reportedIds[curQ.id] ? '#f1f5f9' : '#fff',
                color: reportedIds[curQ.id] ? '#64748b' : '#dc2626',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: reportedIds[curQ.id] ? 'default' : 'pointer',
              }}
            >
              <Flag size={13} /> {reportedIds[curQ.id] ? '已提交家长复核' : '一键报错 / 纠错'}
            </button>

            {selectedOpt === null && <button
              type="button"
              onClick={handleSkip}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 12px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#475569',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <SkipForward size={13} /> 跳过此题
            </button>}
          </div>

          {mode === 'locked_daily' ? (
            <LiveAccuracyBar
              label="示范中学双主科"
              correct={
                todayLockedLogs.length > 0
                  ? todayLockedLogs.filter((e) => e.ok).length
                  : roundCorrect
              }
              total={
                todayLockedLogs.length > 0
                  ? todayLockedLogs.length
                  : selectedOpt !== null
                    ? qIdx + 1
                    : qIdx
              }
              targetPct={75}
              minRequired={6}
              goalTarget={roundQuestions.length}
              hourglassCount={hourglassCount}
              canUseHourglass={Boolean(
                onUseHourglass &&
                  hourglassCount > 0 &&
                  selectedOpt !== null &&
                  selectedOpt !== curQ.answerIndex &&
                  !hourglassIds.includes(curQ.id)
              )}
              onUseHourglass={() => {
                if (!onUseHourglass || !curQ) return;
                if (!onUseHourglass(curQ.id, curQ.subject)) return;
                setHourglassIds((prev) => (prev.includes(curQ.id) ? prev : [...prev, curQ.id]));
                setSelectedOpt(null);
                setPendingOpt(null);
                setWrongReadUnlockAt(0);
              }}
            />
          ) : (
            <div
              style={{
                marginTop: 12,
                padding: '9px 14px',
                borderRadius: 12,
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                fontSize: 12.5,
                fontWeight: 700,
                color: '#475569',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span>📘 自由加练本轮：已答对 {roundCorrect} / {selectedOpt !== null ? qIdx + 1 : qIdx} 题</span>
              <span>今日必做 8 题正确率已锁定 · 本区仅巩固提升，不计入黄金十二宫连击</span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
