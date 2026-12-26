import React from 'react';
import type { AnswerLogEntry, SharedState } from '../dbService';
import { countTurnarounds } from '../lib/remedy';

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '还没有数据');
const REASON_ZH: Record<string, string> = { read: '没看懂题', rule: '方法或规则不会', slip: '粗心' };

/** 家长后台：不看做了几题，看学会了几个。数据只含最近 7 天（云端流水保留期） */
export const LearnedPanel: React.FC<{ sharedState: SharedState; answerLog: AnswerLogEntry[] }> = ({ sharedState, answerLog }) => {
  const days = Array.from(new Set(answerLog.map((e) => e.d))).sort().slice(-7);
  const recent = answerLog.filter((e) => days.includes(e.d) && !e.extra && !e.hg);
  const turn = days.reduce(
    (s, d) => {
      const c = countTurnarounds(recent, d);
      return { d1: s.d1 + c.d1, d7: s.d7 + c.d7 };
    },
    { d1: 0, d7: 0 }
  );
  const checks = recent.filter((e) => e.chk && !e.s);
  const remedy = recent.filter((e) => e.fu && e.rs);
  const reasons = Object.keys(REASON_ZH).map((k) => [REASON_ZH[k], remedy.filter((e) => e.rs === k).length] as const);
  const tutor = [...(sharedState.adaptive_mastery_state?.tutorList || [])].reverse();
  const cells: Array<[string, string]> = [
    ['第 7 天仍做对（真学会）', `${turn.d7} 题`],
    ['隔天做对', `${turn.d1} 题`],
    ['错题检查正确率', pct(checks.filter((e) => e.ok).length, checks.length)],
    ['换新题一次做对', pct(remedy.filter((e) => e.ok).length, remedy.length)],
  ];
  return (
    <div className="admin-panel mb-8">
      <h3 className="admin-panel-title" style={{ marginBottom: 4 }}>学会了几个（最近 7 天）</h3>
      <p style={{ fontSize: 13, color: '#6e6e73', marginBottom: 14 }}>只算曾经做错、后来不看提示做对的题。</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 16 }}>
        {cells.map(([k, v]) => (
          <div key={k} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontSize: 13, color: '#475569' }}>{k}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a' }}>{v}</div>
          </div>
        ))}
      </div>
      {remedy.length > 0 && (
        <p style={{ fontSize: 14, color: '#334155', marginBottom: 14 }}>
          他自己说的错因：{reasons.map(([k, n]) => `${k} ${n} 次`).join('，')}
        </p>
      )}
      <h4 style={{ fontSize: 15, fontWeight: 800, marginBottom: 8 }}>请私教讲（{tutor.length}）</h4>
      {tutor.length === 0 ? (
        <div style={{ fontSize: 13, color: '#6e6e73' }}>目前没有。学了两轮还没过的题会出现在这里。</div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.7, color: '#334155' }}>
          {tutor.map((x) => (
            <li key={x.id} style={{ marginBottom: 6 }}>
              <strong>{x.topicZh}</strong>（{x.date}，{x.bookCode}）
              <div lang="el">{x.promptEl}</div>
              <div>{x.promptZh}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
