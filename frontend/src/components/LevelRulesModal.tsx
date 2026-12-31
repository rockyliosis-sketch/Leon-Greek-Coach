import React from 'react';
import { X, Shield, CheckCircle2, Clock, Play, Lock, Sparkles } from 'lucide-react';
import { getScoutLevelInfo, RANK_STAR_URL, SCOUT_LEVELS, type LevelInfo } from '../lib/levelSystem';
import { getGoldSaintCinemaAccess } from '../lib/saintSplashConfig';
import type { DailyXpBreakdown } from '../lib/dailyMissionHelpers';

interface LevelRulesModalProps {
  score: number;
  dailyRewardClaimedToday?: boolean;
  dailyXpBreakdown?: DailyXpBreakdown;
  onWatchPalaceCinema?: (palace: LevelInfo, isPreview: boolean) => void;
  onClose: () => void;
}

export const LevelRulesModal: React.FC<LevelRulesModalProps> = ({
  score,
  dailyRewardClaimedToday = false,
  dailyXpBreakdown,
  onWatchPalaceCinema,
  onClose,
}) => {
  const currentLevel = getScoutLevelInfo(score);
  const nextIndex = SCOUT_LEVELS.findIndex((l) => l.id === currentLevel.id) + 1;
  const nextLevel = nextIndex < SCOUT_LEVELS.length ? SCOUT_LEVELS[nextIndex] : null;
  const span = Math.max(1, currentLevel.maxPoints - currentLevel.minPoints + 1);
  const progressPct =
    currentLevel.maxPoints >= 999999
      ? 100
      : Math.min(100, Math.max(4, Math.round(((score - currentLevel.minPoints) / span) * 100)));

  const goldSaints = SCOUT_LEVELS.filter((l) => l.tier === 'gold_saint');
  const standardLevels = SCOUT_LEVELS.filter((l) => l.tier === 'standard');

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.6)',
        backdropFilter: 'blur(6px)',
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 820,
          maxHeight: '88vh',
          overflowY: 'auto',
          background: '#ffffff',
          borderRadius: 24,
          padding: 24,
          boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/images/ui/icon_trophy.png" alt="积分规则" style={{ width: 32, height: 32, objectFit: 'contain' }} />
            <div>
              <h2 style={{ margin: 0, fontSize: 20, color: '#0f172a' }}>
                积分规则 &amp; 黄金十二宫升级天梯
              </h2>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Κανόνες Πόντων &amp; Οι 12 Χρυσοί Ιππότες
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              width: 36,
              height: 36,
              borderRadius: 999,
              border: 'none',
              background: '#f1f5f9',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Current Rank Card */}
        <div
          style={{
            padding: 18,
            borderRadius: 18,
            background: '#f8fafc',
            border: '1.5px solid #e2e8f0',
            marginBottom: 16,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={currentLevel.badgeUrl}
                alt={currentLevel.name}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 14,
                  objectFit: 'cover',
                  border: '2px solid #f59e0b',
                  background: '#fff',
                }}
              />
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>当前段位</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{currentLevel.name}</span>
                  {currentLevel.stars && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                      {Array.from({ length: currentLevel.stars }).map((_, i) => (
                        <img key={i} src={RANK_STAR_URL} alt="" style={{ width: 15, height: 15, objectFit: 'contain' }} />
                      ))}
                    </span>
                  )}
                  <span style={{ fontSize: 13, color: '#64748b', fontWeight: 600 }}>({currentLevel.nameEl})</span>
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#0071E3' }}>{score} XP</div>
              {nextLevel && (
                <div style={{ fontSize: 12, color: '#d97706', fontWeight: 700 }}>
                  距离「{nextLevel.name}」还差 {Math.max(0, nextLevel.minPoints - score)} XP
                </div>
              )}
            </div>
          </div>
          <div style={{ height: 10, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${progressPct}%`,
                background: currentLevel.gradient,
                borderRadius: 999,
              }}
            />
          </div>
        </div>

        {/* Daily 20 XP Milestone Breakdown */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            marginBottom: 20,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#1d4ed8', display: 'flex', alignItems: 'center', gap: 6 }}>
              <img src="/images/ui/icon_bolt.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain' }} />
              每日积分规则（一天满分可达 20 XP）
            </div>
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 800,
                padding: '3px 10px',
                borderRadius: 999,
                background: dailyRewardClaimedToday ? '#d1fae5' : '#dbeafe',
                color: dailyRewardClaimedToday ? '#047857' : '#1d4ed8',
              }}
            >
              今日已获 {dailyXpBreakdown ? dailyXpBreakdown.earnedToday : 0} / {dailyXpBreakdown ? dailyXpBreakdown.maxDaily : 20} XP
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(
              dailyXpBreakdown?.items || [
                { key: 'drills', label: '每日网站刷题（9 大核心模块全通关）', points: 4, awarded: false, eligible: false },
                { key: 'history', label: '希腊历史故事（双语听读 + 练习册小测 1 集及以上）', points: 1, awarded: false, eligible: false },
                { key: 'vocab3x', label: '完成 3 次背单词打卡', points: 4, awarded: false, eligible: false },
                { key: 'vocab30m', label: '3 次背单词累计满 30 分钟加奖', points: 1, awarded: false, eligible: false },
                { key: 'blocks120m', label: '三大区块全部通关且满 120 分钟（3 × 40 分钟），并做完区块四英语', points: 10, awarded: false, eligible: false },
                { key: 'report_png', label: '导出今日高清 PNG 日报（解锁当日满分与 Combo 必做）', points: 0, awarded: false, eligible: false, isGateOnly: true },
              ]
            ).map((it) => (
              <div
                key={it.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '7px 10px',
                  borderRadius: 10,
                  background: it.awarded ? '#ecfdf5' : it.isGateOnly ? '#fffbeb' : '#ffffff',
                  border: it.awarded ? '1px solid #a7f3d0' : it.isGateOnly ? '1px solid #fde68a' : '1px solid #dbeafe',
                  fontSize: 13,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: it.awarded ? '#047857' : it.isGateOnly ? '#92400e' : '#1e293b', fontWeight: it.awarded || it.isGateOnly ? 800 : 600 }}>
                  {it.awarded ? <CheckCircle2 size={15} color="#047857" /> : <Clock size={14} color={it.isGateOnly ? '#d97706' : '#64748b'} />}
                  {it.label}
                </span>
                <strong style={{ color: it.awarded ? '#047857' : it.isGateOnly ? '#b45309' : '#1d4ed8', whiteSpace: 'nowrap' }}>
                  {it.isGateOnly
                    ? it.awarded
                      ? '必做关卡 · 已解锁'
                      : '必做关卡 · 待导出'
                    : `+${it.points} XP${it.awarded ? ' · 已到账' : ''}`}
                </strong>
              </div>
            ))}
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: 14,
              background: '#ecfdf5',
              border: '1.5px solid #6ee7b7',
              fontSize: 13.5,
              color: '#065f46',
              lineHeight: 1.6,
              marginBottom: 14,
            }}
          >
            <strong>翻身题加分：</strong>
            做错过的题，隔天不看提示做对 +1 XP，第 7 天再做对 +2 XP，每天最多 +5 XP。
          </div>

          {/* Consecutive Full-Score Combo Multiplier Rule */}
          <div
            style={{
              marginTop: 10,
              padding: '10px 12px',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
              border: '1px solid #fcd34d',
              fontSize: 12.5,
              color: '#78350f',
              lineHeight: 1.6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
              <strong style={{ fontSize: 13, color: '#92400e' }}>
                连续满分 Combo 倍率加奖（最高锁定 2.0× = 40 XP/天）
              </strong>
              {dailyXpBreakdown && (
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: '#ffffff',
                    border: '1px solid #f59e0b',
                    color: '#b45309',
                  }}
                >
                  今日冲击第 {dailyXpBreakdown.comboDay} 天 · {dailyXpBreakdown.comboMultiplier.toFixed(1)}×（满分 {dailyXpBreakdown.maxDaily} XP）
                </span>
              )}
            </div>
            <div>
              每日须完成全部 5 项基础任务（<strong>20 分</strong>）<strong>并导出当日高清 PNG 日报</strong>方算当日满分：<strong>第 1 天 1.0×（20 分）</strong> → <strong>第 2 天 1.1×（22 分）</strong> → <strong>第 3 天 1.2×（24 分）</strong> → 每天递增 0.1× → <strong>第 11 天起锁定 2.0×（40 分）</strong>。若中断 1 天未满分，则下次满分从第 1 天 1.0× 重新累计；因童军活动、外出等特殊情况无法练习时，可在首页<strong>「申请补卡」</strong>，家长在后台同意后自动<strong>保住连胜与 Combo 倍率不断连</strong>（不补发当天积分）。
            </div>
            {dailyXpBreakdown && dailyXpBreakdown.comboBonusXp > 0 && (
              <div style={{ marginTop: 4, fontWeight: 700, color: dailyXpBreakdown.comboBonusAwarded ? '#047857' : '#b45309' }}>
                {dailyXpBreakdown.comboBonusAwarded
                  ? `今日连击加奖 +${dailyXpBreakdown.comboBonusXp} XP 已自动到账！`
                  : dailyXpBreakdown.earnedBaseToday >= 20 && !dailyXpBreakdown.reportExported
                    ? `基础 20 分已满！请点击首页底部「导出高清 PNG 日报」，立即解锁 +${dailyXpBreakdown.comboBonusXp} XP 连击加奖！`
                    : `今日达成基础 20 分并导出高清 PNG 日报后，将自动再加奖 +${dailyXpBreakdown.comboBonusXp} XP！`}
              </div>
            )}
          </div>
        </div>

        {/* Gold Saints Exclusive Accuracy Combo & 3 Relics Rules */}
        <div
          style={{
            padding: '15px 17px',
            borderRadius: 16,
            background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
            border: '1.5px solid #f59e0b',
            marginBottom: 20,
            fontSize: 12.5,
            color: '#78350f',
            lineHeight: 1.7,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <strong style={{ fontSize: 14.5, color: '#92400e' }}>
              ⚔️ 黄金十二宫专属规则 · 精准连击加分 &amp; 三大圣域道具（3,401 XP 觉醒解锁）
            </strong>
            <span
              style={{
                padding: '2px 9px',
                borderRadius: 999,
                background: score >= 3401 ? '#059669' : '#92400e',
                color: '#fff',
                fontSize: 11.5,
                fontWeight: 800,
              }}
            >
              {score >= 3401 ? '✨ 已觉醒生效' : `距觉醒还差 ${Math.max(0, 3401 - score)} XP`}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ padding: '7px 10px', borderRadius: 10, background: 'rgba(255,255,255,0.72)', border: '1px dashed #f59e0b', color: '#78350f', fontWeight: 700 }}>
              📌 <strong>考核范围原则（复习计入 · 预习不计入）：</strong>仅统计「复习与实战考试」模块（区块一三年级阶梯 + 假日新词 60 题复习 + 区块二网站刷题 + 长假结营模考）；区块三所有「四年级预习与超前学习」一律不计入正确率考核，放心大胆探索！
            </div>
            <div>
              <strong>① A 轨 · 当日精准部分连击（每日封顶 +5 XP）：</strong>
              全站每个有效复习/实战部分（≥ 6 题，区块一三年级闯关 ≥ 10 题）正确率达 <strong>75%</strong> 即计 1 个达标部分（不要求连续不断）：
              累计 <strong>3 部分 → +1 分</strong> · <strong>5 部分 → 再 +1 分</strong> · <strong>7 部分 → 再 +1 分</strong> · <strong>10 部分 → 再 +2 分</strong>。
            </div>
            <div>
              <strong>② B 轨 · 全天综合正确率奖（每日封顶 +5 XP）：</strong>
              全天综合正确率 <strong>≥ 80% → +2 分</strong>；<strong>≥ 88% → 再 +3 分</strong>（A+B 合计最高 +10 分）。<strong>A / B / C 三轨都在当天全部区块和九大模块做完后，按最终成绩一次结算</strong>；当天没做完的，第二天打开网站时结算。
            </div>
            <div>
              <strong>③ C 轨 · 80% 精准连胜 Combo（最高 +20 XP/天）：</strong>
              每天综合正确率保持 <strong>≥ 80%</strong>：<strong>连续第 2 天 +2 分</strong> → <strong>第 3 天 +4 分</strong> → 每天递增 +2 分 → <strong>第 11 天起每天多加 +20 分</strong>！若中断则重新累计。
            </div>
            <div style={{ marginTop: 4, padding: '9px 11px', borderRadius: 11, background: 'rgba(255,255,255,0.8)', border: '1px solid #fcd34d' }}>
              <strong>🎁 晋级黄金十二宫赠送「三大圣域道具」（可永久累积背包）：</strong>
              <div>• <strong>🔄 时空逆转沙漏（单题重做卡）</strong>：答错一瞬间点它撤销本次失误并重做本题（第 1 宫送 <strong>10 个</strong>，每升 1 宫多送 <strong>+5 个</strong>）。</div>
              <div>• <strong>🛡️ 黄金圣衣护盾（正确率 +5% 卡）</strong>：为当天任意 1 个有效做题部分直接提升 <strong>+5% 正确率</strong>以弥补遗憾（第 1 宫送 <strong>1 个</strong>，每升 1 宫多送 <strong>+1 个</strong>）。</div>
              <div>• <strong>🔥 雅典娜续命火种（精准连胜保级卡）</strong>：某天综合正确率不满 80% 时使用，保住 <strong>80% 精准连胜 Combo</strong> 不中断（<strong>第 3 宫起送 1 个</strong>，每升 2 宫多送 <strong>+1 个</strong>）。</div>
            </div>
          </div>
        </div>

        {/* Saint Seiya 12 Gold Saints Hall (Combat Power Order + Awakening Cinema) */}
        <div style={{ marginBottom: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Shield size={18} color="#d97706" />
              <h3 style={{ margin: 0, fontSize: 17, color: '#92400e' }}>
                圣域殿堂 · 圣斗士星矢黄金十二宫（已觉醒回看大片 · 下一宫原画预览）
              </h3>
            </div>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#b45309' }}>
              3,401 XP 起开启专属开屏视频与荣誉信纸 · 每宫跨度递增 +100 XP
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(236px, 1fr))', gap: 10 }}>
            {goldSaints.map((lvl) => {
              const isCurrent = lvl.id === currentLevel.id;
              const access = getGoldSaintCinemaAccess(score, lvl);
              const unlocked = access === 'unlocked';
              const previewable = access === 'previewable';
              return (
                <div
                  key={lvl.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 14,
                    background: isCurrent
                      ? '#fffbeb'
                      : unlocked
                        ? '#fefce8'
                        : previewable
                          ? 'linear-gradient(135deg, #fff1f2 0%, #fffbeb 100%)'
                          : '#f8fafc',
                    border: isCurrent
                      ? '2px solid #f59e0b'
                      : unlocked
                        ? '1px solid #fde047'
                        : previewable
                          ? '1.5px solid #fb7185'
                          : '1px solid #e2e8f0',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <img
                      src={lvl.badgeUrl}
                      alt={lvl.saintTitle || lvl.name}
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: 14,
                        objectFit: 'cover',
                        border: unlocked ? '2px solid #f59e0b' : previewable ? '2px solid #f43f5e' : '1.5px solid #cbd5e1',
                        filter: unlocked || previewable ? 'none' : 'grayscale(0.55) opacity(0.75)',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: unlocked ? '#b45309' : previewable ? '#be123c' : '#94a3b8' }}>
                        第 {lvl.palaceNo} 宫 · {lvl.range}
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: unlocked || previewable ? '#0f172a' : '#64748b' }}>
                        {lvl.saintTitle}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{lvl.nameEl}</div>
                    </div>
                  </div>

                  {onWatchPalaceCinema && (
                    <div>
                      {unlocked ? (
                        <button
                          type="button"
                          onClick={() => onWatchPalaceCinema(lvl, false)}
                          style={{
                            width: '100%',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 5,
                            padding: '6px 10px',
                            borderRadius: 10,
                            border: 'none',
                            background: 'linear-gradient(135deg, #d97706, #f59e0b)',
                            color: '#fff',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <Play size={13} fill="#fff" />
                          重播觉醒大片
                        </button>
                      ) : previewable ? (
                        <button
                          type="button"
                          onClick={() => onWatchPalaceCinema(lvl, true)}
                          style={{
                            width: '100%',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 5,
                            padding: '6px 10px',
                            borderRadius: 10,
                            border: 'none',
                            background: 'linear-gradient(135deg, #e11d48, #f59e0b)',
                            color: '#fff',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <Sparkles size={13} color="#fef08a" />
                          抢先预览觉醒原画（还差 {Math.max(0, lvl.minPoints - score).toLocaleString()} XP）
                        </button>
                      ) : (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 5,
                            padding: '5px 8px',
                            borderRadius: 10,
                            background: '#f1f5f9',
                            color: '#94a3b8',
                            fontSize: 11.5,
                            fontWeight: 700,
                          }}
                        >
                          <Lock size={12} />
                          觉醒第 {(lvl.palaceNo || 2) - 1} 宫后解锁原画预览
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Standard Ranks — Zero Emoji, all custom sanctuary badges + rank_star.png */}
        <div>
          <h3 style={{ margin: '0 0 10px', fontSize: 15, color: '#475569', display: 'flex', alignItems: 'center', gap: 6 }}>
            <img src="/images/ranks/rank_gold.png" alt="" style={{ width: 20, height: 20, objectFit: 'contain' }} />
            圣域进阶前基础段位（0 – 3,400 XP）
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {standardLevels.map((lvl) => {
              const isCurrent = lvl.id === currentLevel.id;
              return (
                <span
                  key={lvl.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                    padding: '6px 11px',
                    borderRadius: 999,
                    background: isCurrent ? lvl.gradient : '#f8fafc',
                    color: isCurrent ? '#fff' : '#334155',
                    fontWeight: isCurrent ? 800 : 600,
                    border: isCurrent ? 'none' : '1px solid #e2e8f0',
                  }}
                >
                  <img
                    src={lvl.badgeUrl}
                    alt=""
                    style={{ width: 20, height: 20, objectFit: 'contain', flexShrink: 0 }}
                  />
                  {lvl.stars && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                      {Array.from({ length: Math.min(lvl.stars, 5) }).map((_, i) => (
                        <img key={i} src={RANK_STAR_URL} alt="" style={{ width: 12, height: 12, objectFit: 'contain' }} />
                      ))}
                      {lvl.stars > 5 && <span style={{ fontSize: 10, fontWeight: 800 }}>×{lvl.stars}</span>}
                    </span>
                  )}
                  <span>{lvl.name} ({lvl.range})</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
