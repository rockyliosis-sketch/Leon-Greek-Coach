import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  Flag,
  HelpCircle,
  Landmark,
  Loader2,
  Plus,
  RotateCw,
  SkipForward,
  Volume2,
} from 'lucide-react';
import type {
  HolidayBlock3Log,
  HolidayItemAnswerRecord,
  SharedState,
  TextbookPreferencesState,
} from '../dbService';
import { getMondayDateStr, getWeeklyNoteUnit, normalizeGreekKey } from '../lib/dailyMissionHelpers';
import {
  buildHolidayFeedbackEntry,
  gradeGreekAnswerOnline,
  inferHolidayHistoryTarget,
  inferHolidayPreviewTarget,
  isLenientChineseMatch,
  isLenientGreekMatch,
  AI_NO_RESPONSE_MSG,
  judgeSemanticTranslationOnline,
  validateSeriousAttempt,
  loadOrGenerateHolidayPreviewPack,
  loadOrGenerateHolidayReadingHistory,
  type HolidayGreekQaItem,
  type HolidayPreviewPack,
  type HolidayReadingHistoryPack,
} from '../lib/holidayService';
import {
  getBookById,
  getDefaultBookIdForSubject,
  speakTextbookWord,
} from '../lib/textbookService';
import { GeminiBadge } from './GeminiBadge';
import { InteractiveTextbookViewer } from './InteractiveTextbookViewer';

// ============================================================================
// PART 1: HolidayReadingHistoryPanel (Step 2 of Holiday Block 3)
// 希腊语阅读理解 (5题) + 希腊历史专题问答 (5题) —— 希腊语出题、希腊语答题、做完逐题深度讲解！
// ============================================================================

interface HolidayReadingHistoryPanelProps {
  todayStr: string;
  sharedState: SharedState;
  holidayLog?: HolidayBlock3Log;
  onUpdateHolidayLog: (updater: (prev: HolidayBlock3Log) => HolidayBlock3Log) => void;
  onSaveCloudCache: (nextCloudCache: Record<string, any>) => void;
  onReportQuestion: (feedbackEntry: any) => void;
}

export const HolidayReadingHistoryPanel: React.FC<HolidayReadingHistoryPanelProps> = ({
  todayStr,
  sharedState,
  holidayLog,
  onUpdateHolidayLog,
  onSaveCloudCache,
  onReportQuestion,
}) => {
  const defaultHist = useMemo(
    () => inferHolidayHistoryTarget(sharedState, todayStr),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayStr]
  );

  const [histBookId, setHistBookId] = useState<'g4-istoria' | 'g3-istoria'>(defaultHist.bookId);
  const [histFromPage, setHistFromPage] = useState<number>(defaultHist.fromPage);
  const [histToPage, setHistToPage] = useState<number>(defaultHist.toPage);

  const [pack, setPack] = useState<HolidayReadingHistoryPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'reading' | 'history'>('reading');
  const [showReadingZh, setShowReadingZh] = useState(false);
  const [showHistoryZh, setShowHistoryZh] = useState(false);

  const [readingCursor, setReadingCursor] = useState(0);
  const [historyCursor, setHistoryCursor] = useState(0);
  const [answerInput, setAnswerInput] = useState('');
  const [hintShownMap, setHintShownMap] = useState<Record<string, boolean>>({});
  const [attemptsMap, setAttemptsMap] = useState<Record<string, number>>({});
  const [retryMsg, setRetryMsg] = useState<string | null>(null);
  const [gradingOnline, setGradingOnline] = useState(false);
  const [reportedToast, setReportedToast] = useState<string | null>(null);
  const [retypeEl, setRetypeEl] = useState('');
  const [retypedOkMap, setRetypedOkMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setRetypeEl('');
  }, [subTab, readingCursor, historyCursor]);

  const answeredMap = holidayLog?.readingHistoryAnswered || {};

  const loadData = async (
    bk: 'g4-istoria' | 'g3-istoria' = histBookId,
    fp: number = histFromPage,
    tp: number = histToPage,
    force = false
  ) => {
    setLoading(true);
    setErr(null);
    try {
      const res = await loadOrGenerateHolidayReadingHistory({
        sharedState,
        todayStr,
        historyBookId: bk,
        historyFromPage: fp,
        historyToPage: tp,
        forceRefresh: force,
        onSaveCloudCache,
      });
      setPack(res);
      if (
        holidayLog?.readingTitleEl !== res.reading.titleEl ||
        holidayLog?.readingTitleZh !== res.reading.titleZh ||
        holidayLog?.historyTopicEl !== res.history.topicTitleEl ||
        holidayLog?.historyTopicZh !== res.history.topicTitleZh ||
        holidayLog?.historyBookId !== bk ||
        holidayLog?.historyFromPage !== fp ||
        holidayLog?.historyToPage !== tp
      ) {
        onUpdateHolidayLog((prev) => ({
          ...prev,
          readingTitleEl: res.reading.titleEl,
          readingTitleZh: res.reading.titleZh,
          historyTopicEl: res.history.topicTitleEl,
          historyTopicZh: res.history.topicTitleZh,
          historyBookId: bk,
          historyFromPage: fp,
          historyToPage: tp,
        }));
      }
    } catch (e: any) {
      setErr(e?.message || '生成希腊语阅读理解与历史题失败，请点击重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(defaultHist.bookId, defaultHist.fromPage, defaultHist.toPage, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayStr]);

  useEffect(() => {
    setAnswerInput('');
    setRetryMsg(null);
  }, [subTab, readingCursor, historyCursor]);

  const saveQaOutcome = (
    qId: string,
    record: HolidayItemAnswerRecord,
    curPack?: HolidayReadingHistoryPack | null
  ) => {
    const p = curPack || pack;
    onUpdateHolidayLog((prev) => {
      const nextMap = {
        ...(prev.readingHistoryAnswered || {}),
        [qId]: record,
      };
      const rQs = p?.reading.questions || [];
      const hQs = p?.history.questions || [];
      const readingDone = rQs.filter((q) => Boolean(nextMap[q.id])).length;
      const readingCorrect = rQs.filter((q) => nextMap[q.id]?.ok && !nextMap[q.id]?.skipped).length;
      const historyDone = hQs.filter((q) => Boolean(nextMap[q.id])).length;
      const historyCorrect = hQs.filter((q) => nextMap[q.id]?.ok && !nextMap[q.id]?.skipped).length;
      return {
        ...prev,
        readingHistoryAnswered: nextMap,
        readingDone,
        readingCorrect,
        historyDone,
        historyCorrect,
      };
    });
  };

  const handleSubmitGreekQa = async (item: HolidayGreekQaItem, contextPassage: string) => {
    const check = validateSeriousAttempt(answerInput, 'el', item.expectedEl);
    if (!check.ok) {
      setRetryMsg(check.reason);
      return;
    }

    const localOk = isLenientGreekMatch(answerInput, item.expectedEl, item.acceptEl);
    if (localOk) {
      speakTextbookWord(item.expectedEl);
      saveQaOutcome(item.id, {
        ok: true,
        userText: answerInput.trim(),
      });
      setRetryMsg(null);
      return;
    }

    setGradingOnline(true);
    const aiGrade = await gradeGreekAnswerOnline({
      contextText: contextPassage,
      questionEl: item.questionEl,
      questionZh: item.questionZh,
      expectedEl: item.expectedEl,
      studentAnswer: answerInput.trim(),
    });
    setGradingOnline(false);
    if (!aiGrade) {
      setRetryMsg(AI_NO_RESPONSE_MSG);
      return;
    }

    if (aiGrade?.isAcceptable) {
      speakTextbookWord(aiGrade.polishedEl || item.expectedEl);
      saveQaOutcome(item.id, {
        ok: true,
        userText: answerInput.trim(),
        aiFeedback: aiGrade.feedbackZh,
        polishedEl: aiGrade.polishedEl,
      });
      setRetryMsg(null);
      return;
    }

    const tries = attemptsMap[item.id] || 0;
    if (tries === 0) {
      setAttemptsMap((m) => ({ ...m, [item.id]: 1 }));
      setHintShownMap((m) => ({ ...m, [item.id]: true }));
      setRetryMsg(
        aiGrade?.feedbackZh ||
          '还没有完全答到关键点哦！已为你展开题干中文审题提示与答句开头支架，修改后再试一次吧！'
      );
      return;
    }

    // Settle on 2nd try so student never gets stuck, and immediately reveal full detailed explanation!
    saveQaOutcome(item.id, {
      ok: false,
      userText: answerInput.trim(),
      aiFeedback: aiGrade?.feedbackZh,
      polishedEl: aiGrade?.polishedEl,
    });
    setRetryMsg(null);
  };

  const handleReport = (item: HolidayGreekQaItem) => {
    const note = window.prompt('对这道希腊语阅读/历史题有疑问？备注原因提交给家长后台（报错不会泄露答案）：', '');
    if (note === null) return;
    onReportQuestion(
      buildHolidayFeedbackEntry({
        questionId: `holiday_b3_${item.id}`,
        greek: item.questionEl,
        expected: item.expectedEl,
        userTyped: answerInput,
        note: note.trim() || '假日板块三阅读/历史题报错',
      })
    );
    setReportedToast('已提交至家长后台复核队列！若暂时不会，可点右侧「跳过此题」。');
    setTimeout(() => setReportedToast(null), 4000);
  };

  if (loading && !pack) {
    return (
      <div
        style={{
          padding: '36px 24px',
          borderRadius: 20,
          background: 'linear-gradient(135deg, #f5f3ff 0%, #eef2ff 100%)',
          border: '1.5px solid #c4b5fd',
          textAlign: 'center',
        }}
      >
        <Loader2 size={32} color="#6d28d9" style={{ animation: 'spin 1s linear infinite', marginBottom: 10 }} />
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        <div style={{ fontSize: 17, fontWeight: 800, color: '#5b21b6', marginBottom: 6 }}>
          正在用你的近期新词与希腊历史课本原文编写「全希腊语阅读理解 &amp; 历史问答」…
        </div>
        <div style={{ fontSize: 13, color: '#475569' }}>
          希腊语出题 · 希腊语网页作答 · 每做完一题立即展开中文拆解与语法/史实深度讲解
        </div>
      </div>
    );
  }

  if (err && !pack) {
    return (
      <div style={{ padding: 22, borderRadius: 18, background: '#fef2f2', border: '1.5px solid #fecaca', color: '#991b1b' }}>
        <div style={{ fontWeight: 800, marginBottom: 10 }}>⚠️ {err}</div>
        <button
          type="button"
          onClick={() => void loadData(histBookId, histFromPage, histToPage, true)}
          style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: '#dc2626', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
        >
          重新生成
        </button>
      </div>
    );
  }

  if (!pack) return null;

  const rQuestions = pack.reading.questions || [];
  const hQuestions = pack.history.questions || [];
  const rDoneCount = rQuestions.filter((q) => Boolean(answeredMap[q.id])).length;
  const hDoneCount = hQuestions.filter((q) => Boolean(answeredMap[q.id])).length;

  const activeQuestions = subTab === 'reading' ? rQuestions : hQuestions;
  const activeCursor = subTab === 'reading' ? readingCursor : historyCursor;
  const setActiveCursor = subTab === 'reading' ? setReadingCursor : setHistoryCursor;
  const currentQ = activeQuestions[activeCursor] || null;
  const currentOutcome = currentQ ? answeredMap[currentQ.id] : undefined;
  const activeContextPassage = subTab === 'reading' ? pack.reading.passageEl : pack.history.excerptEl;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 20 }}>
      {/* Top Sub-Module Switcher: Reading Comprehension vs Greek History */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
        <button
          type="button"
          onClick={() => setSubTab('reading')}
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            border: subTab === 'reading' ? '2px solid #6d28d9' : '1.5px solid #cbd5e1',
            background: subTab === 'reading' ? '#f5f3ff' : '#ffffff',
            textAlign: 'left',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BookOpen size={22} color="#6d28d9" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a' }}>
                📘 简易希腊语阅读理解
              </div>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Κατανόηση Κειμένου · 希腊语出题 &amp; 答题
              </div>
            </div>
          </div>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 800,
              background: rDoneCount >= rQuestions.length ? '#ecfdf5' : '#ede9fe',
              color: rDoneCount >= rQuestions.length ? '#047857' : '#6d28d9',
            }}
          >
            {rDoneCount}/{rQuestions.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('history')}
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            border: subTab === 'history' ? '2px solid #0f766e' : '1.5px solid #cbd5e1',
            background: subTab === 'history' ? '#f0fdfa' : '#ffffff',
            textAlign: 'left',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Landmark size={22} color="#0f766e" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a' }}>
                🏛️ 希腊历史专题问答
              </div>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Ιστορία στα Ελληνικά · 希腊语出题 &amp; 答题
              </div>
            </div>
          </div>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 800,
              background: hDoneCount >= hQuestions.length ? '#ecfdf5' : '#ccfbf1',
              color: hDoneCount >= hQuestions.length ? '#047857' : '#0f766e',
            }}
          >
            {hDoneCount}/{hQuestions.length}
          </span>
        </button>
      </div>

      {reportedToast && (
        <div style={{ padding: '10px 14px', borderRadius: 12, background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46', fontSize: 13, fontWeight: 700 }}>
          ✓ {reportedToast}
        </div>
      )}

      {/* Passage Card */}
      {subTab === 'reading' ? (
        <div
          style={{
            padding: '20px 22px',
            borderRadius: 20,
            background: '#faf8ff',
            border: '1.5px solid #ddd6fe',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <GeminiBadge size="sm" />
              <h3 style={{ margin: 0, fontSize: 19, color: '#4c1d95' }}>{pack.reading.titleEl}</h3>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => speakTextbookWord(pack.reading.passageEl)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: '1px solid #c4b5fd',
                  background: '#fff',
                  color: '#5b21b6',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={14} /> 朗读整篇短文
              </button>
              <button
                type="button"
                onClick={() => setShowReadingZh((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#475569',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Eye size={13} /> {showReadingZh ? '收起中文译文' : '对照全文译文'}
              </button>
            </div>
          </div>

          <div
            style={{
              fontSize: 17,
              lineHeight: 1.75,
              color: '#0f172a',
              fontWeight: 600,
              background: '#ffffff',
              padding: '16px 18px',
              borderRadius: 14,
              border: '1px solid #ede9fe',
            }}
          >
            {pack.reading.passageEl}
          </div>

          {showReadingZh && (
            <div
              style={{
                marginTop: 10,
                padding: '12px 14px',
                borderRadius: 12,
                background: '#f8fafc',
                border: '1px dashed #cbd5e1',
                fontSize: 14,
                color: '#334155',
                lineHeight: 1.6,
              }}
            >
              <strong>【{pack.reading.titleZh}】</strong> {pack.reading.passageZh}
            </div>
          )}

          {pack.reading.featuredWords.length > 0 && (
            <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#6d28d9' }}>
                ✨ 短文融入的近期新词（点击听发音）：
              </span>
              {pack.reading.featuredWords.map((fw, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => speakTextbookWord(fw.word)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    border: '1px solid #ddd6fe',
                    background: '#fff',
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: '#4c1d95',
                    cursor: 'pointer',
                  }}
                >
                  🔊 {fw.word}（{fw.chinese}）
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            padding: '20px 22px',
            borderRadius: 20,
            background: '#f0fdfa',
            border: '1.5px solid #99f6e4',
          }}
        >
          {/* History Textbook Page Range Selector */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 12px',
              borderRadius: 12,
              background: '#ffffff',
              border: '1px solid #ccfbf1',
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, fontWeight: 800, color: '#0f766e' }}>历史出题来源：</span>
              <select
                value={histBookId}
                onChange={(e) => setHistBookId(e.target.value as 'g4-istoria' | 'g3-istoria')}
                style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, fontWeight: 700 }}
              >
                <option value="g4-istoria">四年级《历史》课本</option>
                <option value="g3-istoria">三年级《历史》课本</option>
              </select>
              <span style={{ fontSize: 12.5, color: '#475569', fontWeight: 700 }}>P.</span>
              <input
                type="number"
                min={1}
                max={152}
                value={histFromPage}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(152, Number(e.target.value) || 1));
                  setHistFromPage(v);
                  if (histToPage < v) setHistToPage(v);
                }}
                style={{ width: 54, padding: '5px 6px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 800, textAlign: 'center' }}
              />
              <span style={{ fontSize: 12.5, color: '#475569' }}>–</span>
              <input
                type="number"
                min={histFromPage}
                max={152}
                value={histToPage}
                onChange={(e) => {
                  const v = Math.max(histFromPage, Math.min(152, Number(e.target.value) || histFromPage));
                  setHistToPage(v);
                }}
                style={{ width: 54, padding: '5px 6px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 800, textAlign: 'center' }}
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadData(histBookId, histFromPage, histToPage, true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#0f766e',
                  color: '#fff',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <RotateCw size={12} /> 按此页生成历史题
              </button>
            </div>
            <Link
              to="/history"
              style={{ fontSize: 12.5, fontWeight: 800, color: '#0f766e', textDecoration: 'none' }}
            >
              🏛️ 去历史故事馆听课 →
            </Link>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 18.5, color: '#115e59' }}>
              {pack.history.topicTitleEl}（{pack.history.topicTitleZh}）
            </h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => speakTextbookWord(pack.history.excerptEl)}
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
                <Volume2 size={14} /> 朗读历史短文
              </button>
              <button
                type="button"
                onClick={() => setShowHistoryZh((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#475569',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Eye size={13} /> {showHistoryZh ? '收起中文' : '对照中文'}
              </button>
            </div>
          </div>

          <div
            style={{
              fontSize: 16.5,
              lineHeight: 1.75,
              color: '#0f172a',
              fontWeight: 600,
              background: '#ffffff',
              padding: '15px 18px',
              borderRadius: 14,
              border: '1px solid #ccfbf1',
            }}
          >
            {pack.history.excerptEl}
          </div>

          {showHistoryZh && (
            <div
              style={{
                marginTop: 10,
                padding: '12px 14px',
                borderRadius: 12,
                background: '#ffffff',
                border: '1px dashed #99f6e4',
                fontSize: 14,
                color: '#334155',
                lineHeight: 1.6,
              }}
            >
              {pack.history.excerptZh}
            </div>
          )}

          {pack.history.keyTerms.length > 0 && (
            <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#0f766e' }}>
                🔑 本段历史核心词（点击发音并可填入下方答题框）：
              </span>
              {pack.history.keyTerms.map((kt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    speakTextbookWord(kt.el);
                    if (currentQ && !answeredMap[currentQ.id]) {
                      setAnswerInput((prev) => (prev ? `${prev} ${kt.el}` : kt.el));
                    }
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    border: '1px solid #99f6e4',
                    background: '#fff',
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: '#0f766e',
                    cursor: 'pointer',
                  }}
                >
                  🔊 {kt.el}（{kt.zh}）
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Greek Question -> Greek Answer + Detailed Post-Question Explanation Card */}
      {currentQ && (
        <div
          style={{
            padding: '20px 22px',
            borderRadius: 20,
            background: '#ffffff',
            border: '1.5px solid #cbd5e1',
            boxShadow: '0 6px 20px rgba(15, 23, 42, 0.04)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <strong style={{ fontSize: 15, color: '#334155' }}>
              {subTab === 'reading' ? '📘 希腊语阅读问答' : '🏛️ 希腊历史希腊语问答'} · Ερώτηση{' '}
              {activeCursor + 1} / {activeQuestions.length}
            </strong>
            <div style={{ display: 'flex', gap: 6 }}>
              {activeQuestions.map((q, idx) => {
                const st = answeredMap[q.id];
                const isCur = idx === activeCursor;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveCursor(idx)}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 9,
                      border: isCur ? '2px solid #0f172a' : '1px solid #cbd5e1',
                      background: st?.skipped
                        ? '#e2e8f0'
                        : st?.ok
                          ? '#10b981'
                          : st
                            ? '#f97316'
                            : isCur
                              ? '#6d28d9'
                              : '#fff',
                      color: st && !st.skipped ? '#fff' : isCur ? '#fff' : '#475569',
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
          </div>

          {/* Pure Greek Question Prompt */}
          <div
            style={{
              padding: '16px 18px',
              borderRadius: 16,
              background: '#f8fafc',
              border: '1.5px solid #e2e8f0',
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ fontSize: 20, fontWeight: 900, color: '#0f172a', lineHeight: 1.5 }}>
                {currentQ.questionEl}
              </div>
              <button
                type="button"
                onClick={() => speakTextbookWord(currentQ.questionEl)}
                style={{
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '6px 11px',
                  borderRadius: 999,
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#4f46e5',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={14} /> 读题
              </button>
            </div>

            {hintShownMap[currentQ.id] && !currentOutcome && (
              <div
                style={{
                  marginTop: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#fffbeb',
                  border: '1px solid #fcd34d',
                  color: '#92400e',
                  fontSize: 13.5,
                  lineHeight: 1.5,
                }}
              >
                <div><strong>💡 审题提示（中文题意）：</strong>{currentQ.questionZh}</div>
                {currentQ.hintEl && (
                  <div style={{ marginTop: 3 }}>
                    <strong>✍️ 希腊语开头支架：</strong>{currentQ.hintEl}
                  </div>
                )}
              </div>
            )}
          </div>

          {!currentOutcome && (
            <div>
              <textarea
                rows={2}
                placeholder="Γράψε την απάντησή σου στα ελληνικά…（请在此用希腊语词组或完整希腊语句子回答）"
                value={answerInput}
                disabled={gradingOnline}
                onChange={(e) => {
                  setAnswerInput(e.target.value);
                  setRetryMsg(null);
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

              {retryMsg && (
                <div style={{ marginBottom: 10, color: '#b45309', background: '#fffbeb', padding: '9px 12px', borderRadius: 10, border: '1px solid #fde68a', fontSize: 13.5, fontWeight: 700 }}>
                  {retryMsg}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setHintShownMap((m) => ({ ...m, [currentQ.id]: true }))}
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
                    <HelpCircle size={14} /> 审题提示
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReport(currentQ)}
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
                  >
                    <Flag size={13} /> 🚩 一键报错
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveQaOutcome(currentQ.id, { ok: false, skipped: true });
                      if (activeCursor + 1 < activeQuestions.length) {
                        setActiveCursor(activeCursor + 1);
                      }
                    }}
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
                    <SkipForward size={13} /> ⏭️ 跳过此题
                  </button>
                </div>

                <button
                  type="button"
                  disabled={gradingOnline}
                  onClick={() => void handleSubmitGreekQa(currentQ, activeContextPassage)}
                  style={{
                    padding: '12px 26px',
                    borderRadius: 12,
                    border: 'none',
                    background: subTab === 'reading' ? '#6d28d9' : '#0f766e',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 15,
                    cursor: 'pointer',
                  }}
                >
                  {gradingOnline ? '✦ Gemini 正在批改希腊语作答…' : '提交希腊语回答'}
                </button>
              </div>
            </div>
          )}

          {/* 🌟 Deep Structured Explanation Card Shown Immediately After Answering */}
          {currentOutcome && (
            <div>
              {currentOutcome.skipped ? (
                <div style={{ padding: '14px 16px', borderRadius: 14, background: '#f8fafc', border: '1.5px solid #cbd5e1', color: '#475569', fontWeight: 700, fontSize: 14 }}>
                  ⏭️ 本题已跳过。随时可点击下方「重做本题」回来作答并查看完整题目精讲。
                </div>
              ) : (
                <div
                  style={{
                    padding: '18px 20px',
                    borderRadius: 18,
                    background: currentOutcome.ok ? '#ecfdf5' : '#fff7ed',
                    border: `2px solid ${currentOutcome.ok ? '#6ee7b7' : '#fdba74'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 16, color: currentOutcome.ok ? '#065f46' : '#9a3412' }}>
                      {currentOutcome.ok
                        ? '✅ 希腊语作答通过！请仔细看下方题目精讲巩固表达：'
                        : '📖 本题已作答结算 · 重点看下方希腊语审题与答案精讲：'}
                    </strong>
                    <button
                      type="button"
                      onClick={() => speakTextbookWord(currentQ.expectedEl)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '6px 12px',
                        borderRadius: 999,
                        border: '1px solid #10b981',
                        background: '#fff',
                        color: '#047857',
                        fontSize: 12.5,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Volume2 size={14} /> 朗读标准答句
                    </button>
                  </div>

                  {currentOutcome.userText && (
                    <div style={{ fontSize: 13.5, color: '#334155' }}>
                      <strong>你的希腊语作答：</strong>
                      <span style={{ fontWeight: 700 }}>{currentOutcome.userText}</span>
                    </div>
                  )}

                  {currentOutcome.aiFeedback && (
                    <div
                      style={{
                        padding: '10px 14px',
                        borderRadius: 12,
                        background: '#ffffff',
                        border: '1px solid #93c5fd',
                        color: '#1e3a8a',
                        fontSize: 13.5,
                        lineHeight: 1.55,
                      }}
                    >
                      <div><strong>✦ Gemini 专属批改点评：</strong>{currentOutcome.aiFeedback}</div>
                      {currentOutcome.polishedEl && (
                        <div style={{ marginTop: 4, color: '#0f766e', fontWeight: 800 }}>
                          ✨ 润色地道希腊语：{currentOutcome.polishedEl}
                        </div>
                      )}
                    </div>
                  )}

                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 12,
                      background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                      fontSize: 14,
                      color: '#1e293b',
                      lineHeight: 1.6,
                    }}
                  >
                    <div>
                      <strong style={{ color: '#4f46e5' }}>① 题干中文意思：</strong>
                      {currentQ.questionZh}
                    </div>
                    <div>
                      <strong style={{ color: '#047857' }}>② 标准希腊语答案：</strong>
                      <span style={{ fontWeight: 800, fontSize: 15.5, color: '#0f172a' }}>
                        {currentQ.expectedEl}
                      </span>
                    </div>
                    {currentQ.evidenceEl && (
                      <div>
                        <strong style={{ color: '#0284c7' }}>③ 原文线索依据：</strong>
                        <span style={{ fontStyle: 'italic' }}>«{currentQ.evidenceEl}»</span>
                      </div>
                    )}
                    <div style={{ paddingTop: 4, borderTop: '1px dashed #e2e8f0' }}>
                      <strong style={{ color: '#b45309' }}>④ 题目与语法/史实深度讲解：</strong>
                      {currentQ.explanation}
                    </div>
                  </div>

                  {!currentOutcome.ok && !retypedOkMap[currentQ.id] && (
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: 12,
                        background: '#ffffff',
                        border: '2px solid #f59e0b',
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 900, color: '#b45309', marginBottom: 6 }}>
                        ✍️ 错题当场订正：请对照上方「② 标准希腊语答案」亲手敲对一遍，立即解锁下一题！
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          type="text"
                          value={retypeEl}
                          onChange={(e) => setRetypeEl(e.target.value)}
                          placeholder={`请照着输入：${currentQ.expectedEl}`}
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
                              if (isLenientGreekMatch(retypeEl, currentQ.expectedEl, currentQ.acceptEl)) {
                                speakTextbookWord(currentQ.expectedEl);
                                setRetypedOkMap((m) => ({ ...m, [currentQ.id]: true }));
                                setRetypeEl('');
                              }
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (isLenientGreekMatch(retypeEl, currentQ.expectedEl, currentQ.acceptEl)) {
                              speakTextbookWord(currentQ.expectedEl);
                              setRetypedOkMap((m) => ({ ...m, [currentQ.id]: true }));
                              setRetypeEl('');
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
                </div>
              )}

              <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                {currentOutcome.skipped && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateHolidayLog((prev) => {
                        const copy = { ...(prev.readingHistoryAnswered || {}) };
                        delete copy[currentQ.id];
                        return { ...prev, readingHistoryAnswered: copy };
                      })
                    }
                    style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
                  >
                    重做本题
                  </button>
                )}
                {(() => {
                  const locked = Boolean(!currentOutcome.ok && !currentOutcome.skipped && !retypedOkMap[currentQ.id]);
                  return (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        if (activeCursor + 1 < activeQuestions.length) {
                          setActiveCursor(activeCursor + 1);
                        } else if (subTab === 'reading') {
                          setSubTab('history');
                        }
                      }}
                      style={{
                        padding: '10px 22px',
                        borderRadius: 12,
                        border: 'none',
                        background: locked ? '#94a3b8' : subTab === 'reading' ? '#6d28d9' : '#0f766e',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 14.5,
                        cursor: locked ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {locked
                        ? '请先在上方敲对一遍希腊语订正 ↑'
                        : activeCursor + 1 < activeQuestions.length
                          ? '下一道希腊语题 →'
                          : subTab === 'reading'
                            ? '阅读理解完成！进入 🏛️ 希腊历史专题 →'
                            : '✓ 阅读与历史全部作答完毕'}
                    </button>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// PART 2: HolidayPreviewDrillsPanel (Step 3 of Holiday Block 3)
// 下周新课轻预习 + 少许网页非选择预习题（6 题 + 逐题讲解）
// ============================================================================

interface HolidayPreviewDrillsPanelProps {
  todayStr: string;
  sharedState: SharedState;
  holidayLog?: HolidayBlock3Log;
  onUpdateHolidayLog: (updater: (prev: HolidayBlock3Log) => HolidayBlock3Log) => void;
  onSaveVocab: (nextCustomVocab: any[], nextUnitDates: Record<string, string>, addedCount: number) => void;
  onUpdateTextbookPrefs: (nextPrefs: TextbookPreferencesState) => void;
  onSaveCloudCache: (nextCloudCache: Record<string, any>) => void;
  onReportQuestion: (feedbackEntry: any) => void;
}

const PREVIEW_SUBJECT_LIST = ['希腊语 (Γλώσσα)', '历史 (Ιστορία)', '英语/其他'];

export const HolidayPreviewDrillsPanel: React.FC<HolidayPreviewDrillsPanelProps> = ({
  todayStr,
  sharedState,
  holidayLog,
  onUpdateHolidayLog,
  onSaveVocab,
  onUpdateTextbookPrefs,
  onSaveCloudCache,
  onReportQuestion,
}) => {
  const initialTarget = useMemo(
    () => inferHolidayPreviewTarget(sharedState, todayStr),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayStr]
  );

  const [subject, setSubject] = useState(initialTarget.subject);
  const [bookId, setBookId] = useState(initialTarget.bookId);
  const [fromPage, setFromPage] = useState(initialTarget.fromPage);
  const [toPage, setToPage] = useState(initialTarget.toPage);

  const [pack, setPack] = useState<HolidayPreviewPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [inputVal, setInputVal] = useState('');
  const [hintMap, setHintMap] = useState<Record<string, boolean>>({});
  const [triesMap, setTriesMap] = useState<Record<string, number>>({});
  const [retryWarn, setRetryWarn] = useState<string | null>(null);
  const [gradingOnline, setGradingOnline] = useState(false);
  const [addedToast, setAddedToast] = useState<string | null>(null);
  const [pvRetype, setPvRetype] = useState('');
  const [pvRetypedOk, setPvRetypedOk] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPvRetype('');
  }, [cursor]);

  const previewAnswered = holidayLog?.previewAnswered || {};

  const loadPreviewDrills = async (
    bk: string = bookId,
    fp: number = fromPage,
    tp: number = toPage,
    force = false
  ) => {
    if (!bk) return;
    setLoading(true);
    setErr(null);
    try {
      const res = await loadOrGenerateHolidayPreviewPack({
        sharedState,
        bookId: bk,
        fromPage: fp,
        toPage: tp,
        forceRefresh: force,
        onSaveCloudCache,
      });
      setPack(res);
      setCursor(0);
      if (
        holidayLog?.previewSubject !== subject ||
        holidayLog?.previewBookId !== bk ||
        holidayLog?.previewFromPage !== fp ||
        holidayLog?.previewToPage !== tp
      ) {
        onUpdateHolidayLog((prev) => ({
          ...prev,
          previewSubject: subject,
          previewBookId: bk,
          previewFromPage: fp,
          previewToPage: tp,
        }));
      }
    } catch (e: any) {
      setErr(e?.message || '生成下周新课预习探路题失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPreviewDrills(initialTarget.bookId, initialTarget.fromPage, initialTarget.toPage, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayStr]);

  useEffect(() => {
    setInputVal('');
    setRetryWarn(null);
  }, [cursor]);

  const recordPreviewAnswer = (qId: string, record: HolidayItemAnswerRecord, curPack?: HolidayPreviewPack | null) => {
    const p = curPack || pack;
    onUpdateHolidayLog((prev) => {
      const nextMap = {
        ...(prev.previewAnswered || {}),
        [qId]: record,
      };
      const qs = p?.questions || [];
      const previewDone = qs.filter((q) => Boolean(nextMap[q.id])).length;
      const previewCorrect = qs.filter((q) => nextMap[q.id]?.ok && !nextMap[q.id]?.skipped).length;
      return {
        ...prev,
        previewSubject: subject,
        previewBookId: bookId,
        previewFromPage: fromPage,
        previewToPage: toPage,
        previewAnswered: nextMap,
        previewDone,
        previewCorrect,
      };
    });
  };

  const handleAddKeyNewWordsToVocab = () => {
    if (!pack?.keyNewWords?.length) return;
    const existing = sharedState.custom_vocab || [];
    const seen = new Set(existing.map((w: any) => normalizeGreekKey(w?.word_greek || '')));
    let maxId = existing.reduce((acc: number, w: any) => {
      const n = Number(w?.id);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, 90000);
    const unitNum = getWeeklyNoteUnit(todayStr, 200);
    const toAdd: any[] = [];
    for (const kw of pack.keyNewWords) {
      const gr = (kw.lemma || kw.word || '').trim();
      const zh = (kw.chinese || '').trim();
      const norm = normalizeGreekKey(gr);
      if (!gr || !zh || !norm || seen.has(norm)) continue;
      seen.add(norm);
      maxId += 1;
      toAdd.push({
        id: maxId,
        book_id: '今日生词笔记',
        unit: unitNum,
        word_greek: gr,
        word_chinese: zh,
        pronunciation: 'new',
        example_greek: '',
        example_chinese: '',
        note_date: todayStr,
      });
    }
    if (toAdd.length === 0) {
      setAddedToast('这 6 个预习新词已经全部在你的生词库里啦！');
    } else {
      onSaveVocab(
        [...existing, ...toAdd],
        {
          ...(sharedState.unit_study_dates || {}),
          [`今日生词笔记_${unitNum}`]: getMondayDateStr(todayStr),
        },
        toAdd.length
      );
      setAddedToast(`已将 ${toAdd.length} 个下周新课重点词加入艾宾浩斯遗忘曲线词库！`);
    }
    setTimeout(() => setAddedToast(null), 4000);
  };

  const bookMeta = getBookById(bookId);
  const maxPage = bookMeta?.maxPage || 144;
  const currentQ = pack?.questions[cursor] || null;
  const currentOutcome = currentQ ? previewAnswered[currentQ.id] : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 20 }}>
      {/* Target Book & Page Selector */}
      <div
        style={{
          padding: '14px 16px',
          borderRadius: 16,
          background: '#f5f3ff',
          border: '1.5px solid #ddd6fe',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: '#5b21b6' }}>
            下周新课预习范围（已自动往后顺延，可自由调整）：
          </span>
          <select
            value={subject}
            onChange={(e) => {
              const nextSubj = e.target.value;
              setSubject(nextSubj);
              const nextBk =
                getDefaultBookIdForSubject(
                  nextSubj,
                  false,
                  sharedState.textbook_preferences?.selectedBookBySubject
                ) || 'g4-glossa-a';
              setBookId(nextBk);
            }}
            style={{ padding: '7px 10px', borderRadius: 10, border: '1.5px solid #cbd5e1', fontSize: 13.5, fontWeight: 700, background: '#fff' }}
          >
            {PREVIEW_SUBJECT_LIST.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <span style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>第</span>
          <input
            type="number"
            min={1}
            max={maxPage}
            value={fromPage}
            onChange={(e) => {
              const v = Math.max(1, Math.min(maxPage, Number(e.target.value) || 1));
              setFromPage(v);
              if (toPage < v) setToPage(v);
            }}
            style={{ width: 56, padding: '6px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 800, textAlign: 'center' }}
          />
          <span style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>至</span>
          <input
            type="number"
            min={fromPage}
            max={maxPage}
            value={toPage}
            onChange={(e) => {
              const v = Math.max(fromPage, Math.min(maxPage, Number(e.target.value) || fromPage));
              setToPage(v);
            }}
            style={{ width: 56, padding: '6px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 800, textAlign: 'center' }}
          />
          <span style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>页</span>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadPreviewDrills(bookId, fromPage, toPage, true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '8px 14px',
            borderRadius: 10,
            border: 'none',
            background: '#6d28d9',
            color: '#fff',
            fontWeight: 800,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          <RotateCw size={13} /> 按此页生成预习题
        </button>
      </div>

      {/* Embedded Interactive Textbook Viewer so Leon can browse upcoming pages & tap unfamiliar words */}
      <InteractiveTextbookViewer
        mode="preview"
        subject={subject}
        explicitBookId={bookId}
        fromPage={fromPage}
        toPage={toPage}
        todayStr={todayStr}
        customVocab={sharedState.custom_vocab || []}
        unitStudyDates={sharedState.unit_study_dates || {}}
        textbookPrefs={sharedState.textbook_preferences}
        onSelectBookId={(bkId) => {
          if (bkId) {
            setBookId(bkId);
            void loadPreviewDrills(bkId, fromPage, toPage, false);
          }
        }}
        onSaveVocab={onSaveVocab}
        onUpdateTextbookPrefs={onUpdateTextbookPrefs}
      />

      {/* Preview Hook + 6 Web Preview Drills */}
      {loading && (
        <div style={{ padding: '24px 18px', borderRadius: 18, background: '#faf8ff', border: '1.5px solid #ddd6fe', textAlign: 'center' }}>
          <Loader2 size={26} color="#6d28d9" style={{ animation: 'spin 1s linear infinite', marginBottom: 6 }} />
          <div style={{ fontSize: 15, fontWeight: 800, color: '#5b21b6' }}>
            正在基于第 {fromPage}–{toPage} 页新课原文生成预习导读与 6 道探路题…
          </div>
        </div>
      )}

      {err && !loading && (
        <div style={{ padding: 16, borderRadius: 14, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontWeight: 700 }}>
          ⚠️ {err}
        </div>
      )}

      {pack && !loading && (
        <div
          style={{
            padding: '20px 22px',
            borderRadius: 20,
            background: '#ffffff',
            border: '1.5px solid #ddd6fe',
            boxShadow: '0 6px 20px rgba(109, 40, 217, 0.05)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GeminiBadge size="sm" />
              <strong style={{ fontSize: 16.5, color: '#4c1d95' }}>
                下周新课 30 秒剧透 &amp; 少许网页预习题（零选择题 · 做完即讲）
              </strong>
            </div>
            <button
              type="button"
              onClick={handleAddKeyNewWordsToVocab}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 12px',
                borderRadius: 999,
                border: '1px solid #a78bfa',
                background: '#f5f3ff',
                color: '#5b21b6',
                fontSize: 12.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> 一键把 6 个预习核心词收入词库
            </button>
          </div>

          {addedToast && (
            <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 10, background: '#ecfdf5', color: '#047857', fontSize: 13, fontWeight: 700 }}>
              ✓ {addedToast}
            </div>
          )}

          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#faf8ff', border: '1px solid #ede9fe', fontSize: 14.5, color: '#1e293b', lineHeight: 1.6, marginBottom: 14 }}>
            <strong>🎬 新课导读：</strong>{pack.storyHook}
          </div>

          {pack.keyNewWords.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8, marginBottom: 18 }}>
              {pack.keyNewWords.map((kw, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => speakTextbookWord(kw.word)}
                  style={{
                    textAlign: 'left',
                    padding: '9px 12px',
                    borderRadius: 12,
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 14.5, fontWeight: 900, color: '#4c1d95' }}>
                    🔊 {kw.word} <span style={{ fontWeight: 700, color: '#0f766e' }}>={kw.chinese}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{kw.note}</div>
                </button>
              ))}
            </div>
          )}

          {/* 6 Preview Questions */}
          {currentQ && (
            <div style={{ borderTop: '1.5px solid #f1f5f9', paddingTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                <strong style={{ fontSize: 15, color: '#0f172a' }}>
                  🧭 预习探路题 {cursor + 1} / {pack.questions.length}
                </strong>
                <div style={{ display: 'flex', gap: 6 }}>
                  {pack.questions.map((q, idx) => {
                    const st = previewAnswered[q.id];
                    const isCur = idx === cursor;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCursor(idx)}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          border: isCur ? '2px solid #0f172a' : '1px solid #cbd5e1',
                          background: st?.skipped
                            ? '#e2e8f0'
                            : st?.ok
                              ? '#10b981'
                              : st
                                ? '#f97316'
                                : isCur
                                  ? '#6d28d9'
                                  : '#fff',
                          color: st && !st.skipped ? '#fff' : isCur ? '#fff' : '#475569',
                          fontWeight: 800,
                          fontSize: 12.5,
                          cursor: 'pointer',
                        }}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ padding: '15px 18px', borderRadius: 14, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 12 }}>
                <div style={{ fontSize: 18.5, fontWeight: 900, color: '#0f172a', lineHeight: 1.5 }}>
                  {currentQ.prompt}
                </div>
                {currentQ.subPrompt && (
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#475569', marginTop: 6 }}>
                    {currentQ.subPrompt}
                  </div>
                )}
                {hintMap[currentQ.id] && !currentOutcome && (
                  <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: '#b45309' }}>
                    💡 提示：{currentQ.hint}
                  </div>
                )}
              </div>

              {!currentOutcome && (
                <div>
                  {currentQ.answerLang === 'bool' ? (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
                      <button
                        type="button"
                        onClick={() =>
                          recordPreviewAnswer(currentQ.id, {
                            ok: currentQ.isTrue === true,
                            userText: 'Σωστό (对)',
                          })
                        }
                        style={{
                          padding: '13px 16px',
                          borderRadius: 12,
                          border: '2px solid #10b981',
                          background: '#ecfdf5',
                          color: '#047857',
                          fontWeight: 900,
                          fontSize: 16,
                          cursor: 'pointer',
                        }}
                      >
                        ✓ Σωστό（正确）
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          recordPreviewAnswer(currentQ.id, {
                            ok: currentQ.isTrue === false,
                            userText: 'Λάθος (错)',
                          })
                        }
                        style={{
                          padding: '13px 16px',
                          borderRadius: 12,
                          border: '2px solid #ef4444',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontWeight: 900,
                          fontSize: 16,
                          cursor: 'pointer',
                        }}
                      >
                        ✕ Λάθος（错误）
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        placeholder={
                          currentQ.answerLang === 'zh'
                            ? '请输入中文意思…'
                            : '请结合上方新课文用希腊语作答…'
                        }
                        value={inputVal}
                        disabled={gradingOnline}
                        onChange={(e) => {
                          setInputVal(e.target.value);
                          setRetryWarn(null);
                        }}
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '12px 14px',
                          borderRadius: 12,
                          border: '2px solid #cbd5e1',
                          fontSize: 15.5,
                          fontWeight: 700,
                          marginBottom: 10,
                        }}
                      />
                      {retryWarn && (
                        <div style={{ marginBottom: 10, fontSize: 13.5, fontWeight: 700, color: '#d97706' }}>
                          {retryWarn}
                        </div>
                      )}
                    </>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setHintMap((m) => ({ ...m, [currentQ.id]: true }))}
                        style={{ padding: '7px 12px', borderRadius: 10, border: '1px solid #fcd34d', background: '#fffbeb', color: '#b45309', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        💡 提示
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const note = window.prompt('报告题目问题给爸妈后台（不泄答案）：', '');
                          if (note === null) return;
                          onReportQuestion(
                            buildHolidayFeedbackEntry({
                              questionId: `holiday_pv_${currentQ.id}`,
                              greek: currentQ.prompt,
                              expected: currentQ.expected,
                              userTyped: inputVal,
                              note: note.trim() || '假日预习题报错',
                            })
                          );
                        }}
                        style={{ padding: '7px 12px', borderRadius: 10, border: '1px solid #fecaca', background: '#fff1f2', color: '#be123c', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        🚩 一键报错
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          recordPreviewAnswer(currentQ.id, { ok: false, skipped: true });
                          if (cursor + 1 < pack.questions.length) setCursor(cursor + 1);
                        }}
                        style={{ padding: '7px 12px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#475569', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                      >
                        ⏭️ 跳过此题
                      </button>
                    </div>

                    {currentQ.answerLang !== 'bool' && (
                      <button
                        type="button"
                        disabled={gradingOnline}
                        onClick={async () => {
                          const lang = currentQ.answerLang === 'zh' ? 'zh' : 'el';
                          const check = validateSeriousAttempt(inputVal, lang, currentQ.expected);
                          if (!check.ok) {
                            setRetryWarn(check.reason);
                            return;
                          }
                          const ok =
                            lang === 'zh'
                              ? isLenientChineseMatch(inputVal, currentQ.expected, currentQ.accept)
                              : isLenientGreekMatch(inputVal, currentQ.expected, currentQ.accept);
                          if (ok) {
                            if (lang === 'el') speakTextbookWord(currentQ.expected);
                            recordPreviewAnswer(currentQ.id, { ok: true, userText: inputVal.trim() });
                            return;
                          }
                          if (lang === 'zh') {
                            setGradingOnline(true);
                            const aiZh = await judgeSemanticTranslationOnline({
                              direction: 'gr_to_zh',
                              sourceText: currentQ.prompt,
                              expectedTarget: currentQ.expected,
                              studentAnswer: inputVal.trim(),
                            });
                            setGradingOnline(false);
                            if (!aiZh) {
                              setRetryWarn(AI_NO_RESPONSE_MSG);
                              return;
                            }
                            if (aiZh?.equivalent) {
                              recordPreviewAnswer(currentQ.id, {
                                ok: true,
                                userText: inputVal.trim(),
                                aiFeedback: aiZh.reasonZh || undefined,
                              });
                              return;
                            }
                          }
                          if (lang === 'el' && currentQ.qType === 'greek_qa') {
                            setGradingOnline(true);
                            const ai = await gradeGreekAnswerOnline({
                              contextText: pack.storyHook,
                              questionEl: currentQ.prompt,
                              questionZh: currentQ.subPrompt,
                              expectedEl: currentQ.expected,
                              studentAnswer: inputVal.trim(),
                            });
                            setGradingOnline(false);
                            if (!ai) {
                              setRetryWarn(AI_NO_RESPONSE_MSG);
                              return;
                            }
                            if (ai?.isAcceptable) {
                              recordPreviewAnswer(currentQ.id, {
                                ok: true,
                                userText: inputVal.trim(),
                                aiFeedback: ai.feedbackZh,
                                polishedEl: ai.polishedEl,
                              });
                              return;
                            }
                          }
                          const t = triesMap[currentQ.id] || 0;
                          if (t === 0) {
                            setTriesMap((m) => ({ ...m, [currentQ.id]: 1 }));
                            setHintMap((m) => ({ ...m, [currentQ.id]: true }));
                            setRetryWarn('去上方展开的电子课本或生词卡里再核对一下，看提示再试一次！');
                          } else {
                            recordPreviewAnswer(currentQ.id, { ok: false, userText: inputVal.trim() });
                          }
                        }}
                        style={{
                          padding: '10px 22px',
                          borderRadius: 12,
                          border: 'none',
                          background: '#6d28d9',
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 14.5,
                          cursor: 'pointer',
                        }}
                      >
                        {gradingOnline ? '✦ 批改中…' : '提交预习回答'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {currentOutcome && (
                <div style={{ marginTop: 12 }}>
                  {currentOutcome.skipped ? (
                    <div style={{ padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1px solid #cbd5e1', fontSize: 13.5, fontWeight: 700, color: '#475569' }}>
                      ⏭️ 本题已跳过。
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: '14px 16px',
                        borderRadius: 14,
                        background: currentOutcome.ok ? '#ecfdf5' : '#fff7ed',
                        border: `1.5px solid ${currentOutcome.ok ? '#6ee7b7' : '#fdba74'}`,
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: 14.5, color: currentOutcome.ok ? '#047857' : '#c2410c', marginBottom: 4 }}>
                        {currentOutcome.ok ? '✅ 预习探路答对啦！' : '📌 参考答案与预习讲解：'}{' '}
                        <span style={{ color: '#0f172a' }}>
                          {currentQ.answerLang === 'bool'
                            ? currentQ.isTrue
                              ? 'Σωστό（正确）'
                              : 'Λάθος（错误）'
                            : currentQ.expected}
                        </span>
                      </div>
                      <div style={{ fontSize: 13.5, color: '#334155', lineHeight: 1.6 }}>
                        <strong>📖 题目讲解：</strong>{currentQ.explanation}
                      </div>

                      {!currentOutcome.ok &&
                        currentQ.answerLang !== 'bool' &&
                        !pvRetypedOk[currentQ.id] && (
                          <div
                            style={{
                              marginTop: 10,
                              padding: '10px 12px',
                              borderRadius: 10,
                              background: '#fff',
                              border: '2px solid #f59e0b',
                            }}
                          >
                            <div style={{ fontSize: 12.5, fontWeight: 900, color: '#b45309', marginBottom: 6 }}>
                              ✍️ 错题当场订正：请照着上方正确答案「{currentQ.expected}」输入一遍解锁下一题！
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <input
                                type="text"
                                value={pvRetype}
                                onChange={(e) => setPvRetype(e.target.value)}
                                placeholder={`请输入：${currentQ.expected}`}
                                style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1.5px solid #fcd34d', fontWeight: 700 }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const ok =
                                      currentQ.answerLang === 'zh'
                                        ? isLenientChineseMatch(pvRetype, currentQ.expected, currentQ.accept)
                                        : isLenientGreekMatch(pvRetype, currentQ.expected, currentQ.accept);
                                    if (ok) {
                                      setPvRetypedOk((m) => ({ ...m, [currentQ.id]: true }));
                                      setPvRetype('');
                                    }
                                  }
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const ok =
                                    currentQ.answerLang === 'zh'
                                      ? isLenientChineseMatch(pvRetype, currentQ.expected, currentQ.accept)
                                      : isLenientGreekMatch(pvRetype, currentQ.expected, currentQ.accept);
                                  if (ok) {
                                    setPvRetypedOk((m) => ({ ...m, [currentQ.id]: true }));
                                    setPvRetype('');
                                  }
                                }}
                                style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#d97706', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
                              >
                                确认订正
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {cursor + 1 < pack.questions.length ? (
                    <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
                      {(() => {
                        const locked = Boolean(
                          !currentOutcome.ok &&
                            !currentOutcome.skipped &&
                            currentQ.answerLang !== 'bool' &&
                            !pvRetypedOk[currentQ.id]
                        );
                        return (
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => setCursor(cursor + 1)}
                            style={{
                              padding: '9px 20px',
                              borderRadius: 10,
                              border: 'none',
                              background: locked ? '#94a3b8' : '#6d28d9',
                              color: '#fff',
                              fontWeight: 800,
                              cursor: locked ? 'not-allowed' : 'pointer',
                            }}
                          >
                            {locked ? '请先在上方输入订正 ↑' : '下一道预习题 →'}
                          </button>
                        );
                      })()}
                    </div>
                  ) : (
                    <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 12, background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46', fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <CheckCircle2 size={18} color="#10b981" />
                      下周新课预习探路已完成！点下方右下角大按钮进入「系统统筹超前先测后教充能池」继续挑战！
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
