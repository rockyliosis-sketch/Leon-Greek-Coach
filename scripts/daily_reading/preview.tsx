/** 只给家长看的样子页：不连云端，不进正式网站 */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DailyReading, type DailyReadingResult } from '../../frontend/src/components/DailyReading';
import data from '../../frontend/src/data/daily_readings.json';

const KEY = 'daily_reading_preview';
const btn: React.CSSProperties = { font: 'inherit', minHeight: 40, padding: '4px 14px', borderRadius: 8, border: '1px solid #9a7a1f', background: '#fff', color: 'inherit', cursor: 'pointer' };
const mmss = (s: number) => `${Math.floor(s / 60)} 分 ${s % 60} 秒`;

const App = () => {
  const [round, setRound] = useState(0);
  const [day2, setDay2] = useState(false);
  const [res, setRes] = useState<DailyReadingResult | null>(null);
  const restart = (second: boolean) => {
    try { localStorage.removeItem(KEY); } catch { /* 存不了就算了 */ }
    setDay2(second); setRes(null); setRound(round + 1);
  };
  return (
    <>
      <div style={{ background: '#fff4cf', color: '#4a3500', padding: '8px 16px', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', fontSize: 15 }}>
        <span>这是样子，没有上线，不存云端。</span>
        <button type="button" style={btn} onClick={() => restart(false)}>从头再来</button>
        <button type="button" style={btn} onClick={() => restart(true)}>看第二天的开头</button>
      </div>
      <DailyReading key={round} readings={data.readings} storageKey={KEY} recall={day2 ? data.readings[0] : undefined}
        onFinish={setRes} onReport={() => {}} />
      {res && (
        <div style={{ maxWidth: 720, margin: '0 auto 60px', padding: '16px 20px', background: '#fff4cf', color: '#4a3500', borderRadius: 14, fontSize: 16, lineHeight: 1.7 }}>
          <b>你在日报里会看到（孩子看不到这块）</b><br />
          第一遍用时 {mmss(res.firstSec)}{res.firstSec < 60 ? '，太快，可能没认真读' : ''}<br />
          独立分 {res.independent} / {res.total}，第二遍一次做对 {res.fixed} / {res.reviewTotal}<br />
          查了 {res.looked.length} 个词，{res.saved.length} 个进单词本
        </div>
      )}
    </>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
