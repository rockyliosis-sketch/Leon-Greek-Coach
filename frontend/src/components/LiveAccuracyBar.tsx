import React from 'react';

interface LiveAccuracyBarProps {
  label: string;
  correct: number;
  total: number;
  targetPct?: number; // 默认 75%（黄金连击触发线）
  minRequired?: number; // 例如 6 或 10 题
  goalTarget?: number; // 可选：本部分总题数
  hourglassCount?: number; // 可选：背包内时空逆转沙漏数量
  canUseHourglass?: boolean; // 当前刚答错本题且未使用过沙漏时可点重做
  onUseHourglass?: () => void;
}

/**
 * 做题区正下方常驻「实时正确率进度条」（正面清晰展示当前正确率与达标线，支持黄金圣域沙漏重做）
 */
export const LiveAccuracyBar: React.FC<LiveAccuracyBarProps> = ({
  label,
  correct,
  total,
  targetPct = 75,
  minRequired = 6,
  goalTarget,
  hourglassCount = 0,
  canUseHourglass = false,
  onUseHourglass,
}) => {
  const pct = total > 0 ? Math.round((correct / total) * 100) : null;
  const reachedMin = total >= minRequired;
  const passed = pct !== null && pct >= targetPct;
  const nearEdge = pct !== null && pct >= targetPct - 8 && pct < targetPct;

  const tone =
    pct === null
      ? { bg: '#f8fafc', border: '#cbd5e1', text: '#475569', bar: '#94a3b8' }
      : passed
        ? { bg: '#ecfdf5', border: '#6ee7b7', text: '#065f46', bar: '#10b981' }
        : nearEdge
          ? { bg: '#fffbeb', border: '#fcd34d', text: '#92400e', bar: '#f59e0b' }
          : { bg: '#fef2f2', border: '#fca5a5', text: '#991b1b', bar: '#ef4444' };

  return (
    <div
      style={{
        marginTop: 14,
        padding: '10px 14px',
        borderRadius: 12,
        background: tone.bg,
        border: `1.5px solid ${tone.border}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          fontSize: 12.5,
          fontWeight: 800,
          color: tone.text,
        }}
      >
        <span>
          📊 {label}实时正确率：
          {pct === null ? '待作答' : `${pct}%（已对 ${correct} / ${total} 题）`}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>
            {goalTarget
              ? `进度 ${total}/${goalTarget} 题 · `
              : !reachedMin
                ? `满 ${minRequired} 题计入连击（还差 ${Math.max(0, minRequired - total)} 题） · `
                : ''}
            达标线 {targetPct}% {pct !== null ? (passed ? '✅' : '⚡ 加油拉升') : ''}
          </span>
          {canUseHourglass && hourglassCount > 0 && onUseHourglass && (
            <button
              type="button"
              onClick={onUseHourglass}
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                border: '1.5px solid #d97706',
                background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
                color: '#92400e',
                fontSize: 12,
                fontWeight: 900,
                cursor: 'pointer',
              }}
              title="消耗 1 枚时空逆转沙漏，撤销本次失误并重做这一题"
            >
              🔄 用沙漏重做本题（余 {hourglassCount}）
            </button>
          )}
        </span>
      </div>
      <div
        style={{
          position: 'relative',
          height: 7,
          borderRadius: 999,
          background: 'rgba(15,23,42,0.08)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${pct ?? 0}%`,
            height: '100%',
            borderRadius: 999,
            background: tone.bar,
            transition: 'width 0.25s ease',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: `${targetPct}%`,
            width: 2,
            background: '#0f172a',
            opacity: 0.45,
          }}
          title={`${targetPct}% 达标线`}
        />
      </div>
    </div>
  );
};
