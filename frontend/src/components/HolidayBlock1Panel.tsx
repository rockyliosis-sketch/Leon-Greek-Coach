import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  HelpCircle,
  Loader2,
  RotateCw,
  SkipForward,
  Volume2,
} from 'lucide-react';
import type {
  HolidayBlock1Log,
  HolidayItemAnswerRecord,
  SharedState,
} from '../dbService';
import {
  buildHolidayFeedbackEntry,
  gradeGreekAnswerOnline,
  isLenientChineseMatch,
  isLenientGreekMatch,
  isSingleGreekWordMatch,
  AI_NO_RESPONSE_MSG,
  judgeSemanticTranslationOnline,
  validateSeriousAttempt,
  loadOrGenerateHolidayBlock1Pack,
  type HolidayBlock1Pack,
} from '../lib/holidayService';
import { speakTextbookWord } from '../lib/textbookService';
import { GeminiBadge } from './GeminiBadge';

interface HolidayBlock1PanelProps {
  todayStr: string;
  sharedState: SharedState;
  holidayLog?: HolidayBlock1Log;
  onUpdateHolidayLog: (updater: (prev: HolidayBlock1Log) => HolidayBlock1Log) => void;
  onSaveCloudCache: (nextCloudCache: Record<string, any>) => void;
  onReportQuestion: (feedbackEntry: any) => void;
}

type StageKey =
  | 'matching'
  | 'spelling'
  | 'truefalse'
  | 'gr_to_zh'
  | 'zh_to_gr'
  | 'grammar_sentence';

const STAGE_META: Array<{ key: StageKey; label: string; shortLabel: string }> = [
  { key: 'matching', label: '① 单词连连看 (10)', shortLabel: '连连看' },
  { key: 'spelling', label: '② 拼字大作战 (10)', shortLabel: '拼字' },
  { key: 'truefalse', label: '③ 判断对错 (10)', shortLabel: '判断对错' },
  { key: 'gr_to_zh', label: '④ 希腊语译汉语 (10)', shortLabel: '希译中' },
  { key: 'zh_to_gr', label: '⑤ 汉语译希腊语 (10)', shortLabel: '中译希' },
  { key: 'grammar_sentence', label: '⑥ 新语法与写句 (10)', shortLabel: '语法写句' },
];

const GREEK_DISTRACTOR_POOL = ['α', 'ε', 'ο', 'ι', 'η', 'υ', 'ω', 'σ', 'τ', 'ν', 'ρ', 'κ', 'π', 'μ', 'λ'];

function buildScrambledTiles(word: string, seed: string): Array<{ id: string; ch: string }> {
  const chars = Array.from(word);
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  const extras: string[] = [];
  const lowerSet = new Set(chars.map((c) => c.toLowerCase()));
  for (let i = 0; i < GREEK_DISTRACTOR_POOL.length && extras.length < 2; i++) {
    const pick = GREEK_DISTRACTOR_POOL[(Math.abs(hash) + i * 3) % GREEK_DISTRACTOR_POOL.length];
    if (!lowerSet.has(pick)) extras.push(pick);
  }
  const all = [...chars, ...extras].map((ch, idx) => ({ id: `${idx}_${ch}`, ch }));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.abs(hash + i * 17) % (i + 1);
    const tmp = all[i];
    all[i] = all[j];
    all[j] = tmp;
  }
  return all;
}

export const HolidayBlock1Panel: React.FC<HolidayBlock1PanelProps> = ({
  todayStr,
  sharedState,
  holidayLog,
  onUpdateHolidayLog,
  onSaveCloudCache,
  onReportQuestion,
}) => {
  const [pack, setPack] = useState<HolidayBlock1Pack | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [activeStage, setActiveStage] = useState<StageKey>('matching');

  // Matching round state (2 rounds x 5 pairs = 10 items)
  const [matchRound, setMatchRound] = useState<0 | 1>(0);
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null);
  const [wrongPairFlash, setWrongPairFlash] = useState<string | null>(null);

  // Per-stage cursor & active input state
  const [cursorByStage, setCursorByStage] = useState<Record<StageKey, number>>({
    matching: 0,
    spelling: 0,
    truefalse: 0,
    gr_to_zh: 0,
    zh_to_gr: 0,
    grammar_sentence: 0,
  });
  const [selectedTileIds, setSelectedTileIds] = useState<string[]>([]);
  const [textInput, setTextInput] = useState('');
  const [attemptsMap, setAttemptsMap] = useState<Record<string, number>>({});
  const [hintShownMap, setHintShownMap] = useState<Record<string, boolean>>({});
  const [retryWarn, setRetryWarn] = useState<string | null>(null);
  const [gradingOnline, setGradingOnline] = useState(false);
  const [reportedToast, setReportedToast] = useState<string | null>(null);
  const [retypeInput, setRetypeInput] = useState('');
  const [retypedOkMap, setRetypedOkMap] = useState<Record<string, boolean>>({});
  const [tfCalmSec, setTfCalmSec] = useState(0);

  useEffect(() => {
    setRetypeInput('');
  }, [activeStage, cursorByStage]);

  useEffect(() => {
    if (tfCalmSec <= 0) return;
    const t = window.setTimeout(() => setTfCalmSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [tfCalmSec]);

  const answeredMap = holidayLog?.answeredMap || {};

  const loadPack = async (force = false) => {
    setLoading(true);
    setErr(null);
    try {
      const data = await loadOrGenerateHolidayBlock1Pack({
        sharedState,
        todayStr,
        forceRefresh: force,
        onSaveCloudCache,
      });
      setPack(data);
      if (
        holidayLog?.focusSummary !== data.focusSummary ||
        holidayLog?.sourceWordsCount !== data.sourceWordsCount
      ) {
        onUpdateHolidayLog((prev) => ({
          ...prev,
          focusSummary: data.focusSummary,
          sourceWordsCount: data.sourceWordsCount,
        }));
      }
    } catch (e: any) {
      setErr(e?.message || '生成假日新词复习题失败，请点击重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPack(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayStr]);

  // Reset transient inputs when stage or cursor changes
  useEffect(() => {
    setSelectedTileIds([]);
    setTextInput('');
    setRetryWarn(null);
  }, [activeStage, cursorByStage]);

  const recordItemOutcome = (itemId: string, record: HolidayItemAnswerRecord, currentPack?: HolidayBlock1Pack | null) => {
    const p = currentPack || pack;
    onUpdateHolidayLog((prev) => {
      const nextMap = {
        ...(prev.answeredMap || {}),
        [itemId]: record,
      };
      const vals = Object.values(nextMap);
      const totalDone = vals.length;
      const totalCorrect = vals.filter((v) => v.ok && !v.skipped).length;
      const totalSkipped = vals.filter((v) => v.skipped).length;

      const completedStages: string[] = [];
      if (p) {
        if (p.matching.length > 0 && p.matching.every((x) => Boolean(nextMap[x.id]))) completedStages.push('matching');
        if (p.spelling.length > 0 && p.spelling.every((x) => Boolean(nextMap[x.id]))) completedStages.push('spelling');
        if (p.trueFalse.length > 0 && p.trueFalse.every((x) => Boolean(nextMap[x.id]))) completedStages.push('truefalse');
        if (p.grToZh.length > 0 && p.grToZh.every((x) => Boolean(nextMap[x.id]))) completedStages.push('gr_to_zh');
        if (p.zhToGr.length > 0 && p.zhToGr.every((x) => Boolean(nextMap[x.id]))) completedStages.push('zh_to_gr');
        if (p.grammarSentence.length > 0 && p.grammarSentence.every((x) => Boolean(nextMap[x.id]))) {
          completedStages.push('grammar_sentence');
        }
      }

      return {
        ...prev,
        focusSummary: p?.focusSummary || prev.focusSummary,
        sourceWordsCount: p?.sourceWordsCount || prev.sourceWordsCount,
        answeredMap: nextMap,
        completedStages,
        totalDone,
        totalCorrect,
        totalSkipped,
      };
    });
  };

  const handleReportDispute = (qId: string, greek: string, expected: string, typed: string) => {
    const note = window.prompt('发现题目或释义有问题？可简短备注原因（直接点确定也可上报给爸妈后台核查，报错不会显示答案）：', '');
    if (note === null) return;
    onReportQuestion(
      buildHolidayFeedbackEntry({
        questionId: `holiday_b1_${qId}`,
        greek,
        expected,
        userTyped: typed,
        note: note.trim() || '假日板块一新词题报错',
      })
    );
    setReportedToast('已上报至家长后台审核队列！若本题暂时卡住，可点右侧「跳过此题」继续。');
    setTimeout(() => setReportedToast(null), 4000);
  };

  const stageCounts = useMemo(() => {
    if (!pack) {
      return {
        matching: { done: 0, total: 10 },
        spelling: { done: 0, total: 10 },
        truefalse: { done: 0, total: 10 },
        gr_to_zh: { done: 0, total: 10 },
        zh_to_gr: { done: 0, total: 10 },
        grammar_sentence: { done: 0, total: 10 },
      };
    }
    const countDone = (arr: Array<{ id: string }>) => ({
      done: arr.filter((x) => Boolean(answeredMap[x.id])).length,
      total: arr.length,
    });
    return {
      matching: countDone(pack.matching),
      spelling: countDone(pack.spelling),
      truefalse: countDone(pack.trueFalse),
      gr_to_zh: countDone(pack.grToZh),
      zh_to_gr: countDone(pack.zhToGr),
      grammar_sentence: countDone(pack.grammarSentence),
    };
  }, [pack, answeredMap]);

  const totalQuestions = pack
    ? pack.matching.length +
      pack.spelling.length +
      pack.trueFalse.length +
      pack.grToZh.length +
      pack.zhToGr.length +
      pack.grammarSentence.length
    : 60;
  const totalAnswered = Object.keys(answeredMap).length;
  const totalCorrect = Object.values(answeredMap).filter((v) => v.ok && !v.skipped).length;

  // Matching current slice
  const currentMatchSlice = useMemo(() => {
    if (!pack) return [];
    return pack.matching.slice(matchRound * 5, matchRound * 5 + 5);
  }, [pack, matchRound]);

  const rightShuffledSlice = useMemo(() => {
    const arr = [...currentMatchSlice];
    arr.sort((a, b) => a.chinese.localeCompare(b.chinese, 'zh-CN'));
    return arr;
  }, [currentMatchSlice]);

  // Spelling current item & tiles
  const currentSpellingItem = pack?.spelling[cursorByStage.spelling] || null;
  const spellingTiles = useMemo(() => {
    if (!currentSpellingItem) return [];
    return buildScrambledTiles(currentSpellingItem.greek, `${todayStr}_${currentSpellingItem.id}`);
  }, [currentSpellingItem, todayStr]);

  const spelledString = useMemo(() => {
    return selectedTileIds
      .map((tid) => spellingTiles.find((t) => t.id === tid)?.ch || '')
      .join('');
  }, [selectedTileIds, spellingTiles]);

  // Support physical keyboard typing in Spelling stage
  useEffect(() => {
    if (activeStage !== 'spelling' || !currentSpellingItem) return;
    if (answeredMap[currentSpellingItem.id]) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        setSelectedTileIds((prev) => prev.slice(0, -1));
        setRetryWarn(null);
        return;
      }
      if (e.key.length === 1) {
        const lower = e.key.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const avail = spellingTiles.find(
          (t) =>
            !selectedTileIds.includes(t.id) &&
            t.ch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === lower
        );
        if (avail) {
          e.preventDefault();
          setSelectedTileIds((prev) => [...prev, avail.id]);
          setRetryWarn(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeStage, currentSpellingItem, answeredMap, spellingTiles, selectedTileIds]);

  if (loading && !pack) {
    return (
      <div
        style={{
          padding: '36px 24px',
          borderRadius: 20,
          background: 'linear-gradient(135deg, #f0fdfa 0%, #ecfeff 100%)',
          border: '1.5px solid #99f6e4',
          textAlign: 'center',
        }}
      >
        <Loader2 size={32} color="#0f766e" style={{ animation: 'spin 1s linear infinite', marginBottom: 10 }} />
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        <div style={{ fontSize: 17, fontWeight: 800, color: '#0f766e', marginBottom: 6 }}>
          正在汇总你近期录入的新单词与课本语法，生成 60 道假日专属强化题…
        </div>
        <div style={{ fontSize: 13, color: '#475569' }}>
          包含：连连看 10 · 拼字 10 · 判断 10 · 希译中 10 · 中译希 10 · 语法写句 10（生成一次全天秒开免重调）
        </div>
      </div>
    );
  }

  if (err && !pack) {
    return (
      <div
        style={{
          padding: 22,
          borderRadius: 18,
          background: '#fef2f2',
          border: '1.5px solid #fecaca',
          color: '#991b1b',
        }}
      >
        <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 10 }}>⚠️ {err}</div>
        <button
          type="button"
          onClick={() => void loadPack(true)}
          style={{
            padding: '9px 16px',
            borderRadius: 10,
            border: 'none',
            background: '#dc2626',
            color: '#fff',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          立即重试生成
        </button>
      </div>
    );
  }

  if (!pack) return null;

  const renderActionToolbar = (params: {
    itemId: string;
    greekForReport: string;
    expectedForReport: string;
    hintText?: string;
    onSkip: () => void;
  }) => {
    const alreadyDone = Boolean(answeredMap[params.itemId]);
    if (alreadyDone) return null;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {params.hintText && (
          <button
            type="button"
            onClick={() => setHintShownMap((prev) => ({ ...prev, [params.itemId]: true }))}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid #fcd34d',
              background: '#fffbeb',
              color: '#b45309',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <HelpCircle size={14} />
            提示
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            handleReportDispute(
              params.itemId,
              params.greekForReport,
              params.expectedForReport,
              textInput || spelledString
            )
          }
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '7px 12px',
            borderRadius: 10,
            border: '1px solid #fecaca',
            background: '#fff1f2',
            color: '#be123c',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
          title="上报给爸妈后台复核（不会直接显示答案）"
        >
          <Flag size={13} />
          🚩 一键报错
        </button>
        <button
          type="button"
          onClick={params.onSkip}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '7px 12px',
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
          ⏭️ 跳过此题
        </button>
      </div>
    );
  };

  const renderExplanationBox = (
    outcome: HolidayItemAnswerRecord | undefined,
    standardAnswerLabel: string,
    standardGreekToSpeak: string | null,
    explanationText: string,
    retypeCheck?: {
      itemId: string;
      lang: 'el' | 'zh';
      target: string;
      accept?: string[];
    }
  ) => {
    if (!outcome) return null;
    if (outcome.skipped) {
      return (
        <div
          style={{
            marginTop: 14,
            padding: '12px 16px',
            borderRadius: 14,
            background: '#f8fafc',
            border: '1.5px solid #cbd5e1',
            color: '#475569',
            fontSize: 13.5,
            fontWeight: 700,
          }}
        >
          ⏭️ 本题已跳过（不扣分、不卡进度，随时可点下方重做本题补上）。
        </div>
      );
    }

    return (
      <div
        style={{
          marginTop: 14,
          padding: '16px 18px',
          borderRadius: 16,
          background: outcome.ok ? '#ecfdf5' : '#fff7ed',
          border: `1.5px solid ${outcome.ok ? '#6ee7b7' : '#fdba74'}`,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 15, color: outcome.ok ? '#047857' : '#c2410c' }}>
            {outcome.ok ? '✅ 回答正确！' : '📌 本题已结算 · 看看正确答案与讲解'}
          </strong>
          {standardGreekToSpeak && (
            <button
              type="button"
              onClick={() => speakTextbookWord(standardGreekToSpeak)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 10px',
                borderRadius: 999,
                border: '1px solid #99f6e4',
                background: '#fff',
                color: '#0f766e',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Volume2 size={14} /> 朗读标准希腊语
            </button>
          )}
        </div>

        <div style={{ fontSize: 14.5, fontWeight: 800, color: '#0f172a', marginBottom: 6 }}>
          参考答案：<span style={{ color: '#0f766e' }}>{standardAnswerLabel}</span>
        </div>

        {outcome.aiFeedback && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.85)',
              border: '1px solid #bae6fd',
              color: '#0369a1',
              fontSize: 13.5,
              fontWeight: 700,
              marginBottom: 8,
            }}
          >
            ✦ Gemini 批改点评：{outcome.aiFeedback}
            {outcome.polishedEl ? `（地道表达：${outcome.polishedEl}）` : ''}
          </div>
        )}

        <div style={{ fontSize: 13.5, color: '#334155', lineHeight: 1.6 }}>
          <strong>📖 题目讲解：</strong>
          {explanationText}
        </div>

        {!outcome.ok && retypeCheck && !retypedOkMap[retypeCheck.itemId] && (
          <div
            style={{
              marginTop: 12,
              padding: '12px 14px',
              borderRadius: 12,
              background: '#ffffff',
              border: '2px solid #f59e0b',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 900, color: '#b45309', marginBottom: 6 }}>
              ✍️ 错题当场订正（防滑过保护）：请对照上方参考答案「{retypeCheck.target}」亲手输入正确一遍，立即解锁下一题！
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                value={retypeInput}
                onChange={(e) => setRetypeInput(e.target.value)}
                placeholder={`请在此照着输入：${retypeCheck.target}`}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: 10,
                  border: '1.5px solid #fcd34d',
                  fontSize: 15,
                  fontWeight: 700,
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const matched =
                      retypeCheck.lang === 'zh'
                        ? isLenientChineseMatch(retypeInput, retypeCheck.target, retypeCheck.accept || [])
                        : isLenientGreekMatch(retypeInput, retypeCheck.target, retypeCheck.accept || []);
                    if (matched) {
                      if (retypeCheck.lang === 'el') speakTextbookWord(retypeCheck.target);
                      setRetypedOkMap((m) => ({ ...m, [retypeCheck.itemId]: true }));
                      setRetypeInput('');
                    }
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  const matched =
                    retypeCheck.lang === 'zh'
                      ? isLenientChineseMatch(retypeInput, retypeCheck.target, retypeCheck.accept || [])
                      : isLenientGreekMatch(retypeInput, retypeCheck.target, retypeCheck.accept || []);
                  if (matched) {
                    if (retypeCheck.lang === 'el') speakTextbookWord(retypeCheck.target);
                    setRetypedOkMap((m) => ({ ...m, [retypeCheck.itemId]: true }));
                    setRetypeInput('');
                  }
                }}
                style={{
                  padding: '9px 16px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#d97706',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: 13.5,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                确认订正
              </button>
            </div>
          </div>
        )}
        {!outcome.ok && retypeCheck && retypedOkMap[retypeCheck.itemId] && (
          <div style={{ marginTop: 10, fontSize: 13, fontWeight: 800, color: '#047857' }}>
            ✅ 订正通过！可以进入下一题啦！
          </div>
        )}
      </div>
    );
  };

  const renderQuestionDots = (items: Array<{ id: string }>, stage: StageKey) => {
    const cur = cursorByStage[stage];
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
        {items.map((it, idx) => {
          const st = answeredMap[it.id];
          const isCur = idx === cur;
          const bg = st?.skipped
            ? '#e2e8f0'
            : st?.ok
              ? '#10b981'
              : st
                ? '#f97316'
                : isCur
                  ? '#0f766e'
                  : '#ffffff';
          const color = st && !st.skipped ? '#fff' : isCur ? '#fff' : '#475569';
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => setCursorByStage((prev) => ({ ...prev, [stage]: idx }))}
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                border: isCur ? '2px solid #0f172a' : '1px solid #cbd5e1',
                background: bg,
                color,
                fontWeight: 800,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 20 }}>
      {/* Header Banner */}
      <div
        style={{
          padding: '16px 18px',
          borderRadius: 18,
          background: 'linear-gradient(135deg, #f0fdfa 0%, #e0f2fe 100%)',
          border: '1.5px solid #99f6e4',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <GeminiBadge size="sm" />
            <strong style={{ fontSize: 15.5, color: '#0f766e' }}>
              假日新词 &amp; 课本知识点 · 六大题型综合考场（零选择题）
            </strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 800,
                padding: '4px 11px',
                borderRadius: 999,
                background: '#ffffff',
                color: '#0f766e',
                border: '1px solid #99f6e4',
              }}
            >
              总进度：{totalAnswered} / {totalQuestions} 题（答对 {totalCorrect}）
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                if (
                  window.confirm(
                    '确定要让 Gemini 重新为你生成一套假日新词题吗？（当前题目的作答记录会清空重来）'
                  )
                ) {
                  onUpdateHolidayLog(() => ({}));
                  void loadPack(true);
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '5px 10px',
                borderRadius: 9,
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#475569',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RotateCw size={12} /> 换一套题
            </button>
          </div>
        </div>
        <div style={{ fontSize: 13, color: '#334155', marginTop: 8, lineHeight: 1.5 }}>
          <div><strong>今日出题依据：</strong>{pack.sourceSummary}</div>
          <div style={{ color: '#0f766e', fontWeight: 700, marginTop: 2 }}>🎯 {pack.focusSummary}</div>
        </div>
      </div>

      {reportedToast && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 12,
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            color: '#065f46',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          ✓ {reportedToast}
        </div>
      )}

      {/* 6 Stage Navigation Tabs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        {STAGE_META.map((st) => {
          const stat = stageCounts[st.key];
          const isComplete = stat.total > 0 && stat.done >= stat.total;
          const isSelected = activeStage === st.key;
          return (
            <button
              key={st.key}
              type="button"
              onClick={() => setActiveStage(st.key)}
              style={{
                padding: '10px 12px',
                borderRadius: 14,
                border: isSelected
                  ? '2px solid #0f766e'
                  : isComplete
                    ? '1.5px solid #10b981'
                    : '1.5px solid #dbe4ef',
                background: isSelected ? '#0f766e' : isComplete ? '#ecfdf5' : '#ffffff',
                color: isSelected ? '#ffffff' : isComplete ? '#047857' : '#1e293b',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 800 }}>{st.shortLabel}</span>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: isSelected ? 'rgba(255,255,255,0.22)' : isComplete ? '#d1fae5' : '#f1f5f9',
                  color: isSelected ? '#fff' : isComplete ? '#047857' : '#64748b',
                }}
              >
                {isComplete ? '✓ 10/10' : `${stat.done}/${stat.total}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Stage Workspace */}
      <div
        style={{
          padding: '20px 20px',
          borderRadius: 20,
          background: '#ffffff',
          border: '1.5px solid #cbd5e1',
          boxShadow: '0 6px 20px rgba(15, 23, 42, 0.04)',
        }}
      >
        {/* ================= STAGE 1: MATCHING (10 items = 2 rounds x 5) ================= */}
        {activeStage === 'matching' && (
          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, color: '#0f172a' }}>
                  ① 新词连连看 · 第 {matchRound + 1} / 2 组（每组 5 对，共 10 词）
                </h3>
                <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
                  先点左侧希腊语新词（自动发音），再点右侧对应的中文释义完成配对！
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {([0, 1] as const).map((r) => {
                  const slice = pack.matching.slice(r * 5, r * 5 + 5);
                  const rDone = slice.length > 0 && slice.every((x) => Boolean(answeredMap[x.id]));
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setMatchRound(r);
                        setSelectedLeftId(null);
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 10,
                        border: matchRound === r ? '2px solid #0f766e' : '1px solid #cbd5e1',
                        background: matchRound === r ? '#ccfbf1' : rDone ? '#ecfdf5' : '#fff',
                        color: '#0f766e',
                        fontWeight: 800,
                        fontSize: 12.5,
                        cursor: 'pointer',
                      }}
                    >
                      {rDone ? `✓ 第 ${r + 1} 组` : `第 ${r + 1} 组`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {/* Left Greek Column */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {currentMatchSlice.map((item) => {
                  const matched = Boolean(answeredMap[item.id]);
                  const isSel = selectedLeftId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={matched}
                      onClick={() => {
                        speakTextbookWord(item.greek);
                        setSelectedLeftId(item.id);
                      }}
                      style={{
                        padding: '13px 14px',
                        borderRadius: 14,
                        border: matched
                          ? '2px solid #10b981'
                          : isSel
                            ? '2px solid #0284c7'
                            : '1.5px solid #cbd5e1',
                        background: matched ? '#ecfdf5' : isSel ? '#e0f2fe' : '#f8fafc',
                        color: matched ? '#047857' : '#0f172a',
                        fontWeight: 800,
                        fontSize: 16,
                        textAlign: 'left',
                        cursor: matched ? 'default' : 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        opacity: matched ? 0.72 : 1,
                      }}
                    >
                      <span>{item.greek}</span>
                      <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>
                        {matched ? '✓' : '🔊'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right Chinese Column */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {rightShuffledSlice.map((item) => {
                  const matched = Boolean(answeredMap[item.id]);
                  const isWrong = wrongPairFlash === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={matched}
                      onClick={() => {
                        if (!selectedLeftId) return;
                        if (selectedLeftId === item.id) {
                          recordItemOutcome(item.id, { ok: true, userText: item.chinese });
                          setSelectedLeftId(null);
                          // Auto jump to Round 2 or Spelling if finished
                          const nextDoneCount =
                            currentMatchSlice.filter((x) => x.id === item.id || Boolean(answeredMap[x.id])).length;
                          if (nextDoneCount >= currentMatchSlice.length && matchRound === 0) {
                            setTimeout(() => setMatchRound(1), 450);
                          }
                        } else {
                          setWrongPairFlash(item.id);
                          setTimeout(() => setWrongPairFlash(null), 500);
                        }
                      }}
                      style={{
                        padding: '13px 14px',
                        borderRadius: 14,
                        border: matched
                          ? '2px solid #10b981'
                          : isWrong
                            ? '2px solid #ef4444'
                            : '1.5px solid #cbd5e1',
                        background: matched ? '#ecfdf5' : isWrong ? '#fef2f2' : '#ffffff',
                        color: matched ? '#047857' : '#1e293b',
                        fontWeight: 700,
                        fontSize: 15.5,
                        textAlign: 'left',
                        cursor: matched ? 'default' : 'pointer',
                        opacity: matched ? 0.72 : 1,
                      }}
                    >
                      {matched ? `✓ ${item.chinese}` : item.chinese}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    const firstLeft = currentMatchSlice.find((x) => !answeredMap[x.id]) || currentMatchSlice[0];
                    if (firstLeft) {
                      handleReportDispute(firstLeft.id, firstLeft.greek, firstLeft.chinese, '连连看词组报错');
                    }
                  }}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 10,
                    border: '1px solid #fecaca',
                    background: '#fff1f2',
                    color: '#be123c',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  🚩 一键报错
                </button>
                <button
                  type="button"
                  onClick={() => {
                    for (const it of currentMatchSlice) {
                      if (!answeredMap[it.id]) {
                        recordItemOutcome(it.id, { ok: false, skipped: true });
                      }
                    }
                    if (matchRound === 0) setMatchRound(1);
                    else setActiveStage('spelling');
                  }}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#475569',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  ⏭️ 跳过本组未配对词
                </button>
              </div>

              {stageCounts.matching.done >= stageCounts.matching.total && (
                <button
                  type="button"
                  onClick={() => setActiveStage('spelling')}
                  style={{
                    padding: '10px 20px',
                    borderRadius: 12,
                    border: 'none',
                    background: '#0f766e',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 14,
                    cursor: 'pointer',
                  }}
                >
                  连连看满分完成！进入 ② 拼字大作战 →
                </button>
              )}
            </div>
          </div>
        )}

        {/* ================= STAGE 2: SPELLING (10 items) ================= */}
        {activeStage === 'spelling' && currentSpellingItem && (
          <div>
            <h3 style={{ margin: '0 0 10px', fontSize: 18, color: '#0f172a' }}>
              ② 新词拼字大作战（第 {cursorByStage.spelling + 1} / {pack.spelling.length} 题）
            </h3>
            {renderQuestionDots(pack.spelling, 'spelling')}

            <div style={{ padding: '16px 18px', borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#0f766e', background: '#ccfbf1', padding: '3px 9px', borderRadius: 999 }}>
                  {currentSpellingItem.sourceTag}
                </span>
                <button
                  type="button"
                  onClick={() => speakTextbookWord(currentSpellingItem.greek)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 12px',
                    borderRadius: 999,
                    border: '1px solid #99f6e4',
                    background: '#fff',
                    color: '#0f766e',
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <Volume2 size={14} /> 听发音拼写
                </button>
              </div>
              <div style={{ fontSize: 24, fontWeight: 900, color: '#0f172a', marginTop: 10 }}>
                中文意思：{currentSpellingItem.chinese}
              </div>
              {hintShownMap[currentSpellingItem.id] && (
                <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: '#b45309' }}>
                  💡 {currentSpellingItem.hint}
                </div>
              )}
            </div>

            {!answeredMap[currentSpellingItem.id] && (
              <>
                {/* Answer Slots */}
                <div
                  style={{
                    minHeight: 54,
                    padding: '10px 14px',
                    borderRadius: 14,
                    background: '#fff',
                    border: '2px dashed #94a3b8',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    marginBottom: 12,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 22, fontWeight: 900, color: '#0f766e', letterSpacing: 1 }}>
                    {spelledString || (
                      <span style={{ fontSize: 14, color: '#94a3b8', fontWeight: 600 }}>
                        点击下方希腊字母块（或直接敲实体键盘）拼出单词…
                      </span>
                    )}
                  </div>
                  {selectedTileIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTileIds((prev) => prev.slice(0, -1));
                        setRetryWarn(null);
                      }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 9,
                        border: '1px solid #cbd5e1',
                        background: '#f1f5f9',
                        fontWeight: 700,
                        fontSize: 12.5,
                        cursor: 'pointer',
                      }}
                    >
                      ⌫ 退格
                    </button>
                  )}
                </div>

                {/* Letter Tiles */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                  {spellingTiles.map((tile) => {
                    const used = selectedTileIds.includes(tile.id);
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        disabled={used}
                        onClick={() => {
                          setSelectedTileIds((prev) => [...prev, tile.id]);
                          setRetryWarn(null);
                        }}
                        style={{
                          minWidth: 44,
                          height: 44,
                          padding: '0 12px',
                          borderRadius: 12,
                          border: used ? '1px dashed #cbd5e1' : '1.5px solid #0f766e',
                          background: used ? '#f1f5f9' : '#f0fdfa',
                          color: used ? '#cbd5e1' : '#0f172a',
                          fontSize: 19,
                          fontWeight: 900,
                          cursor: used ? 'default' : 'pointer',
                        }}
                      >
                        {tile.ch}
                      </button>
                    );
                  })}
                </div>

                {retryWarn && (
                  <div style={{ marginBottom: 10, color: '#d97706', fontSize: 13.5, fontWeight: 700 }}>
                    {retryWarn}
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  {renderActionToolbar({
                    itemId: currentSpellingItem.id,
                    greekForReport: currentSpellingItem.greek,
                    expectedForReport: currentSpellingItem.chinese,
                    hintText: currentSpellingItem.hint,
                    onSkip: () => {
                      recordItemOutcome(currentSpellingItem.id, { ok: false, skipped: true });
                      if (cursorByStage.spelling + 1 < pack.spelling.length) {
                        setCursorByStage((prev) => ({ ...prev, spelling: prev.spelling + 1 }));
                      }
                    },
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      const check = validateSeriousAttempt(spelledString, 'el', currentSpellingItem.greek);
                      if (!check.ok) {
                        setRetryWarn(check.reason);
                        return;
                      }
                      const ok = isSingleGreekWordMatch(spelledString, currentSpellingItem.greek);
                      if (ok) {
                        speakTextbookWord(currentSpellingItem.greek);
                        recordItemOutcome(currentSpellingItem.id, { ok: true, userText: spelledString });
                        setRetryWarn(null);
                      } else {
                        const prevTries = attemptsMap[currentSpellingItem.id] || 0;
                        if (prevTries === 0) {
                          setAttemptsMap((m) => ({ ...m, [currentSpellingItem.id]: 1 }));
                          setHintShownMap((m) => ({ ...m, [currentSpellingItem.id]: true }));
                          setRetryWarn('还差一点点！已为你点亮首字母提示，点退格修改后再试一次吧。');
                        } else {
                          recordItemOutcome(currentSpellingItem.id, { ok: false, userText: spelledString });
                          setRetryWarn(null);
                        }
                      }
                    }}
                    style={{
                      padding: '11px 24px',
                      borderRadius: 12,
                      border: 'none',
                      background: '#0f766e',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 15,
                      cursor: 'pointer',
                    }}
                  >
                    确认拼写
                  </button>
                </div>
              </>
            )}

            {renderExplanationBox(
              answeredMap[currentSpellingItem.id],
              `${currentSpellingItem.greek}（${currentSpellingItem.chinese}）`,
              currentSpellingItem.greek,
              currentSpellingItem.note || `新词拼写巩固：${currentSpellingItem.greek} = ${currentSpellingItem.chinese}`,
              {
                itemId: currentSpellingItem.id,
                lang: 'el',
                target: currentSpellingItem.greek,
              }
            )}

            {answeredMap[currentSpellingItem.id] && (
              <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                {answeredMap[currentSpellingItem.id]?.skipped && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateHolidayLog((prev) => {
                        const copy = { ...(prev.answeredMap || {}) };
                        delete copy[currentSpellingItem.id];
                        return { ...prev, answeredMap: copy };
                      })
                    }
                    style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
                  >
                    重做本题
                  </button>
                )}
                {(() => {
                  const st = answeredMap[currentSpellingItem.id];
                  const locked = Boolean(st && !st.ok && !st.skipped && !retypedOkMap[currentSpellingItem.id]);
                  return (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        if (cursorByStage.spelling + 1 < pack.spelling.length) {
                          setCursorByStage((prev) => ({ ...prev, spelling: prev.spelling + 1 }));
                        } else {
                          setActiveStage('truefalse');
                        }
                      }}
                      style={{
                        padding: '10px 22px',
                        borderRadius: 12,
                        border: 'none',
                        background: locked ? '#94a3b8' : '#0f766e',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 14.5,
                        cursor: locked ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {locked
                        ? '请先在上方敲对一遍订正 ↑'
                        : cursorByStage.spelling + 1 < pack.spelling.length
                          ? '下一题 →'
                          : '进入 ③ 判断对错 →'}
                    </button>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* ================= STAGE 3: TRUE / FALSE (10 items) ================= */}
        {activeStage === 'truefalse' && pack.trueFalse[cursorByStage.truefalse] && (() => {
          const item = pack.trueFalse[cursorByStage.truefalse];
          const outcome = answeredMap[item.id];
          return (
            <div>
              <h3 style={{ margin: '0 0 10px', fontSize: 18, color: '#0f172a' }}>
                ③ 新词与课本语法判断对错（第 {cursorByStage.truefalse + 1} / {pack.trueFalse.length} 题）
              </h3>
              {renderQuestionDots(pack.trueFalse, 'truefalse')}

              <div style={{ padding: '18px 20px', borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a' }}>{item.greek}</div>
                  <button
                    type="button"
                    onClick={() => speakTextbookWord(item.greek)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: 999,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#0f766e',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Volume2 size={14} /> 朗读
                  </button>
                </div>
                <div style={{ marginTop: 10, fontSize: 16.5, fontWeight: 700, color: '#334155', lineHeight: 1.5 }}>
                  请判断：{item.statementZh}
                </div>
                {hintShownMap[item.id] && (
                  <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: '#b45309' }}>
                    💡 提示：{item.hint}
                  </div>
                )}
              </div>

              {!outcome && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <button
                      type="button"
                      onClick={() => {
                        const ok = item.isTrue === true;
                        if (!ok) setTfCalmSec(3);
                        recordItemOutcome(item.id, {
                          ok,
                          userText: 'Σωστό (对)',
                        });
                      }}
                      style={{
                        padding: '15px 18px',
                        borderRadius: 14,
                        border: '2px solid #10b981',
                        background: '#ecfdf5',
                        color: '#047857',
                        fontWeight: 900,
                        fontSize: 17,
                        cursor: 'pointer',
                      }}
                    >
                      ✓ Σωστό（说法正确）
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const ok = item.isTrue === false;
                        if (!ok) setTfCalmSec(3);
                        recordItemOutcome(item.id, {
                          ok,
                          userText: 'Λάθος (错)',
                        });
                      }}
                      style={{
                        padding: '15px 18px',
                        borderRadius: 14,
                        border: '2px solid #ef4444',
                        background: '#fef2f2',
                        color: '#b91c1c',
                        fontWeight: 900,
                        fontSize: 17,
                        cursor: 'pointer',
                      }}
                    >
                      ✕ Λάθος（说法有误）
                    </button>
                  </div>

                  {renderActionToolbar({
                    itemId: item.id,
                    greekForReport: item.greek,
                    expectedForReport: `${item.statementZh} -> ${item.isTrue ? '对' : '错'}`,
                    hintText: item.hint,
                    onSkip: () => {
                      recordItemOutcome(item.id, { ok: false, skipped: true });
                      if (cursorByStage.truefalse + 1 < pack.trueFalse.length) {
                        setCursorByStage((prev) => ({ ...prev, truefalse: prev.truefalse + 1 }));
                      }
                    },
                  })}
                </div>
              )}

              {renderExplanationBox(
                outcome,
                item.isTrue ? '✓ Σωστό（正确）' : '✕ Λάθος（错误）',
                item.greek,
                item.explanation
              )}

              {outcome && (
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    disabled={!outcome.ok && !outcome.skipped && tfCalmSec > 0}
                    onClick={() => {
                      if (cursorByStage.truefalse + 1 < pack.trueFalse.length) {
                        setCursorByStage((prev) => ({ ...prev, truefalse: prev.truefalse + 1 }));
                      } else {
                        setActiveStage('gr_to_zh');
                      }
                    }}
                    style={{
                      padding: '10px 22px',
                      borderRadius: 12,
                      border: 'none',
                      background: !outcome.ok && !outcome.skipped && tfCalmSec > 0 ? '#94a3b8' : '#0f766e',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 14.5,
                      cursor: !outcome.ok && !outcome.skipped && tfCalmSec > 0 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {!outcome.ok && !outcome.skipped && tfCalmSec > 0
                      ? `先看懂解析 (${tfCalmSec}s)…`
                      : cursorByStage.truefalse + 1 < pack.trueFalse.length
                        ? '下一题 →'
                        : '进入 ④ 希译中 →'}
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= STAGE 4: GREEK -> CHINESE (10 items) ================= */}
        {activeStage === 'gr_to_zh' && pack.grToZh[cursorByStage.gr_to_zh] && (() => {
          const item = pack.grToZh[cursorByStage.gr_to_zh];
          const outcome = answeredMap[item.id];
          return (
            <div>
              <h3 style={{ margin: '0 0 10px', fontSize: 18, color: '#0f172a' }}>
                ④ 希腊语翻译汉语（第 {cursorByStage.gr_to_zh + 1} / {pack.grToZh.length} 题）
              </h3>
              {renderQuestionDots(pack.grToZh, 'gr_to_zh')}

              <div style={{ padding: '18px 20px', borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
                    {item.isSentence ? '重点新词造句 · 译为中文' : '近期核心新词 · 译为中文'}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakTextbookWord(item.greek)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: 999,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#0f766e',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Volume2 size={14} /> 朗读
                  </button>
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginTop: 10, lineHeight: 1.45 }}>
                  {item.greek}
                </div>
                {hintShownMap[item.id] && (
                  <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: '#b45309' }}>
                    💡 提示：{item.hint}
                  </div>
                )}
              </div>

              {!outcome && (
                <div>
                  <input
                    type="text"
                    placeholder="请在此输入中文意思（支持键盘打字或 iPad 语音听写）…"
                    value={textInput}
                    onChange={(e) => {
                      setTextInput(e.target.value);
                      setRetryWarn(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        (document.getElementById('btn-submit-grzh') as HTMLButtonElement | null)?.click();
                      }
                    }}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '13px 15px',
                      borderRadius: 12,
                      border: '2px solid #cbd5e1',
                      fontSize: 16,
                      fontWeight: 700,
                      marginBottom: 10,
                    }}
                  />
                  {retryWarn && (
                    <div style={{ marginBottom: 10, color: '#d97706', fontSize: 13.5, fontWeight: 700 }}>
                      {retryWarn}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    {renderActionToolbar({
                      itemId: item.id,
                      greekForReport: item.greek,
                      expectedForReport: item.expectedZh,
                      hintText: item.hint,
                      onSkip: () => {
                        recordItemOutcome(item.id, { ok: false, skipped: true });
                        if (cursorByStage.gr_to_zh + 1 < pack.grToZh.length) {
                          setCursorByStage((prev) => ({ ...prev, gr_to_zh: prev.gr_to_zh + 1 }));
                        }
                      },
                    })}
                    <button
                      id="btn-submit-grzh"
                      type="button"
                      disabled={gradingOnline}
                      onClick={async () => {
                        const check = validateSeriousAttempt(textInput, 'zh', item.expectedZh);
                        if (!check.ok) {
                          setRetryWarn(check.reason);
                          return;
                        }
                        const ok = isLenientChineseMatch(
                          textInput,
                          item.expectedZh,
                          item.acceptZh,
                          item.greek,
                          sharedState.alternative_translations
                        );
                        if (ok) {
                          recordItemOutcome(item.id, { ok: true, userText: textInput.trim() });
                          return;
                        }

                        // 本地字面未命中时，接通 AI 语义等价判卷（同义表达如「极好的状态 ≈ 处于极佳状态」自动判对，不同概念如「动画 ≠ 漫画」严格判错）
                        setGradingOnline(true);
                        const aiJudge = await judgeSemanticTranslationOnline({
                          direction: 'gr_to_zh',
                          sourceText: item.greek,
                          expectedTarget: item.expectedZh,
                          studentAnswer: textInput.trim(),
                        });
                        setGradingOnline(false);
                        if (!aiJudge) {
                          setRetryWarn(AI_NO_RESPONSE_MSG);
                          return;
                        }

                        if (aiJudge?.equivalent) {
                          recordItemOutcome(item.id, {
                            ok: true,
                            userText: textInput.trim(),
                            aiFeedback: aiJudge.reasonZh || undefined,
                          });
                          return;
                        }

                        const tries = attemptsMap[item.id] || 0;
                        if (tries === 0) {
                          setAttemptsMap((m) => ({ ...m, [item.id]: 1 }));
                          setHintShownMap((m) => ({ ...m, [item.id]: true }));
                          setRetryWarn(
                            aiJudge?.reasonZh
                              ? `${aiJudge.reasonZh}（看看上方提示再试一次吧）`
                              : '意思还差一点！看看上方刚点亮的提示，再试一次吧。'
                          );
                        } else {
                          recordItemOutcome(item.id, {
                            ok: false,
                            userText: textInput.trim(),
                            aiFeedback: aiJudge?.reasonZh || undefined,
                          });
                        }
                      }}
                      style={{
                        padding: '11px 24px',
                        borderRadius: 12,
                        border: 'none',
                        background: gradingOnline ? '#94a3b8' : '#0f766e',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 15,
                        cursor: gradingOnline ? 'wait' : 'pointer',
                      }}
                    >
                      {gradingOnline ? 'AI 语义判卷中…' : '提交中文翻译'}
                    </button>
                  </div>
                </div>
              )}

              {renderExplanationBox(outcome, item.expectedZh, item.greek, item.explanation, {
                itemId: item.id,
                lang: 'zh',
                target: item.expectedZh,
                accept: item.acceptZh,
              })}

              {outcome && (
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  {(() => {
                    const locked = Boolean(!outcome.ok && !outcome.skipped && !retypedOkMap[item.id]);
                    return (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          if (cursorByStage.gr_to_zh + 1 < pack.grToZh.length) {
                            setCursorByStage((prev) => ({ ...prev, gr_to_zh: prev.gr_to_zh + 1 }));
                          } else {
                            setActiveStage('zh_to_gr');
                          }
                        }}
                        style={{
                          padding: '10px 22px',
                          borderRadius: 12,
                          border: 'none',
                          background: locked ? '#94a3b8' : '#0f766e',
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 14.5,
                          cursor: locked ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {locked
                          ? '请先在上方输入正确中文订正 ↑'
                          : cursorByStage.gr_to_zh + 1 < pack.grToZh.length
                            ? '下一题 →'
                            : '进入 ⑤ 中译希 →'}
                      </button>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= STAGE 5: CHINESE -> GREEK (10 items) ================= */}
        {activeStage === 'zh_to_gr' && pack.zhToGr[cursorByStage.zh_to_gr] && (() => {
          const item = pack.zhToGr[cursorByStage.zh_to_gr];
          const outcome = answeredMap[item.id];
          return (
            <div>
              <h3 style={{ margin: '0 0 10px', fontSize: 18, color: '#0f172a' }}>
                ⑤ 汉语翻译希腊语（第 {cursorByStage.zh_to_gr + 1} / {pack.zhToGr.length} 题）
              </h3>
              {renderQuestionDots(pack.zhToGr, 'zh_to_gr')}

              <div style={{ padding: '18px 20px', borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
                <span style={{ fontSize: 12, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#ffedd5', color: '#c2410c' }}>
                  {item.isSentence ? '短句中译希（网页直接写出希腊语句子）' : '新词中译希（写出希腊语单词）'}
                </span>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginTop: 10, lineHeight: 1.45 }}>
                  {item.chinese}
                </div>
                {hintShownMap[item.id] && (
                  <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: '#b45309' }}>
                    💡 提示：{item.hint}
                  </div>
                )}
              </div>

              {!outcome && (
                <div>
                  <input
                    type="text"
                    placeholder="请用希腊语输入单词或完整短句（重音漏标或 -άω/-ώ 双形式均算对）…"
                    value={textInput}
                    disabled={gradingOnline}
                    onChange={(e) => {
                      setTextInput(e.target.value);
                      setRetryWarn(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        (document.getElementById('btn-submit-zhgr') as HTMLButtonElement | null)?.click();
                      }
                    }}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '13px 15px',
                      borderRadius: 12,
                      border: '2px solid #cbd5e1',
                      fontSize: 16,
                      fontWeight: 700,
                      marginBottom: 10,
                    }}
                  />
                  {retryWarn && (
                    <div style={{ marginBottom: 10, color: '#d97706', fontSize: 13.5, fontWeight: 700 }}>
                      {retryWarn}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    {renderActionToolbar({
                      itemId: item.id,
                      greekForReport: item.expectedEl,
                      expectedForReport: item.chinese,
                      hintText: item.hint,
                      onSkip: () => {
                        recordItemOutcome(item.id, { ok: false, skipped: true });
                        if (cursorByStage.zh_to_gr + 1 < pack.zhToGr.length) {
                          setCursorByStage((prev) => ({ ...prev, zh_to_gr: prev.zh_to_gr + 1 }));
                        }
                      },
                    })}
                    <button
                      id="btn-submit-zhgr"
                      type="button"
                      disabled={gradingOnline}
                      onClick={async () => {
                        const check = validateSeriousAttempt(textInput, 'el', item.expectedEl);
                        if (!check.ok) {
                          setRetryWarn(check.reason);
                          return;
                        }
                        const localOk = isLenientGreekMatch(textInput, item.expectedEl, item.acceptEl);
                        if (localOk) {
                          speakTextbookWord(item.expectedEl);
                          recordItemOutcome(item.id, { ok: true, userText: textInput.trim() });
                          return;
                        }
                        if (item.isSentence) {
                          setGradingOnline(true);
                          const aiGrade = await gradeGreekAnswerOnline({
                            contextText: `请把中文「${item.chinese}」翻译成现代希腊语`,
                            questionEl: item.chinese,
                            questionZh: item.chinese,
                            expectedEl: item.expectedEl,
                            studentAnswer: textInput.trim(),
                          });
                          setGradingOnline(false);
                          if (!aiGrade) {
                            setRetryWarn(AI_NO_RESPONSE_MSG);
                            return;
                          }
                          if (aiGrade?.isAcceptable) {
                            speakTextbookWord(aiGrade.polishedEl || item.expectedEl);
                            recordItemOutcome(item.id, {
                              ok: true,
                              userText: textInput.trim(),
                              aiFeedback: aiGrade.feedbackZh,
                              polishedEl: aiGrade.polishedEl,
                            });
                            return;
                          }
                          const tries = attemptsMap[item.id] || 0;
                          if (tries === 0) {
                            setAttemptsMap((m) => ({ ...m, [item.id]: 1 }));
                            setHintShownMap((m) => ({ ...m, [item.id]: true }));
                            setRetryWarn(
                              aiGrade?.feedbackZh || '句子还差一点，看看上方提示再修改试一次吧！'
                            );
                            return;
                          }
                          recordItemOutcome(item.id, {
                            ok: false,
                            userText: textInput.trim(),
                            aiFeedback: aiGrade?.feedbackZh,
                            polishedEl: aiGrade?.polishedEl,
                          });
                          return;
                        }

                        // 单词/短语中译希本地未命中时也接通轻量语义判卷（放行地道同义词如 σινεμά ≈ κινηματογράφος）
                        setGradingOnline(true);
                        const aiWordJudge = await judgeSemanticTranslationOnline({
                          direction: 'zh_to_gr',
                          sourceText: item.chinese,
                          expectedTarget: item.expectedEl,
                          studentAnswer: textInput.trim(),
                        });
                        setGradingOnline(false);
                        if (!aiWordJudge) {
                          setRetryWarn(AI_NO_RESPONSE_MSG);
                          return;
                        }
                        if (aiWordJudge?.equivalent) {
                          speakTextbookWord(item.expectedEl);
                          recordItemOutcome(item.id, {
                            ok: true,
                            userText: textInput.trim(),
                            aiFeedback: aiWordJudge.reasonZh || undefined,
                          });
                          return;
                        }

                        const tries = attemptsMap[item.id] || 0;
                        if (tries === 0) {
                          setAttemptsMap((m) => ({ ...m, [item.id]: 1 }));
                          setHintShownMap((m) => ({ ...m, [item.id]: true }));
                          setRetryWarn(
                            aiWordJudge?.reasonZh
                              ? `${aiWordJudge.reasonZh}（看看上方提示再试一次吧）`
                              : '拼写还差一点！看看上方提示再试一次吧。'
                          );
                        } else {
                          recordItemOutcome(item.id, {
                            ok: false,
                            userText: textInput.trim(),
                            aiFeedback: aiWordJudge?.reasonZh || undefined,
                          });
                        }
                      }}
                      style={{
                        padding: '11px 24px',
                        borderRadius: 12,
                        border: 'none',
                        background: '#0f766e',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 15,
                        cursor: 'pointer',
                      }}
                    >
                      {gradingOnline ? '✦ 正在判句…' : '提交希腊语'}
                    </button>
                  </div>
                </div>
              )}

              {renderExplanationBox(outcome, item.expectedEl, item.expectedEl, item.explanation, {
                itemId: item.id,
                lang: 'el',
                target: item.expectedEl,
                accept: item.acceptEl,
              })}

              {outcome && (
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  {(() => {
                    const locked = Boolean(!outcome.ok && !outcome.skipped && !retypedOkMap[item.id]);
                    return (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          if (cursorByStage.zh_to_gr + 1 < pack.zhToGr.length) {
                            setCursorByStage((prev) => ({ ...prev, zh_to_gr: prev.zh_to_gr + 1 }));
                          } else {
                            setActiveStage('grammar_sentence');
                          }
                        }}
                        style={{
                          padding: '10px 22px',
                          borderRadius: 12,
                          border: 'none',
                          background: locked ? '#94a3b8' : '#0f766e',
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 14.5,
                          cursor: locked ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {locked
                          ? '请先在上方敲对一遍希腊语订正 ↑'
                          : cursorByStage.zh_to_gr + 1 < pack.zhToGr.length
                            ? '下一题 →'
                            : '进入 ⑥ 新语法与写句 →'}
                      </button>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= STAGE 6: GRAMMAR & SENTENCE WRITING (10 items) ================= */}
        {activeStage === 'grammar_sentence' && pack.grammarSentence[cursorByStage.grammar_sentence] && (() => {
          const item = pack.grammarSentence[cursorByStage.grammar_sentence];
          const outcome = answeredMap[item.id];
          const isWrite = item.subType === 'write_sentence';
          return (
            <div>
              <h3 style={{ margin: '0 0 10px', fontSize: 18, color: '#0f172a' }}>
                ⑥ 新语法变形填空 &amp; 网页写句（第 {cursorByStage.grammar_sentence + 1} / {pack.grammarSentence.length} 题）
              </h3>
              {renderQuestionDots(pack.grammarSentence, 'grammar_sentence')}

              <div style={{ padding: '18px 20px', borderRadius: 16, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: isWrite ? '#fae8ff' : '#dbeafe',
                      color: isWrite ? '#86198f' : '#1e40af',
                    }}
                  >
                    {isWrite ? '✍️ 网页造句挑战（用新词写出完整希腊语句子）' : '🔧 新语法词形填空（填入正确变位/变格词形）'}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: '#0f766e' }}>
                    核心词：{item.targetWord}
                  </span>
                </div>

                <div style={{ fontSize: 20, fontWeight: 900, color: '#0f172a', marginTop: 10, lineHeight: 1.5 }}>
                  {item.promptEl}
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: '#475569', marginTop: 6 }}>
                  中文要求：{item.promptZh}
                </div>
                {hintShownMap[item.id] && (
                  <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: '#b45309' }}>
                    💡 提示：{item.hint}
                  </div>
                )}
              </div>

              {!outcome && (
                <div>
                  {isWrite ? (
                    <textarea
                      rows={2}
                      placeholder={`请用「${item.targetWord}」在这里写出完整希腊语句子…`}
                      value={textInput}
                      disabled={gradingOnline}
                      onChange={(e) => {
                        setTextInput(e.target.value);
                        setRetryWarn(null);
                      }}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '12px 15px',
                        borderRadius: 12,
                        border: '2px solid #cbd5e1',
                        fontSize: 16,
                        fontWeight: 700,
                        marginBottom: 10,
                        resize: 'vertical',
                      }}
                    />
                  ) : (
                    <input
                      type="text"
                      placeholder="请填入横线处正确的希腊语变形词（填整句也算对）…"
                      value={textInput}
                      disabled={gradingOnline}
                      onChange={(e) => {
                        setTextInput(e.target.value);
                        setRetryWarn(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          (document.getElementById('btn-submit-gs') as HTMLButtonElement | null)?.click();
                        }
                      }}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '13px 15px',
                        borderRadius: 12,
                        border: '2px solid #cbd5e1',
                        fontSize: 16,
                        fontWeight: 700,
                        marginBottom: 10,
                      }}
                    />
                  )}
                  {retryWarn && (
                    <div style={{ marginBottom: 10, color: '#d97706', fontSize: 13.5, fontWeight: 700 }}>
                      {retryWarn}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    {renderActionToolbar({
                      itemId: item.id,
                      greekForReport: `${item.promptEl} -> ${item.expectedEl}`,
                      expectedForReport: item.promptZh,
                      hintText: item.hint,
                      onSkip: () => {
                        recordItemOutcome(item.id, { ok: false, skipped: true });
                        if (cursorByStage.grammar_sentence + 1 < pack.grammarSentence.length) {
                          setCursorByStage((prev) => ({
                            ...prev,
                            grammar_sentence: prev.grammar_sentence + 1,
                          }));
                        }
                      },
                    })}
                    <button
                      id="btn-submit-gs"
                      type="button"
                      disabled={gradingOnline}
                      onClick={async () => {
                        const check = validateSeriousAttempt(textInput, 'el', item.expectedEl);
                        if (!check.ok) {
                          setRetryWarn(check.reason);
                          return;
                        }
                        const fullFilled = item.promptEl.includes('___')
                          ? item.promptEl.replace(/_{2,}(\s*\([^)]*\))?/, item.expectedEl)
                          : '';
                        const acceptPool = [
                          ...item.acceptEl,
                          ...(fullFilled ? [fullFilled] : []),
                        ];
                        const localOk = isLenientGreekMatch(textInput, item.expectedEl, acceptPool);
                        if (localOk) {
                          speakTextbookWord(item.expectedEl);
                          recordItemOutcome(item.id, { ok: true, userText: textInput.trim() });
                          return;
                        }

                        setGradingOnline(true);
                        const aiGrade = await gradeGreekAnswerOnline({
                          contextText: `${item.promptZh}（核心词：${item.targetWord}）`,
                          questionEl: item.promptEl,
                          questionZh: item.promptZh,
                          expectedEl: item.expectedEl,
                          studentAnswer: textInput.trim(),
                        });
                        setGradingOnline(false);
                        if (!aiGrade) {
                          setRetryWarn(AI_NO_RESPONSE_MSG);
                          return;
                        }

                        if (aiGrade?.isAcceptable) {
                          speakTextbookWord(aiGrade.polishedEl || item.expectedEl);
                          recordItemOutcome(item.id, {
                            ok: true,
                            userText: textInput.trim(),
                            aiFeedback: aiGrade.feedbackZh,
                            polishedEl: aiGrade.polishedEl,
                          });
                          return;
                        }

                        const tries = attemptsMap[item.id] || 0;
                        if (tries === 0) {
                          setAttemptsMap((m) => ({ ...m, [item.id]: 1 }));
                          setHintShownMap((m) => ({ ...m, [item.id]: true }));
                          setRetryWarn(
                            aiGrade?.feedbackZh || '词尾变形或句式还差一点！看看提示再修改试一次吧。'
                          );
                        } else {
                          recordItemOutcome(item.id, {
                            ok: false,
                            userText: textInput.trim(),
                            aiFeedback: aiGrade?.feedbackZh,
                            polishedEl: aiGrade?.polishedEl,
                          });
                        }
                      }}
                      style={{
                        padding: '11px 24px',
                        borderRadius: 12,
                        border: 'none',
                        background: '#0f766e',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 15,
                        cursor: 'pointer',
                      }}
                    >
                      {gradingOnline ? '✦ Gemini 批改中…' : isWrite ? '提交希腊语造句' : '确认填空'}
                    </button>
                  </div>
                </div>
              )}

              {renderExplanationBox(outcome, item.expectedEl, item.expectedEl, item.explanation, {
                itemId: item.id,
                lang: 'el',
                target: item.expectedEl,
                accept: item.acceptEl,
              })}

              {outcome && cursorByStage.grammar_sentence + 1 < pack.grammarSentence.length && (
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  {(() => {
                    const locked = Boolean(!outcome.ok && !outcome.skipped && !retypedOkMap[item.id]);
                    return (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() =>
                          setCursorByStage((prev) => ({
                            ...prev,
                            grammar_sentence: prev.grammar_sentence + 1,
                          }))
                        }
                        style={{
                          padding: '10px 22px',
                          borderRadius: 12,
                          border: 'none',
                          background: locked ? '#94a3b8' : '#0f766e',
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 14.5,
                          cursor: locked ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {locked ? '请先在上方敲对一遍订正 ↑' : '下一题 →'}
                      </button>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Completion Celebration Banner inside Block 1 */}
      {totalAnswered >= totalQuestions && (
        <div
          style={{
            padding: '16px 20px',
            borderRadius: 16,
            background: '#ecfdf5',
            border: '2px solid #10b981',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            color: '#065f46',
            fontWeight: 800,
            fontSize: 15,
          }}
        >
          <CheckCircle2 size={24} color="#10b981" />
          <span>
            太棒了！今日假日板块一 6 大题型共 {totalQuestions} 道新词与语法题已全部完成（答对 {totalCorrect} 题），点击下方按钮即可去核对补录生词或完成板块一通关！
          </span>
        </div>
      )}
    </div>
  );
};
