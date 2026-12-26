import React from 'react';
import index from '../data/daily_readings_index.json';
import { LOW_STOCK, TIER_WORDS, readingsLeft, suggestedTier, type DailyReadingState } from '../lib/dailyReading';

/** 日报里给家长看的阅读一行：独立分、用时、查词数；库存快用完时提醒 */
export const DailyReadingReportLine: React.FC<{ todayStr: string; state: DailyReadingState }> = ({ todayStr, state }) => {
  const today = index.find((x) => state[x.id]?.doneD === todayStr || state[x.id]?.d === todayStr);
  const left = readingsLeft(index, state);
  if (!today && left > LOW_STOCK) return null;
  const rec = today ? state[today.id] : undefined;
  return (
    <div style={{ background: '#f8fafc', borderRadius: 9, padding: '8px 10px', border: '1px solid #cbd5e1', fontSize: 12.5, lineHeight: 1.6, color: '#1e293b' }}>
      {today && rec && (
        <div>
          <strong>每日一篇《{today.titleEl}》</strong>：独立分 {rec.score}/{rec.total}，第一遍用时 {Math.floor(rec.sec / 60)} 分 {rec.sec % 60} 秒
          {rec.sec < 60 && <strong style={{ color: '#b91c1c' }}>（太快，可能没认真读）</strong>}
          {rec.doneD
            ? `；第二遍一次做对 ${rec.fixed ?? 0}/${rec.reviewTotal ?? 0}，查了 ${rec.looked ?? 0} 个词${rec.tooHard ? '（超过上限，这篇偏难）' : ''}`
            : '；第二遍还没做完'}
        </div>
      )}
      {left <= LOW_STOCK && (
        <div style={{ color: '#b45309', fontWeight: 700 }}>
          阅读还剩 {left} 篇，约 {left} 天。请让 Claude 补写，建议每篇约 {TIER_WORDS[suggestedTier(state)]} 词{left === 0 ? '；补上之前先用判断题顶替' : ''}。
        </div>
      )}
    </div>
  );
};
