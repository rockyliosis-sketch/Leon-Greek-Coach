import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  Flag,
  GraduationCap,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Rocket,
  SkipForward,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  compactAdaptiveMasteryState,
  type AdaptiveMasteryQuestion,
  type AdaptiveMasteryState,
  type AnswerLogEntry,
  type SharedState,
} from '../dbService';
import { formatDurationMinSec, normalizeGreekKey } from '../lib/dailyMissionHelpers';
import { AI_NO_RESPONSE_MSG, validateSeriousAttempt } from '../lib/holidayService';
import {
  ensureAdaptiveMasteryState,
  gradeMasteryAnswer,
  inferLatestSchoolBookAndPage,
  loadOrTopUpMasteryQueue,
  settleMasteryQuestionOutcome,
  type MasteryScene,
} from '../lib/adaptiveMasteryService';
import {
  computeG3GraduationSummary,
  computeG4FrontierLeadSummary,
  getEffectiveSectionProgress,
  getSectionMetaById,
  loadSectionQuestions,
  requiredCount85,
} from '../lib/tieredGraduationEngine';
import { getBookById, speakTextbookWord } from '../lib/textbookService';
import { GeminiBadge } from './GeminiBadge';
import { InteractiveTextbookViewer } from './InteractiveTextbookViewer';
import { LiveAccuracyBar } from './LiveAccuracyBar';
import {
  consumeHourglassInSanctuary,
  ensureSanctuaryState,
  GOLD_SAINT_UNLOCK_XP,
} from '../lib/goldSaintSanctuary';
import { saveSharedState } from '../dbService';

interface AdaptiveMasteryArenaProps {
  scene: MasteryScene;
  todayStr: string;
  sharedState: SharedState;
  remainingBlockSec?: number;
  accentColor?: string;
  titleOverride?: string;
  onPersistMasteryAndLogs: (
    nextMasteryState: AdaptiveMasteryState,
    appendedLogs: AnswerLogEntry[]
  ) => void;
  onPatchSharedState?: (patch: Partial<SharedState>) => void;
  onSaveCloudCache?: (nextCache: Record<string, any>) => void;
  onReportQuestion: (feedbackEntry: any) => void;
  onSaveVocab?: (
    nextCustomVocab: any[],
    nextUnitDates: Record<string, string>,
    addedCount: number
  ) => void;
  onUpdateTextbookPrefs?: (nextPrefs: any) => void;
}

const SUBJECT_BADGE_MAP: Record<
  'glossa' | 'math' | 'istoria' | 'agglika',
  { label: string; bg: string; color: string; border: string }
> = {
  glossa: { label: '希腊语 Γλώσσα', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  math: { label: '数学 Μαθηματικά', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' },
  istoria: { label: '历史 Ιστορία', bg: '#fef3c7', color: '#b45309', border: '#fde68a' },
  agglika: { label: '英语 Αγγλικά', bg: '#fdf2f8', color: '#be185d', border: '#fbcfe8' },
};

export const AdaptiveMasteryArena: React.FC<AdaptiveMasteryArenaProps> = ({
  scene,
  todayStr,
  sharedState,
  remainingBlockSec,
  accentColor = '#0f766e',
  titleOverride,
  onPersistMasteryAndLogs,
  onPatchSharedState,
  onSaveCloudCache,
  onReportQuestion,
  onSaveVocab,
  onUpdateTextbookPrefs,
}) => {
  const preferredTrack: 'glossa' | 'math' | 'istoria' | 'agglika' | undefined = undefined;
  const [loading, setLoading] = useState(false);
  const [settling, setSettling] = useState(false);
  const [sourceBanner, setSourceBanner] = useState('');
  const [advanceNotice, setAdvanceNotice] = useState<string | null>(null);
  const [showSourceBook, setShowSourceBook] = useState(false);

  // Per-question interaction state
  const [phase, setPhase] = useState<
    'probe' | 'probe_correct' | 'teach_and_followup' | 'followup_done'
  >('probe');
  const [phaseQuestionId, setPhaseQuestionId] = useState<string | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [fuChoice, setFuChoice] = useState<number | null>(null);
  const [fuTextAnswer, setFuTextAnswer] = useState('');
  const [fuOk, setFuOk] = useState<boolean | null>(null);
  const [fuAttempts, setFuAttempts] = useState(0);
  const [usedHourglassThisQ, setUsedHourglassThisQ] = useState(false);
  const [grading, setGrading] = useState(false);
  const [inputWarn, setInputWarn] = useState<string | null>(null);
  const [calmCountdown, setCalmCountdown] = useState(0);
  const [reportedToast, setReportedToast] = useState<string | null>(null);
  const [sessionSolvedCount, setSessionSolvedCount] = useState(0);
  const [sessionFirstOkCount, setSessionFirstOkCount] = useState(0);

  // G4 Pre-Read Outpost state (section keyTerms & textbook viewer toggle)
  const [outpostTerms, setOutpostTerms] = useState<Array<{ el: string; zh: string }>>([]);
  const [outpostBookOpen, setOutpostBookOpen] = useState(true);
  const [addedTermSet, setAddedTermSet] = useState<Set<string>>(new Set());

  const questionStartMsRef = useRef<number>(Date.now());
  const fuStartMsRef = useRef<number>(Date.now());
  const sharedStateRef = useRef<SharedState>(sharedState);
  sharedStateRef.current = sharedState;

  const masteryState = useMemo(
    () => ensureAdaptiveMasteryState(sharedState, todayStr),
    [sharedState, todayStr]
  );

  // 严格按场景与年级边界过滤题目（区块一 = 纯三年级 g3_graduation；区块三 = 纯四年级 g4_frontier）
  const activeQueue = useMemo(() => {
    const all = masteryState.recentOverflowQueue || [];
    if (scene === 'mini_mock') {
      return all.filter((q) => q.sourceKind === 'mini_mock');
    }
    if (scene === 'g3_graduation') {
      return all.filter((q) => {
        if (q.grade !== 3) return false;
        if (q.sourceKind !== 'g3_graduation' && !q.is48hCheck) return false;
        if (preferredTrack && q.subject !== preferredTrack && !q.is48hCheck) return false;
        return true;
      });
    }
    if (scene === 'g4_frontier') {
      return all.filter((q) => {
        if (q.grade !== 4) return false;
        if (q.sourceKind !== 'g4_frontier' && !q.is48hCheck) return false;
        if (preferredTrack && q.subject !== preferredTrack && !q.is48hCheck) return false;
        return true;
      });
    }
    if (scene === 'cycle_clearing') {
      return all.filter(
        (q) =>
          q.sourceKind === 'due_48h' ||
          q.sourceKind === 'cycle_review' ||
          q.sourceKind === 'weekday_recent' ||
          q.sourceKind === 'frontier_probe'
      );
    }
    return all.filter((q) => {
      if (
        q.sourceKind !== 'due_48h' &&
        q.sourceKind !== 'weekday_recent' &&
        q.sourceKind !== 'frontier_probe'
      ) {
        return false;
      }
      if (
        preferredTrack &&
        q.subject !== preferredTrack &&
        !q.is48hCheck &&
        q.sourceKind !== 'weekday_recent'
      ) {
        return false;
      }
      return true;
    });
  }, [masteryState.recentOverflowQueue, scene, preferredTrack]);

  const currentQuestion: AdaptiveMasteryQuestion | null = activeQueue[0] || null;

  const activeSectionMeta = useMemo(
    () => (currentQuestion?.sectionId ? getSectionMetaById(currentQuestion.sectionId) : null),
    [currentQuestion?.sectionId]
  );

  const activeSectionProgress = useMemo(() => {
    if (!activeSectionMeta) return null;
    return getEffectiveSectionProgress(masteryState, activeSectionMeta, todayStr);
  }, [masteryState, activeSectionMeta, todayStr]);

  // 四年级新小节是否需要先经过「📖 新课前哨认词卡」
  const needsG4PreReadOutpost = Boolean(
    scene === 'g4_frontier' &&
      currentQuestion &&
      !currentQuestion.is48hCheck &&
      activeSectionMeta &&
      activeSectionMeta.grade === 4 &&
      activeSectionProgress &&
      !activeSectionProgress.preReadDone
  );

  useEffect(() => {
    if (!needsG4PreReadOutpost || !activeSectionMeta) {
      setOutpostTerms([]);
      return;
    }
    let cancelled = false;
    setOutpostBookOpen(true);
    void loadSectionQuestions(activeSectionMeta.sectionId).then((res) => {
      if (!cancelled && res) {
        setOutpostTerms(res.allKeyTerms.slice(0, 14));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [needsG4PreReadOutpost, activeSectionMeta?.sectionId]);

  const g3Summary = useMemo(
    () => (scene === 'g3_graduation' ? computeG3GraduationSummary(masteryState, todayStr) : null),
    [scene, masteryState, todayStr]
  );

  const g4Summary = useMemo(() => {
    if (scene !== 'g4_frontier') return null;
    const schoolGl = inferLatestSchoolBookAndPage(sharedState, '希腊语', 'g4-glossa-a', 24);
    const schoolMa = inferLatestSchoolBookAndPage(sharedState, '数学', 'g4-math', 28);
    return computeG4FrontierLeadSummary(sharedState, masteryState, todayStr, schoolGl, schoolMa);
  }, [scene, sharedState, masteryState, todayStr]);

  const persistMasteryAndMirror = (
    nextMasteryState: AdaptiveMasteryState,
    appendedLogs: AnswerLogEntry[]
  ) => {
    const prev = sharedStateRef.current;
    const nextLogs =
      appendedLogs.length > 0
        ? [...(prev.answer_log || []), ...appendedLogs].slice(-8000)
        : prev.answer_log;
    sharedStateRef.current = {
      ...prev,
      adaptive_mastery_state: nextMasteryState,
      ...(appendedLogs.length > 0 ? { answer_log: nextLogs } : {}),
    };
    onPersistMasteryAndLogs(nextMasteryState, appendedLogs);
  };

  const triggerTopUp = async (forceMore = false, customTrack = preferredTrack) => {
    setLoading(true);
    try {
      const res = await loadOrTopUpMasteryQueue({
        scene,
        todayStr,
        sharedState: sharedStateRef.current,
        preferredTrack: customTrack,
        forceMore,
        onSaveCloudCache,
      });
      setSourceBanner(res.sourceBannerZh);
      persistMasteryAndMirror(res.nextMasteryState, []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void triggerTopUp(false, preferredTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, todayStr, preferredTrack]);

  useEffect(() => {
    if (
      !loading &&
      !settling &&
      activeQueue.length > 0 &&
      activeQueue.length <= 4 &&
      scene !== 'mini_mock' &&
      scene !== 'g3_graduation' &&
      scene !== 'g4_frontier'
    ) {
      void triggerTopUp(true, preferredTrack);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQueue.length]);

  const sceneModKey =
    scene === 'g3_graduation'
      ? 'adaptive_g3'
      : scene === 'g4_frontier'
        ? 'adaptive_frontier'
        : scene === 'mini_mock'
          ? 'adaptive_mock'
          : scene === 'cycle_clearing'
            ? 'adaptive_cycle'
            : scene === 'frontier_advance'
              ? 'adaptive_frontier'
              : 'adaptive_b1';

  const lockedWrongEntry = currentQuestion
    ? masteryState.lockedProbeWrong?.[currentQuestion.id]
    : undefined;
  const isLockedProbeWrong = Boolean(lockedWrongEntry && lockedWrongEntry.loggedAt);

  // 严格把答案/讲解阶段绑定到当前题目 ID，且一旦首答判错即持久化锁定为 teach_and_followup，彻底杜绝刷新/切走免费重做！
  const activePhase: 'probe' | 'probe_correct' | 'teach_and_followup' | 'followup_done' = (() => {
    if (!currentQuestion) return 'probe';
    if (phaseQuestionId === currentQuestion.id && phase === 'followup_done') {
      return 'followup_done';
    }
    if (isLockedProbeWrong) {
      return 'teach_and_followup';
    }
    if (phaseQuestionId === currentQuestion.id) {
      return phase;
    }
    return 'probe';
  })();

  const resetQuestionUiState = () => {
    setPhase('probe');
    setPhaseQuestionId(null);
    setSelectedChoice(null);
    setTextAnswer('');
    setFuChoice(null);
    setFuTextAnswer('');
    setFuOk(null);
    setFuAttempts(0);
    setUsedHourglassThisQ(false);
    setInputWarn(null);
    setCalmCountdown(0);
    setShowSourceBook(false);
    questionStartMsRef.current = Date.now();
    fuStartMsRef.current = Date.now();
  };

  useEffect(() => {
    resetQuestionUiState();
  }, [currentQuestion?.id]);

  // 5 秒强制精读三步中文讲解倒计时锁（家长铁律：答错必须看完讲解才允许提交变式与进入下一题！）
  useEffect(() => {
    if (calmCountdown <= 0) return;
    const timer = window.setTimeout(() => {
      setCalmCountdown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [calmCountdown]);

  const handleConfirmG4PreRead = () => {
    if (!activeSectionMeta || !activeSectionProgress) return;
    const nextSections = {
      ...(masteryState.tieredSections || {}),
      [activeSectionMeta.sectionId]: {
        ...activeSectionProgress,
        preReadDone: true,
        updatedAt: todayStr,
      },
    };
    const nextState = compactAdaptiveMasteryState({
      ...masteryState,
      tieredSections: nextSections,
      updatedAt: todayStr,
    });
    questionStartMsRef.current = Date.now();
    persistMasteryAndMirror(nextState, []);
  };

  const handleQuickAddTermToVocab = (kt: { el: string; zh: string }) => {
    if (!onSaveVocab) return;
    const norm = normalizeGreekKey(kt.el);
    if (!norm) return;
    const curVocab = sharedStateRef.current.custom_vocab || [];
    const exists = curVocab.some(
      (w: any) => normalizeGreekKey(String(w?.word_greek || '')) === norm
    );
    if (exists || addedTermSet.has(norm)) {
      setAddedTermSet((prev) => new Set(prev).add(norm));
      return;
    }
    const maxId = curVocab.reduce((m: number, w: any) => Math.max(m, Number(w?.id) || 0), 90000);
    const newItem = {
      id: maxId + 1,
      word_greek: kt.el,
      word_chinese: kt.zh,
      book_id: '今日生词笔记',
      source: 'g4_outpost_preview',
      note_date: todayStr,
    };
    setAddedTermSet((prev) => new Set(prev).add(norm));
    onSaveVocab([...curVocab, newItem], sharedStateRef.current.unit_study_dates || {}, 1);
  };

  const handleSubmitProbe = async () => {
    if (!currentQuestion || grading || isLockedProbeWrong) return;
    if (currentQuestion.qType === 'choice' && selectedChoice === null) {
      setInputWarn('请先点选一个选项再提交哦！');
      return;
    }
    if (currentQuestion.qType !== 'choice' && !textAnswer.trim()) {
      setInputWarn('请先输入你的答案（若暂时不会可点下方「跳过此题」）');
      return;
    }
    if (
      currentQuestion.qType === 'short_el' ||
      currentQuestion.qType === 'short_zh' ||
      currentQuestion.qType === 'short_en' ||
      currentQuestion.qType === 'math_input'
    ) {
      const check = validateSeriousAttempt(
        textAnswer,
        currentQuestion.qType === 'short_el'
          ? 'el'
          : currentQuestion.qType === 'short_en'
            ? 'en'
            : currentQuestion.qType === 'math_input'
              ? 'math'
              : 'zh',
        currentQuestion.expectedAnswer
      );
      if (!check.ok) {
        setInputWarn(check.reason);
        return;
      }
    }

    setInputWarn(null);
    setGrading(true);
    try {
      const res = await gradeMasteryAnswer({
        qType: currentQuestion.qType,
        userAnswer: textAnswer,
        choiceIndex: selectedChoice ?? undefined,
        options: currentQuestion.options,
        answerIndex: currentQuestion.answerIndex,
        expectedAnswer: currentQuestion.expectedAnswer,
        acceptableAnswers: currentQuestion.acceptableAnswers,
        promptEl: currentQuestion.promptEl,
        promptZh: currentQuestion.promptZh,
        cloudAltMap: sharedState.alternative_translations,
      });
      if (res.aiUnavailable) {
        setInputWarn(AI_NO_RESPONSE_MSG);
        return;
      }

      if (res.ok) {
        setPhaseQuestionId(currentQuestion.id);
        setPhase('probe_correct');
      } else {
        // v2.44.2：答错瞬间立即落盘锁账并写入首答错题日志，杜绝看到标准答案与解析后刷新/切走免费洗白！
        const nowMs = Date.now();
        const safeMs = Math.min(300000, Math.max(300, Math.round(nowMs - questionStartMsRef.current)));
        const bookCode = `${currentQuestion.bookId}:p${currentQuestion.fromPage}-${currentQuestion.toPage}`;
        const probeWrongLog: AnswerLogEntry = {
          d: todayStr,
          m: sceneModKey,
          q: String(currentQuestion.id).slice(0, 40),
          ok: false,
          h: false,
          ms: safeMs,
          t: nowMs,
          cs: scene === 'cycle_clearing' || scene === 'g3_graduation' || Boolean(currentQuestion.is48hCheck),
          bc: safeMs < 2500 ? true : undefined,
          ret48h: Boolean(currentQuestion.is48hCheck || currentQuestion.sourceKind === 'due_48h'),
          bookCode,
          conceptSlug: currentQuestion.conceptSlug,
        };
        const latestMastery = ensureAdaptiveMasteryState(sharedStateRef.current, todayStr);
        const prevLock = latestMastery.lockedProbeWrong?.[currentQuestion.id];
        const nextMastery = compactAdaptiveMasteryState({
          ...latestMastery,
          lockedProbeWrong: {
            ...(latestMastery.lockedProbeWrong || {}),
            [currentQuestion.id]: {
              at: nowMs,
              elapsedMs: safeMs,
              modName: sceneModKey,
              loggedAt: nowMs,
              hourglassUsed: Boolean(prevLock?.hourglassUsed || usedHourglassThisQ),
            },
          },
          updatedAt: todayStr,
        });
        persistMasteryAndMirror(nextMastery, [probeWrongLog]);

        setPhaseQuestionId(currentQuestion.id);
        setPhase('teach_and_followup');
        setFuAttempts(0);
        fuStartMsRef.current = nowMs;
        // 强制 5 秒精读三步中文拆解讲解！
        setCalmCountdown(5);
      }
    } finally {
      setGrading(false);
    }
  };

  const handleFinishFirstTryCorrect = async () => {
    if (!currentQuestion || settling) return;
    setSettling(true);
    try {
      const elapsedMs = Date.now() - questionStartMsRef.current;
      const settled = await settleMasteryQuestionOutcome({
        sharedState: sharedStateRef.current,
        todayStr,
        scene,
        question: currentQuestion,
        firstTryOk: true,
        elapsedMs,
      });
      setSessionSolvedCount((c) => c + 1);
      setSessionFirstOkCount((c) => c + 1);
      if (settled.frontierAdvanceBanner) {
        setAdvanceNotice(settled.frontierAdvanceBanner);
      }
      resetQuestionUiState();
      persistMasteryAndMirror(settled.nextMasteryState, settled.newLogEntries);
    } finally {
      setSettling(false);
    }
  };

  const handleSubmitFollowUp = async () => {
    if (!currentQuestion || grading || calmCountdown > 0) return;
    const fu = currentQuestion.followUp;
    if (fu.qType === 'choice' && fuChoice === null) {
      setInputWarn('请先选择下方「同类变式追问」的答案！');
      return;
    }
    if (fu.qType !== 'choice' && !fuTextAnswer.trim()) {
      setInputWarn('请先填写「同类变式追问」的答案！');
      return;
    }
    if (
      fu.qType === 'short_el' ||
      fu.qType === 'short_zh' ||
      fu.qType === 'short_en' ||
      fu.qType === 'math_input'
    ) {
      const check = validateSeriousAttempt(
        fuTextAnswer,
        fu.qType === 'short_el'
          ? 'el'
          : fu.qType === 'short_en'
            ? 'en'
            : fu.qType === 'math_input'
              ? 'math'
              : 'zh',
        fu.expectedAnswer
      );
      if (!check.ok) {
        setInputWarn(check.reason);
        return;
      }
    }

    setInputWarn(null);
    setGrading(true);
    try {
      const res = await gradeMasteryAnswer({
        qType: fu.qType,
        userAnswer: fuTextAnswer,
        choiceIndex: fuChoice ?? undefined,
        options: fu.options,
        answerIndex: fu.answerIndex,
        expectedAnswer: fu.expectedAnswer,
        acceptableAnswers: fu.acceptableAnswers,
        promptEl: fu.promptEl,
        promptZh: fu.promptZh,
        cloudAltMap: sharedState.alternative_translations,
      });
      if (res.aiUnavailable) {
        setInputWarn(AI_NO_RESPONSE_MSG);
        return;
      }
      const nextAttempts = fuAttempts + 1;
      setFuAttempts(nextAttempts);
      if (res.ok) {
        setFuOk(nextAttempts === 1);
        setPhaseQuestionId(currentQuestion.id);
        setPhase('followup_done');
      } else if (nextAttempts < 2) {
        // 堵住“乱填秒过”漏洞：第 1 次追问算错绝不直接放行，要求再看一遍上面三步解析重新认真作答！
        setFuChoice(null);
        setFuTextAnswer('');
        setInputWarn('还不对哦！别靠猜，请再对照上方橙色【分步拆解】认真算/选一遍，再提交一次！');
      } else {
        setFuOk(false);
        setCalmCountdown(4);
        setPhaseQuestionId(currentQuestion.id);
        setPhase('followup_done');
      }
    } finally {
      setGrading(false);
    }
  };

  const handleCompleteAfterFollowUp = async () => {
    if (!currentQuestion || settling || calmCountdown > 0) return;
    setSettling(true);
    try {
      const elapsedMs = Date.now() - questionStartMsRef.current;
      const followUpElapsedMs = Math.max(500, Date.now() - fuStartMsRef.current);
      const settled = await settleMasteryQuestionOutcome({
        sharedState: sharedStateRef.current,
        todayStr,
        scene,
        question: currentQuestion,
        firstTryOk: false,
        followUpOk: Boolean(fuOk),
        followUpElapsedMs,
        followUpAttempts: Math.max(1, fuAttempts),
        elapsedMs: lockedWrongEntry?.elapsedMs || elapsedMs,
        probeAlreadyLogged: isLockedProbeWrong,
      });
      setSessionSolvedCount((c) => c + 1);
      if (settled.frontierAdvanceBanner) {
        setAdvanceNotice(settled.frontierAdvanceBanner);
      }
      resetQuestionUiState();
      persistMasteryAndMirror(settled.nextMasteryState, settled.newLogEntries);
    } finally {
      setSettling(false);
    }
  };

  const handleSkipQuestion = async () => {
    if (!currentQuestion || settling) return;
    setSettling(true);
    try {
      const settled = await settleMasteryQuestionOutcome({
        sharedState: sharedStateRef.current,
        todayStr,
        scene,
        question: currentQuestion,
        firstTryOk: false,
        elapsedMs: Date.now() - questionStartMsRef.current,
        skipped: true,
      });
      resetQuestionUiState();
      persistMasteryAndMirror(settled.nextMasteryState, []);
    } finally {
      setSettling(false);
    }
  };

  // Rule B: 一键报错只提交家长后台复核队列并放行跳过，绝不泄露标准答案！
  const handleReportCurrent = () => {
    if (!currentQuestion) return;
    const studentAttempt =
      activePhase === 'teach_and_followup' || activePhase === 'followup_done'
        ? currentQuestion.followUp.qType === 'choice'
          ? currentQuestion.followUp.options[fuChoice ?? -1] || '(未选)'
          : fuTextAnswer || '(空)'
        : currentQuestion.qType === 'choice'
          ? currentQuestion.options[selectedChoice ?? -1] || '(未选)'
          : textAnswer || '(空)';

    onReportQuestion({
      id: `fb_mastery_${Date.now()}`,
      date: todayStr,
      questionId: currentQuestion.id,
      greek: `${currentQuestion.promptEl} | ${currentQuestion.promptZh}`.slice(0, 180),
      expected: currentQuestion.expectedAnswer,
      userTyped: studentAttempt,
      status: 'pending',
      reason: 'other',
      note: `[阶梯闯关:${scene}]`,
    });

    setReportedToast(
      isLockedProbeWrong
        ? '🚩 已提交家长审核！这题刚才答错了，先往下做，明天会再考你一次。'
        : '🚩 已提交家长审核队列！本题已为你暂挂跳过，不扣分也不影响进度。'
    );
    setTimeout(() => setReportedToast(null), 4000);
    void handleSkipQuestion();
  };

  // 查证原版电子课本时优先定位对应课本（tbBookId），而非只看练习册页
  const pairedTbMeta = activeSectionMeta ? getBookById(activeSectionMeta.tbBookId) : null;
  const curBookMeta = currentQuestion ? getBookById(currentQuestion.bookId) : null;
  const viewerBookMeta = pairedTbMeta || curBookMeta;
  const viewerFromPage = pairedTbMeta && activeSectionMeta ? activeSectionMeta.tbFrom : currentQuestion?.fromPage || 1;
  const viewerToPage = pairedTbMeta && activeSectionMeta ? activeSectionMeta.tbTo : currentQuestion?.toPage || 1;

  const due48hTotal =
    (masteryState.due48hQueue || []).filter((q) => {
      if (scene === 'g3_graduation' && q.grade !== 3) return false;
      if (scene === 'g4_frontier' && q.grade !== 4) return false;
      return !q.dueDate || q.dueDate <= todayStr;
    }).length + activeQueue.filter((q) => q.is48hCheck).length;

  // 计算当前小节实时阶梯进度条数据
  const currentSecTierStats = useMemo(() => {
    if (!activeSectionMeta || !activeSectionProgress) return null;
    const okCount = (activeSectionProgress.okIds || []).length;
    const wrongCount = (activeSectionProgress.wrongIds || []).length;
    const baseReq = requiredCount85(activeSectionMeta.baseCount);
    const extReq = requiredCount85(activeSectionMeta.extCount);
    return {
      stage: activeSectionProgress.stage,
      okCount,
      wrongCount,
      baseTotal: activeSectionMeta.baseCount,
      extTotal: activeSectionMeta.extCount,
      baseReq,
      extReq,
    };
  }, [activeSectionMeta, activeSectionProgress]);

  return (
    <div
      style={{
        borderRadius: 20,
        border: `2px solid ${accentColor}38`,
        background: '#ffffff',
        padding: '18px 20px',
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.05)',
        marginBottom: 18,
      }}
    >
      {/* Top Status Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          paddingBottom: 12,
          marginBottom: 14,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 11px',
              borderRadius: 999,
              background: `${accentColor}14`,
              color: accentColor,
              fontWeight: 800,
              fontSize: 13,
            }}
          >
            <Sparkles size={14} />
            {titleOverride ||
              (scene === 'g3_graduation'
                ? '🎓 三年级语/数/史阶梯毕业专场（Base 85% → 解锁 Extension 85%）'
                : scene === 'g4_frontier'
                  ? '🚀 四年级以题代学超前预习专场（先读课本认词 → Base → 解锁 Extension）'
                  : scene === 'mini_mock'
                    ? '示范中学双主科结营迷你模拟考'
                    : '课本与练习册 · 阶梯以题代学擂台')}
          </span>
          <GeminiBadge size="sm" />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {typeof remainingBlockSec === 'number' && (
            <span
              style={{
                padding: '5px 11px',
                borderRadius: 999,
                background: remainingBlockSec > 0 ? '#eff6ff' : '#ecfdf5',
                color: remainingBlockSec > 0 ? '#1d4ed8' : '#047857',
                border: `1px solid ${remainingBlockSec > 0 ? '#bfdbfe' : '#a7f3d0'}`,
                fontSize: 12.5,
                fontWeight: 800,
              }}
            >
              {remainingBlockSec > 0
                ? `⏳ 距本块达标还剩 ${formatDurationMinSec(remainingBlockSec)}`
                : '🎉 本块时长已满！未做完自动顺延明日'}
            </span>
          )}
          <span
            style={{
              padding: '5px 11px',
              borderRadius: 999,
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 800,
            }}
          >
            本轮已攻克 {sessionSolvedCount} 题（首答对 {sessionFirstOkCount}）
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void triggerTopUp(true, preferredTrack)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 11px',
              borderRadius: 999,
              border: `1px solid ${accentColor}`,
              background: '#fff',
              color: accentColor,
              fontSize: 12,
              fontWeight: 800,
              cursor: loading ? 'wait' : 'pointer',
            }}
          >
            {loading ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
            刷新本节题列
          </button>
        </div>
      </div>

      {/* Dashboard A: 区块一专属「🎓 三年级毕业进度仪表盘 & 预计毕业日期」 */}
      {scene === 'g3_graduation' && g3Summary && (
        <div
          style={{
            padding: '13px 15px',
            borderRadius: 15,
            background: 'linear-gradient(90deg, #f0fdfa 0%, #eff6ff 100%)',
            border: '1.5px solid #99f6e4',
            marginBottom: 14,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 900, color: '#0f766e' }}>
              <GraduationCap size={18} />
              <span>
                三年级补课毕业总进度：{g3Summary.graduatedSections} / {g3Summary.totalSections} 小节（
                {Math.round((g3Summary.graduatedSections / Math.max(1, g3Summary.totalSections)) * 100)}%）
              </span>
              <span
                style={{
                  padding: '2px 9px',
                  borderRadius: 999,
                  background: '#0f766e',
                  color: '#fff',
                  fontSize: 11.5,
                  fontWeight: 800,
                }}
              >
                {g3Summary.allGraduated
                  ? '🎉 三年级已全部毕业！'
                  : `按近 7 天日均 ${g3Summary.avgDailyQuestions7d} 题 · 预计 ${g3Summary.estimatedGraduationDate}（约 ${g3Summary.estimatedDaysLeft} 天）三年级毕业`}
              </span>
            </div>

            <div
              style={{
                padding: '4px 11px',
                borderRadius: 999,
                background: '#fff',
                border: '1.5px solid #0f766e',
                color: '#0f766e',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              🧭 三科均衡智能排课：希腊语 · 历史 · 数学稳步通关（今日目标 ≥ 10 题）
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#fff', border: '1px solid #bfdbfe', fontSize: 12 }}>
              <div style={{ fontWeight: 800, color: '#1d4ed8' }}>📘 三年级希腊语（Α/Β 册 · 无免修扎实刷）</div>
              <div style={{ fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                已毕业 {g3Summary.bySubject.glossa.graduatedSections} / {g3Summary.bySubject.glossa.totalSections} 节
              </div>
              <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>
                每节 Base ≥85% 解锁 Ext ≥85%（正确率 ≥80%）
              </div>
            </div>
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#fff', border: '1px solid #a7f3d0', fontSize: 12 }}>
              <div style={{ fontWeight: 800, color: '#047857' }}>📗 三年级数学（Α-Δ 4 册 · 支持8题满分免修）</div>
              <div style={{ fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                已毕业 {g3Summary.bySubject.math.graduatedSections} / {g3Summary.bySubject.math.totalSections} 课
                {g3Summary.bySubject.math.fastExemptCount > 0
                  ? `（⚡满分免修 ${g3Summary.bySubject.math.fastExemptCount} 课）`
                  : ''}
              </div>
              <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>
                4 Base + 4 Ext 全对直接毕业 · 错 ≥1 题刷满 85%
              </div>
            </div>
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#fff', border: '1px solid #fde68a', fontSize: 12 }}>
              <div style={{ fontWeight: 800, color: '#b45309' }}>📙 三年级历史（全 51 节 · 无免修扎实刷）</div>
              <div style={{ fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                已毕业 {g3Summary.bySubject.istoria.graduatedSections} / {g3Summary.bySubject.istoria.totalSections} 节
              </div>
              <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>
                配合历史故事馆把三年级古希腊神话底子补齐
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Dashboard B: 区块三专属「🚀 四年级超前领跑学校进度 & 以题代学引擎仪表盘」 */}
      {scene === 'g4_frontier' && g4Summary && (
        <div
          style={{
            padding: '13px 15px',
            borderRadius: 15,
            background: 'linear-gradient(90deg, #f5f3ff 0%, #eff6ff 100%)',
            border: '1.5px solid #ddd6fe',
            marginBottom: 14,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 900, color: '#5b21b6', flexWrap: 'wrap' }}>
              <Rocket size={17} />
              <span>四年级以题代学超前领航（默认主攻希腊语 + 数学双主科）</span>
              <span
                style={{
                  padding: '2px 9px',
                  borderRadius: 999,
                  background: '#6d28d9',
                  color: '#fff',
                  fontSize: 11.5,
                  fontWeight: 800,
                }}
              >
                预计 {g4Summary.estimatedDualCoreFinishDate} 通关四年级双主科
              </span>
              {due48hTotal > 0 && (
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: '#fef3c7',
                    color: '#b45309',
                    fontSize: 11.5,
                    fontWeight: 800,
                  }}
                >
                  含 {due48hTotal} 道 48h 留存核验
                </span>
              )}
            </div>

            <div
              style={{
                padding: '4px 11px',
                borderRadius: 999,
                background: '#fff',
                border: '1.5px solid #6d28d9',
                color: '#6d28d9',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              🧭 同步对齐学校当前进度 · 语 / 数 / 史 / 英全科均衡推进（今日目标 ≥ 10 题）
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#fff', border: '1px solid #bfdbfe', fontSize: 12 }}>
              <div style={{ fontWeight: 800, color: '#1d4ed8' }}>
                📘 四年级希腊语：已毕业 {g4Summary.glossaGraduated} / {g4Summary.glossaTotal} 节
              </div>
              <div style={{ color: '#0f172a', fontWeight: 700, marginTop: 3 }}>
                {g4Summary.glossaLeadLabel}
              </div>
            </div>
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#fff', border: '1px solid #a7f3d0', fontSize: 12 }}>
              <div style={{ fontWeight: 800, color: '#047857' }}>
                📗 四年级数学：已毕业 {g4Summary.mathGraduated} / {g4Summary.mathTotal} 课
              </div>
              <div style={{ color: '#0f172a', fontWeight: 700, marginTop: 3 }}>
                {g4Summary.mathLeadLabel}
              </div>
            </div>
            <div style={{ padding: '8px 11px', borderRadius: 10, background: '#fff', border: '1px solid #e2e8f0', fontSize: 12 }}>
              <div style={{ fontWeight: 800, color: '#475569' }}>
                🌍 四年级拓展：英语 {g4Summary.agglikaGraduated}/{g4Summary.agglikaTotal} 节 · 历史 {g4Summary.istoriaGraduated}/{g4Summary.istoriaTotal} 节
              </div>
              <div style={{ color: '#64748b', fontSize: 11, marginTop: 3 }}>
                每节先看电子课本认词 → Base 85% → Extension 85%（超前预习不计正确率）
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Current Section Two-Tier Progress Pill Bar */}
      {activeSectionMeta && currentSecTierStats && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 12,
            background: '#f8fafc',
            border: '1.5px solid #cbd5e1',
            marginBottom: 14,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            fontSize: 12.5,
          }}
        >
          <div style={{ fontWeight: 800, color: '#0f172a' }}>
            📍 当前小节：《{activeSectionMeta.unitTitle}》
            <span style={{ color: '#475569', fontWeight: 700, marginLeft: 6 }}>
              {scene === 'g4_frontier'
                ? `（本节已探索 ${currentSecTierStats.okCount + currentSecTierStats.wrongCount} 题 · 超前预习不考正确率）`
                : `（本节累计答对 ${currentSecTierStats.okCount} 题${currentSecTierStats.wrongCount > 0 ? ` · 待订正重测 ${currentSecTierStats.wrongCount} 题` : ''}）`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background:
                  currentSecTierStats.stage === 'extension'
                    ? '#dcfce7'
                    : currentSecTierStats.stage === 'probe'
                      ? '#fef3c7'
                      : '#dbeafe',
                color:
                  currentSecTierStats.stage === 'extension'
                    ? '#166534'
                    : currentSecTierStats.stage === 'probe'
                      ? '#92400e'
                      : '#1e40af',
                fontWeight: 800,
              }}
            >
              {currentSecTierStats.stage === 'probe'
                ? '⚡ 满分免修探底（8题全对直接毕业）'
                : currentSecTierStats.stage === 'extension'
                  ? `✅ 第一阶 Base 已完成（≥${currentSecTierStats.baseReq}题）`
                  : scene === 'g4_frontier'
                    ? `🌱 第一阶 Base 探索中（完成 ≥${currentSecTierStats.baseReq}/${currentSecTierStats.baseTotal} 题即可进阶）`
                    : `🧱 第一阶 Base 闯关中（须过 ≥${currentSecTierStats.baseReq}/${currentSecTierStats.baseTotal} 题且 ≥80%）`}
            </span>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: currentSecTierStats.stage === 'extension' ? '#ede9fe' : '#f1f5f9',
                color: currentSecTierStats.stage === 'extension' ? '#5b21b6' : '#94a3b8',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {currentSecTierStats.stage === 'extension' ? (
                <Award size={13} />
              ) : (
                <Lock size={12} />
              )}
              {currentSecTierStats.stage === 'extension'
                ? scene === 'g4_frontier'
                  ? `🚀 第二阶 Extension 拔高探索（完成 ≥${currentSecTierStats.extReq}/${currentSecTierStats.extTotal} 题通关）`
                  : `🔥 第二阶 Extension 拔高冲刺（须过 ≥${currentSecTierStats.extReq}/${currentSecTierStats.extTotal} 题且 ≥80% 毕业）`
                : '第二阶 Extension 拔高探索（Base 完成后解锁）'}
            </span>
          </div>
        </div>
      )}

      {/* Source Banner */}
      <div
        style={{
          padding: '9px 13px',
          borderRadius: 12,
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          fontSize: 12.5,
          color: '#475569',
          marginBottom: 14,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <span>{sourceBanner || '📚 正在按阶梯毕业进度调度高含金量静态真题…'}</span>
        <span style={{ fontWeight: 700, color: '#0f766e' }}>
          💡 答错强制精读 5 秒讲解 + 同类变式追问 · 时间到自动保存进度顺延明日
        </span>
      </div>

      {advanceNotice && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 12,
            background: '#ecfdf5',
            border: '1.5px solid #6ee7b7',
            color: '#065f46',
            fontWeight: 800,
            fontSize: 13.5,
            marginBottom: 14,
          }}
        >
          {advanceNotice}
        </div>
      )}

      {reportedToast && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 12,
            background: '#fffbeb',
            border: '1.5px solid #fcd34d',
            color: '#92400e',
            fontWeight: 700,
            fontSize: 13,
            marginBottom: 14,
          }}
        >
          {reportedToast}
        </div>
      )}

      {/* Main Content Area: Loading / Empty / G4 Pre-Read Outpost / Active Question */}
      {loading && !currentQuestion ? (
        <div style={{ padding: '38px 20px', textAlign: 'center', color: '#475569' }}>
          <Loader2 size={28} style={{ marginBottom: 8, color: accentColor }} />
          <div style={{ fontWeight: 800, fontSize: 15 }}>
            正在为你载入当前小节的阶梯题库…
          </div>
        </div>
      ) : !currentQuestion ? (
        <div style={{ padding: '28px 20px', textAlign: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 15, color: '#0f172a', marginBottom: 10 }}>
            {scene === 'mini_mock'
              ? '🏆 本套示范中学双主科模拟考（12 题）已完成！点击下方开启全新下一套模拟卷：'
              : '当前队列已完成！点击下方载入下一节继续冲刺：'}
          </div>
          <button
            type="button"
            onClick={() => void triggerTopUp(true, preferredTrack)}
            style={{
              padding: '11px 20px',
              borderRadius: 12,
              border: 'none',
              background: accentColor,
              color: '#fff',
              fontWeight: 800,
              fontSize: 14,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <RefreshCw size={15} />
            {scene === 'mini_mock' ? '载入全新下一套模拟考（12 题）' : '载入下一节阶梯题目'}
          </button>
        </div>
      ) : needsG4PreReadOutpost && activeSectionMeta ? (
        /* G4 Pre-Read Outpost Card: 四年级新课前哨卡（先读原版课本 + 认重点生词，再解锁 Base 闯关！） */
        <div
          style={{
            borderRadius: 16,
            border: '2px solid #8b5cf6',
            background: 'linear-gradient(180deg, #faf5ff 0%, #ffffff 100%)',
            padding: '18px 20px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 16.5, fontWeight: 900, color: '#4c1d95', marginBottom: 4 }}>
                📖 四年级新课超前预习 · 第一步：先看对应课本页 & 认清重点词！
              </div>
              <div style={{ fontSize: 13.5, color: '#5b21b6', fontWeight: 700 }}>
                即将闯关：《{activeSectionMeta.unitTitle}》（对应课本《{pairedTbMeta?.shortTitle || activeSectionMeta.tbBookId}》第 {activeSectionMeta.tbFrom}–{activeSectionMeta.tbTo} 页）
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOutpostBookOpen((v) => !v)}
              style={{
                padding: '7px 13px',
                borderRadius: 10,
                border: '1.5px solid #7c3aed',
                background: outpostBookOpen ? '#7c3aed' : '#fff',
                color: outpostBookOpen ? '#fff' : '#6d28d9',
                fontWeight: 800,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              {outpostBookOpen ? '收起电子课本预览' : '展开电子课本预览'}
            </button>
          </div>

          {outpostTerms.length > 0 && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                background: '#ffffff',
                border: '1px solid #ddd6fe',
                marginBottom: 14,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 800, color: '#4c1d95', marginBottom: 8 }}>
                🔑 本节核心生词与术语（点 🔊 听发音，觉得陌生值得背的词点「+ 入生词库」直接进每日三次背词 & Practice）：
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {outpostTerms.map((kt, idx) => {
                  const norm = normalizeGreekKey(kt.el);
                  const alreadyInVocab =
                    addedTermSet.has(norm) ||
                    (sharedState.custom_vocab || []).some(
                      (w: any) => normalizeGreekKey(String(w?.word_greek || '')) === norm
                    );
                  return (
                    <div
                      key={`${kt.el}_${idx}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '5px 10px',
                        borderRadius: 999,
                        border: '1px solid #e2e8f0',
                        background: '#f8fafc',
                        fontSize: 12.5,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => speakTextbookWord(kt.el, activeSectionMeta.subject === 'agglika')}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Volume2 size={13} color="#0284c7" />
                        <strong style={{ color: '#0f172a' }}>{kt.el}</strong>
                        <span style={{ color: '#475569' }}>= {kt.zh}</span>
                      </button>
                      {onSaveVocab && activeSectionMeta.subject !== 'agglika' && (
                        <button
                          type="button"
                          disabled={alreadyInVocab}
                          onClick={() => handleQuickAddTermToVocab(kt)}
                          style={{
                            padding: '2px 7px',
                            borderRadius: 999,
                            border: 'none',
                            background: alreadyInVocab ? '#dcfce7' : '#ede9fe',
                            color: alreadyInVocab ? '#166534' : '#6d28d9',
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: alreadyInVocab ? 'default' : 'pointer',
                          }}
                        >
                          {alreadyInVocab ? '✓ 已在词库' : '+ 入生词库'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {outpostBookOpen && viewerBookMeta && (
            <div style={{ marginBottom: 16 }}>
              <InteractiveTextbookViewer
                mode="preview"
                subject={viewerBookMeta.subject}
                isWorkbook={viewerBookMeta.isWorkbook}
                explicitBookId={viewerBookMeta.id}
                fromPage={viewerFromPage}
                toPage={viewerToPage}
                todayStr={todayStr}
                customVocab={sharedState.custom_vocab || []}
                unitStudyDates={sharedState.unit_study_dates || {}}
                textbookPrefs={sharedState.textbook_preferences}
                onSaveVocab={onSaveVocab || (() => {})}
                onUpdateTextbookPrefs={onUpdateTextbookPrefs}
              />
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={handleConfirmG4PreRead}
              style={{
                padding: '12px 24px',
                borderRadius: 12,
                border: 'none',
                background: '#6d28d9',
                color: '#fff',
                fontWeight: 900,
                fontSize: 15,
                cursor: 'pointer',
                boxShadow: '0 6px 16px rgba(109, 40, 217, 0.25)',
              }}
            >
              ✅ 我已读完对应课本并认清重点词，开始本节 Base 基石闯关 →
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{
            borderRadius: 16,
            border: '1.5px solid #cbd5e1',
            background: '#fcfdff',
            padding: '18px 18px 16px',
          }}
        >
          {/* Question Meta Chips */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              {(() => {
                const b = SUBJECT_BADGE_MAP[currentQuestion.subject] || SUBJECT_BADGE_MAP.glossa;
                return (
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: b.bg,
                      color: b.color,
                      border: `1px solid ${b.border}`,
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    {currentQuestion.grade} 年级 · {b.label}
                  </span>
                );
              })()}
              {currentQuestion.tier && (
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: currentQuestion.tier === 'extension' ? '#ede9fe' : '#dbeafe',
                    color: currentQuestion.tier === 'extension' ? '#5b21b6' : '#1e40af',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {currentQuestion.tier === 'extension' ? '🔥 示范中学拔高 (Extension)' : '🧱 校内基石 (Base)'}
                </span>
              )}
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: '#f1f5f9',
                  color: '#334155',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {curBookMeta?.shortTitle || currentQuestion.bookId} P.{currentQuestion.fromPage}
                {currentQuestion.toPage > currentQuestion.fromPage ? `-${currentQuestion.toPage}` : ''} · {currentQuestion.topicZh}
              </span>
              {currentQuestion.is48hCheck && (
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#fef3c7',
                    color: '#b45309',
                    border: '1px solid #fde68a',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  ⏰ 48h 跨日真掌握核验
                </span>
              )}
            </div>

            {viewerBookMeta && (
              <button
                type="button"
                onClick={() => setShowSourceBook((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 10px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: showSourceBook ? '#0f172a' : '#fff',
                  color: showSourceBook ? '#fff' : '#334155',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <BookOpen size={13} />
                {showSourceBook ? '收起对应电子课本' : '📖 查证对应原版课本页'}
              </button>
            )}
          </div>

          {showSourceBook && viewerBookMeta && (
            <div style={{ marginBottom: 14 }}>
              <InteractiveTextbookViewer
                mode={viewerBookMeta.isWorkbook ? 'workbook' : 'review'}
                subject={viewerBookMeta.subject}
                isWorkbook={viewerBookMeta.isWorkbook}
                explicitBookId={viewerBookMeta.id}
                fromPage={viewerFromPage}
                toPage={viewerToPage}
                todayStr={todayStr}
                customVocab={sharedState.custom_vocab || []}
                unitStudyDates={sharedState.unit_study_dates || {}}
                textbookPrefs={sharedState.textbook_preferences}
                onSaveVocab={onSaveVocab || (() => {})}
                onUpdateTextbookPrefs={onUpdateTextbookPrefs}
              />
            </div>
          )}

          {/* Key Greek Terms Helper Bar */}
          {currentQuestion.keyTerms && currentQuestion.keyTerms.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                marginBottom: 12,
                padding: '8px 10px',
                borderRadius: 10,
                background: '#f8fafc',
                border: '1px dashed #cbd5e1',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 800, color: '#64748b', alignSelf: 'center' }}>
                🔑 题干核心词（点选听读 / 点 + 收进生词库）：
              </span>
              {currentQuestion.keyTerms.map((kt, idx) => {
                const norm = normalizeGreekKey(kt.el);
                const alreadyIn =
                  addedTermSet.has(norm) ||
                  (sharedState.custom_vocab || []).some(
                    (w: any) => normalizeGreekKey(String(w?.word_greek || '')) === norm
                  );
                return (
                  <span
                    key={`${kt.el}_${idx}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '3px 9px',
                      borderRadius: 999,
                      border: '1px solid #e2e8f0',
                      background: '#fff',
                      fontSize: 12,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => speakTextbookWord(kt.el, currentQuestion.subject === 'agglika')}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Volume2 size={12} color="#0284c7" />
                      <strong style={{ color: '#0f172a' }}>{kt.el}</strong>
                      <span style={{ color: '#64748b' }}>= {kt.zh}</span>
                    </button>
                    {onSaveVocab && currentQuestion.subject !== 'agglika' && !alreadyIn && (
                      <button
                        type="button"
                        onClick={() => handleQuickAddTermToVocab(kt)}
                        title="加入线上生词库"
                        style={{
                          border: 'none',
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          borderRadius: 999,
                          padding: '1px 6px',
                          fontSize: 11,
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        +
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {/* Main Stem */}
          {currentQuestion.promptEl && (
            <div
              style={{
                fontSize: 18,
                fontWeight: 800,
                color: '#0f172a',
                lineHeight: 1.55,
                marginBottom: 8,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={() => speakTextbookWord(currentQuestion.promptEl, currentQuestion.subject === 'agglika')}
                title={currentQuestion.subject === 'agglika' ? '朗读英语题干' : '朗读希腊语题干'}
                style={{
                  marginTop: 3,
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  border: '1px solid #bae6fd',
                  background: '#f0f9ff',
                  color: '#0284c7',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={15} />
              </button>
              <span style={{ whiteSpace: 'pre-wrap' }}>{currentQuestion.promptEl}</span>
            </div>
          )}

          {currentQuestion.promptZh && (
            <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 600, marginBottom: 14, lineHeight: 1.5 }}>
              {currentQuestion.promptZh}
            </div>
          )}

          {/* Stage 1 Input Area */}
          {activePhase === 'probe' && (
            <div>
              {currentQuestion.qType === 'choice' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 14 }}>
                  {currentQuestion.options.map((opt, idx) => {
                    const active = selectedChoice === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedChoice(idx)}
                        style={{
                          textAlign: 'left',
                          padding: '12px 14px',
                          borderRadius: 12,
                          border: active ? `2px solid ${accentColor}` : '1.5px solid #cbd5e1',
                          background: active ? `${accentColor}12` : '#fff',
                          color: '#0f172a',
                          fontWeight: 700,
                          fontSize: 15,
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ color: accentColor, fontWeight: 900, marginRight: 8 }}>
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        {opt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div style={{ marginBottom: 14 }}>
                  <input
                    type="text"
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSubmitProbe();
                    }}
                    placeholder={
                      currentQuestion.qType === 'math_input'
                        ? '输入计算结果（如 24、3/4、12,5，单位可省略）…'
                        : currentQuestion.qType === 'short_zh'
                          ? '输入中文意思…'
                          : currentQuestion.qType === 'short_en'
                            ? "输入英语单词或短语（大小写不限，兼容缩写如 don't / do not）…"
                            : '输入希腊语答案（免标声调，兼容 -άω/-ώ）…'
                    }
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '13px 15px',
                      borderRadius: 12,
                      border: '2px solid #cbd5e1',
                      fontSize: 16,
                      fontWeight: 700,
                      outline: 'none',
                    }}
                  />
                </div>
              )}

              {inputWarn && (
                <div style={{ color: '#dc2626', fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
                  ⚠️ {inputWarn}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={handleReportCurrent}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: '1px solid #fcd34d',
                      background: '#fffbeb',
                      color: '#b45309',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <Flag size={13} />
                    🚩 一键报错 / 纠错
                  </button>
                  <button
                    type="button"
                    disabled={settling}
                    onClick={() => void handleSkipQuestion()}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: '1px solid #cbd5e1',
                      background: '#f8fafc',
                      color: '#475569',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <SkipForward size={13} />
                    ⏭️ 跳过此题（顺延队尾）
                  </button>
                </div>

                <button
                  type="button"
                  disabled={grading}
                  onClick={() => void handleSubmitProbe()}
                  style={{
                    padding: '11px 24px',
                    borderRadius: 12,
                    border: 'none',
                    background: accentColor,
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 15,
                    cursor: grading ? 'wait' : 'pointer',
                  }}
                >
                  {grading ? '判题中…' : '提交检验 →'}
                </button>
              </div>
            </div>
          )}

          {/* Stage 1 First-Try Correct */}
          {activePhase === 'probe_correct' && (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 14,
                background: '#ecfdf5',
                border: '1.5px solid #6ee7b7',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 900, fontSize: 16, marginBottom: 6 }}>
                <CheckCircle2 size={20} />
                <span>
                  一次答对！{currentQuestion.tier === 'base' ? '继续推进以解锁本节拔高题！' : '拔高题命中，离本节毕业更近一步！'}
                </span>
              </div>
              <div style={{ fontSize: 13.5, color: '#047857', lineHeight: 1.5, marginBottom: 12 }}>
                ✨ 核心印证：{currentQuestion.explanation.coreRuleZh}（标准答案：<strong>{currentQuestion.expectedAnswer}</strong>）
              </div>
              <button
                type="button"
                disabled={settling}
                onClick={() => void handleFinishFirstTryCorrect()}
                style={{
                  padding: '10px 22px',
                  borderRadius: 11,
                  border: 'none',
                  background: '#059669',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: 15,
                  cursor: settling ? 'wait' : 'pointer',
                }}
              >
                {settling ? '同步进度中…' : '下一题 →'}
              </button>
            </div>
          )}

          {/* Stage 2 Wrong -> Mandatory 5s 3-Step Explanation Reading Lock + Immediate Same-Tier Twin Follow-Up */}
          {(activePhase === 'teach_and_followup' || activePhase === 'followup_done') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: 14,
                  background: '#fff7ed',
                  border: '2px solid #fb923c',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  <div style={{ fontWeight: 900, fontSize: 15, color: '#9a3412' }}>
                    📖 答错必看讲解！标准答案是「{currentQuestion.expectedAnswer}」—— 请认真读完以下三步拆解：
                  </div>
                  {calmCountdown > 0 && (
                    <span
                      style={{
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: '#ea580c',
                        color: '#fff',
                        fontSize: 12,
                        fontWeight: 900,
                      }}
                    >
                      🔒 强制阅读讲解锁：{calmCountdown} 秒后解锁作答
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 13.5, color: '#7c2d12', lineHeight: 1.65, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div>
                    <strong>🎯 核心规律 / 模型：</strong>
                    {currentQuestion.explanation.coreRuleZh}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap' }}>
                    <strong>🪜 分步拆解：</strong>
                    {currentQuestion.explanation.stepByStepZh}
                  </div>
                  <div>
                    <strong>⚠️ 避坑口诀：</strong>
                    {currentQuestion.explanation.trapTipZh}
                  </div>
                </div>
              </div>

              {/* Twin Follow-up Card */}
              <div
                style={{
                  padding: '15px 16px',
                  borderRadius: 14,
                  background: '#f5f3ff',
                  border: '2px solid #a78bfa',
                  opacity: calmCountdown > 0 ? 0.78 : 1,
                  transition: 'opacity 0.2s',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: 14.5, color: '#5b21b6', marginBottom: 8 }}>
                  🔄 同难度变式追问（读懂上面讲解后，当场换一道同考点题检验是否真会！）
                </div>
                {currentQuestion.followUp.promptEl && (
                  <div style={{ fontSize: 16.5, fontWeight: 800, color: '#0f172a', marginBottom: 6 }}>
                    {currentQuestion.followUp.promptEl}
                  </div>
                )}
                <div style={{ fontSize: 14, color: '#475569', fontWeight: 600, marginBottom: 12 }}>
                  {currentQuestion.followUp.promptZh}
                </div>

                {activePhase === 'teach_and_followup' ? (
                  <div>
                    {currentQuestion.followUp.qType === 'choice' ? (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, marginBottom: 12 }}>
                        {currentQuestion.followUp.options.map((opt, idx) => {
                          const active = fuChoice === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              disabled={calmCountdown > 0}
                              onClick={() => setFuChoice(idx)}
                              style={{
                                textAlign: 'left',
                                padding: '10px 12px',
                                borderRadius: 10,
                                border: active ? '2px solid #7c3aed' : '1.5px solid #cbd5e1',
                                background: active ? '#ede9fe' : '#fff',
                                fontWeight: 700,
                                fontSize: 14.5,
                                cursor: calmCountdown > 0 ? 'not-allowed' : 'pointer',
                              }}
                            >
                              <span style={{ color: '#6d28d9', fontWeight: 900, marginRight: 6 }}>
                                {String.fromCharCode(65 + idx)}.
                              </span>
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        type="text"
                        disabled={calmCountdown > 0}
                        value={fuTextAnswer}
                        onChange={(e) => setFuTextAnswer(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && calmCountdown <= 0) void handleSubmitFollowUp();
                        }}
                        placeholder={
                          calmCountdown > 0
                            ? `请先读完上方橙色三步讲解（${calmCountdown} 秒后解锁输入）…`
                            : '请根据上方拆解规律，输入同类变式题答案…'
                        }
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '11px 14px',
                          borderRadius: 10,
                          border: '1.5px solid #a78bfa',
                          background: calmCountdown > 0 ? '#f1f5f9' : '#fff',
                          fontSize: 15.5,
                          fontWeight: 700,
                          marginBottom: 12,
                        }}
                      />
                    )}

                    {inputWarn && (
                      <div style={{ color: '#dc2626', fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                        ⚠️ {inputWarn}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          onClick={handleReportCurrent}
                          style={{
                            padding: '7px 11px',
                            borderRadius: 9,
                            border: '1px solid #fcd34d',
                            background: '#fffbeb',
                            color: '#b45309',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          🚩 报错
                        </button>
                        <button
                          type="button"
                          disabled={calmCountdown > 0 || settling}
                          onClick={() => void handleSkipQuestion()}
                          style={{
                            padding: '7px 11px',
                            borderRadius: 9,
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            color: '#475569',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: calmCountdown > 0 ? 'not-allowed' : 'pointer',
                          }}
                        >
                          ⏭️ 先跳过（明天再考这题）
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={calmCountdown > 0 || grading}
                        onClick={() => void handleSubmitFollowUp()}
                        style={{
                          padding: '10px 20px',
                          borderRadius: 10,
                          border: 'none',
                          background: calmCountdown > 0 ? '#94a3b8' : '#7c3aed',
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 14.5,
                          cursor: calmCountdown > 0 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {calmCountdown > 0
                          ? `🔒 请先看完讲解 (${calmCountdown}s)…`
                          : grading
                            ? '核验中…'
                            : '提交变式追问 →'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 10,
                      background: fuOk ? '#ecfdf5' : '#fef2f2',
                      border: `1.5px solid ${fuOk ? '#6ee7b7' : '#fca5a5'}`,
                    }}
                  >
                    <div style={{ fontWeight: 800, color: fuOk ? '#065f46' : '#991b1b', marginBottom: 6 }}>
                      {fuOk
                        ? '🎉 变式追问一击命中！已排入 48 小时后跨日留存抽检，确保真记住！'
                        : `💡 变式标准答案：「${currentQuestion.followUp.expectedAnswer}」。已记入本节错题待重测与日常刷题循环！`}
                    </div>
                    {currentQuestion.followUp.explanationZh && (
                      <div style={{ fontSize: 13, color: '#334155', marginBottom: 10 }}>
                        {currentQuestion.followUp.explanationZh}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={settling || calmCountdown > 0}
                      onClick={() => void handleCompleteAfterFollowUp()}
                      style={{
                        padding: '9px 20px',
                        borderRadius: 10,
                        border: 'none',
                        background: calmCountdown > 0 ? '#94a3b8' : '#6d28d9',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 14,
                        cursor: settling ? 'wait' : calmCountdown > 0 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {settling
                        ? '同步进度中…'
                        : calmCountdown > 0
                          ? `🔒 请看懂解析 (${calmCountdown}s)…`
                          : '收入囊中，继续下一题 →'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      {(() => {
        const modKey = sceneModKey;
        const todaySceneLogs = (sharedState.answer_log || []).filter(
          (e) =>
            e &&
            e.d === todayStr &&
            !e.fu &&
            !e.s &&
            !e.extra &&
            !e.hg &&
            String(e.m || '') === modKey
        );
        const todayOk = todaySceneLogs.filter((e) => e.ok).length;
        const sanctuary = ensureSanctuaryState(sharedState.gold_saint_sanctuary);
        const hourglassCount = sanctuary.items.hourglass;
        const alreadyUsedHgThisQ = Boolean(usedHourglassThisQ || lockedWrongEntry?.hourglassUsed);
        const canUseHourglass =
          (sharedState.score || 0) >= GOLD_SAINT_UNLOCK_XP &&
          activePhase === 'teach_and_followup' &&
          !alreadyUsedHgThisQ &&
          hourglassCount > 0;
        const handleUseHourglass = () => {
          if (!canUseHourglass || !currentQuestion) return;
          const nextSanctuary = consumeHourglassInSanctuary(
            sharedStateRef.current.gold_saint_sanctuary,
            todayStr,
            sharedStateRef.current.score
          );
          if (!nextSanctuary) return;
          const qKey = String(currentQuestion.id).slice(0, 40);
          const curLogs = [...(sharedStateRef.current.answer_log || [])];
          for (let i = curLogs.length - 1; i >= 0; i--) {
            const e = curLogs[i];
            if (
              e &&
              e.d === todayStr &&
              String(e.m || '') === modKey &&
              e.q === qKey &&
              !e.fu &&
              !e.hg &&
              !e.ok
            ) {
              curLogs[i] = { ...e, hg: true };
              break;
            }
          }
          const latestMastery = ensureAdaptiveMasteryState(sharedStateRef.current, todayStr);
          const nextMastery = compactAdaptiveMasteryState({
            ...latestMastery,
            lockedProbeWrong: {
              ...(latestMastery.lockedProbeWrong || {}),
              [currentQuestion.id]: {
                at: Date.now(),
                elapsedMs: 0,
                modName: modKey,
                hourglassUsed: true,
              },
            },
            updatedAt: todayStr,
          });
          const patch: Partial<SharedState> = {
            gold_saint_sanctuary: nextSanctuary,
            answer_log: curLogs,
            adaptive_mastery_state: nextMastery,
          };
          if (onPatchSharedState) {
            onPatchSharedState(patch);
          } else {
            void saveSharedState(patch);
          }
          setUsedHourglassThisQ(true);
          setPhase('probe');
          setPhaseQuestionId(null);
          setSelectedChoice(null);
          setTextAnswer('');
          setCalmCountdown(0);
          setInputWarn('🔄 时空逆转沙漏已生效！本次失误已撤销，请认真再做一遍这道题！');
        };
        if (scene === 'g4_frontier') {
          return (
            <div
              style={{
                marginTop: 14,
                padding: '11px 14px',
                borderRadius: 14,
                background: 'linear-gradient(135deg, #f5f3ff 0%, #eff6ff 100%)',
                border: '1.5px solid #c4b5fd',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 13,
                color: '#4c1d95',
              }}
            >
              <span style={{ fontWeight: 800 }}>
                🌱 四年级超前探索模式 · 不计入正确率考核（放心试错，看懂讲解与变式就是收获！）
              </span>
              <span
                style={{
                  fontWeight: 900,
                  padding: '3px 10px',
                  borderRadius: 999,
                  background: todaySceneLogs.length >= 10 ? '#dcfce7' : '#ede9fe',
                  color: todaySceneLogs.length >= 10 ? '#166534' : '#5b21b6',
                }}
              >
                今日已探索 {todaySceneLogs.length} / 10 题
              </span>
            </div>
          );
        }
        return (
          <LiveAccuracyBar
            label={
              scene === 'g3_graduation'
                ? '三年级阶梯闯关'
                : '示范中学结营模考'
            }
            correct={todayOk}
            total={todaySceneLogs.length}
            targetPct={75}
            minRequired={scene === 'g3_graduation' ? 10 : 6}
            hourglassCount={hourglassCount}
            canUseHourglass={canUseHourglass}
            onUseHourglass={handleUseHourglass}
          />
        );
      })()}
      <Compass style={{ display: 'none' }} size={0} />
    </div>
  );
};
