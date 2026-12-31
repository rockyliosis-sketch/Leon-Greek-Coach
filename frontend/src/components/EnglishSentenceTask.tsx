import React, { useState } from 'react';
import { Flag, SkipForward } from 'lucide-react';
import { diffCells, namesIn, sameEnglishSentence, sentenceWords, type CoreItem } from '../lib/englishCore';
import { ListenButton } from './RemedyCoach';

/** 连词成句、听写句子。写错就在原地改：第一次只标出哪里错，第二次才给原句照着写，明天还会再考 */
const SHOW_ANSWER_AFTER = 2;
const ACCENT = '#0284c7';

const quiet: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', minHeight: 40, borderRadius: 10,
  border: '1px solid #cbd5e1', background: '#f8fafc', color: '#475569', fontSize: 13, fontWeight: 700, cursor: 'pointer',
};
const tile: React.CSSProperties = {
  padding: '10px 14px', minHeight: 44, borderRadius: 12, fontSize: 17, fontWeight: 800, cursor: 'pointer',
  border: `1.5px solid ${ACCENT}`, background: '#f0f9ff', color: '#0f172a',
};

export interface EnglishSentenceTaskProps {
  item: CoreItem;
  /** 已经写错几次 */
  tries: number;
  canSkip: boolean;
  onAnswer: (ok: boolean, text: string) => void;
  onSkip: () => void;
  /** 返回 false：今天报错次数用完了，这题还要做 */
  onReport: (typed: string) => boolean;
}

export const EnglishSentenceTask: React.FC<EnglishSentenceTaskProps> = ({ item, tries, canSkip, onAnswer, onSkip, onReport }) => {
  const isOrder = item.kind === 'order';
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [last, setLast] = useState('');
  const [warn, setWarn] = useState('');
  const typed = isOrder ? picked.map((i) => item.options[i]).join(' ') : text.trim();
  const names = isOrder ? [] : namesIn(item.expectedAnswer);
  const showAnswer = tries >= SHOW_ANSWER_AFTER;

  const submit = () => {
    if (isOrder && picked.length < item.options.length) return setWarn('还有词没放进去。');
    if (!isOrder && sentenceWords(text).length < Math.ceil(sentenceWords(item.expectedAnswer).length / 2)) {
      return setWarn('要写整句。听不清可以多听几遍。');
    }
    const ok = item.acceptableAnswers.some((x) => sameEnglishSentence(typed, x));
    setWarn('');
    if (!ok) {
      setLast(typed);
      if (isOrder) setPicked([]);
    }
    onAnswer(ok, typed);
  };

  return (
    <>
      <div style={{ fontSize: 14.5, color: '#475569', fontWeight: 700, marginBottom: 8 }}>
        {isOrder ? '按中文意思，把词排成一句英语。大写开头的词多半在最前面。' : '听句子，把整句写出来。可以反复听。'}
      </div>
      {isOrder && (
        <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', lineHeight: 1.55, marginBottom: 10 }}>{item.promptZh}</div>
      )}
      {(!isOrder || tries > 0) && <div><ListenButton text={item.listen!} label={isOrder ? '听一遍这句话' : '听句子'} /></div>}
      {names.length > 0 && (
        <div style={{ fontSize: 13.5, color: '#0369a1', fontWeight: 700, marginBottom: 8 }}>句子里的名字：{names.join('、')}</div>
      )}

      {tries > 0 && (
        <div data-sentence-wrong="true" style={{ padding: '12px 14px', borderRadius: 12, background: '#fff7ed', border: '1.5px solid #fdba74', color: '#7c2d12', fontSize: 14, lineHeight: 1.65, marginBottom: 12 }}>
          {last ? (
            <>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>{isOrder ? '顺序还不对，红色的词放错了地方：' : '还没写对。红色是错的，_ 是漏掉的词：'}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {diffCells(sentenceWords(last), sentenceWords(item.expectedAnswer)).filter((c) => !isOrder || c.ch !== '_').map((c, i) => (
                  <span key={i} style={{ padding: '4px 9px', borderRadius: 8, fontSize: 15, fontWeight: 800, background: c.ok ? '#dcfce7' : '#fee2e2', color: c.ok ? '#166534' : '#b91c1c' }}>{c.ch}</span>
                ))}
              </div>
            </>
          ) : (
            <div style={{ fontWeight: 800 }}>这句上次没写对，再来一次。</div>
          )}
          {showAnswer && (
            <div data-sentence-answer="true" style={{ marginTop: 8 }}>
              原句：<b>{item.expectedAnswer}</b> {isOrder ? '照着排一遍。' : '照着写一遍。'}明天还会再考。
            </div>
          )}
        </div>
      )}

      {isOrder ? (
        <>
          <div data-sentence-picked="true" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 64, padding: 10, borderRadius: 14, border: '2px dashed #94a3b8', background: '#f8fafc', marginBottom: 10 }}>
            {picked.length === 0 && <span style={{ color: '#64748b', fontSize: 14, fontWeight: 700 }}>点下面的词，放到这里。放错了点一下就拿回去。</span>}
            {picked.map((i) => (
              <button key={i} type="button" style={{ ...tile, background: '#fff' }} onClick={() => { setPicked(picked.filter((x) => x !== i)); setWarn(''); }}>
                {item.options[i]}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, minHeight: 48, marginBottom: 14 }}>
            {item.options.map((w, i) => picked.includes(i) ? null : (
              <button key={i} type="button" data-tile={i} style={tile} onClick={() => { setPicked([...picked, i]); setWarn(''); }}>
                {w}
              </button>
            ))}
          </div>
        </>
      ) : (
        <input
          type="text"
          value={text}
          data-dict-input="true"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="听写句子"
          placeholder="写出整句英语"
          onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
          onChange={(e) => { setText(e.target.value); setWarn(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }}
          style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12, border: '2px solid #cbd5e1', fontSize: 17, fontWeight: 700, marginBottom: 12 }}
        />
      )}

      {warn && <div role="alert" style={{ color: '#b91c1c', fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>{warn}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" style={quiet} onClick={() => { if (!onReport(typed)) setWarn('报错收到了。今天报错的题已经够多，这题还要做。'); }}>
            <Flag size={14} /> 报错
          </button>
          {canSkip && (
            <button type="button" style={quiet} onClick={onSkip}><SkipForward size={14} /> 先做下一道（还会回来）</button>
          )}
        </div>
        <button type="button" data-core-submit="true" onClick={submit} style={{ padding: '11px 22px', minHeight: 44, borderRadius: 12, border: 'none', background: ACCENT, color: '#fff', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>
          提交
        </button>
      </div>
    </>
  );
};
