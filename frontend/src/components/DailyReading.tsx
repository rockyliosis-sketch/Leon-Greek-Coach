import React, { useEffect, useRef, useState } from 'react';
import { DailyReadingCover } from './DailyReadingCover';
import {
  MAX_LOOKUPS, MAX_SAVED, independentScore, isWord, reviewQuestions, tokenize, wordKey,
  type DailyReadingRecord, type Reading, type ReadingQuestion,
} from '../lib/dailyReading';
import './DailyReading.css';

type Stage = 'read' | 'quiz' | 'scored' | 'study' | 'done';

interface Progress {
  readingId: string;
  stage: Stage;
  /** 已经打开几段 */
  open: number;
  guesses: number[];
  marked: string[];
  /** 第一遍的答案，-1 是跳过；交卷后不再改 */
  first: Record<string, number>;
  looked: string[];
  tooHard: boolean;
  saved: string[];
  reviewIdx: number;
  /** 第二遍一次改对的题 */
  fixed: string[];
  skipped: string[];
  /** 第二遍要做的题；补做时只剩欠的 */
  queue: string[];
  /** 题目有误的不算欠 */
  reported: string[];
  /** 第一遍用时，页面切走不计 */
  firstSec: number;
}

export interface DailyReadingResult {
  readingId: string; independent: number; total: number; fixed: number; reviewTotal: number;
  looked: string[]; saved: string[]; tooHard: boolean; firstSec: number;
}

interface Props {
  /** 当天可选的两篇 */
  readings: Reading[];
  /** 换一天就换 key；刷新后从原来那一步继续 */
  storageKey: string;
  /** 昨天读完的那篇：先不看短文回想一题，才能选今天的 */
  recall?: Reading;
  /** 第一遍在别的设备交过卷：直接从第二遍接着做，独立分不能重来 */
  resume?: { readingId: string; record: DailyReadingRecord };
  onScored?: (result: { readingId: string; first: Record<string, number>; score: number; total: number; sec: number; marked: string[] }) => void;
  onExit?: () => void;
  onRecall?: (readingId: string, firstTry: boolean) => void;
  /** 全部做完（没有欠题）才调用，每日任务的绿勾只认它 */
  onFinish: (result: DailyReadingResult) => void;
  onReport: (readingId: string, questionId: string) => void;
}

const load = (key: string): Progress | null => {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
};
const store = (key: string, p: Progress) => {
  try { localStorage.setItem(key, JSON.stringify(p)); } catch { /* 存不了就只在本页有效 */ }
};
const onKey = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export const DailyReading: React.FC<Props> = ({ readings, storageKey, recall, resume, onScored, onExit, onRecall, onFinish, onReport }) => {
  const [p, setP] = useState<Progress | null>(() => {
    const local = load(storageKey);
    const usable = local && readings.some((x) => x.id === local.readingId) ? local : null;
    if (resume && !(usable && ['scored', 'study', 'done'].includes(usable.stage))) {
      return {
        readingId: resume.readingId, stage: 'scored', open: 3, guesses: [], marked: resume.record.marked || [],
        first: resume.record.first, looked: [], tooHard: false, saved: [], reviewIdx: 0, fixed: [], skipped: [],
        queue: [], reported: [], firstSec: resume.record.sec,
      };
    }
    return usable;
  });
  const [word, setWord] = useState<{ id: string; token: string } | null>(null);
  const [showZh, setShowZh] = useState(false);
  const [note, setNote] = useState('');
  const [out, setOut] = useState<number[]>([]);
  const [solved, setSolved] = useState(false);
  const [missS, setMissS] = useState<string[]>([]);
  const [hitS, setHitS] = useState<string | null>(null);
  const [recalled, setRecalled] = useState(!recall);
  const missCount = useRef(0);
  const topRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  const r = p ? readings.find((x) => x.id === p.readingId) : undefined;
  const save = (patch: Partial<Progress>) => {
    if (!p) return;
    const next = { ...p, ...patch };
    store(storageKey, next);
    setP(next);
  };
  const goto = (stage: Stage, patch: Partial<Progress> = {}) => { setNote(''); setWord(null); save({ ...patch, stage }); };
  useEffect(() => { if (p?.stage) topRef.current?.scrollIntoView({ block: 'start' }); }, [p?.stage]);

  const timing = p?.stage === 'read' || p?.stage === 'quiz';
  useEffect(() => {
    if (!timing) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      setP((old) => {
        if (!old) return old;
        const next = { ...old, firstSec: old.firstSec + 1 };
        store(storageKey, next);
        return next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [timing, storageKey]);

  if (recall && !recalled && !p) {
    const q = recall.recall;
    const pick = (i: number) => {
      if (i !== q.answer) { setOut([...out, i]); return; }
      onRecall?.(recall.id, out.length === 0);
      setOut([]);
      setRecalled(true);
    };
    return (
      <div className="dr" translate="no">
        <div className="dr-one">
          <div className="dr-banner"><DailyReadingCover kind={recall.cover} /></div>
          <h1>上次讲到哪儿了？</h1>
          <p lang="el" style={{ fontSize: 20 }}>{recall.titleEl}</p>
          <p className="dr-sub" style={{ marginBottom: 18 }}>先回想上次读的这一篇，答对就打开今天的。</p>
          {out.length > 0 && (
            <div className="dr-text"><p lang="el">{recall.paragraphs[recall.paragraphs.length - 1].join(' ')}</p></div>
          )}
          <div className="dr-qt" lang="el">{q.promptEl}</div>
          {q.options.map((o, i) => (
            <button key={o} type="button" lang="el" className="dr-opt" disabled={out.includes(i)} onClick={() => pick(i)}>{o}</button>
          ))}
          <p className="dr-msg bad" aria-live="polite">{out.length > 0 ? '不是这个。上面是最后一段，再读一遍。' : ''}</p>
        </div>
      </div>
    );
  }

  if (!p || !r) {
    const start = (x: Reading) => {
      const fresh: Progress = {
        readingId: x.id, stage: 'read', open: 1, guesses: [], marked: [], first: {}, looked: [], tooHard: false,
        saved: [], reviewIdx: 0, fixed: [], skipped: [], queue: [], reported: [], firstSec: 0,
      };
      store(storageKey, fresh);
      setP(fresh);
    };
    return (
      <div className="dr" translate="no">
        <h1>今天想读哪一篇？</h1>
        <p className="dr-sub">选一篇就好。读两遍：第一遍靠自己，第二遍可以查词。</p>
        <div className="dr-picks">
          {readings.map((x) => (
            <button key={x.id} type="button" className="dr-pick" onClick={() => start(x)}>
              <span><DailyReadingCover kind={x.cover} /></span>
              <span className="dr-pick-body">
                <b lang="el">{x.titleEl}</b>
                <i lang="el">{x.hookEl}</i>
                <small>{x.genreZh}，第 {x.part} 集，{x.words} 个词</small>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const queue = r.questions.filter((q) => p.queue.includes(q.id));
  const reviewAll = reviewQuestions(r, p.first);
  const score = independentScore(r, p.first);
  const perfect = score === r.questions.length;
  const cur: ReadingQuestion | undefined = p.stage === 'study' ? queue[p.reviewIdx] : undefined;
  const finding = Boolean(cur) && (solved || perfect) && !hitS;

  const tapWord = (token: string) => {
    const id = wordKey(token);
    if (p.stage !== 'study') {
      save({ marked: p.marked.includes(id) ? p.marked.filter((k) => k !== id) : [...p.marked, id] });
      return;
    }
    if (r.gloss[id] && !p.looked.includes(id)) {
      if (p.looked.length >= MAX_LOOKUPS) {
        setNote(`${MAX_LOOKUPS} 个词已经查完了。剩下的靠上下文猜一猜。`);
        save({ tooHard: true });
        return;
      }
      save({ looked: [...p.looked, id] });
    }
    setNote('');
    setShowZh(false);
    setWord({ id, token });
  };

  const tapSentence = (sid: string) => {
    if (!cur) return;
    if (cur.evidence.includes(sid)) {
      setHitS(sid); setMissS([]);
      setNote('找对了，答案就藏在这句里。');
    } else {
      setMissS([sid]);
      const misses = missCount.current + 1;
      missCount.current = misses;
      setNote(misses >= 2 ? `不是这句。去第 ${Number(cur.evidence[0].split('.')[0]) + 1} 段找找。` : '不是这句，再找找。');
    }
  };

  const text = (upTo: number, exam: boolean) => (
    <div ref={textRef} className={`dr-text${exam ? ' exam' : ''}`} onContextMenu={exam ? (e) => e.preventDefault() : undefined}>
      <h1 lang="el">{r.titleEl}</h1>
      {r.paragraphs.slice(0, upTo).map((para, pi) => (
        <p key={pi} lang="el">
          {para.map((s, si) => {
            const sid = `${pi}.${si}`;
            const sep = si < para.length - 1 ? ' ' : '';
            if (finding || hitS) {
              const cls = `dr-s${missS.includes(sid) ? ' miss' : ''}${hitS === sid ? ' hit' : ''}`;
              return (
                <React.Fragment key={sid}>
                  {finding ? (
                    <span role="button" tabIndex={0} className={cls} onClick={() => tapSentence(sid)} onKeyDown={onKey(() => tapSentence(sid))}>{s}</span>
                  ) : <span className={hitS === sid ? cls : ''}>{s}</span>}{sep}
                </React.Fragment>
              );
            }
            return (
              <React.Fragment key={sid}>
                {tokenize(s).map((t, ti) => {
                  if (!isWord(t)) return t;
                  const id = wordKey(t);
                  const on = p.stage === 'study' && word?.id === id;
                  const cls = `dr-w${p.marked.includes(id) ? ' marked' : ''}${on ? ' on' : ''}`;
                  return (
                    <span key={ti} role="button" tabIndex={0} className={cls} aria-pressed={p.marked.includes(id)}
                      onClick={() => tapWord(t)} onKeyDown={onKey(() => tapWord(t))}>{t}</span>
                  );
                })}{sep}
              </React.Fragment>
            );
          })}
        </p>
      ))}
    </div>
  );

  const submitFirst = () => {
    goto('scored');
    onScored?.({ readingId: r.id, first: p.first, score, total: r.questions.length, sec: p.firstSec, marked: p.marked });
  };

  const report = (qid: string) => (
    <button type="button" className="dr-link" disabled={p.reported.includes(qid)}
      onClick={() => { onReport(r.id, qid); save({ reported: [...p.reported, qid] }); }}>
      {p.reported.includes(qid) ? '已告诉家长' : '这题有问题'}
    </button>
  );

  const examBar = (
    <div className="dr-mode">
      <b>第一遍：靠自己读</b>
      <span>不认识的词点一下做标记，先不看意思{p.marked.length > 0 ? `（已标 ${p.marked.length} 个）` : ''}</span>
    </div>
  );

  if (p.stage === 'read') {
    const g = r.guesses[p.open - 1];
    return (
      <div className="dr" ref={topRef} translate="no">
        {examBar}
        <div className="dr-one">
          <div className="dr-banner"><DailyReadingCover kind={r.cover} /></div>
          {text(p.open, true)}
          {g ? (
            <fieldset className="dr-guess" key={p.open}>
              <h2 lang="el">{g.q}</h2>
              <p className="dr-sub" style={{ marginBottom: 12 }}>猜一猜，不算分。选好就打开下一段。</p>
              {g.options.map((o, i) => (
                <button key={o} type="button" className="dr-opt" lang="el"
                  onClick={() => save({ guesses: [...p.guesses, i], open: p.open + 1 })}>{o}</button>
              ))}
            </fieldset>
          ) : (
            <div className="dr-guess">
              <button type="button" className="dr-go" onClick={() => goto('quiz')}>读完了，去做 5 道题</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (p.stage === 'quiz') {
    const left = r.questions.filter((q) => p.first[q.id] === undefined).length;
    return (
      <div className="dr" ref={topRef} translate="no">
        {examBar}
        <div className="dr-cols">
          {text(r.paragraphs.length, true)}
          <div>
            {r.questions.map((q, qi) => (
              <fieldset className="dr-q" key={q.id}>
                <legend lang="el">{qi + 1}. {q.promptEl}</legend>
                {q.options.map((o, i) => (
                  <button key={o} type="button" className="dr-opt" lang="el" aria-pressed={p.first[q.id] === i}
                    onClick={() => { setNote(''); save({ first: { ...p.first, [q.id]: i } }); }}>{o}</button>
                ))}
                <div className="dr-row">
                  <button type="button" className="dr-link" onClick={() => save({ first: { ...p.first, [q.id]: -1 } })}>
                    {p.first[q.id] === -1 ? '已跳过，还可以回来选' : '跳过这题'}
                  </button>
                  {report(q.id)}
                </div>
              </fieldset>
            ))}
            <button type="button" className="dr-go"
              onClick={() => (left ? setNote(`还有 ${left} 题没做。不会的可以跳过。`) : submitFirst())}>交卷</button>
            <p className="dr-msg bad" aria-live="polite">{note}</p>
          </div>
        </div>
      </div>
    );
  }

  if (p.stage === 'scored') {
    return (
      <div className="dr" ref={topRef} translate="no">
        <div className="dr-one">
          <div className="dr-banner"><DailyReadingCover kind={r.cover} /></div>
          <h1>第一遍做完了</h1>
          <div className="dr-scores">
            <div className="dr-box main"><span className="n">{score} / {r.questions.length}</span>独立分：没查词，全靠你自己</div>
          </div>
          <p style={{ marginBottom: 18 }}>
            {perfect ? '全对！第二遍只要找出一题的依据，再把标记的词弄懂。' : `第二遍可以查词。把 ${reviewAll.length} 道题改对，并在短文里找出依据。`}
            <br />独立分已经定了，第二遍不会改它。
          </p>
          <button type="button" className="dr-go" onClick={() => goto('study', { queue: reviewAll.map((q) => q.id), reviewIdx: 0 })}>开始第二遍</button>
        </div>
      </div>
    );
  }

  if (p.stage === 'done') {
    const owed = p.skipped.filter((q) => !p.reported.includes(q));
    if (owed.length) {
      return (
        <div className="dr" ref={topRef} translate="no">
          <div className="dr-one">
            <h1>还差 {owed.length} 题，这篇才算读完</h1>
            <p className="dr-sub" style={{ marginBottom: 18 }}>跳过不扣分。补上以后，今天的任务才会打勾，明天才有下一集。</p>
            <button type="button" className="dr-go" onClick={() => goto('study', { queue: owed, reviewIdx: 0, skipped: [] })}>现在补上</button>
          </div>
        </div>
      );
    }
    const guessed = r.guesses.filter((g, i) => p.guesses[i] === g.answer).length;
    return (
      <div className="dr" ref={topRef} translate="no">
        <div className="dr-one">
          <div className="dr-banner"><DailyReadingCover kind={r.cover} /></div>
          <h1>今天的短文读完了</h1>
          <div className="dr-scores">
            <div className="dr-box main"><span className="n">{score} / {r.questions.length}</span>独立分（第一遍，不查词）</div>
            <div className="dr-box"><span className="n">{p.fixed.length} / {reviewAll.length}</span>{perfect ? '找到依据的题（第二遍）' : '查词后一次改对的题（第二遍）'}</div>
          </div>
          <div className="dr-box" style={{ marginBottom: 20 }}>
            <h2>查了 {p.looked.length} 个词，{p.saved.length} 个进单词本</h2>
            {p.looked.length > 0 && (
              <ul className="dr-words">
                {p.looked.map((k) => (
                  <li key={k}><span lang="el">{r.gloss[k].lemma}</span><span>{r.gloss[k].zh}{p.saved.includes(k) ? '（已收进）' : ''}</span></li>
                ))}
              </ul>
            )}
            {p.tooHard && <p className="dr-sub">这篇要查的词超过 {MAX_LOOKUPS} 个，偏难，已经记下来了。</p>}
          </div>
          {p.guesses.length > 0 && <p style={{ marginBottom: 20 }}>你猜剧情猜中了 {guessed} / {r.guesses.length} 次。</p>}
          {r.nextEl ? (
            <>
              <h2>明天的下一集已经解锁</h2>
              <p lang="el" style={{ fontSize: 22, margin: '4px 0 0' }}>{r.nextEl}…</p>
            </>
          ) : <h2>这个系列全部读完了！</h2>}
          {onExit && <button type="button" className="dr-go" style={{ marginTop: 22 }} onClick={onExit}>回到首页</button>}
        </div>
      </div>
    );
  }

  // 第二遍
  const entry = word ? r.gloss[word.id] : undefined;
  const smallZh = word && !entry ? r.small[word.id] || r.small[word.token] : undefined;
  const nextReview = (patch: Partial<Progress>) => {
    setOut([]); setSolved(false); setMissS([]); setHitS(null); setNote(''); setWord(null);
    missCount.current = 0;
    const idx = p.reviewIdx + 1;
    if (idx < queue.length) { save({ ...patch, reviewIdx: idx }); return; }
    const done = { ...p, ...patch, reviewIdx: idx };
    goto('done', { ...patch, reviewIdx: idx });
    if (done.skipped.some((q) => !done.reported.includes(q))) return;
    onFinish({
      readingId: r.id, independent: score, total: r.questions.length, fixed: done.fixed.length, reviewTotal: reviewAll.length,
      looked: done.looked, saved: done.saved, tooHard: done.tooHard, firstSec: done.firstSec,
    });
  };
  const answer = (i: number) => {
    if (!cur) return;
    if (i === cur.answer) { setSolved(true); setNote(''); setWord(null); return; }
    setOut([...out, i]);
    setNote('还不对。回短文里再看看，不懂的词可以查。');
  };
  const before = cur && p.first[cur.id] >= 0 && p.first[cur.id] !== cur.answer ? [p.first[cur.id]] : [];
  const gone = [...before, ...out];
  const oneShot = out.length === 0;

  return (
    <div className="dr" ref={topRef} translate="no">
      <div className="dr-mode study">
        <b>第二遍：可以查词</b>
        <span>{finding ? '在短文里点出依据句' : '点短文里的词就能查，黄色是你标记过的'}</span>
      </div>
      <div className="dr-cols">
        {text(r.paragraphs.length, false)}
        <div className="dr-side">
          {!finding && !hitS && (
            <div className={`dr-box dr-look${word ? ' open' : ''}`} aria-live="polite">
              <div className="dr-count"><span>已查 {p.looked.length} / {MAX_LOOKUPS} 个</span><span>单词本 {p.saved.length} / {MAX_SAVED} 个</span></div>
              {!word && <p style={{ fontSize: 16, margin: 0 }}>{p.marked.length ? '先查黄色的词。' : '你没有标记生词，不懂的随时可以查。'}</p>}
              {word && entry && (
                <>
                  <b className="l" lang="el">{entry.lemma}</b>
                  <p lang="el">{entry.ex}</p>
                  <p lang="el">= {entry.el}</p>
                  {showZh && <p className="zh">{entry.zh}</p>}
                  <div className="dr-row" style={{ marginTop: 12 }}>
                    {!showZh && <button type="button" className="dr-plain" onClick={() => setShowZh(true)}>还是不懂，看中文</button>}
                    {showZh && !p.saved.includes(word.id) && p.saved.length < MAX_SAVED && (
                      <button type="button" className="dr-plain" onClick={() => save({ saved: [...p.saved, word.id] })}>放进单词本</button>
                    )}
                    {showZh && p.saved.includes(word.id) && <span>已放进单词本</span>}
                    {showZh && !p.saved.includes(word.id) && p.saved.length >= MAX_SAVED && <span>今天的 {MAX_SAVED} 个已经放满</span>}
                    <button type="button" className="dr-link" onClick={() => setWord(null)}>关上</button>
                  </div>
                </>
              )}
              {word && !entry && (
                <>
                  <b className="l" lang="el">{word.token}</b>
                  <p className="zh">{smallZh}</p>
                  <div className="dr-row"><span className="dr-sub">小词和人名不占次数</span>
                    <button type="button" className="dr-link" onClick={() => setWord(null)}>关上</button></div>
                </>
              )}
            </div>
          )}
          {cur && (
            <div className="dr-box">
              <div className="dr-count"><span>{perfect ? '全对，来找依据' : `重做第 ${p.reviewIdx + 1} 题，共 ${queue.length} 题`}</span></div>
              <div className="dr-qt" lang="el">{cur.promptEl}</div>
              {cur.options.map((o, i) => {
                const right = (solved || perfect) && i === cur.answer;
                if ((solved || perfect) && !right) return null;
                return (
                  <button key={o} type="button" lang="el" className={`dr-opt${right ? ' right' : ''}`}
                    disabled={right || gone.includes(i)} onClick={() => answer(i)}>{o}</button>
                );
              })}
              {finding && (
                <div className="dr-row">
                  <span><b>答对了。</b>短文里哪一句告诉你的？点那一句。</span>
                  <button type="button" className="dr-plain" onClick={() => textRef.current?.scrollIntoView({ block: 'start' })}>回到短文</button>
                </div>
              )}
              <p className={`dr-msg ${hitS ? 'ok' : 'bad'}`} aria-live="polite">{note}</p>
              <div className="dr-row">
                {hitS && (
                  <button type="button" className="dr-go"
                    onClick={() => nextReview(oneShot ? { fixed: [...p.fixed, cur.id] } : {})}>
                    {p.reviewIdx + 1 < queue.length ? '下一题' : '看今天的结果'}
                  </button>
                )}
                {!hitS && <button type="button" className="dr-link" onClick={() => nextReview({ skipped: [...p.skipped, cur.id] })}>跳过这题</button>}
                {report(cur.id)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
