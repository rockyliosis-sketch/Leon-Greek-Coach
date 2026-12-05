import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Compass,
  Flag,
  Loader2,
  Plus,
  RefreshCw,
  SkipForward,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  AdaptiveMasteryQuestion,
  AdaptiveMasteryState,
  AnswerLogEntry,
  SharedState,
} from '../dbService';
import { formatDurationMinSec } from '../lib/dailyMissionHelpers';
import { validateSeriousAttempt } from '../lib/holidayService';
import {
  ensureAdaptiveMasteryState,
  gradeMasteryAnswer,
  loadOrTopUpMasteryQueue,
  settleMasteryQuestionOutcome,
  type MasteryScene,
} from '../lib/adaptiveMasteryService';
import { getBookById, speakTextbookWord } from '../lib/textbookService';
import { GeminiBadge } from './GeminiBadge';
import { InteractiveTextbookViewer } from './InteractiveTextbookViewer';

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
  onSaveCloudCache,
  onReportQuestion,
  onSaveVocab,
  onUpdateTextbookPrefs,
}) => {
  const [preferredTrack, setPreferredTrack] = useState<'glossa' | 'math' | 'istoria' | 'agglika' | undefined>(
    undefined
  );
  const [loading, setLoading] = useState(false);
  const [sourceBanner, setSourceBanner] = useState('');
  const [advanceNotice, setAdvanceNotice] = useState<string | null>(null);
  const [showSourceBook, setShowSourceBook] = useState(false);

  // Per-question interaction state
  const [phase, setPhase] = useState<
    'probe' | 'probe_correct' | 'teach_and_followup' | 'followup_done'
  >('probe');
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [fuChoice, setFuChoice] = useState<number | null>(null);
  const [fuTextAnswer, setFuTextAnswer] = useState('');
  const [fuOk, setFuOk] = useState<boolean | null>(null);
  const [grading, setGrading] = useState(false);
  const [inputWarn, setInputWarn] = useState<string | null>(null);
  const [calmCountdown, setCalmCountdown] = useState(0);
  const [reportedToast, setReportedToast] = useState<string | null>(null);
  const [sessionSolvedCount, setSessionSolvedCount] = useState(0);
  const [sessionFirstOkCount, setSessionFirstOkCount] = useState(0);

  const questionStartMsRef = useRef<number>(Date.now());
  const sharedStateRef = useRef<SharedState>(sharedState);
  sharedStateRef.current = sharedState;

  const masteryState = useMemo(
    () => ensureAdaptiveMasteryState(sharedState, todayStr),
    [sharedState, todayStr]
  );

  // Filter active queue for current scene (平日区块一、区块三与单休清账彻底打通共用「超前主线顺延总池」)
  const activeQueue = useMemo(() => {
    const all = masteryState.recentOverflowQueue || [];
    if (scene === 'mini_mock') {
      return all.filter((q) => q.sourceKind === 'mini_mock');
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
      onPersistMasteryAndLogs(res.nextMasteryState, []);
    } finally {
      setLoading(false);
    }
  };

  // Auto-load queue on mount or track switch
  useEffect(() => {
    void triggerTopUp(false, preferredTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, todayStr, preferredTrack]);

  // Auto-replenish early when queue drops <= 5 items ("题只能多不能少"，后台无感续杯)
  useEffect(() => {
    if (!loading && activeQueue.length > 0 && activeQueue.length <= 5 && scene !== 'mini_mock') {
      void triggerTopUp(true, preferredTrack);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQueue.length]);

  // Reset per-question UI whenever currentQuestion.id changes
  useEffect(() => {
    setPhase('probe');
    setSelectedChoice(null);
    setTextAnswer('');
    setFuChoice(null);
    setFuTextAnswer('');
    setFuOk(null);
    setInputWarn(null);
    setShowSourceBook(false);
    questionStartMsRef.current = Date.now();
  }, [currentQuestion?.id]);

  // 3-second calm reading guard timer after a wrong first try
  useEffect(() => {
    if (calmCountdown <= 0) return;
    const timer = window.setTimeout(() => {
      setCalmCountdown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [calmCountdown]);

  const handleSubmitProbe = async () => {
    if (!currentQuestion || grading) return;
    if (currentQuestion.qType === 'choice' && selectedChoice === null) {
      setInputWarn('请先点选一个选项再提交哦！');
      return;
    }
    if (currentQuestion.qType !== 'choice' && !textAnswer.trim()) {
      setInputWarn('请先输入你的答案（若暂时不会可点下方「跳过此题」）');
      return;
    }
    if (currentQuestion.qType === 'short_el' || currentQuestion.qType === 'short_zh' || currentQuestion.qType === 'short_en') {
      const check = validateSeriousAttempt(
        textAnswer,
        currentQuestion.qType === 'short_el' ? 'el' : currentQuestion.qType === 'short_en' ? 'en' : 'zh',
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

      if (res.ok) {
        setPhase('probe_correct');
      } else {
        setPhase('teach_and_followup');
        setCalmCountdown(3);
      }
    } finally {
      setGrading(false);
    }
  };

  const handleFinishFirstTryCorrect = () => {
    if (!currentQuestion) return;
    const elapsedMs = Date.now() - questionStartMsRef.current;
    const settled = settleMasteryQuestionOutcome({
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
    onPersistMasteryAndLogs(settled.nextMasteryState, settled.newLogEntries);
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
    if (fu.qType === 'short_el' || fu.qType === 'short_zh' || fu.qType === 'short_en') {
      const check = validateSeriousAttempt(
        fuTextAnswer,
        fu.qType === 'short_el' ? 'el' : fu.qType === 'short_en' ? 'en' : 'zh',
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
      setFuOk(res.ok);
      setPhase('followup_done');
    } finally {
      setGrading(false);
    }
  };

  const handleCompleteAfterFollowUp = () => {
    if (!currentQuestion) return;
    const elapsedMs = Date.now() - questionStartMsRef.current;
    const settled = settleMasteryQuestionOutcome({
      sharedState: sharedStateRef.current,
      todayStr,
      scene,
      question: currentQuestion,
      firstTryOk: false,
      followUpOk: Boolean(fuOk),
      elapsedMs,
    });
    setSessionSolvedCount((c) => c + 1);
    if (settled.frontierAdvanceBanner) {
      setAdvanceNotice(settled.frontierAdvanceBanner);
    }
    onPersistMasteryAndLogs(settled.nextMasteryState, settled.newLogEntries);
  };

  const handleSkipQuestion = () => {
    if (!currentQuestion) return;
    const settled = settleMasteryQuestionOutcome({
      sharedState: sharedStateRef.current,
      todayStr,
      scene,
      question: currentQuestion,
      firstTryOk: false,
      elapsedMs: Date.now() - questionStartMsRef.current,
      skipped: true,
    });
    onPersistMasteryAndLogs(settled.nextMasteryState, []);
  };

  // Rule B: 一键报错只提交家长后台复核队列并放行跳过，绝不泄露标准答案！
  const handleReportCurrent = () => {
    if (!currentQuestion) return;
    const studentAttempt =
      phase === 'teach_and_followup' || phase === 'followup_done'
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
      note: `[先测后教:${scene}]`,
    });

    setReportedToast('🚩 已提交家长审核队列！本题已为你暂挂跳过，不扣分也不影响进度。');
    setTimeout(() => setReportedToast(null), 4000);
    handleSkipQuestion();
  };

  const curBookMeta = currentQuestion ? getBookById(currentQuestion.bookId) : null;
  const due48hTotal = (masteryState.due48hQueue || []).filter((q) => !q.dueDate || q.dueDate <= todayStr).length +
    activeQueue.filter((q) => q.is48hCheck).length;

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
      {/* Top Status Header: Timer + Overflow Guarantee + Session Counter */}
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
              (scene === 'mini_mock'
                ? '示范中学双主科结营迷你模拟考'
                : scene === 'cycle_clearing'
                  ? '上一周期滚动清账 · 以题代学擂台'
                  : scene === 'frontier_advance'
                    ? '系统统筹领航 · 先测后教三段式'
                    : '近期课本与练习册 · 即时以题代学池')}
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
                : '🎉 本块时长已满！可随时点底部结块'}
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
            本轮已攻克 {sessionSolvedCount} 题（首答对 {sessionFirstOkCount}）· 待做顺延池 {activeQueue.length} 题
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
            再补一轮新题
          </button>
        </div>
      </div>

      {/* System Autopilot Frontier Bar for unified ahead-of-school pipeline (frontier_advance & weekday_recent) */}
      {(scene === 'frontier_advance' || scene === 'weekday_recent') && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 14,
            background: 'linear-gradient(90deg, #f5f3ff 0%, #eff6ff 100%)',
            border: '1px solid #ddd6fe',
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
              marginBottom: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800, color: '#4c1d95' }}>
              <Compass size={16} />
              <span>系统统筹超前领航指针（≥85% 自动快进 · 错题 48h 跨日复验）</span>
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

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  { k: undefined, label: '智能轮转' },
                  { k: 'glossa' as const, label: '主推希腊语' },
                  { k: 'math' as const, label: '主推数学' },
                  { k: 'istoria' as const, label: '主推历史' },
                  { k: 'agglika' as const, label: '主推英语' },
                ] as const
              ).map((tab) => {
                const active = preferredTrack === tab.k;
                return (
                  <button
                    key={tab.label}
                    type="button"
                    onClick={() => setPreferredTrack(tab.k)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      border: active ? '1.5px solid #6d28d9' : '1px solid #cbd5e1',
                      background: active ? '#6d28d9' : '#fff',
                      color: active ? '#fff' : '#475569',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
            {(['glossa', 'math', 'istoria', 'agglika'] as const).map((tk) => {
              const tr = masteryState.curriculumFrontier[tk];
              const bk = getBookById(tr?.bookId);
              const badge = SUBJECT_BADGE_MAP[tk];
              return (
                <div
                  key={tk}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: '#fff',
                    border: `1px solid ${badge.border}`,
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 800, color: badge.color, marginBottom: 2 }}>
                    {badge.label}
                  </div>
                  <div style={{ color: '#0f172a', fontWeight: 700 }}>
                    {bk?.shortTitle || tr?.bookId} · 第 {tr?.currentPage || 1} 页
                  </div>
                  <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>
                    ⚡快进 {tr?.fastTrackedCount || 0} 节 · 🛡️加固 {tr?.reinforcedCount || 0} 节
                    {tr?.needsReinforcement ? ' · 待巩固卡点' : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Source & Overflow reassurance bar */}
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
        <span>
          {sourceBanner || '📚 正在根据课本与练习册进度为你调度高价值诊断题…'}
        </span>
        <span style={{ fontWeight: 700, color: '#0f766e' }}>
          💡 会的秒过不啰嗦 · 错的拆解+变式追问 · 做不完自动顺延下一块/明日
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

      {/* Loading or Active Question Card */}
      {loading && !currentQuestion ? (
        <div style={{ padding: '38px 20px', textAlign: 'center', color: '#475569' }}>
          <Loader2 size={28} style={{ marginBottom: 8, color: accentColor }} />
          <div style={{ fontWeight: 800, fontSize: 15 }}>
            正在结合课本/练习册原文与近期错题生成「先测后教」题组…
          </div>
          <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 4 }}>
            每道题均已内置三步拆解与同类变式追问，生成后全程 0 等待作答
          </div>
        </div>
      ) : !currentQuestion ? (
        <div style={{ padding: '28px 20px', textAlign: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 15, color: '#0f172a', marginBottom: 10 }}>
            当前本批题目已全部清空！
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
            立即拉取下一轮课本诊断与拓展题
          </button>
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

            {curBookMeta && (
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
                {showSourceBook ? '收起原版课本页' : '查证原版课本页'}
              </button>
            )}
          </div>

          {showSourceBook && curBookMeta && (
            <div style={{ marginBottom: 14 }}>
              <InteractiveTextbookViewer
                mode={curBookMeta.isWorkbook ? 'workbook' : 'review'}
                subject={curBookMeta.subject}
                isWorkbook={curBookMeta.isWorkbook}
                explicitBookId={curBookMeta.id}
                fromPage={currentQuestion.fromPage}
                toPage={currentQuestion.toPage}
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
                🔑 题干核心词：
              </span>
              {currentQuestion.keyTerms.map((kt, idx) => (
                <button
                  key={`${kt.el}_${idx}`}
                  type="button"
                  onClick={() => speakTextbookWord(kt.el, currentQuestion.subject === 'agglika')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '3px 9px',
                    borderRadius: 999,
                    border: '1px solid #e2e8f0',
                    background: '#fff',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  <Volume2 size={12} color="#0284c7" />
                  <strong style={{ color: '#0f172a' }}>{kt.el}</strong>
                  <span style={{ color: '#64748b' }}>= {kt.zh}</span>
                </button>
              ))}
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
          {phase === 'probe' && (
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
                    onClick={handleSkipQuestion}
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

          {/* Stage 1 First-Try Correct: Fast Pass without Nagging! */}
          {phase === 'probe_correct' && (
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
                <span>一次答对！会的考点直接秒过！</span>
              </div>
              <div style={{ fontSize: 13.5, color: '#047857', lineHeight: 1.5, marginBottom: 12 }}>
                ✨ 核心印证：{currentQuestion.explanation.coreRuleZh}（标准答案：<strong>{currentQuestion.expectedAnswer}</strong>）
              </div>
              <button
                type="button"
                onClick={handleFinishFirstTryCorrect}
                style={{
                  padding: '10px 22px',
                  borderRadius: 11,
                  border: 'none',
                  background: '#059669',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: 15,
                  cursor: 'pointer',
                }}
              >
                下一题 →
              </button>
            </div>
          )}

          {/* Stage 2 Wrong -> Structured 3-Step Teaching + Immediate Twin Follow-Up */}
          {(phase === 'teach_and_followup' || phase === 'followup_done') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: 14,
                  background: '#fff7ed',
                  border: '1.5px solid #fdba74',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: 15, color: '#9a3412', marginBottom: 8 }}>
                  📖 发现薄弱点！标准答案是「{currentQuestion.expectedAnswer}」—— 先用 15 秒把规律彻底看懂：
                </div>
                <div style={{ fontSize: 13.5, color: '#7c2d12', lineHeight: 1.6, display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                }}
              >
                <div style={{ fontWeight: 900, fontSize: 14.5, color: '#5b21b6', marginBottom: 8 }}>
                  🔄 同类变式即学即练（马上换一道同原理新题，做对才算真学会！）
                </div>
                {currentQuestion.followUp.promptEl && (
                  <div style={{ fontSize: 16.5, fontWeight: 800, color: '#0f172a', marginBottom: 6 }}>
                    {currentQuestion.followUp.promptEl}
                  </div>
                )}
                <div style={{ fontSize: 14, color: '#475569', fontWeight: 600, marginBottom: 12 }}>
                  {currentQuestion.followUp.promptZh}
                </div>

                {phase === 'teach_and_followup' ? (
                  <div>
                    {currentQuestion.followUp.qType === 'choice' ? (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, marginBottom: 12 }}>
                        {currentQuestion.followUp.options.map((opt, idx) => {
                          const active = fuChoice === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setFuChoice(idx)}
                              style={{
                                textAlign: 'left',
                                padding: '10px 12px',
                                borderRadius: 10,
                                border: active ? '2px solid #7c3aed' : '1.5px solid #cbd5e1',
                                background: active ? '#ede9fe' : '#fff',
                                fontWeight: 700,
                                fontSize: 14.5,
                                cursor: 'pointer',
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
                        value={fuTextAnswer}
                        onChange={(e) => setFuTextAnswer(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && calmCountdown <= 0) void handleSubmitFollowUp();
                        }}
                        placeholder="请根据上方拆解规律，输入同类变式题答案…"
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '11px 14px',
                          borderRadius: 10,
                          border: '1.5px solid #a78bfa',
                          background: '#fff',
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
                          onClick={handleSkipQuestion}
                          style={{
                            padding: '7px 11px',
                            borderRadius: 9,
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            color: '#475569',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          ⏭️ 跳过此题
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
                          ? `请先读懂上方解析 (${calmCountdown}s)…`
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
                        : `💡 变式标准答案：「${currentQuestion.followUp.expectedAnswer}」。已自动加入日常刷题循环与下轮强化池！`}
                    </div>
                    {currentQuestion.followUp.explanationZh && (
                      <div style={{ fontSize: 13, color: '#334155', marginBottom: 10 }}>
                        {currentQuestion.followUp.explanationZh}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleCompleteAfterFollowUp}
                      style={{
                        padding: '9px 20px',
                        borderRadius: 10,
                        border: 'none',
                        background: '#6d28d9',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 14,
                        cursor: 'pointer',
                      }}
                    >
                      收入囊中，继续下一题 →
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
