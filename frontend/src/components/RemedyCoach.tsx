import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { playEnglish } from '../lib/englishAudio';
import { gradeMasteryAnswer } from '../lib/adaptiveMasteryService';
import { AI_NO_RESPONSE_MSG, explainMistakeOnline, validateSeriousAttempt } from '../lib/holidayService';
import { MathWalkthrough } from './MathWalkthrough';
import { tipGivesAway, type WalkStats } from '../lib/mathVisual';
import {
  buildRemedyCards,
  firstHint,
  maskAnswer,
  neutralizeOptionLetters,
  pickEasierQuestion,
  type RemedyQuestion,
  type RemedyReason,
  type RemedyResult,
} from '../lib/remedy';

type Stage = 'retry' | 'walk' | 'cards' | 'reason' | 'variant' | 'reteach' | 'easier' | 'done';

interface SavedProgress {
  stage: Stage;
  cardIdx: number;
  reason?: RemedyReason;
  variantOk?: boolean;
  passed?: boolean;
  variantAnswer?: string;
  retryOk?: boolean;
  walk?: WalkStats;
  walk2?: WalkStats;
  startedAt: number;
}

const STORE_KEY = 'leon_remedy_progress_v1';

const readStore = (): Record<string, SavedProgress> => {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
  } catch {
    return {};
  }
};

/** 进度存本机：刷新、切走再回来都从原来那一步继续，跳不过去 */
const writeStore = (key: string, value: SavedProgress | null) => {
  try {
    const all = readStore();
    if (value) all[key] = value;
    else delete all[key];
    const keep = Object.entries(all).sort((a, b) => b[1].startedAt - a[1].startedAt).slice(0, 30);
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    // 本机存储不可用时照常往下走，只是刷新后从第一步开始
  }
};

export const clearRemedyProgress = (key: string) => writeStore(key, null);

interface RemedyCoachProps {
  /** 同一次答错固定不变；换一天或重做要换 key */
  progressKey: string;
  question: RemedyQuestion;
  /** 换的新题；同一次答错里不能变 */
  variant: RemedyQuestion;
  siblings: RemedyQuestion[];
  doneIds: Set<string>;
  wrongChoice?: number | null;
  wrongText?: string;
  /** Gemini 对他自己写的答案的点评（不含标准答案） */
  feedbackZh?: string | null;
  cloudAltMap?: Record<string, string[]>;
  busy?: boolean;
  onDone: (result: RemedyResult) => void | Promise<void>;
  onSkip: () => void;
  onReport: (studentAnswer: string) => void;
}

const box = (border: string, background: string): React.CSSProperties => ({
  padding: '15px 16px',
  borderRadius: 14,
  border: `2px solid ${border}`,
  background,
});

const primaryBtn = (disabled: boolean): React.CSSProperties => ({
  padding: '11px 22px',
  minHeight: 44,
  borderRadius: 11,
  border: 'none',
  background: disabled ? '#94a3b8' : '#6d28d9',
  color: '#fff',
  fontWeight: 800,
  fontSize: 15,
  cursor: disabled ? 'not-allowed' : 'pointer',
});

const langOf = (t: RemedyQuestion['qType']): 'el' | 'en' | 'math' | 'zh' =>
  t === 'short_el' ? 'el' : t === 'short_en' ? 'en' : t === 'math_input' ? 'math' : 'zh';

export const ListenButton: React.FC<{ text: string; onPlay?: () => void; label?: string }> = ({ text, onPlay, label }) => (
  <button
    type="button"
    data-listen-btn="true"
    onClick={() => {
      playEnglish(text);
      onPlay?.();
    }}
    style={{
      display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 20px', minHeight: 48, marginBottom: 12,
      borderRadius: 12, border: '2px solid #0284c7', background: '#f0f9ff', color: '#0369a1', fontWeight: 800, fontSize: 16, cursor: 'pointer',
    }}
  >
    <Volume2 size={20} /> {label || '播放句子（可以反复听）'}
  </button>
);

const Prompt: React.FC<{ q: RemedyQuestion }> = ({ q }) => (
  <>
    {q.listen && <div><ListenButton text={q.listen} /></div>}
    {q.promptEl && (
      <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 6, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
        {q.promptEl}
      </div>
    )}
    {q.promptZh && (
      <div style={{ fontSize: 14, color: '#475569', fontWeight: 600, marginBottom: 12, lineHeight: 1.5 }}>{q.promptZh}</div>
    )}
    {q.svgDiagram && <div style={{ marginBottom: 12 }} dangerouslySetInnerHTML={{ __html: q.svgDiagram }} />}
  </>
);

/** 选项或输入框 + 提交。out=已经排除的选项 */
const AnswerBox: React.FC<{
  q: RemedyQuestion;
  out?: number[];
  submitLabel: string;
  busy: boolean;
  warn: string | null;
  onSubmit: (a: { choice: number | null; text: string }) => void;
}> = ({ q, out = [], submitLabel, busy, warn, onSubmit }) => {
  const [choice, setChoice] = useState<number | null>(null);
  const [text, setText] = useState('');
  const isChoice = q.qType === 'choice';
  const ready = isChoice ? choice !== null && !out.includes(choice) : Boolean(text.trim());
  const submit = () => {
    if (ready && !busy) onSubmit({ choice, text });
  };
  return (
    <div>
      {isChoice ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 9, marginBottom: 12 }}>
          {q.options.map((opt, idx) => {
            const gone = out.includes(idx);
            const active = choice === idx && !gone;
            return (
              <button
                key={idx}
                type="button"
                disabled={gone || busy}
                onClick={() => setChoice(idx)}
                style={{
                  textAlign: 'left',
                  padding: '11px 13px',
                  minHeight: 44,
                  borderRadius: 11,
                  border: active ? '2px solid #7c3aed' : '1.5px solid #cbd5e1',
                  background: gone ? '#f1f5f9' : active ? '#ede9fe' : '#fff',
                  color: gone ? '#94a3b8' : '#0f172a',
                  textDecoration: gone ? 'line-through' : 'none',
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: gone ? 'not-allowed' : 'pointer',
                }}
              >
                <span style={{ color: gone ? '#94a3b8' : '#6d28d9', fontWeight: 900, marginRight: 7 }}>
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
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder={
            { el: '输入希腊语答案…', en: '输入英语答案…', math: '输入计算结果…', zh: '输入中文答案…' }[langOf(q.qType)]
          }
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '12px 14px',
            borderRadius: 11,
            border: '2px solid #a78bfa',
            fontSize: 16,
            fontWeight: 700,
            marginBottom: 12,
          }}
        />
      )}
      {warn && <div style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>{warn}</div>}
      <button type="button" disabled={!ready || busy} onClick={submit} style={primaryBtn(!ready || busy)}>
        {busy ? '正在检查…' : submitLabel}
      </button>
    </div>
  );
};

const cleanLetters = (q: RemedyQuestion): RemedyQuestion => ({
  ...q,
  explanation: {
    coreRuleZh: neutralizeOptionLetters(q.explanation.coreRuleZh, q),
    stepByStepZh: neutralizeOptionLetters(q.explanation.stepByStepZh, q),
    trapTipZh: neutralizeOptionLetters(q.explanation.trapTipZh, q),
  },
});

const REASONS: Array<{ key: RemedyReason; label: string }> = [
  { key: 'read', label: '没看懂题目' },
  { key: 'rule', label: '方法或规则不会' },
  { key: 'slip', label: '会做，但粗心了' },
];

/**
 * 答错后「学会为止」：再试一次 → 动手小卡 → 选错因 → 换新题 → 还错就换讲法、退一级（最多两轮）。
 * 标准答案只在小卡做完之后才出现；换新题时讲解收起来，照抄做不出来。
 */
export const RemedyCoach: React.FC<RemedyCoachProps> = ({
  progressKey,
  question: rawQuestion,
  variant: rawVariant,
  siblings: rawSiblings,
  doneIds,
  wrongChoice,
  wrongText,
  feedbackZh,
  cloudAltMap,
  busy = false,
  onDone,
  onSkip,
  onReport,
}) => {
  const question = useMemo(() => cleanLetters(rawQuestion), [rawQuestion]);
  const variant = useMemo(() => cleanLetters(rawVariant), [rawVariant]);
  const siblings = useMemo(() => rawSiblings.map(cleanLetters), [rawSiblings]);
  const [progress, setProgress] = useState<SavedProgress>(
    () => readStore()[progressKey] || { stage: 'retry', cardIdx: 0, startedAt: Date.now() }
  );
  const [checking, setChecking] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  const [outOpts, setOutOpts] = useState<number[]>(typeof wrongChoice === 'number' && wrongChoice >= 0 ? [wrongChoice] : []);
  const [cardOut, setCardOut] = useState<number[]>([]);
  const [misses, setMisses] = useState(0);
  const [calcText, setCalcText] = useState('');
  const [aiText, setAiText] = useState<{ why: string; way: string } | 'loading' | null>('loading');
  const [variantSeen, setVariantSeen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const lastAnswerRef = useRef(wrongText || '');
  const doneRef = useRef(false);

  useEffect(() => {
    doneRef.current = false;
    setFinishing(false);
  }, [progressKey]);

  const update = (patch: Partial<SavedProgress>) => {
    const next = { ...progress, ...patch };
    writeStore(progressKey, next);
    setProgress(next);
    setWarn(null);
    setCardOut([]);
    setMisses(0);
    setCalcText('');
  };

  // 小卡在这次答错里固定不变
  const cards = useMemo(() => buildRemedyCards(question, siblings), [question.id, siblings]);
  const easier = useMemo(
    () =>
      pickEasierQuestion(
        variant,
        siblings,
        [`${question.promptEl}${question.promptZh}`, `${variant.promptEl}${variant.promptZh}`],
        doneIds
      ),
    // doneIds 每次渲染都是新集合，只在换题时重挑，免得题目中途变
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, variant.id, siblings]
  );

  // 提醒里写着要他自己填的数，就先不给看
  const safeTip = (t: string) =>
    question.visual && tipGivesAway(t, question.visual, `${question.promptEl} ${question.promptZh}`) ? '' : t;
  const trapTip = safeTip(question.explanation.trapTipZh);

  // 图解没取到（断网、刷新后还在下载）时改用动手小卡，不留空白页
  const stage = progress.stage === 'walk' && !question.visual ? 'cards' : progress.stage;
  const cardIdx = Math.min(progress.cardIdx, cards.length - 1);
  const card = cards[cardIdx];

  useEffect(() => {
    if (stage !== 'reteach') return;
    let live = true;
    void explainMistakeOnline({
      questionEl: variant.promptEl,
      questionZh: variant.promptZh,
      expected: variant.expectedAnswer,
      studentAnswer: progress.variantAnswer || '',
      explanationZh: variant.explanation.stepByStepZh,
    }).then((r) => {
      if (live) setAiText(r ? { why: r.whyWrongZh, way: r.newWayZh } : null);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, progressKey]);

  const check = async (q: RemedyQuestion, a: { choice: number | null; text: string }): Promise<boolean | null> => {
    if (q.qType !== 'choice') {
      const v = validateSeriousAttempt(a.text, langOf(q.qType), q.expectedAnswer);
      if (!v.ok) {
        setWarn(v.reason);
        return null;
      }
    }
    lastAnswerRef.current = q.qType === 'choice' ? q.options[a.choice ?? -1] || '' : a.text;
    setChecking(true);
    try {
      const res = await gradeMasteryAnswer({
        qType: q.qType,
        userAnswer: a.text,
        choiceIndex: a.choice ?? undefined,
        options: q.options,
        answerIndex: q.answerIndex,
        expectedAnswer: q.expectedAnswer,
        acceptableAnswers: q.acceptableAnswers,
        promptEl: q.promptEl,
        promptZh: q.promptZh,
        cloudAltMap,
      });
      if (res.aiUnavailable) {
        setWarn(AI_NO_RESPONSE_MSG);
        return null;
      }
      return res.ok;
    } finally {
      setChecking(false);
    }
  };

  const nextCard = () => (cardIdx + 1 < cards.length ? update({ cardIdx: cardIdx + 1 }) : update({ stage: 'reason' }));

  const submitRetry = async (a: { choice: number | null; text: string }) => {
    const ok = await check(question, a);
    if (ok === null) return;
    // 数学题有图解的，再试做对了也要看：可能只是排除法蒙对的
    update({ stage: question.visual ? 'walk' : ok ? 'reason' : 'cards', cardIdx: 0, retryOk: ok });
  };

  const submitOriginal = async (a: { choice: number | null; text: string }) => {
    const ok = await check(question, a);
    if (ok === null) return;
    if (ok) {
      nextCard();
      return;
    }
    setMisses((n) => n + 1);
    if (question.qType === 'choice' && a.choice !== null) setOutOpts((o) => [...o, a.choice as number]);
    setWarn('还不对。把上面的讲解再对一遍，看看是哪一步没跟上。');
  };

  const submitVariant = async (a: { choice: number | null; text: string }) => {
    const ok = await check(variant, a);
    if (ok === null) return;
    if (ok) update({ stage: 'done', variantOk: true, passed: true });
    else update({ stage: 'reteach', variantOk: false, variantAnswer: lastAnswerRef.current });
  };

  const submitEasier = async (a: { choice: number | null; text: string }) => {
    if (!easier) return;
    const ok = await check(easier, a);
    if (ok === null) return;
    update({ stage: 'done', passed: ok });
  };

  const isBusy = busy || finishing;

  const finish = () => {
    if (doneRef.current || isBusy) return;
    doneRef.current = true;
    setFinishing(true);
    try {
      const maybePromise = onDone({
        reason: progress.reason || 'rule',
        variantOk: Boolean(progress.variantOk),
        attempts: progress.variantOk ? 1 : 2,
        needsTutor: !progress.passed,
        elapsedMs: Math.max(500, Date.now() - progress.startedAt),
        retryOk: progress.retryOk,
        variantAnswer: progress.variantAnswer,
        walk: progress.walk,
        walk2: progress.walk2,
      });
      Promise.resolve(maybePromise).catch(() => {
        doneRef.current = false;
        setFinishing(false);
      });
    } catch {
      doneRef.current = false;
      setFinishing(false);
    }
  };

  const revealed = misses >= 2;
  const stepText = (masked: boolean) => (
    <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.7, background: '#fff', borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
      <div style={{ whiteSpace: 'pre-wrap' }}>
        {masked ? maskAnswer(question.explanation.stepByStepZh, question) : question.explanation.stepByStepZh}
      </div>
      {!masked && question.explanation.trapTipZh && (
        <div style={{ marginTop: 6, color: '#9a3412' }}>容易错在：{question.explanation.trapTipZh}</div>
      )}
    </div>
  );

  const title = (s: string, color = '#5b21b6') => (
    <div style={{ fontWeight: 900, fontSize: 16, color, marginBottom: 10 }}>{s}</div>
  );

  return (
    <div data-remedy-stage={stage} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {stage === 'retry' && (
        <div style={box('#fdba74', '#fff7ed')}>
          {title('还不对，先别看答案，再试一次', '#9a3412')}
          <div style={{ fontSize: 14.5, color: '#7c2d12', lineHeight: 1.65, marginBottom: 12 }}>
            {feedbackZh && question.qType !== 'choice' && maskAnswer(feedbackZh, question) === feedbackZh
              ? feedbackZh
              : firstHint({ ...question, explanation: { ...question.explanation, trapTipZh: trapTip, coreRuleZh: safeTip(question.explanation.coreRuleZh) } })}
          </div>
          <AnswerBox q={question} out={outOpts} submitLabel="再交一次" busy={checking} warn={warn} onSubmit={(a) => void submitRetry(a)} />
        </div>
      )}

      {stage === 'walk' && question.visual && (
        <div style={box('#fdba74', '#fff7ed')}>
          {trapTip && (
            <div style={{ fontSize: 14.5, color: '#7c2d12', fontWeight: 700, lineHeight: 1.65, marginBottom: 10 }}>容易错在：{trapTip}</div>
          )}
          <MathWalkthrough id={question.id} visual={question.visual} ownSvg={question.svgDiagram} onDone={(walk) => update({ stage: 'reason', walk })} />
        </div>
      )}

      {stage === 'cards' && (
        <div key={cardIdx} style={box('#a78bfa', '#f5f3ff')}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#6d28d9', marginBottom: 6 }}>
            第 {cardIdx + 1} 步，共 {cards.length} 步
          </div>
          {(card.kind === 'term' || card.kind === 'rule') && (
            <>
              {title(card.ask)}
              <div style={{ display: 'grid', gap: 9 }}>
                {card.options.map((opt, idx) => {
                  const gone = cardOut.includes(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={gone}
                      onClick={() => {
                        if (idx === card.answerIndex) nextCard();
                        else {
                          setCardOut((o) => [...o, idx]);
                          setWarn(card.kind === 'term' ? '不是这个意思。回到题目里，看看它前后的词。' : '这条用不上。想一想题目最后要你求什么。');
                        }
                      }}
                      style={{
                        textAlign: 'left',
                        padding: '11px 13px',
                        minHeight: 44,
                        borderRadius: 11,
                        border: '1.5px solid #cbd5e1',
                        background: gone ? '#f1f5f9' : '#fff',
                        color: gone ? '#94a3b8' : '#0f172a',
                        textDecoration: gone ? 'line-through' : 'none',
                        fontWeight: 700,
                        fontSize: 14.5,
                        lineHeight: 1.55,
                        cursor: gone ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {warn && <div style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginTop: 10 }}>{warn}</div>}
            </>
          )}

          {card.kind === 'calc' && (
            <>
              {title('补上这一步')}
              <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginBottom: 12 }}>{card.ask}</div>
              <AnswerBox
                key={`calc_${misses}`}
                q={{ ...question, qType: 'math_input', options: [], expectedAnswer: card.expected, acceptableAnswers: [] }}
                submitLabel="检查"
                busy={checking}
                warn={warn}
                onSubmit={(a) => {
                  void (async () => {
                    const ok = await check(
                      { ...question, qType: 'math_input', options: [], expectedAnswer: card.expected, acceptableAnswers: [] },
                      a
                    );
                    if (ok) nextCard();
                    else if (ok === false) {
                      setMisses((n) => n + 1);
                      setCalcText(misses >= 1 ? card.expected : '');
                      setWarn('再算一遍，可以在草稿纸上列竖式。');
                    }
                  })();
                }}
              />
              {calcText && (
                <div style={{ marginTop: 10, fontSize: 14, fontWeight: 700, color: '#5b21b6' }}>
                  这一步等于 {calcText}。弄清楚怎么来的，再填进去。
                </div>
              )}
            </>
          )}

          {card.kind === 'answer' && (
            <>
              {title(revealed ? '答案在这里，看懂后自己再填一遍' : '看着步骤，自己推出答案')}
              {stepText(!revealed)}
              {revealed && (
                <div style={{ fontSize: 15, fontWeight: 900, color: '#166534', marginBottom: 12 }}>答案：{question.expectedAnswer}</div>
              )}
              <AnswerBox
                key={`ans_${misses}`}
                q={question}
                out={outOpts.filter((i) => i !== question.answerIndex)}
                submitLabel="提交答案"
                busy={checking}
                warn={warn}
                onSubmit={(a) => void submitOriginal(a)}
              />
            </>
          )}
        </div>
      )}

      {stage === 'reason' && (
        <div style={box('#93c5fd', '#eff6ff')}>
          {title(question.visual ? '思路说对了。刚才为什么会错？' : '这题你做对了。刚才为什么会错？', '#1e40af')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 9 }}>
            {REASONS.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => update({ stage: 'variant', reason: r.key })}
                style={{ padding: '12px 14px', minHeight: 44, borderRadius: 11, border: '1.5px solid #93c5fd', background: '#fff', color: '#1e3a8a', fontWeight: 800, fontSize: 14.5, cursor: 'pointer' }}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {stage === 'variant' && (
        <div style={box('#a78bfa', '#f5f3ff')}>
          {title('换一道新题，看看是不是真会了')}
          <Prompt q={variant} />
          <AnswerBox q={variant} submitLabel="提交" busy={checking} warn={warn} onSubmit={(a) => void submitVariant(a)} />
        </div>
      )}

      {stage === 'reteach' && (
        <div style={box('#fdba74', '#fff7ed')}>
          {title('这道新题还没过，换个讲法再看一次', '#9a3412')}
          <Prompt q={variant} />
          {progress.variantAnswer && (
            <div style={{ fontSize: 14, color: '#7c2d12', marginBottom: 8 }}>你的答案：{progress.variantAnswer}</div>
          )}
          {variant.visual && !variantSeen && (
            <MathWalkthrough id={variant.id} visual={variant.visual} ownSvg={variant.svgDiagram} onDone={(walk2) => { update({ walk2 }); setVariantSeen(true); }} />
          )}
          {(!variant.visual || variantSeen) && <>
          <div style={{ fontSize: 15, fontWeight: 900, color: '#166534', marginBottom: 8 }}>正确答案：{variant.expectedAnswer}</div>
          <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.7, background: '#fff', borderRadius: 10, padding: '10px 12px', whiteSpace: 'pre-wrap' }}>
            {variant.explanation.stepByStepZh}
          </div>
          {aiText === 'loading' && <div style={{ fontSize: 13, color: '#64748b', marginTop: 8 }}>Gemini 正在换个讲法…</div>}
          {aiText && aiText !== 'loading' && (
            <div style={{ fontSize: 14, color: '#312e81', lineHeight: 1.7, background: '#eef2ff', borderRadius: 10, padding: '10px 12px', marginTop: 10 }}>
              <strong>Gemini 换个讲法</strong>
              <div>{aiText.why}</div>
              <div>{aiText.way}</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => update(easier ? { stage: 'easier' } : { stage: 'done', passed: false })}
            style={{ ...primaryBtn(false), marginTop: 12 }}
          >
            {easier ? '做一道简单点的' : '先记下来'}
          </button>
          </>}
        </div>
      )}

      {stage === 'easier' && easier && (
        <div style={box('#a78bfa', '#f5f3ff')}>
          {title('退一步，先把这道简单点的做对')}
          <Prompt q={easier} />
          <AnswerBox q={easier} submitLabel="提交" busy={checking} warn={warn} onSubmit={(a) => void submitEasier(a)} />
        </div>
      )}

      {stage === 'done' && (
        <div style={box(progress.passed ? '#6ee7b7' : '#fcd34d', progress.passed ? '#ecfdf5' : '#fffbeb')}>
          {title(
            progress.variantOk ? '新题一次做对了' : progress.passed ? '简单的这道做对了' : '这个知识点先记下来',
            progress.passed ? '#065f46' : '#92400e'
          )}
          <div style={{ fontSize: 14, lineHeight: 1.65, color: '#334155', marginBottom: 12 }}>
            {progress.passed
              ? '明天不给提示再考一次，第 7 天再考一次。两次都做对，才算学会。'
              : '已经放进「请私教讲」清单，明天还会再考你一次。'}
          </div>
          <button type="button" disabled={isBusy} onClick={finish} style={primaryBtn(isBusy)}>
            {isBusy ? '正在保存…' : '下一题'}
          </button>
        </div>
      )}

      {stage !== 'done' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => onReport(lastAnswerRef.current)}
            style={{ padding: '8px 12px', borderRadius: 9, border: '1px solid #fcd34d', background: '#fffbeb', color: '#b45309', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
          >
            🚩 一键报错
          </button>
          {/* 有图解的数学题答错后不能跳过，讲解必须看完；题目真有错可以报错 */}
          {!question.visual && <button
            type="button"
            disabled={busy}
            onClick={onSkip}
            style={{ padding: '8px 12px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
          >
            ⏭️ 先跳过（明天再考这题）
          </button>}
        </div>
      )}
    </div>
  );
};
