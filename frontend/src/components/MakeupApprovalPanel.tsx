import React, { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { DailyMissionRecord } from '../dbService';
import {
  calculateMissionStreak,
  getFullScoreComboInfo,
  isFullScoreDay,
} from '../lib/dailyMissionHelpers';
import {
  MAKEUP_QUICK_REASONS,
  buildMakeupCandidateDays,
  buildParentDirectGrantPatch,
  buildParentReviewPatch,
  getMakeupHistoryEntries,
  getPendingMakeupRequests,
  weekdayShortZh,
  type MakeupCheckInEntry,
  type MakeupCheckInMap,
} from '../lib/makeupCheckIn';

interface MakeupApprovalPanelProps {
  todayStr: string;
  dailyMissions: Record<string, DailyMissionRecord>;
  dailyRewardsAwarded: Record<string, boolean>;
  makeupRequests: MakeupCheckInMap;
  onSaveMakeupPatch: (patch: MakeupCheckInMap) => Promise<void> | void;
}

export const MakeupApprovalPanel: React.FC<MakeupApprovalPanelProps> = ({
  todayStr,
  dailyMissions,
  dailyRewardsAwarded,
  makeupRequests,
  onSaveMakeupPatch,
}) => {
  const [reviewNote, setReviewNote] = useState('');
  const [directDates, setDirectDates] = useState<string[]>([]);
  const [customDate, setCustomDate] = useState('');
  const [directReason, setDirectReason] = useState('');
  const [directError, setDirectError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pendingList = useMemo(
    () => getPendingMakeupRequests(makeupRequests),
    [makeupRequests]
  );

  const historyList = useMemo(
    () => getMakeupHistoryEntries(makeupRequests),
    [makeupRequests]
  );

  const candidates = useMemo(
    () =>
      buildMakeupCandidateDays({
        todayStr,
        lookbackDays: 14,
        dailyMissions,
        dailyRewardsAwarded,
        makeupRequests,
        isFullScoreFn: isFullScoreDay,
      }),
    [todayStr, dailyMissions, dailyRewardsAwarded, makeupRequests]
  );

  const currentStreak = useMemo(
    () => calculateMissionStreak(dailyMissions, todayStr, makeupRequests),
    [dailyMissions, todayStr, makeupRequests]
  );
  const currentCombo = useMemo(
    () => getFullScoreComboInfo(dailyRewardsAwarded, todayStr, makeupRequests),
    [dailyRewardsAwarded, todayStr, makeupRequests]
  );

  const previewIfApproveAll = useMemo(() => {
    if (pendingList.length === 0) return null;
    const simulated: MakeupCheckInMap = {
      ...makeupRequests,
      ...buildParentReviewPatch({ entries: pendingList, decision: 'approved' }),
    };
    return {
      streak: calculateMissionStreak(dailyMissions, todayStr, simulated),
      combo: getFullScoreComboInfo(dailyRewardsAwarded, todayStr, simulated),
    };
  }, [pendingList, makeupRequests, dailyMissions, dailyRewardsAwarded, todayStr]);

  const runPatch = async (patch: MakeupCheckInMap, successText: string): Promise<boolean> => {
    if (Object.keys(patch).length === 0) return false;
    setBusy(true);
    setToastMsg(null);
    setDirectError(null);
    try {
      await onSaveMakeupPatch(patch);
      setToastMsg(successText);
      return true;
    } catch (err) {
      setDirectError(err instanceof Error && err.message ? err.message : '云端同步失败，请检查网络后重试。');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleReviewEntries = async (
    entries: MakeupCheckInEntry[],
    decision: 'approved' | 'rejected',
    noteOverride?: string
  ) => {
    const patch = buildParentReviewPatch({
      entries,
      decision,
      parentNote: noteOverride !== undefined ? noteOverride : reviewNote,
    });
    const label = decision === 'approved' ? '已同意' : '已驳回';
    const ok = await runPatch(
      patch,
      `${label} ${entries.map((e) => e.date).join('、')} 的补卡申请，连胜与 Combo 状态已实时同步！`
    );
    if (ok && noteOverride === undefined) setReviewNote('');
  };

  const toggleDirectDate = (date: string) => {
    setDirectError(null);
    setDirectDates((prev) =>
      prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date].sort()
    );
  };

  const handleAddCustomDate = () => {
    if (!customDate) return;
    if (customDate > todayStr) {
      setDirectError('不能为未来的日期补卡。');
      return;
    }
    setDirectError(null);
    setDirectDates((prev) => (prev.includes(customDate) ? prev : [...prev, customDate].sort()));
    setCustomDate('');
  };

  const handleDirectGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const { patch, error } = buildParentDirectGrantPatch({
      dates: directDates,
      reason: directReason || '家长批准请假补卡',
      todayStr,
    });
    if (error) {
      setDirectError(error);
      return;
    }
    const ok = await runPatch(
      patch,
      `已直接批准 ${Object.keys(patch).join('、')} 补卡，Leon 的连胜与 Combo 已保住！`
    );
    if (ok) {
      setDirectDates([]);
      setDirectReason('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Top rule & live streak/Combo overview */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 18,
          padding: '18px 22px',
          border: '1.5px solid #e2e8f0',
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: 'linear-gradient(135deg, #4f46e5, #0284c7)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CalendarCheck2 size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: '#0f172a' }}>
                补卡与请假审批中心
              </h3>
              <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
                同意补卡后自动保住「连续通关天数」「连续满分 Combo 倍率」与「黄金 80% 精准连胜」不断连，不额外发放当天积分。
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 12px',
                borderRadius: 999,
                background: '#fff7ed',
                border: '1px solid #fed7aa',
                color: '#c2410c',
                fontSize: 13,
                fontWeight: 800,
              }}
            >
              <Flame size={14} /> 当前连续通关 {currentStreak} 天
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 12px',
                borderRadius: 999,
                background: '#eef2ff',
                border: '1px solid #c7d2fe',
                color: '#3730a3',
                fontSize: 13,
                fontWeight: 800,
              }}
            >
              <ShieldCheck size={14} /> 今日 Combo 第 {currentCombo.comboDay} 天（{currentCombo.multiplier.toFixed(1)}× · 满分 {currentCombo.maxDailyWithCombo} XP）
            </span>
          </div>
        </div>

        {previewIfApproveAll && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              color: '#065f46',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            效果预览：同意当前 {pendingList.length} 天申请后 → 连续通关保持{' '}
            <strong>{previewIfApproveAll.streak} 天</strong>，今日 Combo 为{' '}
            <strong>
              第 {previewIfApproveAll.combo.comboDay} 天（{previewIfApproveAll.combo.multiplier.toFixed(1)}×）
            </strong>
            。
          </div>
        )}

        {toastMsg && (
          <div
            role="status"
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: '#f0fdf4',
              border: '1px solid #86efac',
              color: '#166534',
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            ✅ {toastMsg}
          </div>
        )}

        {directError && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            ⚠️ {directError}
          </div>
        )}
      </div>

      {/* Section 1: Pending requests from Leon */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 18,
          padding: '18px 22px',
          border: pendingList.length > 0 ? '2px solid #f59e0b' : '1.5px solid #e2e8f0',
          boxShadow: pendingList.length > 0 ? '0 8px 24px rgba(245, 158, 11, 0.12)' : '0 4px 14px rgba(15, 23, 42, 0.04)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={18} style={{ color: '#d97706' }} />
            <h4 style={{ margin: 0, fontSize: 16, fontWeight: 900, color: '#0f172a' }}>
              待家长审批的申请（{pendingList.length}）
            </h4>
          </div>
          {pendingList.length > 1 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReviewEntries(pendingList, 'approved')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 16px',
                borderRadius: 11,
                border: 'none',
                background: 'linear-gradient(135deg, #059669, #10b981)',
                color: '#ffffff',
                fontSize: 13.5,
                fontWeight: 900,
                cursor: busy ? 'wait' : 'pointer',
              }}
            >
              <CheckCircle2 size={15} /> 一键全部同意（{pendingList.length} 天）
            </button>
          )}
        </div>

        {pendingList.length === 0 ? (
          <div style={{ padding: '14px 4px', color: '#64748b', fontSize: 13.5 }}>
            当前没有待审批的补卡申请。Leon 在首页提交申请后会自动显示在这里。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input
              type="text"
              maxLength={120}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="可选：给 Leon 留一句话（例如：童军营玩得开心，回来继续加油！）"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '9px 12px',
                borderRadius: 11,
                border: '1px solid #cbd5e1',
                fontSize: 13.5,
              }}
            />

            {pendingList.map((entry) => (
              <div
                key={entry.date}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '13px 16px',
                  borderRadius: 14,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 15, fontWeight: 900, color: '#0f172a' }}>
                      {entry.date}（{weekdayShortZh(entry.date)}）
                    </span>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 800,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: '#fef3c7',
                        color: '#b45309',
                      }}
                    >
                      Leon 提交申请
                    </span>
                  </div>
                  <div style={{ fontSize: 13.5, color: '#334155', marginTop: 4, fontWeight: 600 }}>
                    原因：{entry.reason}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReviewEntries([entry], 'approved')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '8px 14px',
                      borderRadius: 10,
                      border: 'none',
                      background: '#059669',
                      color: '#ffffff',
                      fontSize: 13,
                      fontWeight: 800,
                      cursor: busy ? 'wait' : 'pointer',
                    }}
                  >
                    <CheckCircle2 size={14} /> 同意补卡
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReviewEntries([entry], 'rejected')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '8px 14px',
                      borderRadius: 10,
                      border: '1px solid #fca5a5',
                      background: '#ffffff',
                      color: '#b91c1c',
                      fontSize: 13,
                      fontWeight: 800,
                      cursor: busy ? 'wait' : 'pointer',
                    }}
                  >
                    <XCircle size={14} /> 驳回
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Parent Direct Grant */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 18,
          padding: '18px 22px',
          border: '1.5px solid #e2e8f0',
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.04)',
        }}
      >
        <h4 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 900, color: '#0f172a' }}>
          家长直接批准补卡（免去孩子先申请）
        </h4>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: '#64748b' }}>
          点击勾选最近 14 天内的日期（可一次多选，如 12/26、12/27），或通过日期框添加更早日期，直接一键批准生效。
        </p>

        <form onSubmit={handleDirectGrant} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(86px, 1fr))',
              gap: 8,
            }}
          >
            {candidates.map((day) => {
              const isSelected = directDates.includes(day.date);
              const mmdd = day.date.slice(5).replace('-', '/');
              const status = day.existing?.status;
              let badge = '未打卡';
              let bg = '#f1f5f9';
              let color = '#475569';
              if (day.isFullScore) {
                badge = '已满分';
                bg = '#dcfce7';
                color = '#047857';
              } else if (status === 'approved') {
                badge = '已补卡';
                bg = '#cffafe';
                color = '#0e7490';
              } else if (status === 'pending') {
                badge = '待审批';
                bg = '#fef3c7';
                color = '#b45309';
              } else if (isSelected) {
                badge = '已勾选';
                bg = '#4f46e5';
                color = '#ffffff';
              }

              return (
                <button
                  key={day.date}
                  type="button"
                  disabled={!day.canParentDirectGrant}
                  onClick={() => toggleDirectDate(day.date)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                    padding: '9px 6px',
                    borderRadius: 12,
                    border: isSelected ? '2px solid #4f46e5' : '1.5px solid #e2e8f0',
                    background: isSelected ? '#eef2ff' : '#f8fafc',
                    cursor: day.canParentDirectGrant ? 'pointer' : 'default',
                    opacity: day.canParentDirectGrant ? 1 : 0.72,
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 700, color: day.isToday ? '#4f46e5' : '#64748b' }}>
                    {day.isToday ? '今天' : day.weekdayShort}
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 900, color: '#0f172a' }}>{mmdd}</span>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: bg,
                      color,
                    }}
                  >
                    {badge}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#475569' }}>更早日期：</span>
            <input
              type="date"
              max={todayStr}
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: 9,
                border: '1px solid #cbd5e1',
                fontSize: 13,
              }}
            />
            <button
              type="button"
              onClick={handleAddCustomDate}
              disabled={!customDate}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '6px 11px',
                borderRadius: 9,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#1e293b',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: customDate ? 'pointer' : 'not-allowed',
              }}
            >
              <Plus size={13} /> 加入列表
            </button>
            {directDates.length > 0 && (
              <span style={{ fontSize: 12.5, fontWeight: 800, color: '#4338ca' }}>
                已选：{directDates.join('、')}
              </span>
            )}
          </div>

          <div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {MAKEUP_QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDirectReason(preset)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: 999,
                    border: directReason === preset ? '1.5px solid #4f46e5' : '1px solid #cbd5e1',
                    background: directReason === preset ? '#eef2ff' : '#ffffff',
                    color: directReason === preset ? '#3730a3' : '#334155',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              maxLength={120}
              value={directReason}
              onChange={(e) => setDirectReason(e.target.value)}
              placeholder="补卡原因（例如：童军两天一夜活动）"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '9px 12px',
                borderRadius: 11,
                border: '1px solid #cbd5e1',
                fontSize: 13.5,
              }}
            />
          </div>

          {directError && (
            <div role="alert" style={{ color: '#b91c1c', fontSize: 13, fontWeight: 700 }}>
              {directError}
            </div>
          )}

          <div>
            <button
              type="submit"
              disabled={busy || directDates.length === 0}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '10px 18px',
                borderRadius: 11,
                border: 'none',
                background: directDates.length > 0 ? '#4f46e5' : '#cbd5e1',
                color: '#ffffff',
                fontSize: 14,
                fontWeight: 900,
                cursor: directDates.length > 0 && !busy ? 'pointer' : 'not-allowed',
              }}
            >
              <CheckCircle2 size={16} />
              {directDates.length > 0
                ? `直接批准补卡（已选 ${directDates.length} 天）`
                : '请先勾选需要补卡的日期'}
            </button>
          </div>
        </form>
      </div>

      {/* Section 3: Approval History */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 18,
          padding: '18px 22px',
          border: '1.5px solid #e2e8f0',
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.04)',
        }}
      >
        <h4 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 900, color: '#0f172a' }}>
          补卡审批记录（{historyList.length}）
        </h4>

        {historyList.length === 0 ? (
          <div style={{ color: '#64748b', fontSize: 13.5 }}>暂无补卡记录。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {historyList.map((item) => {
              const isApproved = item.status === 'approved';
              const isPending = item.status === 'pending';
              return (
                <div
                  key={item.date}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '11px 14px',
                    borderRadius: 12,
                    background: isApproved ? '#f0fdf4' : isPending ? '#fffbeb' : '#f8fafc',
                    border: `1px solid ${isApproved ? '#bbf7d0' : isPending ? '#fde68a' : '#e2e8f0'}`,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 900, fontSize: 14, color: '#0f172a' }}>
                        {item.date}（{weekdayShortZh(item.date)}）
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: isApproved ? '#dcfce7' : isPending ? '#fef3c7' : '#fee2e2',
                          color: isApproved ? '#047857' : isPending ? '#b45309' : '#b91c1c',
                        }}
                      >
                        {isApproved ? '已同意补卡' : isPending ? '待审批' : '已驳回/已撤销'}
                      </span>
                      <span style={{ fontSize: 11.5, color: '#64748b' }}>
                        {item.requestedBy === 'parent' ? '家长直接补卡' : '孩子提交申请'}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: '#475569', marginTop: 3 }}>
                      原因：{item.reason}
                      {item.parentNote ? ` · 家长备注：${item.parentNote}` : ''}
                    </div>
                  </div>

                  <div>
                    {isApproved && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewEntries([item], 'rejected', '家长撤销补卡')}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '6px 11px',
                          borderRadius: 9,
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#475569',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: busy ? 'wait' : 'pointer',
                        }}
                      >
                        <RotateCcw size={12} /> 撤销补卡
                      </button>
                    )}
                    {item.status === 'rejected' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewEntries([item], 'approved', '家长重新同意补卡')}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '6px 11px',
                          borderRadius: 9,
                          border: '1px solid #a7f3d0',
                          background: '#ffffff',
                          color: '#047857',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: busy ? 'wait' : 'pointer',
                        }}
                      >
                        <CheckCircle2 size={12} /> 改为同意
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
