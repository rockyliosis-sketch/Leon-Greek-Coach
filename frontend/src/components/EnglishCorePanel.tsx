import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Flag, SkipForward, Volume2 } from 'lucide-react';
import {
  compactAdaptiveMasteryState,
  type AdaptiveMasteryState,
  type AnswerLogEntry,
  type SharedState,
} from '../dbService';
import { ensureAdaptiveMasteryState, gradeMasteryAnswer } from '../lib/adaptiveMasteryService';
import { playEnglish } from '../lib/englishAudio';
import {
  CORE_MODULE,
  bumpCoreTries,
  carryOver,
  coreWordsDone,
  coreFaces,
  coreItems,
  coreOf,
  currentCoreSlot,
  dayOf,
  diffCells,
  finishPlacement,
  halfLetters,
  isSentenceKind,
  leaveCoreSlot,
  loadCoreBank,
  planCore,
  settleItem,
  settleWord,
  slotCleared,
  speakKeyWord,
  startCoreDay,
  weekOf,
  wordQuestion,
  type CoreBank,
  type CoreItem,
  type CoreSlot,
  type EnglishCoreState,
} from '../lib/englishCore';
import { AI_NO_RESPONSE_MSG, AI_NO_RESPONSE_WRITE_MSG, gradeEnglishSentenceOnline, validateSeriousAttempt } from '../lib/holidayService';
import { remedyLogFields, upsertTutorItem, type RemedyResult } from '../lib/remedy';
import { EnglishSentenceTask } from './EnglishSentenceTask';
import { ListenButton, RemedyCoach, clearRemedyProgress } from './RemedyCoach';
import { SpeakRecorder } from './SpeakRecorder';

export interface EnglishCorePanelProps {
  todayStr: string;
  sharedState: SharedState;
  /** 学校英语尚未做完时，课程完成后提示继续完成下方学校英语 */
  schoolPending: boolean;
  onPersist: (next: AdaptiveMasteryState, logs: AnswerLogEntry[]) => void;
  onReport: (entry: any) => void;
}

interface PlacementProgress {
  started: boolean;
  tier: 1 | 2 | 3 | 4;
  idx: number;
  tierOk: number;
  passed: number;
}

const ACCENT = '#0284c7';
const SHOW_POLISHED_AFTER = 2;

const mainBtn = (off: boolean, bg = ACCENT): React.CSSProperties => ({
  padding: '11px 22px',
  minHeight: 44,
  borderRadius: 12,
  border: 'none',
  background: off ? '#94a3b8' : bg,
  color: '#fff',
  fontWeight: 800,
  fontSize: 15,
  cursor: off ? 'not-allowed' : 'pointer',
});

const quietBtn: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '8px 12px',
  minHeight: 40,
  borderRadius: 10,
  border: '1px solid #cbd5e1',
  background: '#f8fafc',
  color: '#475569',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

// 前后误带的符号不算错（例：hair\\）；中间的空格多一个少一个也不算
const normSpell = (s: string) =>
  s.replace(/[’‘´`]/g, "'").toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '').replace(/[\s-]+/g, ' ');
const sameSpell = (a: string, b: string) => normSpell(a) === normSpell(b);

const sameSentence = (a: string, b: string) => {
  const n = (s: string) =>
    s
      .toLowerCase()
      .replace(/[’‘´`]/g, "'")
      .replace(/[^a-z0-9' ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return n(a) === n(b);
};

function slotLabel(slot: CoreSlot): string {
  if (slot.fill) return '换个词';
  if (slot.k === 'new') return slot.face !== 'spell' ? '新词' : slot.rep ? '再默写' : '默写';
  if (slot.k === 'review') {
    if (slot.face === 'hear') return '听音选词';
    if (slot.face === 'spell') return '默写';
    return '复习';
  }
  const map: Record<CoreItem['kind'], string> = {
    listen: '听力',
    pattern: '句型',
    read: '阅读',
    write: '写句',
    speak: '跟读',
    order: '连词成句',
    dict: '听写句子',
  };
  return map[slot.k];
}

const placementStoreKey = (todayStr: string) => `leon_en_placement_${todayStr}`;

function readPlacement(todayStr: string): PlacementProgress {
  const fallback: PlacementProgress = { started: false, tier: 1, idx: 0, tierOk: 0, passed: 0 };
  if (typeof sessionStorage === 'undefined') return fallback;
  try {
    const raw = sessionStorage.getItem(placementStoreKey(todayStr));
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    const tier = p?.tier === 1 || p?.tier === 2 || p?.tier === 3 || p?.tier === 4 ? p.tier : 1;
    const idx = Number.isInteger(p?.idx) && p.idx >= 0 ? p.idx : 0;
    const tierOk = Number.isInteger(p?.tierOk) && p.tierOk >= 0 ? p.tierOk : 0;
    const passed = Number.isInteger(p?.passed) && p.passed >= 0 ? p.passed : 0;
    return { started: Boolean(p?.started), tier, idx, tierOk, passed };
  } catch {
    return fallback;
  }
}

function writePlacement(todayStr: string, value: PlacementProgress | null) {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (!value) sessionStorage.removeItem(placementStoreKey(todayStr));
    else sessionStorage.setItem(placementStoreKey(todayStr), JSON.stringify(value));
  } catch {}
}

const SpellDiffView: React.FC<{ typed: string; expected: string }> = ({ typed, expected }) => {
  const cells = diffCells([...typed.trim()], [...expected.trim()]);
  return (
    <div style={{ marginBottom: 10 }} data-spell-diff="true">
      <div style={{ fontSize: 13, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>你拼的（红色是错的，_ 是漏掉的）：</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {cells.map((c, idx) => (
          <span
            key={idx}
            data-diff-ok={c.ok ? '1' : '0'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: 28,
              height: 32,
              padding: '0 6px',
              borderRadius: 8,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 17,
              fontWeight: 900,
              background: c.ok ? '#dcfce7' : '#fee2e2',
              color: c.ok ? '#166534' : '#b91c1c',
              border: c.ok ? '1.5px solid #86efac' : '1.5px solid #f87171',
            }}
          >
            {c.ch}
          </span>
        ))}
      </div>
    </div>
  );
};

const SmallAudioBtn: React.FC<{ text: string; label: string; slow?: boolean; onPlay?: () => void }> = ({ text, label, slow, onPlay }) => (
  <button
    type="button"
    data-listen-btn="true"
    onClick={() => {
      playEnglish(text, { slow });
      onPlay?.();
    }}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      padding: '8px 14px',
      minHeight: 40,
      borderRadius: 10,
      border: '1.5px solid #38bdf8',
      background: '#f0f9ff',
      color: '#0369a1',
      fontSize: 14,
      fontWeight: 800,
      cursor: 'pointer',
    }}
  >
    <Volume2 size={16} />
    {label}
  </button>
);

export const EnglishCorePanel: React.FC<EnglishCorePanelProps> = ({
  todayStr,
  sharedState,
  schoolPending,
  onPersist,
  onReport,
}) => {
  const [bank, setBank] = useState<CoreBank | null>(null);
  const [failed, setFailed] = useState(false);

  // 摸底进度（放 sessionStorage，刷新回到同一题）
  const [placement, setPlacement] = useState<PlacementProgress>(() => readPlacement(todayStr));
  const [justPlacedWeek, setJustPlacedWeek] = useState<number | null>(null);

  // 作答状态
  const [choice, setChoice] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [warn, setWarn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [plays, setPlays] = useState(0);
  const [peeked, setPeeked] = useState(false);
  const [aiDown, setAiDown] = useState(false);
  const [speakReady, setSpeakReady] = useState(false);
  const [micDenied, setMicDenied] = useState(false);

  // 答对停顿、答错拼写复核、写句/听写点评
  const [justOk, setJustOk] = useState<{ slotIndex: number; note?: string } | null>(null);
  /** 跟读录好以后，还要写出句子里的一个词 */
  const [keyTries, setKeyTries] = useState(0);
  const [copyText, setCopyText] = useState('');
  const [copyWrong, setCopyWrong] = useState<string | null>(null);
  const [writeNote, setWriteNote] = useState<{ slotIndex: number; feedback: string; polished?: string } | null>(null);
  const [dictationWrong, setDictationWrong] = useState<{ slotIndex: number; tries: number } | null>(null);

  const startRef = useRef(Date.now());
  const stateRef = useRef(sharedState);
  stateRef.current = sharedState;
  const autoPlayedRef = useRef('');

  const load = () => {
    setFailed(false);
    void loadCoreBank().then((b) => {
      setBank(b);
      setFailed(!b);
    });
  };
  useEffect(load, []);

  // 日期变化时重新读取摸底缓存
  useEffect(() => {
    setPlacement(readPlacement(todayStr));
  }, [todayStr]);

  const core = coreOf(sharedState.adaptive_mastery_state);
  const day = core.days[todayStr];

  const wordById = useMemo(() => new Map((bank?.words || []).map((w) => [w.id, w])), [bank]);
  const itemById = useMemo(() => (bank ? coreItems(bank) : new Map<string, CoreItem>()), [bank]);

  const activeSlot = useMemo(() => {
    if (!day) return undefined;
    if (justOk) return day.slots.find((s) => s.i === justOk.slotIndex);
    return currentCoreSlot(day);
  }, [day, justOk]);

  const activeWord = activeSlot && activeSlot.face ? wordById.get(activeSlot.id) : undefined;
  const activeItem = activeSlot && !activeSlot.face ? itemById.get(activeSlot.id) : undefined;

  // 答错了要照着拼一遍：看的是存下来的进度，刷新页面也躲不掉
  const wordFix = activeSlot?.face && activeSlot.r === 'wrong' && activeWord
    ? { slot: activeSlot, word: activeWord, wrongTyped: activeSlot.face === 'spell' ? activeSlot.w : undefined }
    : null;

  const wq = useMemo(() => {
    if (!bank || !activeSlot || !activeSlot.face || !activeWord) return null;
    return wordQuestion(activeWord, activeSlot.face, bank);
  }, [bank, activeSlot?.id, activeSlot?.face, activeWord]);

  const itemFaces = useMemo(() => {
    if (!activeItem || !activeSlot) return null;
    return coreFaces(activeItem, { chk: activeSlot.chk, alt: activeSlot.alt });
  }, [activeItem, activeSlot?.chk, activeSlot?.alt]);

  const itemSiblings = useMemo(() => {
    if (!bank || !activeItem) return [];
    const sameWeek = bank.items.filter((x) => x.kind === activeItem.kind && x.week === activeItem.week && x.id !== activeItem.id);
    if (sameWeek.length >= 2) return sameWeek;
    return bank.items.filter((x) => x.kind === activeItem.kind && x.id !== activeItem.id);
  }, [bank, activeItem]);

  const doneItemIds = useMemo(() => {
    const out = new Set<string>();
    for (const d of Object.values(core.days || {})) {
      for (const s of d.slots || []) {
        if (!s.face && slotCleared(s)) out.add(s.id);
      }
    }
    return out;
  }, [core.days]);

  const stepResetKey = core.placed
    ? `day:${todayStr}:${activeSlot?.i ?? 'none'}:${Boolean(wordFix)}`
    : `pl:${todayStr}:${placement.started}:${placement.tier}:${placement.idx}`;

  useEffect(() => {
    setChoice(null);
    setText('');
    setWarn(null);
    setPlays(0);
    setPeeked(false);
    setAiDown(false);
    setSpeakReady(false);
    setKeyTries(0);
    setCopyText('');
    setCopyWrong(null);
    startRef.current = Date.now();
  }, [stepResetKey]);

  // 新词（new + mean）进来自动读一遍；浏览器拦截自动播放时不报错
  useEffect(() => {
    if (!core.placed || !day || day.done || wordFix || justOk) return;
    if (!activeSlot || activeSlot.k !== 'new' || activeSlot.face !== 'mean' || !activeWord) return;
    const key = `${todayStr}:${activeSlot.i}`;
    if (autoPlayedRef.current === key) return;
    autoPlayedRef.current = key;
    playEnglish(activeWord.en, { auto: true });
  }, [core.placed, day, Boolean(wordFix), justOk, activeSlot?.i, activeSlot?.k, activeSlot?.face, activeWord, todayStr]);

  const latestCore = () => coreOf(stateRef.current.adaptive_mastery_state);

  const persistCore = (
    next: EnglishCoreState,
    logs: AnswerLogEntry[],
    extra: Partial<AdaptiveMasteryState> = {}
  ) => {
    const mastery = ensureAdaptiveMasteryState(stateRef.current, todayStr);
    onPersist(compactAdaptiveMasteryState({ ...mastery, ...extra, englishCore: next, updatedAt: todayStr }), logs);
  };

  // 有学校英语的日子也上全课；只有摸底当天短一点
  const shortCourse = core.placed === todayStr;
  const upcoming = carryOver(core, todayStr);
  const preview = bank && core.placed && !day ? planCore(upcoming, bank, todayStr, { short: shortCourse }) : null;
  // 没有要背的词，也要打开过这一页才算；记一下，免得当天的积分一直等它
  const idleToday = Boolean(preview && !preview.slots.some((s) => s.face)) && !coreWordsDone(core, todayStr);
  useEffect(() => {
    if (idleToday) persistCore({ ...latestCore(), idle: todayStr }, []);
  }, [idleToday, todayStr]);

  const scrollOnFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    try {
      e.currentTarget.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch {}
  };

  const box: React.CSSProperties = {
    borderRadius: 18,
    border: '2px solid #bae6fd',
    background: '#ffffff',
    padding: '16px 18px',
  };

  const heading = (title: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 900, color: '#0369a1' }}>
      <BookOpen size={19} color={ACCENT} />
      {title}
    </div>
  );

  // 1) 题库加载或失败
  if (!bank) {
    return (
      <section style={box} data-english-core="loading">
        {heading('每日英语课程')}
        <div style={{ fontSize: 14.5, color: '#475569', marginTop: 8 }}>
          {failed ? '英语题没取到，网络好了再回来' : '正在取今天的英语课…'}
        </div>
        {failed && (
          <button type="button" style={{ ...quietBtn, marginTop: 10 }} onClick={load}>
            再取一次
          </button>
        )}
      </section>
    );
  }

  // 2) 3C 摸底：core.placed 为空时先摸底
  if (!core.placed) {
    const tierQs = bank.placement.filter((q) => q.tier4 === placement.tier);
    const pq = tierQs[placement.idx];

    if (!placement.started || !pq) {
      return (
        <section style={box} data-english-core="placement-intro">
          {heading('英语摸底小测')}
          <div style={{ fontSize: 15, color: '#334155', lineHeight: 1.65, margin: '10px 0 14px' }}>
            先做几道小题，看看从哪里开始。会多少做多少。
          </div>
          <button
            type="button"
            data-placement-start="true"
            style={mainBtn(false)}
            onClick={() => {
              const next: PlacementProgress = { started: true, tier: 1, idx: 0, tierOk: 0, passed: 0 };
              writePlacement(todayStr, next);
              setPlacement(next);
            }}
          >
            开始
          </button>
        </section>
      );
    }

    const isChoice = pq.qType === 'choice';

    const finishOrAdvancePlacement = (ok: boolean, typed?: string) => {
      const log: AnswerLogEntry = {
        d: todayStr,
        m: CORE_MODULE,
        q: pq.id,
        ok,
        h: false,
        extra: true,
        ms: Math.min(300000, Math.max(300, Math.round(Date.now() - startRef.current))),
        t: Date.now(),
        ...(typed ? (ok ? { a: typed.trim().slice(0, 120) } : { w: [typed.trim().slice(0, 120)] }) : {}),
      };
      const nextTierOk = placement.tierOk + (ok ? 1 : 0);
      const isLastInTier = placement.idx + 1 >= tierQs.length;

      if (!isLastInTier) {
        const next: PlacementProgress = { ...placement, idx: placement.idx + 1, tierOk: nextTierOk };
        writePlacement(todayStr, next);
        setPlacement(next);
        persistCore(latestCore(), [log]);
        return;
      }

      // 这一档 6 题做完：对 5 题及以上才考下一档，否则立刻结束
      if (nextTierOk >= 5 && placement.tier < 4) {
        const nextTier = (placement.tier + 1) as 1 | 2 | 3 | 4;
        const next: PlacementProgress = {
          started: true,
          tier: nextTier,
          idx: 0,
          tierOk: 0,
          passed: placement.tier,
        };
        writePlacement(todayStr, next);
        setPlacement(next);
        persistCore(latestCore(), [log]);
        return;
      }

      const finalPassed = nextTierOk >= 5 ? placement.tier : placement.tier - 1;
      const nextCore = finishPlacement(latestCore(), bank, todayStr, finalPassed);
      writePlacement(todayStr, null);
      setJustPlacedWeek(weekOf(nextCore.lesson));
      persistCore(nextCore, [log]);
    };

    const submitPlacement = () => {
      if (isChoice) {
        if (choice === null) {
          setWarn('先选一个答案，也可以点“不会”');
          return;
        }
        const ok = choice === pq.answerIndex;
        finishOrAdvancePlacement(ok, pq.options[choice]);
        return;
      }
      if (!text.trim()) {
        setWarn('先拼出单词，也可以点“不会”');
        return;
      }
      const ok = sameSpell(text, pq.expectedAnswer);
      finishOrAdvancePlacement(ok, text.trim());
    };

    const reportPlacement = () => {
      onReport({
        id: `fb_ec_${Date.now()}`,
        date: todayStr,
        questionId: pq.id,
        greek: `${pq.listen ? `[听] ${pq.listen} ` : ''}${pq.promptEl} | ${pq.promptZh}`.slice(0, 180),
        expected: pq.expectedAnswer,
        userTyped: (isChoice ? pq.options[choice ?? -1] : text) || '(空)',
        status: 'pending',
        reason: 'other',
        note: '[英语区块四·摸底]',
      });
      finishOrAdvancePlacement(false);
    };

    return (
      <section
        style={box}
        data-english-core="placement"
        data-placement-tier={placement.tier}
        data-placement-id={pq.id}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          {heading('英语摸底小测')}
          <div style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>
            第 {placement.tier} 组 · 第 {placement.idx + 1} / {tierQs.length} 题
          </div>
        </div>

        {pq.listen && (
          <div>
            <ListenButton text={pq.listen} label={isChoice ? '播放句子（可以反复听）' : '听读音'} />
          </div>
        )}
        {pq.promptEl && (
          <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', lineHeight: 1.55, marginBottom: 6 }}>
            {pq.promptEl}
          </div>
        )}
        <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 600, marginBottom: 14 }}>{pq.promptZh}</div>

        {isChoice ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 10, marginBottom: 14 }}>
            {pq.options.map((opt, i) => (
              <button
                key={i}
                type="button"
                data-choice-idx={i}
                onClick={() => {
                  setChoice(i);
                  setWarn(null);
                }}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  minHeight: 46,
                  borderRadius: 12,
                  fontWeight: 700,
                  fontSize: 15.5,
                  color: '#0f172a',
                  cursor: 'pointer',
                  border: choice === i ? `2px solid ${ACCENT}` : '1.5px solid #cbd5e1',
                  background: choice === i ? '#f0f9ff' : '#fff',
                }}
              >
                <span style={{ color: ACCENT, fontWeight: 900, marginRight: 8 }}>{String.fromCharCode(65 + i)}.</span>
                {opt}
              </button>
            ))}
          </div>
        ) : (
          <input
            type="text"
            value={text}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="英语拼写"
            onFocus={scrollOnFocus}
            onChange={(e) => {
              setText(e.target.value);
              setWarn(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitPlacement();
            }}
            placeholder="输入英语单词"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '12px 14px',
              borderRadius: 12,
              border: '2px solid #cbd5e1',
              fontSize: 17,
              fontWeight: 700,
              marginBottom: 14,
            }}
          />
        )}

        {warn && (
          <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
            {warn}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" style={quietBtn} onClick={reportPlacement}>
              <Flag size={14} /> 报错
            </button>
            <button
              type="button"
              data-placement-dunno="true"
              style={quietBtn}
              onClick={() => finishOrAdvancePlacement(false)}
            >
              不会
            </button>
          </div>
          <button type="button" data-placement-submit="true" style={mainBtn(false)} onClick={submitPlacement}>
            下一题
          </button>
        </div>
      </section>
    );
  }

  // 3) 3D 每日课程：今天还没开课
  if (!day || !activeSlot && !day.done) {
    if (!preview) return null;
    const wordCount = new Set(preview.slots.filter((s) => s.face).map((s) => s.id)).size;
    const sentenceCount = preview.slots.filter((s) => isSentenceKind(s.k)).length;
    const itemCount = preview.slots.filter((s) => !s.face).length - sentenceCount;
    const startWeek = justPlacedWeek || weekOf(core.lesson);
    const lessonTitle =
      preview.type === 'check'
        ? `第 ${weekOf(core.lesson)} 周 · 周测`
        : preview.type === 'review'
        ? '今日单词复习'
        : `第 ${weekOf(core.lesson)} 周 · 第 ${dayOf(core.lesson)} 课`;

    // 新课学完、今天又没有到期的词：不能让他点一下就算完成
    if (preview.slots.length === 0) {
      return (
        <section style={box} data-english-core="empty">
          {heading('每日英语课程')}
          <div style={{ fontSize: 14.5, color: '#475569', marginTop: 8 }}>新课还在准备，今天也没有要复习的词。</div>
        </section>
      );
    }

    return (
      <section style={box} data-english-core="start" data-core-short={shortCourse ? '1' : '0'}>
        {heading(`每日英语课程 · ${lessonTitle}`)}
        {(justPlacedWeek !== null || core.placed === todayStr) && (
          <div
            data-placement-result="true"
            style={{
              marginTop: 10,
              padding: '10px 14px',
              borderRadius: 12,
              background: '#f0f9ff',
              border: '1.5px solid #7dd3fc',
              color: '#0369a1',
              fontSize: 15,
              fontWeight: 900,
            }}
          >
            从第 {startWeek} 周开始。
          </div>
        )}
        <div style={{ fontSize: 14.5, color: '#334155', lineHeight: 1.65, margin: '10px 0 14px' }}>
          今天：{wordCount} 个单词、{sentenceCount} 个句子、{itemCount} 道练习题。全部做完，区块四才算完成。
        </div>
        <button
          type="button"
          data-core-start="true"
          style={mainBtn(false)}
          onClick={() => {
            const cur = carryOver(latestCore(), todayStr);
            persistCore(startCoreDay(cur, todayStr, planCore(cur, bank, todayStr, { short: cur.placed === todayStr })), []);
          }}
        >
          开始今天的课
        </button>
      </section>
    );
  }

  // 进度条
  const cleared = day.slots.filter(slotCleared).length;
  const wordNames = (pick: (id: string) => boolean) =>
    [...new Set(day.slots.filter((s) => s.face).map((s) => s.id))].filter(pick).map((id) => wordById.get(id)?.en).filter(Boolean).join('、');
  const missedIds = new Set(day.slots.filter((s) => s.face && s.w).map((s) => s.id));
  const learnedNames = wordNames((id) => !missedIds.has(id) && day.slots.some((s) => s.id === id && s.face === 'spell' && s.r === 'ok'));
  const missedNames = wordNames((id) => missedIds.has(id));
  const lessonHeading =
    day.type === 'check'
      ? `第 ${weekOf(day.lesson)} 周 · 周测`
      : day.type === 'review'
      ? '今日单词复习'
      : `第 ${weekOf(day.lesson)} 周 · 第 ${dayOf(day.lesson)} 课`;

  // 一课有五十来格，按部分显示做了几个，不逐格列出来
  const partOf = (x: CoreSlot) => (x.face ? '单词' : slotLabel(x));
  const parts = [...new Set(day.slots.map(partOf))].map((label) => {
    const list = day.slots.filter((x) => partOf(x) === label);
    return { label, total: list.length, done: list.filter(slotCleared).length, on: Boolean(activeSlot) && partOf(activeSlot!) === label };
  });
  const dots = (
    <div data-core-parts="true" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0 12px' }}>
      {parts.map((p) => {
        const full = p.done === p.total;
        return (
          <span
            key={p.label}
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              background: full ? '#dcfce7' : p.on ? '#e0f2fe' : '#f1f5f9',
              color: full ? '#166534' : p.on ? '#0369a1' : '#475569',
              fontSize: 12.5,
              fontWeight: 800,
              border: p.on && !day.done ? `1.5px solid ${ACCENT}` : '1.5px solid transparent',
            }}
          >
            {p.label} {p.done}/{p.total}
          </span>
        );
      })}
    </div>
  );

  // 4) 今天课程已完成（再次进来只显示结果，不重新出题）
  if (day.done && !justOk && !wordFix) {
    return (
      <section style={{ ...box, borderColor: '#6ee7b7', background: '#f0fdf4' }} data-english-core="done">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 900, color: '#065f46' }}>
          <CheckCircle2 size={20} /> 今天的英语课做完了
        </div>
        <div style={{ fontSize: 13.5, color: '#047857', fontWeight: 700, marginTop: 4 }}>{lessonHeading}</div>
        {dots}
        <div style={{ fontSize: 14.5, color: '#166534', lineHeight: 1.65 }}>
          {learnedNames && <div data-learned-words="true">默写一次就对：{learnedNames}</div>}
          {missedNames && <div data-missed-words="true">明天先考：{missedNames}</div>}
          {schoolPending ? '再做完下面的学校英语，区块四就完成了。' : '区块四完成了。'}
        </div>
      </section>
    );
  }

  // 5) 单词答错后的「照着拼对一次」画面（不进 RemedyCoach）
  if (wordFix) {
    const submitCopy = () => {
      if (!copyText.trim()) {
        setCopyWrong(null);
        setWarn('请照着上面的单词拼一遍');
        return;
      }
      if (sameSpell(copyText, wordFix.word.en)) {
        persistCore(leaveCoreSlot(latestCore(), todayStr, wordFix.slot, 'fixed'), []);
        setCopyText('');
        setCopyWrong(null);
        setWarn(null);
        return;
      }
      setCopyWrong(copyText.trim());
      setWarn('还差一点，看红色字母再拼一次。');
    };

    return (
      <section
        style={{ ...box, borderColor: '#fdba74', background: '#fff7ed' }}
        data-english-core="word-fix"
        data-word-id={wordFix.word.id}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 17, fontWeight: 900, color: '#9a3412' }}>答错了，照着拼对一次</div>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#9a3412' }}>
            {wordFix.slot.fill || wordFix.slot.k === 'new' && wordFix.slot.face === 'mean' ? '明天还会再考。' : '过几个词再考一次，拼对才算完。'}
          </div>
        </div>
        {dots}

        {(copyWrong || wordFix.wrongTyped) && (
          <SpellDiffView typed={copyWrong || wordFix.wrongTyped || ''} expected={wordFix.word.en} />
        )}

        <div
          style={{
            background: '#ffffff',
            borderRadius: 14,
            border: '1.5px solid #fed7aa',
            padding: '12px 14px',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            {wordFix.word.emoji && <span style={{ fontSize: 28 }}>{wordFix.word.emoji}</span>}
            <span style={{ fontSize: 24, fontWeight: 900, color: '#0f172a' }}>{wordFix.word.en}</span>
            <span style={{ fontSize: 16, fontWeight: 800, color: '#475569' }}>{wordFix.word.zh}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <SmallAudioBtn text={wordFix.word.en} label="听单词" />
            <SmallAudioBtn text={wordFix.word.en} label="慢慢听" slow />
            <SmallAudioBtn text={wordFix.word.ex} label="听例句" />
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>{wordFix.word.ex}</div>
          <div style={{ fontSize: 13.5, color: '#64748b', marginTop: 2 }}>{wordFix.word.exZh}</div>
        </div>

        <input
          type="text"
          value={copyText}
          data-word-fix-input="true"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="照着拼写单词"
          onFocus={scrollOnFocus}
          onChange={(e) => {
            setCopyText(e.target.value);
            setWarn(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitCopy();
          }}
          placeholder={`照着拼一遍：${wordFix.word.en}`}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '12px 14px',
            borderRadius: 12,
            border: '2px solid #f59e0b',
            fontSize: 17,
            fontWeight: 700,
            marginBottom: 10,
            background: '#fff',
          }}
        />

        {warn && (
          <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
            {warn}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" data-word-fix-submit="true" style={mainBtn(false, '#ea580c')} onClick={submitCopy}>
            拼好了，继续
          </button>
        </div>
      </section>
    );
  }

  // 6) 题号找不到时放行，不卡人
  if (!activeSlot || (activeSlot.face ? !activeWord || !wq : !activeItem || !itemFaces)) {
    return (
      <section style={box} data-english-core="missing">
        {heading(`每日英语课程 · ${lessonHeading}`)}
        <div style={{ fontSize: 14, color: '#475569', margin: '8px 0 12px' }}>这道题已经更换，点一下继续。</div>
        <button
          type="button"
          style={mainBtn(false)}
          onClick={() => activeSlot && persistCore(leaveCoreSlot(latestCore(), todayStr, activeSlot, 'save'), [])}
        >
          继续
        </button>
      </section>
    );
  }

  const okNow = justOk?.slotIndex === activeSlot.i;
  const timing = () => ({ ms: Date.now() - startRef.current, now: Date.now() });

  // 7) 单词格（new/review + mean/hear/spell）
  if (activeSlot.face && activeWord && wq) {
    const face = activeSlot.face;
    const isNewWord = activeSlot.k === 'new' && face === 'mean';
    const isSpell = face === 'spell';
    const isHear = face === 'hear';

    const submitWord = () => {
      if (isSpell) {
        if (!text.trim()) {
          setWarn('先拼出这个单词');
          return;
        }
        const v = validateSeriousAttempt(text, 'en', activeWord.en);
        if (!v.ok) {
          setWarn(/[a-z]/i.test(text) ? '只写一个字母不算，再多拼几个' : '请用英文拼出这个单词');
          return;
        }
        const ok = sameSpell(text, activeWord.en);
        const out = settleWord(latestCore(), todayStr, activeSlot, { ok, ...timing(), peeked, text: text.trim() });
        if (ok) {
          setJustOk({ slotIndex: activeSlot.i, note: `${activeWord.en}：${activeWord.zh}\n${activeWord.ex}` });
        }
        persistCore(out.st, out.logs);
        return;
      }

      if (choice === null) {
        setWarn('先选一个答案');
        return;
      }
      const ok = choice === wq.answerIndex;
      const out = settleWord(latestCore(), todayStr, activeSlot, {
        ok,
        ...timing(),
        peeked,
        text: wq.options[choice],
      });
      if (ok) {
        setJustOk({ slotIndex: activeSlot.i, note: `${activeWord.en}：${activeWord.zh}\n${activeWord.ex}` });
      }
      persistCore(out.st, out.logs);
    };

    const skipWord = () => {
      persistCore(leaveCoreSlot(latestCore(), todayStr, activeSlot, 'skip'), []);
    };

    const reportWord = () => {
      onReport({
        id: `fb_ec_${Date.now()}`,
        date: todayStr,
        questionId: wq.id,
        greek: `${activeWord.en} | ${activeWord.zh} | ${activeWord.ex}`.slice(0, 180),
        expected: wq.expectedAnswer,
        userTyped: (isSpell ? text : wq.options[choice ?? -1]) || '(空)',
        status: 'pending',
        reason: 'other',
        note: '[英语区块四·单词]',
      });
      const next = leaveCoreSlot(latestCore(), todayStr, activeSlot, 'report');
      persistCore(next, []);
      const passed = next.days[todayStr].slots.find((s) => s.i === activeSlot.i)?.r === 'reported';
      setWarn(passed ? null : '报错收到了。今天报错的单词已经够多，这个词还要做。');
    };

    return (
      <section
        style={box}
        data-english-core={okNow ? 'ok' : 'ask'}
        data-slot-kind={isNewWord ? 'new_word' : isHear ? 'word_hear' : isSpell ? 'word_spell' : 'word_mean'}
        data-slot-index={activeSlot.i}
        data-word-id={activeWord.id}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
          {heading(`每日英语课程 · ${lessonHeading}`)}
          <div style={{ fontSize: 13, color: '#64748b', fontWeight: 700 }}>
            已做 {cleared} / {day.slots.length}
          </div>
        </div>
        {dots}

        <div style={{ fontSize: 13, fontWeight: 800, color: ACCENT, marginBottom: 8 }}>
          {slotLabel(activeSlot)}
          {activeSlot.again ? ` · 重考第 ${activeSlot.again} 次` : ''}
          {isSpell && activeSlot.k === 'review' && !activeSlot.again ? ' · 以前学过的' : ''}
        </div>

        {/* 新词：展示单词、图标、例句与中文，进来自动读一遍 */}
        {isNewWord && (
          <div
            style={{
              background: '#f8fafc',
              borderRadius: 14,
              border: '1.5px solid #e2e8f0',
              padding: '12px 14px',
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              {activeWord.emoji && <span style={{ fontSize: 30 }}>{activeWord.emoji}</span>}
              <span style={{ fontSize: 26, fontWeight: 900, color: '#0f172a' }}>{activeWord.en}</span>
              <SmallAudioBtn text={activeWord.en} label="听单词" onPlay={() => setPlays((n) => n + 1)} />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 15.5, fontWeight: 700, color: '#0f172a' }}>{activeWord.ex}</span>
              <SmallAudioBtn text={activeWord.ex} label="听例句" />
            </div>
            <div style={{ fontSize: 14, color: '#475569', marginTop: 4 }}>{activeWord.exZh}</div>
          </div>
        )}

        {/* 复习选意思（review + mean）：先不显示中文 */}
        {!isNewWord && face === 'mean' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span style={{ fontSize: 26, fontWeight: 900, color: '#0f172a' }}>{activeWord.en}</span>
            <SmallAudioBtn text={activeWord.en} label="听读音" onPlay={() => setPlays((n) => n + 1)} />
          </div>
        )}

        {/* 听音选词（review + hear）：先不显示中文和英文拼写 */}
        {isHear && (
          <div style={{ marginBottom: 6 }}>
            <ListenButton text={activeWord.en} label="听读音（可以反复听）" onPlay={() => setPlays((n) => n + 1)} />
            {!okNow && !peeked && plays >= 3 && (
              <div>
                <button
                  type="button"
                  style={{ ...quietBtn, borderStyle: 'dashed', marginBottom: 10 }}
                  onClick={() => setPeeked(true)}
                >
                  听不清：看中文提示（做对不升级）
                </button>
              </div>
            )}
            {peeked && !okNow && (
              <div style={{ fontSize: 15, fontWeight: 800, color: '#0369a1', marginBottom: 8 }}>
                意思：{activeWord.zh}
              </div>
            )}
          </div>
        )}

        {/* 单词拼写（spell）：播放读音、中文、挖空的例句 */}
        {isSpell && (
          <div style={{ marginBottom: 8 }}>
            <ListenButton text={activeWord.en} label="听单词读音" onPlay={() => setPlays((n) => n + 1)} />
            {activeSlot.again ? <SmallAudioBtn text={activeWord.en} label="慢慢听" slow /> : null}
            {activeSlot.help && !okNow && (
              <div data-half-letters="true" style={{ margin: '10px 0', fontSize: 22, fontWeight: 900, letterSpacing: 2, color: '#0369a1', fontFamily: 'ui-monospace, Menlo, monospace' }}>
                {halfLetters(activeWord.en)}
                <span style={{ fontSize: 13, letterSpacing: 0, marginLeft: 10, color: '#64748b' }}>补齐后写出整个单词，之后还要自己拼一次</span>
              </div>
            )}
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', lineHeight: 1.55, marginBottom: 4 }}>
              {wq.promptEl}
            </div>
            <div style={{ fontSize: 13.5, color: '#64748b', marginBottom: 4 }}>{activeWord.exZh}</div>
          </div>
        )}

        <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 700, marginBottom: 12 }}>{wq.promptZh}</div>

        {!okNow && (
          <>
            {isSpell ? (
              <input
                type="text"
                value={text}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="拼写英语单词"
                onFocus={scrollOnFocus}
                onChange={(e) => {
                  setText(e.target.value);
                  setWarn(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitWord();
                }}
                placeholder="输入英语单词"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '2px solid #cbd5e1',
                  fontSize: 17,
                  fontWeight: 700,
                  marginBottom: 12,
                }}
              />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 10, marginBottom: 12 }}>
                {wq.options.map((opt, i) => (
                  <button
                    key={i}
                    type="button"
                    data-choice-idx={i}
                    onClick={() => {
                      setChoice(i);
                      setWarn(null);
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      minHeight: 46,
                      borderRadius: 12,
                      fontWeight: 700,
                      fontSize: 15.5,
                      color: '#0f172a',
                      cursor: 'pointer',
                      border: choice === i ? `2px solid ${ACCENT}` : '1.5px solid #cbd5e1',
                      background: choice === i ? '#f0f9ff' : '#fff',
                    }}
                  >
                    <span style={{ color: ACCENT, fontWeight: 900, marginRight: 8 }}>
                      {String.fromCharCode(65 + i)}.
                    </span>
                    {opt}
                  </button>
                ))}
              </div>
            )}

            {warn && (
              <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
                {warn}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" style={quietBtn} onClick={reportWord}>
                  <Flag size={14} /> 报错
                </button>
                {!activeSlot.sk && (
                  <button type="button" style={quietBtn} onClick={skipWord}>
                    <SkipForward size={14} /> 先做下一道（还会回来）
                  </button>
                )}
              </div>
              <button type="button" data-core-submit="true" style={mainBtn(false)} onClick={submitWord}>
                提交
              </button>
            </div>
          </>
        )}

        {okNow && (
          <div style={{ padding: '14px 16px', borderRadius: 14, background: '#ecfdf5', border: '1.5px solid #6ee7b7' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 900, fontSize: 16, marginBottom: 6 }}>
              <CheckCircle2 size={20} /> 做对了
            </div>
            <div style={{ fontSize: 14, color: '#047857', lineHeight: 1.65, marginBottom: 12, whiteSpace: 'pre-wrap' }}>
              {justOk?.note}
            </div>
            <button
              type="button"
              data-core-next="true"
              style={mainBtn(false, '#059669')}
              onClick={() => setJustOk(null)}
            >
              {day.done ? '看结果' : '下一题'}
            </button>
          </div>
        )}
      </section>
    );
  }

  // 8) 题目格：listen / pattern / read / write / speak
  const item = activeItem!;

  /** 报错；返回 false 表示今天报错的题已经够多，这题还要做 */
  const sendReport = (expected: string, prompt: string, typed: string, remedy?: string): boolean => {
    onReport({
      id: `fb_ec_${Date.now()}`,
      date: todayStr,
      questionId: item.id,
      greek: prompt.slice(0, 180),
      expected,
      userTyped: typed || '(空)',
      status: 'pending',
      reason: 'other',
      note: '[英语区块四]',
    });
    const cur = latestCore();
    const next = leaveCoreSlot(cur, todayStr, activeSlot, 'report');
    if (next === cur) return false;
    if (remedy) clearRemedyProgress(remedy);
    persistCore(next, []);
    return true;
  };

  // 8a) 连词成句、听写句子
  if (isSentenceKind(item.kind)) {
    const answerSentence = (ok: boolean, typed: string) => {
      const cur = latestCore();
      if (ok) setJustOk({ slotIndex: activeSlot.i, note: `${item.expectedAnswer}\n${item.explanation.coreRuleZh}` });
      if (activeSlot.r !== 'wrong') {
        const out = settleItem(cur, todayStr, activeSlot, { ok, ...timing(), text: typed });
        persistCore(ok ? out.st : bumpCoreTries(out.st, todayStr, activeSlot), out.logs);
      } else if (ok) {
        const log: AnswerLogEntry = {
          d: todayStr, m: CORE_MODULE, q: item.id, ok: true, h: false, fu: true, fuAttempts: activeSlot.tries || 1,
          ms: Math.min(300000, Math.max(300, Date.now() - (activeSlot.at || Date.now()))), t: Date.now(), a: typed.slice(0, 120),
        };
        persistCore(leaveCoreSlot(cur, todayStr, activeSlot, 'fixed'), [log]);
      } else persistCore(bumpCoreTries(cur, todayStr, activeSlot), []);
    };
    return (
      <section
        style={box}
        data-english-core={okNow ? 'ok' : activeSlot.r === 'wrong' ? 'wrong' : 'ask'}
        data-slot-kind={item.kind}
        data-slot-index={activeSlot.i}
        data-item-id={item.id}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
          {heading(`每日英语课程 · ${lessonHeading}`)}
          <div style={{ fontSize: 13, color: '#64748b', fontWeight: 700 }}>
            已做 {cleared} / {day.slots.length}
          </div>
        </div>
        {dots}
        <div style={{ fontSize: 13, fontWeight: 800, color: ACCENT, marginBottom: 6 }}>
          {slotLabel(activeSlot)}
          {activeSlot.chk && (activeSlot.chk === 1 ? ' · 上次写错，再来一次' : ' · 第 7 天检查')}
        </div>
        {okNow ? (
          <div style={{ padding: '14px 16px', borderRadius: 14, background: '#ecfdf5', border: '1.5px solid #6ee7b7' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 900, fontSize: 16, marginBottom: 6 }}>
              <CheckCircle2 size={20} /> 做对了
            </div>
            <div style={{ fontSize: 15, color: '#047857', lineHeight: 1.65, marginBottom: 12, whiteSpace: 'pre-wrap' }}>{justOk?.note}</div>
            <button type="button" data-core-next="true" style={mainBtn(false, '#059669')} onClick={() => setJustOk(null)}>
              {day.done ? '看结果' : '下一题'}
            </button>
          </div>
        ) : (
          <EnglishSentenceTask
            key={`${todayStr}:${activeSlot.i}`}
            item={item}
            tries={activeSlot.r === 'wrong' ? activeSlot.tries || 1 : 0}
            canSkip={activeSlot.r !== 'wrong' && !activeSlot.sk}
            onAnswer={answerSentence}
            onSkip={() => persistCore(leaveCoreSlot(latestCore(), todayStr, activeSlot, 'skip'), [])}
            onReport={(typed) => sendReport(item.expectedAnswer, `${slotLabel(activeSlot)} ${item.expectedAnswer} | ${item.explanation.coreRuleZh}`, typed)}
          />
        )}
      </section>
    );
  }

  const shown = itemFaces!.shown;
  const variant = itemFaces!.variant;
  const isWrite = item.kind === 'write';
  const isSpeak = item.kind === 'speak';
  const isChoice = shown.qType === 'choice';
  const wrong = activeSlot.r === 'wrong';
  const remedyKey = `ec_${item.id}_${activeSlot.i}@${activeSlot.at || 0}`;

  const submitItem = async () => {
    if (busy) return;
    if (isSpeak && !micDenied) return;

    if (isChoice ? choice === null : !text.trim()) {
      setWarn(isChoice ? '先选一个答案' : '先写出你能想到的答案');
      return;
    }
    if (!isChoice) {
      const v = validateSeriousAttempt(text, shown.qType === 'short_zh' ? 'zh' : 'en', isWrite ? undefined : shown.expectedAnswer);
      if (!v.ok) {
        setWarn('请用英文写出你的答案');
        return;
      }
    }
    if (isWrite && (text.trim().match(/[A-Za-z']+/g) || []).length < 3) {
      setWarn('写成完整一句，至少 3 个词');
      return;
    }

    setWarn(null);
    setBusy(true);
    try {
      // 写句：流程同学校英语
      if (isWrite) {
        const curNote = writeNote?.slotIndex === activeSlot.i ? writeNote : null;
        const copied = Boolean(curNote?.polished && sameSentence(text, curNote.polished));
        const res = copied
          ? { isAcceptable: true, feedbackZh: '', polishedEn: '' }
          : await gradeEnglishSentenceOnline({
              questionEn: item.promptEl,
              questionZh: item.promptZh,
              mustZh: item.mustZh || '',
              sample: item.expectedAnswer,
              studentAnswer: text.trim(),
            });
        if (!res) {
          setAiDown(true);
          setWarn(AI_NO_RESPONSE_WRITE_MSG);
          return;
        }
        setAiDown(false);
        const cur = latestCore();
        if (res.isAcceptable) {
          const better = res.polishedEn && !sameSentence(res.polishedEn, text) ? `更自然的写法：${res.polishedEn}` : '';
          setJustOk({ slotIndex: activeSlot.i, note: [res.feedbackZh, better].filter(Boolean).join('\n') || '这句写对了。' });
          if (wrong) {
            const nextSt = leaveCoreSlot(cur, todayStr, activeSlot, 'fixed');
            const log: AnswerLogEntry = {
              d: todayStr,
              m: CORE_MODULE,
              q: item.id,
              ok: true,
              h: false,
              fu: true,
              fuAttempts: (activeSlot.tries || 0) + 1,
              ms: Math.min(300000, Math.max(300, Math.round(Date.now() - (activeSlot.at || Date.now())))),
              t: Date.now(),
              a: text.trim().slice(0, 120),
            };
            persistCore(nextSt, [log]);
          } else {
            const out = settleItem(cur, todayStr, activeSlot, { ok: true, ...timing(), text: text.trim() });
            persistCore(out.st, out.logs);
          }
          return;
        }

        const tries = (activeSlot.tries || 0) + 1;
        setWriteNote({
          slotIndex: activeSlot.i,
          feedback: res.feedbackZh || '还差一点，对照要求再改一次。',
          ...(tries > SHOW_POLISHED_AFTER ? { polished: res.polishedEn } : {}),
        });
        if (wrong) {
          persistCore(bumpCoreTries(cur, todayStr, activeSlot), []);
        } else {
          const out = settleItem(cur, todayStr, activeSlot, { ok: false, ...timing(), text: text.trim() });
          persistCore(bumpCoreTries(out.st, todayStr, activeSlot), out.logs);
        }
        return;
      }

      // 跟读降级听写（没有麦克风权限）：用 gradeMasteryAnswer 判
      if (isSpeak && micDenied) {
        const res = await gradeMasteryAnswer({
          qType: 'short_en',
          userAnswer: text,
          expectedAnswer: item.expectedAnswer,
          acceptableAnswers: item.acceptableAnswers,
          promptEl: item.promptEl,
          promptZh: item.promptZh,
          cloudAltMap: sharedState.alternative_translations,
        });
        const cur = latestCore();
        if (res.ok) {
          setJustOk({ slotIndex: activeSlot.i, note: `原句：${item.expectedAnswer}` });
          if (wrong) {
            const nextSt = leaveCoreSlot(cur, todayStr, activeSlot, 'fixed');
            const log: AnswerLogEntry = {
              d: todayStr,
              m: CORE_MODULE,
              q: item.id,
              ok: true,
              h: Boolean(peeked),
              fu: true,
              fuAttempts: (activeSlot.tries || 0) + 1,
              ms: Math.min(300000, Math.max(300, Math.round(Date.now() - startRef.current))),
              t: Date.now(),
              a: text.trim().slice(0, 120),
            };
            persistCore(nextSt, [log]);
          } else {
            const out = settleItem(cur, todayStr, activeSlot, { ok: true, ...timing(), peeked, text: text.trim() });
            persistCore(out.st, out.logs);
          }
          return;
        }

        const tries = (activeSlot.tries || 0) + 1;
        setDictationWrong({ slotIndex: activeSlot.i, tries });
        setWarn('还没写对，再听一遍改一改。');
        if (wrong) {
          persistCore(bumpCoreTries(cur, todayStr, activeSlot), []);
        } else {
          const out = settleItem(cur, todayStr, activeSlot, { ok: false, ...timing(), peeked, text: text.trim() });
          persistCore(bumpCoreTries(out.st, todayStr, activeSlot), out.logs);
        }
        return;
      }

      // 听力 / 句型 / 阅读
      const res = await gradeMasteryAnswer({
        qType: shown.qType,
        userAnswer: text,
        choiceIndex: choice ?? undefined,
        options: shown.options,
        answerIndex: shown.answerIndex,
        expectedAnswer: shown.expectedAnswer,
        acceptableAnswers: shown.acceptableAnswers,
        promptEl: shown.promptEl,
        promptZh: shown.promptZh,
        cloudAltMap: sharedState.alternative_translations,
      });
      if (res.aiUnavailable) {
        setWarn(AI_NO_RESPONSE_MSG);
        return;
      }
      const out = settleItem(latestCore(), todayStr, activeSlot, {
        ok: res.ok,
        ...timing(),
        peeked,
        text: isChoice ? shown.options[choice ?? -1] : text,
      });
      if (res.ok) setJustOk({ slotIndex: activeSlot.i, note: `答案：${shown.expectedAnswer}\n${item.explanation.coreRuleZh}` });
      persistCore(out.st, out.logs);
    } finally {
      setBusy(false);
    }
  };

  const finishSpeakRecorded = () => {
    if (!speakReady) return;
    if (!text.trim()) return setWarn('先写出空格里的词');
    // 光出声不算：要写得出句子里的词，才说明真的听了、说了
    if (!sameSpell(text, speakKeyWord(item.expectedAnswer))) {
      setKeyTries(keyTries + 1);
      return setWarn('还不对，再听一遍原句。');
    }
    const out = settleItem(latestCore(), todayStr, activeSlot, { ok: true, ...timing(), text: text.trim() });
    // 没有判发音对错，不算进正确率
    persistCore(out.st, out.logs.map((l) => ({ ...l, extra: true })));
  };

  const remedyDone = (r: RemedyResult) => {
    const nextSt = leaveCoreSlot(latestCore(), todayStr, activeSlot, 'fixed');
    clearRemedyProgress(remedyKey);
    const log: AnswerLogEntry = {
      d: todayStr,
      m: CORE_MODULE,
      q: `${item.id.slice(0, 36)}_fu`,
      ok: r.variantOk,
      h: false,
      fu: true,
      fuAttempts: r.attempts,
      ms: Math.min(300000, Math.max(300, Math.round(r.elapsedMs))),
      t: Date.now(),
      ...(r.reason ? { rs: r.reason } : {}),
      ...(r.needsTutor ? { nt: true } : {}),
      ...remedyLogFields(r),
    };
    const mastery = ensureAdaptiveMasteryState(stateRef.current, todayStr);
    persistCore(
      nextSt,
      [log],
      r.needsTutor
        ? {
            tutorList: upsertTutorItem(mastery.tutorList, {
              id: item.id,
              date: todayStr,
              topicZh: item.topicZh,
              promptEl: shown.promptEl.slice(0, 400),
              promptZh: shown.promptZh.slice(0, 300),
              bookCode: `english_core:w${item.week}d${item.day}`,
            }),
          }
        : {}
    );
  };

  const skipItem = () => {
    clearRemedyProgress(remedyKey);
    persistCore(leaveCoreSlot(latestCore(), todayStr, activeSlot, 'skip'), []);
  };

  const reportItem = (typed?: string) => {
    const passed = sendReport(
      shown.expectedAnswer,
      `${shown.listen ? `[听] ${shown.listen} ` : ''}${shown.promptEl} | ${shown.promptZh}`,
      typed || (isChoice ? shown.options[choice ?? -1] : text) || '',
      remedyKey
    );
    if (!passed) setWarn('报错收到了。今天报错的题已经够多，这题还要做。');
  };

  const saveWriteUngraded = () => {
    persistCore(leaveCoreSlot(latestCore(), todayStr, activeSlot, 'save'), [
      {
        d: todayStr,
        m: CORE_MODULE,
        q: item.id,
        ok: false,
        h: false,
        s: true,
        ms: 0,
        t: Date.now(),
        a: text.trim().slice(0, 120),
      },
    ]);
  };

  const note = writeNote?.slotIndex === activeSlot.i ? writeNote : null;
  const dictTries = dictationWrong?.slotIndex === activeSlot.i ? dictationWrong.tries : activeSlot.tries || 0;
  const showInput = !okNow && (!wrong || isWrite || (isSpeak && micDenied));

  return (
    <section
      style={box}
      data-english-core={wrong ? 'wrong' : okNow ? 'ok' : 'ask'}
      data-slot-kind={isSpeak && micDenied ? 'speak_dictation' : item.kind}
      data-slot-index={activeSlot.i}
      data-item-id={item.id}
      data-item-variant={shown.id === item.id ? '0' : '1'}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
        {heading(`每日英语课程 · ${lessonHeading}`)}
        <div style={{ fontSize: 13, color: '#64748b', fontWeight: 700 }}>
          已做 {cleared} / {day.slots.length}
        </div>
      </div>
      {dots}
      {day.words && (
        <div data-words-done="true" style={{ padding: '8px 12px', borderRadius: 10, background: '#ecfdf5', color: '#065f46', fontSize: 13.5, fontWeight: 800, marginBottom: 10 }}>
          今天的单词背完了。把下面的练习也做完，区块四才算完成。
        </div>
      )}

      <div style={{ fontSize: 13, fontWeight: 800, color: ACCENT, marginBottom: 6 }}>
        {slotLabel(activeSlot)}
        {activeSlot.chk && (activeSlot.chk === 1 ? ' · 上次答错，再考一次' : ' · 第 7 天检查')}
      </div>

      {/* 跟读（正常麦克风模式） */}
      {isSpeak && !micDenied && (
        <>
          {shown.listen && (
            <>
              <div data-speak-sentence="true" style={{ fontSize: 20, fontWeight: 900, color: '#0f172a', lineHeight: 1.55, marginBottom: 8 }}>
                {speakReady && keyTries < 2 ? shown.listen.replace(new RegExp(`\\b${speakKeyWord(item.expectedAnswer)}\\b`, 'g'), '____') : shown.listen}
              </div>
              <div>
                <ListenButton text={shown.listen} label="听原句（可以反复听）" />
              </div>
            </>
          )}
          <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 600, marginBottom: 6 }}>{shown.promptZh}</div>
          {item.mustZh && (
            <div style={{ fontSize: 13.5, color: '#0369a1', fontWeight: 700, marginBottom: 12 }}>
              注意：{item.mustZh}
            </div>
          )}

          <div style={{ marginBottom: 14 }}>
            <SpeakRecorder
              key={activeSlot.i}
              onReady={() => setSpeakReady(true)}
              onUnavailable={() => setMicDenied(true)}
            />
          </div>

          {!speakReady && (
            <div style={{ fontSize: 13, color: '#64748b', fontWeight: 700, marginBottom: 10 }}>
              录好以后，还要写出句子里的一个词。
            </div>
          )}
          {speakReady && (
            <>
              <input
                type="text"
                value={text}
                data-speak-key="true"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="写出空格里的词"
                onFocus={scrollOnFocus}
                onChange={(e) => {
                  setText(e.target.value);
                  setWarn(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) finishSpeakRecorded();
                }}
                placeholder="写出空格里的词"
                style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12, border: '2px solid #cbd5e1', fontSize: 17, fontWeight: 700, marginBottom: 12 }}
              />
              {warn && (
                <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
                  {warn}
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" style={quietBtn} onClick={() => reportItem()}>
                <Flag size={14} /> 报错
              </button>
              {!activeSlot.sk && (
                <button type="button" style={quietBtn} onClick={skipItem}>
                  <SkipForward size={14} /> 先做下一道（还会回来）
                </button>
              )}
            </div>
            <button
              type="button"
              data-speak-next="true"
              disabled={!speakReady}
              style={mainBtn(!speakReady, '#059669')}
              onClick={finishSpeakRecorded}
            >
              下一题
            </button>
          </div>
        </>
      )}

      {/* 跟读降级听写（没有麦克风权限） */}
      {isSpeak && micDenied && (
        <>
          <div
            data-dictation-fallback="true"
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              background: '#f0f9ff',
              border: '1px solid #7dd3fc',
              color: '#0369a1',
              fontSize: 13.5,
              fontWeight: 800,
              marginBottom: 10,
            }}
          >
            没有麦克风，这题改成听写。
          </div>
          {shown.listen && (
            <div>
              <ListenButton text={shown.listen} label="播放原句（可以反复听）" onPlay={() => setPlays((n) => n + 1)} />
            </div>
          )}
          <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 600, marginBottom: 10 }}>
            听句子，把它完整写出来。
          </div>
          {wrong && dictTries >= 2 && !okNow && (
            <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fff7ed', border: '1px solid #fdba74', color: '#7c2d12', fontSize: 14, fontWeight: 700, marginBottom: 10 }}>
              原句：{item.expectedAnswer}。照着写一遍就能过。
            </div>
          )}
        </>
      )}

      {/* 听力 / 句型 / 阅读 / 写句 的题干 */}
      {!isSpeak && (
        <>
          {shown.listen && (
            <div>
              <ListenButton text={shown.listen} onPlay={() => setPlays((n) => n + 1)} />
            </div>
          )}
          {shown.listen && showInput && !peeked && plays >= 3 && (
            <button
              type="button"
              style={{ ...quietBtn, borderStyle: 'dashed', marginBottom: 10 }}
              onClick={() => setPeeked(true)}
            >
              听不清：看原文（做对不升级）
            </button>
          )}
          {shown.listen && (peeked || okNow) && (
            <div style={{ fontSize: 15.5, fontWeight: 700, color: '#0369a1', marginBottom: 10 }}>{shown.listen}</div>
          )}
          <div style={{ fontSize: 17.5, fontWeight: 800, color: '#0f172a', lineHeight: 1.6, whiteSpace: 'pre-wrap', marginBottom: 6 }}>
            {shown.promptEl}
          </div>
          <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 600, lineHeight: 1.5, marginBottom: 12 }}>
            {shown.promptZh}
          </div>
        </>
      )}

      {isWrite && showInput && (
        <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.7, marginBottom: 10 }}>
          {item.mustZh && <div>要做到：{item.mustZh}</div>}
          {(item.helpWords || []).length > 0 && <div>可以用：{(item.helpWords || []).join(' / ')}</div>}
        </div>
      )}

      {isWrite && wrong && !okNow && (
        <div style={{ padding: '12px 14px', borderRadius: 12, background: '#fff7ed', border: '1.5px solid #fdba74', color: '#7c2d12', fontSize: 14, lineHeight: 1.65, marginBottom: 12 }}>
          {note?.feedback || '还差一点，对照要求再改一次。'}
          {note?.polished && (
            <div style={{ marginTop: 6 }}>
              参考写法：<b>{note.polished}</b>。看懂后再自己写一遍。
            </div>
          )}
        </div>
      )}

      {/* 答题区（除正常跟读外） */}
      {(!isSpeak || micDenied) && showInput && (
        <>
          {isChoice && !isSpeak ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 10, marginBottom: 12 }}>
              {shown.options.map((opt, i) => (
                <button
                  key={i}
                  type="button"
                  data-choice-idx={i}
                  onClick={() => {
                    setChoice(i);
                    setWarn(null);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    minHeight: 46,
                    borderRadius: 12,
                    fontWeight: 700,
                    fontSize: 15.5,
                    color: '#0f172a',
                    cursor: 'pointer',
                    border: choice === i ? `2px solid ${ACCENT}` : '1.5px solid #cbd5e1',
                    background: choice === i ? '#f0f9ff' : '#fff',
                  }}
                >
                  <span style={{ color: ACCENT, fontWeight: 900, marginRight: 8 }}>
                    {String.fromCharCode(65 + i)}.
                  </span>
                  {opt}
                </button>
              ))}
            </div>
          ) : (
            <input
              type="text"
              value={text}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label={isWrite ? '写一句英语' : isSpeak ? '听写句子' : '英语答案'}
              onFocus={scrollOnFocus}
              onChange={(e) => {
                setText(e.target.value);
                setWarn(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submitItem();
              }}
              placeholder={isWrite ? '写一句完整的英语' : isSpeak ? '写出听到的英语句子' : '输入英语答案'}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '12px 14px',
                borderRadius: 12,
                border: '2px solid #cbd5e1',
                fontSize: 17,
                fontWeight: 700,
                marginBottom: 12,
              }}
            />
          )}

          {warn && (
            <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
              {warn}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" style={quietBtn} onClick={() => reportItem()}>
                <Flag size={14} /> 报错
              </button>
              {(wrong || !activeSlot.sk) && (
                <button type="button" style={quietBtn} onClick={skipItem}>
                  <SkipForward size={14} /> {wrong ? '先放下，往下做' : '先做下一道（还会回来）'}
                </button>
              )}
              {aiDown && isWrite && (
                <button type="button" style={quietBtn} onClick={saveWriteUngraded}>
                  先存下这句，往下做
                </button>
              )}
            </div>
            <button type="button" data-core-submit="true" disabled={busy} style={mainBtn(busy)} onClick={() => void submitItem()}>
              {busy ? '正在检查…' : '提交'}
            </button>
          </div>
        </>
      )}

      {/* 做对反馈 */}
      {okNow && (
        <div style={{ padding: '14px 16px', borderRadius: 14, background: '#ecfdf5', border: '1.5px solid #6ee7b7' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 900, fontSize: 16, marginBottom: 6 }}>
            <CheckCircle2 size={20} /> 做对了
          </div>
          <div style={{ fontSize: 14, color: '#047857', lineHeight: 1.65, marginBottom: 12, whiteSpace: 'pre-wrap' }}>
            {justOk?.note}
          </div>
          <button
            type="button"
            data-core-next="true"
            style={mainBtn(false, '#059669')}
            onClick={() => setJustOk(null)}
          >
            {day.done ? '看结果' : '下一题'}
          </button>
        </div>
      )}

      {warn && !okNow && ((wrong && !isWrite && !isSpeak) || (isSpeak && !micDenied && !speakReady)) && (
        <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, margin: '10px 0' }}>{warn}</div>
      )}

      {/* 听力 / 句型 / 阅读答错后进 RemedyCoach */}
      {wrong && !isWrite && !isSpeak && !okNow && (
        <RemedyCoach
          key={remedyKey}
          progressKey={remedyKey}
          question={shown}
          variant={variant}
          siblings={itemSiblings}
          doneIds={doneItemIds}
          wrongChoice={isChoice ? choice : null}
          wrongText={text}
          cloudAltMap={sharedState.alternative_translations}
          onDone={remedyDone}
          onSkip={skipItem}
          onReport={(a) => reportItem(a)}
        />
      )}
    </section>
  );
};
