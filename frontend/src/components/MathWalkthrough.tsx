import React, { useEffect, useRef, useState } from 'react';
import { MathDiagramView } from './MathDiagramView';
import { hashStr } from '../lib/remedy';
import { isNextStep, parseStep, planName, sameValue, tailBeforeFill, type MathVisual, type WalkStats } from '../lib/mathVisual';

interface Props {
  id: string;
  visual: MathVisual;
  ownSvg?: string;
  /** 看完图解并通过思路确认后才调用 */
  onDone: (stats: WalkStats) => void;
}

const shuffled = <T,>(xs: T[], key: (x: T) => string, seed: string): T[] =>
  [...xs].sort((a, b) => hashStr(`${seed}|${key(a)}`) - hashStr(`${seed}|${key(b)}`));

const card: React.CSSProperties = { background: '#fff', border: '1.5px solid #cbd5e1', borderRadius: 12, padding: 12 };
const btn = (off = false): React.CSSProperties => ({
  minHeight: 46, padding: '10px 20px', borderRadius: 11, border: 'none', color: '#fff', fontWeight: 800, fontSize: 15.5,
  background: off ? '#94a3b8' : '#1d4ed8', cursor: off ? 'not-allowed' : 'pointer',
});

/** iPad 和电脑：图放左边、步骤放右边，弹出键盘时也看得见图；手机太窄，上下排 */
const useWide = () => {
  const [wide, setWide] = useState(() => window.innerWidth >= 740);
  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 740);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  return wide;
};

/** 一步讲解：没填对前空着；填对后显示完整句子 */
const StepText: React.FC<{ text: string; filled?: boolean; children?: React.ReactNode }> = ({ text, filled, children }) => (
  <>
    {parseStep(text).map((p, i, all) =>
      'text' in p ? <span key={i}>{!filled && i > 0 && 'blank' in all[i - 1] ? tailBeforeFill(p.text) : p.text}</span>
        : filled ? <strong key={i} style={{ color: '#15803d' }}>{p.blank}</strong>
          : <React.Fragment key={i}>{children}</React.Fragment>
    )}
  </>
);

/**
 * 数学图解：图上的数字要孩子自己一步步填出来，填完把图收起，再按顺序点出解题思路。
 * 没有「我看懂了」按钮：不动脑过不去，动了脑也不会卡住（错两次会给提示）。
 */
export const MathWalkthrough: React.FC<Props> = ({ id, visual, ownSvg, onDone }) => {
  const [done, setDone] = useState(0);
  const [text, setText] = useState('');
  const [miss, setMiss] = useState(0);
  const [warn, setWarn] = useState('');
  const [phase, setPhase] = useState<'steps' | 'plan' | 'again'>('steps');
  const [picked, setPicked] = useState<number[]>([]);
  const [round, setRound] = useState(0);
  const [wait, setWait] = useState(0);
  const wide = useWide();
  // 只统计页面开着的时间，切走不算
  const stats = useRef<WalkStats>({ s: 0, f: 0, p: 0 });
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') stats.current.s++; }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const total = visual.s.length;
  const blank = done < total ? parseStep(visual.s[done][1]).find((p) => 'blank' in p) : undefined;
  const need = blank && 'blank' in blank ? blank : null;

  const submit = (value: string) => {
    if (!need) return;
    if (sameValue(value, need.blank)) {
      setDone(done + 1);
      setText('');
      setMiss(0);
      setWarn('');
      return;
    }
    setMiss(miss + 1);
    stats.current.f++;
    stats.current.i ??= done + 1;
    setText('');
    setWarn(miss >= 1 ? `这里应该是 ${need.blank}。看着图想一想它是怎么来的，再填进去。` : '还不对。看看图上橙色的问号，再算一次。');
  };

  const pick = (idx: number) => {
    if (!isNextStep(visual, picked, idx)) {
      stats.current.p++;
      setPicked([]);
      setRound(round + 1);
      setPhase('again');
      setWait(6);
      return;
    }
    const next = [...picked, idx];
    setPicked(next);
    if (next.length === total) onDone({ ...stats.current });
  };

  const steps = (upTo: number, all = false) => (
    <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
      {visual.s.slice(0, all ? total : Math.min(upTo + 1, total)).map(([label, body], i) => (
        <li key={i} style={{ ...card, borderColor: i === upTo && !all ? '#fb923c' : '#bbf7d0', background: i === upTo && !all ? '#fff7ed' : '#f0fdf4', fontSize: 15.5, lineHeight: 1.9, color: '#0f172a' }}>
          <div style={{ fontWeight: 900, color: i === upTo && !all ? '#9a3412' : '#166534' }}>{i + 1}. {label}</div>
          {i < upTo || all ? <StepText text={body} filled /> : (
            <StepText text={body}>
              {need && need.choices.length > 0 ? (
                <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6, margin: '0 4px', verticalAlign: 'middle' }}>
                  {shuffled(need.choices, (c) => c, `${id}${done}`).map((c) => (
                    <button key={c} type="button" onClick={() => submit(c)}
                      style={{ minHeight: 40, padding: '4px 13px', borderRadius: 9, border: '2px solid #fb923c', background: '#fff', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>{c}</button>
                  ))}
                </span>
              ) : (
                <input key={done} autoFocus={done > 0} value={text} autoComplete="off" aria-label="填出这个数"
                  inputMode={/[:/]/.test(need?.blank || '') ? 'text' : 'decimal'}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && text.trim()) submit(text); }}
                  style={{ width: 84, margin: '0 5px', padding: '6px 8px', borderRadius: 9, border: '2px solid #fb923c', fontSize: 17, fontWeight: 800, textAlign: 'center' }} />
              )}
            </StepText>
          )}
          {i === upTo && !all && (
            <>
              {need && need.choices.length === 0 && (
                <div style={{ marginTop: 8 }}>
                  <button type="button" disabled={!text.trim()} onClick={() => submit(text)} style={btn(!text.trim())}>填好了</button>
                </div>
              )}
              {warn && <div role="alert" style={{ marginTop: 6, color: '#b91c1c', fontWeight: 700, fontSize: 14 }}>{warn}</div>}
            </>
          )}
        </li>
      ))}
    </ol>
  );

  const options = shuffled(
    [...visual.s.map(([label], i) => ({ i, t: planName(label) })), { i: -1, t: visual.x }],
    (o) => o.t,
    `${id}#${round}`
  );

  return (
    <div data-walk-phase={phase} style={{ display: 'grid', gap: 12 }}>
      {phase !== 'plan' && (
        <>
          <div style={{ fontWeight: 900, fontSize: 16, color: '#1e3a8a' }}>
            {phase === 'again' ? '顺序不对，再看一遍图和步骤' : '看图，一步一步填出来'}
          </div>
          <div style={wide ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12, alignItems: 'start' } : { display: 'grid', gap: 12 }}>
            <div style={{ ...card, padding: '12px 8px', minWidth: 0, ...(wide ? { position: 'sticky' as const, top: 8 } : {}) }}>
              <MathDiagramView d={visual.d} done={phase === 'again' ? total : done} ownSvg={ownSvg} />
            </div>
            <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
              {phase === 'again' ? steps(total, true) : steps(done)}
              {phase === 'steps' && done === total && (
                <button type="button" onClick={() => setPhase('plan')} style={btn()}>收起图，说说思路</button>
              )}
              {phase === 'again' && (
                <button type="button" disabled={wait > 0} onClick={() => setPhase('plan')} style={btn(wait > 0)}>
                  {wait > 0 ? `先看图（${wait}）` : '再排一次思路'}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {phase === 'plan' && (
        <div style={{ ...card, borderColor: '#93c5fd', background: '#eff6ff' }}>
          <div style={{ fontWeight: 900, fontSize: 16, color: '#1e3a8a' }}>这道题是怎么想的？按先后顺序点出来</div>
          <div style={{ fontSize: 14, color: '#334155', margin: '4px 0 10px' }}>一共 {total} 步，里面有一步是用不上的。</div>
          <ol style={{ margin: '0 0 10px', paddingLeft: 22, fontWeight: 800, color: '#15803d', lineHeight: 1.8 }}>
            {picked.map((i) => <li key={i}>{planName(visual.s[i][0])}</li>)}
          </ol>
          <div style={{ display: 'grid', gap: 9 }}>
            {options.filter((o) => !picked.includes(o.i)).map((o) => (
              <button key={o.i} type="button" onClick={() => pick(o.i)}
                style={{ minHeight: 46, padding: '10px 14px', borderRadius: 11, border: '1.5px solid #93c5fd', background: '#fff', color: '#0f172a', fontWeight: 700, fontSize: 15.5, textAlign: 'left', cursor: 'pointer' }}>
                {o.t}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
