import React, { useState } from 'react';
import data from '../data/daily_readings.json';
import { DailyReading } from './DailyReading';
import {
  planReadings, type DailyReadingRecord, type DailyReadingState, type Reading,
} from '../lib/dailyReading';

export const READING_STORAGE_KEY = 'leon_daily_reading_v1';
const READINGS = data.readings as unknown as Reading[];
const byId = (id?: string) => READINGS.find((x) => x.id === id);

interface Props {
  today: string;
  state: DailyReadingState;
  /** 只传有变化的那一篇 */
  onSave: (id: string, record: DailyReadingRecord) => void;
  /** 每题一条做题记录；只在第一遍交卷和回想时写 */
  onLog: (q: string, ok: boolean, ms: number, skipped: boolean) => void;
  /** 交卷后立刻把记录存上云端，不等几秒后的批量保存 */
  onFlush: () => void;
  onWords: (words: { el: string; zh: string; ex: string }[]) => void;
  onReport: (questionId: string, prompt: string, expected: string) => void;
  onComplete: () => void;
  onExit: () => void;
}

/** 把阅读接进每日任务：排哪一篇、存云端、记做题记录 */
const DailyReadingModule: React.FC<Props> = ({ today, state, onSave, onLog, onFlush, onWords, onReport, onComplete, onExit }) => {
  // 进来那一刻定下来，读完后云端更新也不能把结果页换掉
  const [plan] = useState(() => planReadings(READINGS, state, today));
  const recall = byId(plan.recallId);
  const resumeRec = plan.resumeId ? state[plan.resumeId] : undefined;
  const latest = React.useRef<DailyReadingState>(state);
  const save = (id: string, patch: Partial<DailyReadingRecord>) => {
    const rec = { ...latest.current[id], ...patch } as DailyReadingRecord;
    latest.current = { ...latest.current, [id]: rec };
    onSave(id, rec);
  };

  return (
    <div>
      <button type="button" className="btn-back" style={{ minHeight: 44, padding: '0 20px' }} onClick={onExit}>← 回到首页（进度会留着）</button>
      <DailyReading
        readings={plan.offered.map(byId).filter((x): x is Reading => Boolean(x))}
        storageKey={READING_STORAGE_KEY}
        recall={recall}
        resume={plan.resumeId && resumeRec ? { readingId: plan.resumeId, record: resumeRec } : undefined}
        onRecall={(id, firstTry) => {
          save(id, { recallD: today });
          onLog(`${id}:recall`, firstTry, 0, false);
          onFlush();
        }}
        onScored={({ readingId, first, score, total, sec, marked }) => {
          const r = byId(readingId);
          if (!r) return;
          save(readingId, { d: today, first, score, total, sec, tier: r.tier, marked });
          r.questions.forEach((q) => {
            onLog(`${readingId}:${q.id}`, first[q.id] === q.answer, Math.round((sec * 1000) / total), first[q.id] === -1);
          });
          onFlush();
        }}
        onFinish={(res) => {
          const r = byId(res.readingId);
          save(res.readingId, {
            doneD: today, fixed: res.fixed, reviewTotal: res.reviewTotal, looked: res.looked.length, tooHard: res.tooHard,
          });
          if (r && res.saved.length) onWords(res.saved.map((k) => ({ ...r.gloss[k].book, ex: r.gloss[k].ex })));
          try { localStorage.removeItem(READING_STORAGE_KEY); } catch { /* 存不了就只在本页有效 */ }
          onComplete();
        }}
        onReport={(readingId, qid) => {
          const q = byId(readingId)?.questions.find((x) => x.id === qid);
          if (q) onReport(`${readingId}:${qid}`, q.promptEl, q.options[q.answer]);
        }}
        onExit={onExit}
      />
    </div>
  );
};
export default DailyReadingModule;
