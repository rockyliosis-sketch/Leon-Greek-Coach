import React, { useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Loader2, Trophy, Volume2 } from 'lucide-react';
import {
  compactAdaptiveMasteryState,
  type AdaptiveMasteryState,
  type AnswerLogEntry,
  type SharedState,
  type TextbookPreferencesState,
} from '../dbService';
import { LiveAccuracyBar } from './LiveAccuracyBar';
import { normalizeGreekKey } from '../lib/dailyMissionHelpers';
import { ensureAdaptiveMasteryState, gradeMasteryAnswer } from '../lib/adaptiveMasteryService';
import {
  extractG4SchoolAnchors,
  getAllIndexedSections,
  getEffectiveSectionProgress,
  loadSectionQuestions,
  pickActiveG4Section,
} from '../lib/tieredGraduationEngine';
import type { StaticWorkbookQuestion } from '../lib/staticWorkbookBankLoader';
import { getBookById, speakTextbookWord } from '../lib/textbookService';
import { InteractiveTextbookViewer } from './InteractiveTextbookViewer';

interface G4GlossaWarmupPanelProps {
  todayStr: string;
  sharedState: SharedState;
  onSaveVocab: (
    nextCustomVocab: any[],
    nextUnitDates: Record<string, string>,
    addedCount: number
  ) => void;
  onUpdateTextbookPrefs: (nextPrefs: TextbookPreferencesState) => void;
  onLockFirstAttempt?: (
    nextMasteryState: AdaptiveMasteryState,
    newLogEntries: AnswerLogEntry[]
  ) => void;
  onPassWarmup: (
    nextMasteryState: AdaptiveMasteryState,
    passedSectionId: string,
    newLogEntries?: AnswerLogEntry[]
  ) => void;
}

export const G4GlossaWarmupPanel: React.FC<G4GlossaWarmupPanelProps> = ({
  todayStr,
  sharedState,
  onSaveVocab,
  onUpdateTextbookPrefs,
  onLockFirstAttempt,
  onPassWarmup,
}) => {
  const mastery = useMemo(
    () => ensureAdaptiveMasteryState(sharedState, todayStr),
    [sharedState, todayStr]
  );

  const passedTodaySectionId = mastery.g4DailyWarmupByDate?.[todayStr] || null;
  const lockedTodayWarmup = mastery.g4WarmupLockedByDate?.[todayStr] || null;

  const targetSec = useMemo(() => {
    const g4GlossaSecs = getAllIndexedSections({ grade: 4, subject: 'glossa' });
    const pinnedSecId = passedTodaySectionId || lockedTodayWarmup?.sectionId;
    if (pinnedSecId) {
      const found = g4GlossaSecs.find((s) => s.sectionId === pinnedSecId);
      if (found) return found;
    }
    const anchors = extractG4SchoolAnchors(sharedState);
    return pickActiveG4Section(mastery, todayStr, 'glossa', anchors) || g4GlossaSecs[0];
  }, [mastery, todayStr, passedTodaySectionId, lockedTodayWarmup?.sectionId, sharedState]);

  const tbBook = targetSec ? getBookById(targetSec.tbBookId) : null;
  const wbBook = targetSec ? getBookById(targetSec.bookId) : null;

  const [warmupQs, setWarmupQs] = useState<StaticWorkbookQuestion[]>([]);
  const [keyTerms, setKeyTerms] = useState<Array<{ el: string; zh: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [choiceAns, setChoiceAns] = useState<Record<string, number>>({});
  const [textAns, setTextAns] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [bookExpanded, setBookExpanded] = useState(true);
  const [addedTerms, setAddedTerms] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!targetSec) return;
    let cancelled = false;
    setLoading(true);
    void loadSectionQuestions(targetSec.sectionId)
      .then((res) => {
        if (cancelled || !res) return;
        // 挑 6 道代表性题目（优先 Base 选择题，再补 Base 其他题与 Extension，确保稳定 6 题独立参与正确率连击）
        const choiceBase = res.baseQs.filter((q) => q.qType === 'choice');
        const otherBase = res.baseQs.filter((q) => q.qType !== 'choice');
        const extFallback = res.extQs.filter((q) => q.qType === 'choice');
        setWarmupQs([...choiceBase, ...otherBase, ...extFallback, ...res.extQs].slice(0, 6));
        setKeyTerms(res.allKeyTerms.slice(0, 12));
        setChoiceAns({});
        setTextAns({});
        setResults({});
        setSubmitted(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [targetSec?.sectionId]);

  const handleAddTerm = (kt: { el: string; zh: string }) => {
    const norm = normalizeGreekKey(kt.el);
    if (!norm) return;
    const cur = sharedState.custom_vocab || [];
    if (
      addedTerms.has(norm) ||
      cur.some((w: any) => normalizeGreekKey(String(w?.word_greek || '')) === norm)
    ) {
      setAddedTerms((prev) => new Set(prev).add(norm));
      return;
    }
    const maxId = cur.reduce((m: number, w: any) => Math.max(m, Number(w?.id) || 0), 90000);
    const nextItem = {
      id: maxId + 1,
      word_greek: kt.el,
      word_chinese: kt.zh,
      book_id: '今日生词笔记',
      source: 'g4_step1_warmup',
      note_date: todayStr,
    };
    setAddedTerms((prev) => new Set(prev).add(norm));
    onSaveVocab([...cur, nextItem], sharedState.unit_study_dates || {}, 1);
  };

  const handleCheckAll = async () => {
    if (!targetSec || warmupQs.length === 0 || passedTodaySectionId) return;
    const nextRes: Record<string, boolean> = {};
    let correctCnt = 0;
    const nowMs = Date.now();
    const warmupLogs: AnswerLogEntry[] = [];
    for (let i = 0; i < warmupQs.length; i++) {
      const q = warmupQs[i];
      const graded = await gradeMasteryAnswer({
        qType: q.qType,
        userAnswer: textAns[q.id] || '',
        choiceIndex: choiceAns[q.id],
        options: q.options,
        answerIndex: q.answerIndex,
        expectedAnswer: q.expectedAnswer,
        acceptableAnswers: q.acceptableAnswers,
        promptEl: q.promptEl,
        promptZh: q.promptZh,
        cloudAltMap: sharedState.alternative_translations,
      });
      nextRes[q.id] = graded.ok;
      if (graded.ok) correctCnt += 1;
      warmupLogs.push({
        d: todayStr,
        m: 'g4_warmup',
        q: String(q.id).slice(0, 40),
        ok: graded.ok,
        h: false,
        ms: 8000,
        t: nowMs + i,
        bookCode: `${targetSec.bookId}:p${targetSec.fromPage}-${targetSec.toPage}`,
      });
    }
    setResults(nextRes);
    setSubmitted(true);

    const isFirstSubmitToday = !lockedTodayWarmup;
    const nextLockedMap = isFirstSubmitToday
      ? {
          ...(mastery.g4WarmupLockedByDate || {}),
          [todayStr]: {
            sectionId: targetSec.sectionId,
            total: warmupQs.length,
            firstTryCorrect: correctCnt,
            loggedAt: nowMs,
          },
        }
      : mastery.g4WarmupLockedByDate;

    const passedRatio = warmupQs.length > 0 ? correctCnt / warmupQs.length : 0;
    if (passedRatio >= 0.75) {
      const secProg = getEffectiveSectionProgress(mastery, targetSec, todayStr);
      const passedIds = warmupQs.filter((q) => nextRes[q.id]).map((q) => q.id);
      const mergedOk = Array.from(new Set([...(secProg.okIds || []), ...passedIds]));
      const nextSections = {
        ...(mastery.tieredSections || {}),
        [targetSec.sectionId]: {
          ...secProg,
          preReadDone: true,
          okIds: mergedOk,
          updatedAt: todayStr,
        },
      };
      const nextWarmupMap = {
        ...(mastery.g4DailyWarmupByDate || {}),
        [todayStr]: targetSec.sectionId,
      };
      const nextState = compactAdaptiveMasteryState({
        ...mastery,
        tieredSections: nextSections,
        g4DailyWarmupByDate: nextWarmupMap,
        g4WarmupLockedByDate: nextLockedMap,
        updatedAt: todayStr,
      });
      // 仅首次提交将 6 题首答成绩写入 answer_log，订正过关绝不重复灌水！
      onPassWarmup(nextState, targetSec.sectionId, isFirstSubmitToday ? warmupLogs : []);
    } else if (isFirstSubmitToday && onLockFirstAttempt) {
      // 首次提交未满 75% 时也立即锁账首答成绩进 answer_log，杜绝看解析改答案刷 100%！
      const nextState = compactAdaptiveMasteryState({
        ...mastery,
        g4WarmupLockedByDate: nextLockedMap,
        updatedAt: todayStr,
      });
      onLockFirstAttempt(nextState, warmupLogs);
    }
  };

  if (!targetSec) return null;

  const isPassed = Boolean(passedTodaySectionId);

  return (
    <div
      style={{
        borderRadius: 18,
        border: isPassed ? '2px solid #10b981' : '2px solid #8b5cf6',
        background: isPassed ? '#f0fdf4' : '#faf5ff',
        padding: '16px 18px',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 900, color: isPassed ? '#065f46' : '#4c1d95' }}>
            {isPassed ? <Trophy size={19} color="#059669" /> : <Award size={19} color="#7c3aed" />}
            <span>
              {isPassed
                ? `🎉 今日四年级前沿课文热身已通关：《${targetSec.unitTitle}》`
                : `📖 四年级《希腊语》前沿单元认词 & 6 题热身闯关：《${targetSec.unitTitle}》`}
            </span>
          </div>
          <div style={{ fontSize: 13, color: '#475569', marginTop: 4, fontWeight: 600 }}>
            对应课本：《{tbBook?.shortTitle || targetSec.tbBookId}》P.{targetSec.tbFrom}–{targetSec.tbTo} · 配套练习册：《{wbBook?.shortTitle || targetSec.bookId}》P.{targetSec.fromPage}–{targetSec.toPage}（与 Step 4 超前进度 100% 联动不重复！）
          </div>
        </div>

        <button
          type="button"
          onClick={() => setBookExpanded((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '6px 12px',
            borderRadius: 10,
            border: '1.5px solid #7c3aed',
            background: '#fff',
            color: '#6d28d9',
            fontWeight: 800,
            fontSize: 12.5,
            cursor: 'pointer',
          }}
        >
          <BookOpen size={14} />
          {bookExpanded ? '收起四年级电子课本' : '展开四年级电子课本'}
          {bookExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {/* 本节重点词汇速览 + 一键加入生词库 */}
      {keyTerms.length > 0 && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 12,
            background: '#ffffff',
            border: '1px solid #ddd6fe',
            marginBottom: 12,
          }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 800, color: '#5b21b6', marginBottom: 6 }}>
            🔑 本课重点词抢先认（点选发音，陌生词点「+ 入生词库」直接进每日 3 次背词与 Practice）：
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
            {keyTerms.map((kt, idx) => {
              const norm = normalizeGreekKey(kt.el);
              const inVocab =
                addedTerms.has(norm) ||
                (sharedState.custom_vocab || []).some(
                  (w: any) => normalizeGreekKey(String(w?.word_greek || '')) === norm
                );
              return (
                <span
                  key={`${kt.el}_${idx}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 9px',
                    borderRadius: 999,
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                    fontSize: 12,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => speakTextbookWord(kt.el, false)}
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
                    <span style={{ color: '#475569' }}>= {kt.zh}</span>
                  </button>
                  <button
                    type="button"
                    disabled={inVocab}
                    onClick={() => handleAddTerm(kt)}
                    style={{
                      padding: '1px 6px',
                      borderRadius: 999,
                      border: 'none',
                      background: inVocab ? '#dcfce7' : '#ede9fe',
                      color: inVocab ? '#166534' : '#6d28d9',
                      fontSize: 11,
                      fontWeight: 800,
                      cursor: inVocab ? 'default' : 'pointer',
                    }}
                  >
                    {inVocab ? '✓' : '+ 入库'}
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {bookExpanded && tbBook && (
        <div style={{ marginBottom: 14 }}>
          <InteractiveTextbookViewer
            mode="preview"
            subject={tbBook.subject}
            isWorkbook={false}
            explicitBookId={tbBook.id}
            fromPage={targetSec.tbFrom}
            toPage={targetSec.tbTo}
            todayStr={todayStr}
            customVocab={sharedState.custom_vocab || []}
            unitStudyDates={sharedState.unit_study_dates || {}}
            textbookPrefs={sharedState.textbook_preferences}
            onSaveVocab={onSaveVocab}
            onUpdateTextbookPrefs={onUpdateTextbookPrefs}
          />
        </div>
      )}

      {/* 3 道四年级静态题库 Base 必过热身题 */}
      <div
        style={{
          padding: '14px 16px',
          borderRadius: 14,
          background: '#ffffff',
          border: '1.5px solid #ddd6fe',
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 900, color: '#4c1d95', marginBottom: 10 }}>
          ⚡ 6 道本课基石热身题（首次核验即锁定正确率入账，≥75% 自动解锁下一步并同步计入 Step 4 进度！）
        </div>

        {loading ? (
          <div style={{ padding: 16, textAlign: 'center', color: '#64748b' }}>
            <Loader2 size={20} /> 正在加载本课热身题…
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {warmupQs.map((q, qIdx) => {
              const qOk = results[q.id];
              return (
                <div
                  key={q.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 12,
                    background:
                      submitted && qOk === true
                        ? '#f0fdf4'
                        : submitted && qOk === false
                          ? '#fff7ed'
                          : '#f8fafc',
                    border:
                      submitted && qOk === true
                        ? '1.5px solid #86efac'
                        : submitted && qOk === false
                          ? '1.5px solid #fdba74'
                          : '1px solid #e2e8f0',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 14.5, color: '#0f172a', marginBottom: 4 }}>
                    {qIdx + 1}. {q.promptEl}
                  </div>
                  <div style={{ fontSize: 13, color: '#475569', marginBottom: 8 }}>{q.promptZh}</div>

                  {q.qType === 'choice' ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
                      {q.options.map((opt, idx) => {
                        const selected = choiceAns[q.id] === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={isPassed}
                            onClick={() => !isPassed && setChoiceAns((prev) => ({ ...prev, [q.id]: idx }))}
                            style={{
                              textAlign: 'left',
                              padding: '8px 11px',
                              borderRadius: 9,
                              border: selected ? '2px solid #7c3aed' : '1px solid #cbd5e1',
                              background: selected ? '#ede9fe' : '#fff',
                              fontWeight: 700,
                              fontSize: 13.5,
                              cursor: isPassed ? 'default' : 'pointer',
                              opacity: isPassed ? 0.85 : 1,
                            }}
                          >
                            {String.fromCharCode(65 + idx)}. {opt}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <input
                      type="text"
                      disabled={isPassed}
                      value={textAns[q.id] || ''}
                      onChange={(e) => !isPassed && setTextAns((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder={isPassed ? '今日热身已通关并锁定' : '输入你的答案…'}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '9px 12px',
                        borderRadius: 9,
                        border: '1.5px solid #cbd5e1',
                        fontSize: 14,
                        fontWeight: 700,
                        background: isPassed ? '#f1f5f9' : '#fff',
                      }}
                    />
                  )}

                  {submitted && qOk === false && (
                    <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: '#ffedd5', color: '#9a3412', fontSize: 12.5, lineHeight: 1.5 }}>
                      <strong>📖 讲解提示：</strong>
                      {q.explanation.coreRuleZh} · {q.explanation.stepByStepZh}（请对照解析订正后解锁下一步；首答正确率已锁定入账）
                    </div>
                  )}
                  {submitted && qOk === true && (
                    <div style={{ marginTop: 6, color: '#047857', fontSize: 12.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <CheckCircle2 size={14} /> 答对啦！{q.explanation.coreRuleZh}
                    </div>
                  )}
                </div>
              );
            })}

            <LiveAccuracyBar
              label="四年级课文热身"
              correct={
                lockedTodayWarmup
                  ? lockedTodayWarmup.firstTryCorrect
                  : Object.values(results).filter(Boolean).length
              }
              total={
                lockedTodayWarmup
                  ? lockedTodayWarmup.total
                  : submitted
                    ? warmupQs.length
                    : 0
              }
              targetPct={75}
              minRequired={6}
              goalTarget={warmupQs.length}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
              <button
                type="button"
                disabled={isPassed}
                onClick={() => void handleCheckAll()}
                style={{
                  padding: '10px 22px',
                  borderRadius: 11,
                  border: isPassed ? '1.5px solid #86efac' : 'none',
                  background: isPassed ? '#ecfdf5' : '#7c3aed',
                  color: isPassed ? '#065f46' : '#fff',
                  fontWeight: 800,
                  fontSize: 14,
                  cursor: isPassed ? 'default' : 'pointer',
                }}
              >
                {isPassed
                  ? lockedTodayWarmup
                    ? `🔒 今日热身已通关锁账（首答 ${lockedTodayWarmup.firstTryCorrect}/${lockedTodayWarmup.total}）`
                    : '🔒 今日四年级热身已通关锁账'
                  : lockedTodayWarmup
                    ? '订正错题并解锁下一步（首答成绩已锁）→'
                    : '核验 6 道热身题并解锁下一步 →'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
