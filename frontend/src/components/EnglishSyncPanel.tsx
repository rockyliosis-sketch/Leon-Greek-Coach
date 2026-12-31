import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Flag, SkipForward } from 'lucide-react';
import { compactAdaptiveMasteryState, type AdaptiveMasteryState, type AnswerLogEntry, type SharedState } from '../dbService';
import { ensureAdaptiveMasteryState, gradeMasteryAnswer } from '../lib/adaptiveMasteryService';
import { AI_NO_RESPONSE_MSG, AI_NO_RESPONSE_WRITE_MSG, gradeEnglishSentenceOnline, validateSeriousAttempt } from '../lib/holidayService';
import { LEVEL_LABEL } from '../lib/difficulty';
import { upsertTutorItem, type RemedyResult } from '../lib/remedy';
import {
  EN_COUNT,
  bumpTries,
  currentSlot,
  englishNeed,
  englishOf,
  facesOf,
  leaveSlot,
  loadEnglishPool,
  planEnglish,
  settleFirst,
  settleRemedy,
  slotCleared,
  startDay,
  type EnglishSyncState,
  type EnKind,
  type EnQuestion,
  type EnWhere,
} from '../lib/englishSync';
import { ListenButton, RemedyCoach, clearRemedyProgress } from './RemedyCoach';

interface EnglishSyncPanelProps {
  where: EnWhere;
  todayStr: string;
  sharedState: SharedState;
  onPersist: (next: AdaptiveMasteryState, logs: AnswerLogEntry[]) => void;
  onReport: (entry: any) => void;
  /** 题库取不到时不能卡住孩子 */
  onUnavailable: (unavailable: boolean) => void;
}

const KIND_ZH: Record<EnKind, string> = { review: '复习', listen: '听力', main: '课本练习', read: '短阅读', write: '写一句话' };
const PINK = '#be185d';
/** 写句题改过几次后给出参考改法 */
const SHOW_POLISHED_AFTER = 2;

const mainBtn = (off: boolean): React.CSSProperties => ({
  padding: '11px 24px', minHeight: 44, borderRadius: 12, border: 'none', background: off ? '#94a3b8' : PINK,
  color: '#fff', fontWeight: 800, fontSize: 15, cursor: off ? 'not-allowed' : 'pointer',
});
const quietBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', minHeight: 40, borderRadius: 10,
  border: '1px solid #cbd5e1', background: '#f8fafc', color: '#475569', fontSize: 13, fontWeight: 700, cursor: 'pointer',
};

const sameSentence = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[’‘´`]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return n(a) === n(b);
};

/** 学校英语 6 题：上学日在区块一，假日在区块三 */
export const EnglishSyncPanel: React.FC<EnglishSyncPanelProps> = ({ where, todayStr, sharedState, onPersist, onReport, onUnavailable }) => {
  const [pool, setPool] = useState<EnQuestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [warn, setWarn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [plays, setPlays] = useState(0);
  const [peeked, setPeeked] = useState(false);
  const [aiDown, setAiDown] = useState(false);
  /** 刚做对、还没点「下一题」的那道 */
  const [justOk, setJustOk] = useState<{ id: string; note?: string } | null>(null);
  const [writeNote, setWriteNote] = useState<{ id: string; feedback: string; polished?: string } | null>(null);
  const startRef = useRef(Date.now());
  const stateRef = useRef(sharedState);
  stateRef.current = sharedState;

  const load = () => {
    setFailed(false);
    void loadEnglishPool().then((p) => {
      setPool(p);
      setFailed(!p);
      onUnavailable(!p);
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  const need = englishNeed(sharedState, todayStr, where, pool || []);
  const en = englishOf(sharedState.adaptive_mastery_state);
  const day = en.days[todayStr];
  const byId = useMemo(() => new Map((pool || []).map((q) => [q.id, q])), [pool]);

  const slot = day && (justOk ? day.slots.find((s) => s.id === justOk.id) : currentSlot(day));
  const q = slot ? byId.get(slot.id) : undefined;
  const faces = useMemo(() => (q ? facesOf(q, { chk: slot?.chk, alt: slot?.alt }) : null), [q, slot?.chk, slot?.alt]);
  const siblings = useMemo(() => (q ? (pool || []).filter((x) => x.sec === q.sec && x.id !== q.id && (x.kind === 'main' || x.kind === 'read')) : []), [q, pool]);

  useEffect(() => {
    setChoice(null);
    setText('');
    setWarn(null);
    setPlays(0);
    setPeeked(false);
    setAiDown(false);
    startRef.current = Date.now();
  }, [slot?.id]);

  if (!need.need) return null;

  const persist = (next: EnglishSyncState, logs: AnswerLogEntry[], extra: Partial<AdaptiveMasteryState> = {}) => {
    const mastery = ensureAdaptiveMasteryState(stateRef.current, todayStr);
    onPersist(compactAdaptiveMasteryState({ ...mastery, ...extra, english: next, updatedAt: todayStr }), logs);
  };
  const latest = () => englishOf(stateRef.current.adaptive_mastery_state);

  const box: React.CSSProperties = { borderRadius: 18, border: '2px solid #f9a8d4', background: '#fff', padding: '16px 18px', marginTop: 16 };
  const heading = (
    <div style={{ fontSize: 17, fontWeight: 900, color: PINK }}>学校英语 6 题</div>
  );

  if (!pool) {
    return (
      <section style={box} data-english-sync="loading">
        {heading}
        <div style={{ fontSize: 14, color: '#475569', marginTop: 8 }}>
          {failed ? '英语题没取到，可以先往下做，网络好了再回来。' : '正在取今天的英语题…'}
        </div>
        {failed && <button type="button" style={{ ...quietBtn, marginTop: 10 }} onClick={load}>再取一次</button>}
      </section>
    );
  }

  const pagesZh = need.pages.from === need.pages.to ? `第 ${need.pages.to} 页` : `第 ${need.pages.from}～${need.pages.to} 页`;

  if (!day) {
    return (
      <section style={box} data-english-sync="start">
        {heading}
        <div style={{ fontSize: 14.5, color: '#334155', lineHeight: 1.65, margin: '8px 0 12px' }}>
          {need.guessed
            ? `还没选今天英语课的页码。可以先去区块一第 1 步选；不选就按课本${pagesZh}出题。`
            : `按英语课本${pagesZh}出题：复习、听力、课本练习、短阅读、写一句话，约 8 分钟。`}
        </div>
        <button
          type="button"
          style={mainBtn(false)}
          onClick={() => {
            const cur = latest();
            persist(startDay(cur, todayStr, planEnglish(cur, pool, todayStr, need.pages)), []);
          }}
        >
          开始
        </button>
      </section>
    );
  }

  const cleared = day.slots.filter(slotCleared).length;
  const firstOk = day.slots.filter((s) => s.r === 'ok').length;
  const dots = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0 14px' }}>
      {day.slots.map((s) => {
        const on = s.id === slot?.id;
        const bg = s.r === 'ok' ? '#dcfce7' : slotCleared(s) ? '#fef3c7' : on ? '#fce7f3' : '#f1f5f9';
        const fg = s.r === 'ok' ? '#166534' : slotCleared(s) ? '#92400e' : on ? PINK : '#64748b';
        return (
          <span key={s.id} style={{ padding: '4px 10px', borderRadius: 999, background: bg, color: fg, fontSize: 12.5, fontWeight: 800, border: on ? `1.5px solid ${PINK}` : '1.5px solid transparent' }}>
            {KIND_ZH[s.k]}
          </span>
        );
      })}
    </div>
  );

  if (day.done && !justOk) {
    const toLearn = day.slots.filter((s) => s.k !== 'write' && (s.r === 'fixed' || s.r === 'later')).length;
    return (
      <section style={{ ...box, borderColor: '#6ee7b7', background: '#f0fdf4' }} data-english-sync="done">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 900, color: '#065f46' }}>
          <CheckCircle2 size={20} /> 今天的学校英语做完了
        </div>
        {dots}
        <div style={{ fontSize: 14, color: '#166534', lineHeight: 1.6 }}>
          {day.slots.length} 道里一次做对 {firstOk} 道。{toLearn > 0 && `答错的 ${toLearn} 道，下次英语会先考。`}
        </div>
      </section>
    );
  }

  // 题库改过、旧题号找不到了：放行这一格，不卡人
  if (!slot || !q || !faces) {
    return (
      <section style={box} data-english-sync="missing">
        {heading}
        <div style={{ fontSize: 14, color: '#475569', margin: '8px 0 12px' }}>这道题已经更换，点一下继续。</div>
        <button type="button" style={mainBtn(false)} onClick={() => slot && persist(leaveSlot(latest(), todayStr, slot, 'report'), [])}>继续</button>
      </section>
    );
  }

  const shown = faces.shown;
  const isWrite = q.kind === 'write';
  const isChoice = shown.qType === 'choice';
  const wrong = slot.r === 'wrong';
  const okNow = justOk?.id === slot.id;
  const remedyKey = `${q.id}@${slot.at || 0}`;
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const timing = () => ({ ms: Date.now() - startRef.current, now: Date.now(), where });

  const submit = async () => {
    if (busy) return;
    if (isChoice ? choice === null : !text.trim()) {
      setWarn(isChoice ? '先选一个答案' : '先写出你能想到的，写错了会一步步教你');
      return;
    }
    if (!isChoice) {
      const v = validateSeriousAttempt(text, shown.qType === 'short_zh' ? 'zh' : 'en', isWrite ? undefined : shown.expectedAnswer);
      if (!v.ok) {
        setWarn(v.reason);
        return;
      }
    }
    if (isWrite && (text.trim().match(/[A-Za-z']+/g) || []).length < 3) {
      setWarn('要写成一句完整的话，至少 3 个词');
      return;
    }
    setWarn(null);
    setBusy(true);
    try {
      if (isWrite) {
        // 已经给过改法的，照着写对也算学会
        const copied = Boolean(writeNote?.id === q.id && writeNote.polished && sameSentence(text, writeNote.polished));
        const res = copied
          ? { isAcceptable: true, feedbackZh: '', polishedEn: '' }
          : await gradeEnglishSentenceOnline({ questionEn: q.promptEl, questionZh: q.promptZh, mustZh: q.mustZh || '', sample: q.expectedAnswer, studentAnswer: text.trim() });
        if (!res) {
          setAiDown(true);
          setWarn(AI_NO_RESPONSE_WRITE_MSG);
          return;
        }
        setAiDown(false);
        const cur = latest();
        if (res.isAcceptable) {
          const out = wrong
            ? settleRemedy(cur, todayStr, q, { variantOk: true, attempts: (slot.tries || 0) + 1, needsTutor: false, elapsedMs: Date.now() - (slot.at || Date.now()), now: Date.now(), where })
            : settleFirst(cur, todayStr, slot, q, { ok: true, ...timing(), text: text.trim() });
          const better = res.polishedEn && !sameSentence(res.polishedEn, text) ? `更自然的写法：${res.polishedEn}` : '';
          setJustOk({ id: q.id, note: [res.feedbackZh, better].filter(Boolean).join('\n') });
          persist(out.en, out.logs);
          return;
        }
        const tries = (slot.tries || 0) + 1;
        setWriteNote({ id: q.id, feedback: res.feedbackZh || '还差一点，对照要求再改一次。', ...(tries > SHOW_POLISHED_AFTER ? { polished: res.polishedEn } : {}) });
        if (wrong) persist(bumpTries(cur, todayStr, slot), []);
        else {
          const out = settleFirst(cur, todayStr, slot, q, { ok: false, ...timing(), text: text.trim() });
          persist(bumpTries(out.en, todayStr, slot), out.logs);
        }
        return;
      }

      const res = await gradeMasteryAnswer({
        qType: shown.qType, userAnswer: text, choiceIndex: choice ?? undefined, options: shown.options, answerIndex: shown.answerIndex,
        expectedAnswer: shown.expectedAnswer, acceptableAnswers: shown.acceptableAnswers, promptEl: shown.promptEl, promptZh: shown.promptZh,
        cloudAltMap: sharedState.alternative_translations,
      });
      if (res.aiUnavailable) {
        setWarn(AI_NO_RESPONSE_MSG);
        return;
      }
      const out = settleFirst(latest(), todayStr, slot, q, { ok: res.ok, ...timing(), peeked, text: isChoice ? shown.options[choice ?? -1] : text });
      if (res.ok) setJustOk({ id: q.id });
      persist(out.en, out.logs);
    } finally {
      setBusy(false);
    }
  };

  const remedyDone = (r: RemedyResult) => {
    const out = settleRemedy(latest(), todayStr, q, { ...r, now: Date.now(), where });
    clearRemedyProgress(remedyKey);
    const mastery = ensureAdaptiveMasteryState(stateRef.current, todayStr);
    persist(out.en, out.logs, r.needsTutor
      ? { tutorList: upsertTutorItem(mastery.tutorList, { id: q.id, date: todayStr, topicZh: q.topicZh, promptEl: shown.promptEl.slice(0, 400), promptZh: shown.promptZh.slice(0, 300), bookCode: `${q.bookId}:p${q.fromPage}-${q.toPage}` }) }
      : {});
  };

  const skip = () => {
    clearRemedyProgress(remedyKey);
    persist(leaveSlot(latest(), todayStr, slot, 'skip'), []);
  };

  const report = (typed?: string) => {
    onReport({
      id: `fb_english_${Date.now()}`,
      date: todayStr,
      questionId: q.id,
      greek: `${shown.listen ? `[听] ${shown.listen} ` : ''}${shown.promptEl} | ${shown.promptZh}`.slice(0, 180),
      expected: shown.expectedAnswer,
      userTyped: typed || (isChoice ? shown.options[choice ?? -1] : text) || '(空)',
      status: 'pending',
      reason: 'other',
      note: '[学校英语]',
    });
    clearRemedyProgress(remedyKey);
    persist(leaveSlot(latest(), todayStr, slot, 'report'), []);
  };

  const saveUngraded = () => {
    persist(leaveSlot(latest(), todayStr, slot, 'save'), [{
      d: todayStr, m: where === 'b1' ? 'english_b1' : 'english_b3', q: q.id, ok: false, h: false, s: true,
      ms: 0, t: Date.now(), a: text.trim().slice(0, 120), bookCode: `${q.bookId}:p${q.fromPage}-${q.toPage}`,
    }]);
  };

  const note = writeNote?.id === q.id ? writeNote : null;
  const showInput = !okNow && (!wrong || isWrite);

  return (
    <section style={box} data-english-sync={wrong ? 'wrong' : okNow ? 'ok' : 'ask'} data-english-id={q.id}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
        {heading}
        <div style={{ fontSize: 13, color: '#64748b', fontWeight: 700 }}>
          课本第 {day.from === day.to ? day.to : `${day.from}～${day.to}`} 页 · 已做 {cleared} / {day.slots.length || EN_COUNT} · 难度：{LEVEL_LABEL[en.lv || 2]}
        </div>
      </div>
      {dots}

      <div style={{ fontSize: 13, fontWeight: 800, color: PINK, marginBottom: 6 }}>
        {KIND_ZH[slot.k]}{slot.chk && (slot.chk === 1 ? ' · 上次答错，再考一次' : ' · 第 7 天检查')}
      </div>
      {shown.listen && <div><ListenButton text={shown.listen} onPlay={() => setPlays((n) => n + 1)} /></div>}
      {shown.listen && showInput && !peeked && (plays >= 3 || !canSpeak) && (
        <button type="button" style={{ ...quietBtn, borderStyle: 'dashed', marginBottom: 12 }} onClick={() => setPeeked(true)}>
          还是听不清：看原文（做对照样算，但不升级）
        </button>
      )}
      {shown.listen && (peeked || okNow) && (
        <div style={{ fontSize: 16, fontWeight: 700, color: '#0369a1', marginBottom: 10 }}>{shown.listen}</div>
      )}
      <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', lineHeight: 1.6, whiteSpace: 'pre-wrap', marginBottom: 6 }}>{shown.promptEl}</div>
      <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 600, lineHeight: 1.5, marginBottom: 14 }}>{shown.promptZh}</div>

      {isWrite && showInput && (
        <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.7, marginBottom: 12 }}>
          <div>要做到：{q.mustZh}</div>
          <div>可以用：{(q.helpWords || []).join(' / ')}</div>
        </div>
      )}
      {isWrite && wrong && !okNow && (
        <div style={{ padding: '12px 14px', borderRadius: 12, background: '#fff7ed', border: '1.5px solid #fdba74', color: '#7c2d12', fontSize: 14.5, lineHeight: 1.65, marginBottom: 12 }}>
          {note?.feedback || '这句还没通过，对照要求再改一次。'}
          {note?.polished && <div style={{ marginTop: 6 }}>可以这样写：<b>{note.polished}</b> 看懂以后自己写一遍。</div>}
        </div>
      )}

      {showInput && (
        <>
          {isChoice ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 10, marginBottom: 14 }}>
              {shown.options.map((opt, i) => (
                <button key={i} type="button" onClick={() => setChoice(i)} style={{
                  textAlign: 'left', padding: '12px 14px', minHeight: 46, borderRadius: 12, fontWeight: 700, fontSize: 15.5, color: '#0f172a', cursor: 'pointer',
                  border: choice === i ? `2px solid ${PINK}` : '1.5px solid #cbd5e1', background: choice === i ? '#fdf2f8' : '#fff',
                }}>
                  <span style={{ color: PINK, fontWeight: 900, marginRight: 8 }}>{String.fromCharCode(65 + i)}.</span>{opt}
                </button>
              ))}
            </div>
          ) : (
            <input
              type="text" value={text} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              aria-label={shown.qType === 'short_zh' ? '中文答案' : '英语答案'}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit(); }}
              placeholder={shown.qType === 'short_zh' ? '输入中文意思' : isWrite ? '写一句完整的英语' : '输入英语单词或短语'}
              style={{ width: '100%', boxSizing: 'border-box', padding: '13px 15px', borderRadius: 12, border: '2px solid #cbd5e1', fontSize: 17, fontWeight: 700, marginBottom: 14 }}
            />
          )}
          {warn && <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>{warn}</div>}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" style={quietBtn} onClick={() => report()}><Flag size={14} /> 报错</button>
              {(wrong || !slot.sk) && (
                <button type="button" style={quietBtn} onClick={skip}>
                  <SkipForward size={14} /> {wrong ? '先放下，往下做' : '先做下一道（这题还会回来）'}
                </button>
              )}
              {aiDown && isWrite && <button type="button" style={quietBtn} onClick={saveUngraded}>先存下这句，往下做</button>}
            </div>
            <button type="button" disabled={busy} style={mainBtn(busy)} onClick={() => void submit()}>{busy ? '正在检查…' : '提交'}</button>
          </div>
        </>
      )}

      {okNow && (
        <div style={{ padding: '14px 16px', borderRadius: 14, background: '#ecfdf5', border: '1.5px solid #6ee7b7' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 900, fontSize: 16, marginBottom: 6 }}>
            <CheckCircle2 size={20} /> 做对了
          </div>
          <div style={{ fontSize: 14, color: '#047857', lineHeight: 1.65, marginBottom: 12, whiteSpace: 'pre-wrap' }}>
            {isWrite ? justOk?.note || '这句写对了。' : `答案：${shown.expectedAnswer}\n${q.explanation.coreRuleZh}`}
          </div>
          <button type="button" style={{ ...mainBtn(false), background: '#059669' }} onClick={() => setJustOk(null)}>
            {day.done ? '看结果' : '下一题'}
          </button>
        </div>
      )}

      {wrong && !isWrite && !okNow && (
        <RemedyCoach
          key={remedyKey}
          progressKey={remedyKey}
          question={shown}
          variant={faces.variant}
          siblings={siblings}
          doneIds={new Set(Object.keys(en.seen))}
          wrongChoice={isChoice ? choice : null}
          wrongText={text}
          cloudAltMap={sharedState.alternative_translations}
          onDone={remedyDone}
          onSkip={skip}
          onReport={(a) => report(a)}
        />
      )}
    </section>
  );
};
