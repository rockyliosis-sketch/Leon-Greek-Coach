import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarCheck2, CheckCircle2, Clock, Send, Undo2, X, XCircle } from 'lucide-react';
import type { DailyMissionRecord } from '../dbService';
import { isFullScoreDay } from '../lib/dailyMissionHelpers';
import {
  MAKEUP_QUICK_REASONS,
  buildChildMakeupRequestPatch,
  buildChildWithdrawPatch,
  buildMakeupCandidateDays,
  getMakeupHistoryEntries,
  type MakeupCheckInEntry,
  type MakeupCheckInMap,
} from '../lib/makeupCheckIn';
import './MakeupCheckInModal.css';

interface MakeupCheckInModalProps {
  open: boolean;
  onClose: () => void;
  todayStr: string;
  dailyMissions?: Record<string, DailyMissionRecord>;
  dailyRewardsAwarded?: Record<string, boolean>;
  makeupRequests?: MakeupCheckInMap;
  onSaveMakeupPatch: (patch: MakeupCheckInMap) => Promise<void> | void;
}

export const MakeupCheckInModal: React.FC<MakeupCheckInModalProps> = ({
  open,
  onClose,
  todayStr,
  dailyMissions,
  dailyRewardsAwarded,
  makeupRequests,
  onSaveMakeupPatch,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Sync native <dialog> top-layer modal open/close state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for light-dismiss (closedby="any")
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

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

  const history = useMemo(() => getMakeupHistoryEntries(makeupRequests), [makeupRequests]);

  // Clear stale selected dates if they became non-selectable (e.g. parent approved live)
  useEffect(() => {
    const selectableSet = new Set(candidates.filter((c) => c.canChildSelect).map((c) => c.date));
    setSelectedDates((prev) => prev.filter((d) => selectableSet.has(d)));
  }, [candidates]);

  const toggleDate = (date: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSelectedDates((prev) =>
      prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date].sort()
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const { patch, error } = buildChildMakeupRequestPatch({
      dates: selectedDates,
      reason,
      existing: makeupRequests,
      todayStr,
    });
    if (error) {
      setErrorMsg(error);
      return;
    }

    setSubmitting(true);
    try {
      await onSaveMakeupPatch(patch);
      const count = Object.keys(patch).length;
      setSelectedDates([]);
      setReason('');
      setSuccessMsg(`已提交 ${count} 天的补卡申请！请告诉爸爸妈妈在家长后台点「同意」即可生效。`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : '提交时网络开小差了，请检查网络或刷新页面后再试一次。'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (entry: MakeupCheckInEntry) => {
    const patch = buildChildWithdrawPatch(entry);
    if (Object.keys(patch).length === 0) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onSaveMakeupPatch(patch);
    } catch (err) {
      setErrorMsg(err instanceof Error && err.message ? err.message : '撤回失败，请检查网络后重试。');
    }
  };

  const handleDialogClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="makeup-modal-dialog"
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="makeup-modal-sheet">
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '16px 22px',
            background: 'linear-gradient(135deg, #312e81 0%, #4f46e5 55%, #0284c7 100%)',
            color: '#ffffff',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CalendarCheck2 size={22} />
            <div>
              <h1 id={titleId} style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                申请补卡（请假保连胜）
              </h1>
              <div style={{ fontSize: 12, opacity: 0.9, marginTop: 2 }}>
                童军活动、外出或生病无法练习时，可勾选多天一起申请
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭补卡弹窗"
            style={{
              width: 36,
              height: 36,
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.3)',
              background: 'rgba(255,255,255,0.16)',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="makeup-modal-body">
          {/* Rule notice */}
          <div
            style={{
              padding: '11px 14px',
              borderRadius: 12,
              background: '#f0f9ff',
              border: '1px solid #bae6fd',
              color: '#0c4a6e',
              fontSize: 12.5,
              lineHeight: 1.6,
            }}
          >
            <strong>补卡规则：</strong>
            家长在后台点击<strong>「同意」</strong>后，补卡日期将自动<strong>无缝衔接</strong>你的「连续通关天数」「连续满分 Combo 倍率」和「黄金 80% 精准连胜」，不会断连；补卡不额外发放当天积分。
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Step 1: Date selection */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 800, color: '#1e293b' }}>
                  1. 点击选择要补卡的日期（最近 14 天，可多选）
                </span>
                {selectedDates.length > 0 && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: '#4338ca',
                      background: '#eef2ff',
                      padding: '2px 9px',
                      borderRadius: 999,
                    }}
                  >
                    已选 {selectedDates.length} 天
                  </span>
                )}
              </div>

              <div className="makeup-date-grid">
                {candidates.map((day) => {
                  const isSelected = selectedDates.includes(day.date);
                  const mmdd = day.date.slice(5).replace('-', '/');
                  const status = day.existing?.status;

                  let badgeText = '未打卡';
                  let badgeBg = '#e2e8f0';
                  let badgeColor = '#475569';

                  if (day.isFullScore) {
                    badgeText = '✓ 已满分';
                    badgeBg = '#dcfce7';
                    badgeColor = '#047857';
                  } else if (status === 'approved') {
                    badgeText = '✓ 已补卡';
                    badgeBg = '#cffafe';
                    badgeColor = '#0e7490';
                  } else if (status === 'pending') {
                    badgeText = '⏳ 待审批';
                    badgeBg = '#fef3c7';
                    badgeColor = '#b45309';
                  } else if (status === 'rejected') {
                    badgeText = '已驳回';
                    badgeBg = '#fee2e2';
                    badgeColor = '#b91c1c';
                  } else if (isSelected) {
                    badgeText = '已勾选';
                    badgeBg = '#4f46e5';
                    badgeColor = '#ffffff';
                  }

                  return (
                    <button
                      key={day.date}
                      type="button"
                      disabled={!day.canChildSelect}
                      onClick={() => toggleDate(day.date)}
                      className={`makeup-date-card${isSelected ? ' selected' : ''}`}
                      aria-pressed={isSelected}
                      title={`${day.date} ${day.weekdayShort}`}
                    >
                      <span style={{ fontSize: 11, fontWeight: 700, color: day.isToday ? '#4f46e5' : '#64748b' }}>
                        {day.isToday ? '今天' : day.weekdayShort}
                      </span>
                      <span style={{ fontSize: 14, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
                        {mmdd}
                      </span>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: badgeBg,
                          color: badgeColor,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {badgeText}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Reason */}
            <div>
              <label
                htmlFor="makeup-reason-input"
                style={{ display: 'block', fontSize: 13.5, fontWeight: 800, color: '#1e293b', marginBottom: 8 }}
              >
                2. 填写原因（让爸爸妈妈审核）
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {MAKEUP_QUICK_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setReason(preset);
                      setErrorMsg(null);
                    }}
                    style={{
                      padding: '5px 11px',
                      borderRadius: 999,
                      border: reason === preset ? '1.5px solid #4f46e5' : '1px solid #cbd5e1',
                      background: reason === preset ? '#eef2ff' : '#ffffff',
                      color: reason === preset ? '#3730a3' : '#334155',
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
                id="makeup-reason-input"
                type="text"
                maxLength={120}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="例如：参加童军两天一夜活动，无法带设备做题"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 13px',
                  borderRadius: 12,
                  border: '1.5px solid #cbd5e1',
                  fontSize: 14,
                  color: '#0f172a',
                  outline: 'none',
                }}
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                style={{
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  color: '#047857',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {successMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || selectedDates.length === 0 || !reason.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '12px 18px',
                borderRadius: 13,
                border: 'none',
                background:
                  selectedDates.length > 0 && reason.trim()
                    ? 'linear-gradient(135deg, #4f46e5 0%, #0284c7 100%)'
                    : '#cbd5e1',
                color: '#ffffff',
                fontSize: 14.5,
                fontWeight: 900,
                cursor: selectedDates.length > 0 && reason.trim() ? 'pointer' : 'not-allowed',
              }}
            >
              <Send size={16} />
              {submitting
                ? '正在提交给家长...'
                : selectedDates.length > 0
                  ? `提交补卡申请（已选 ${selectedDates.length} 天）`
                  : '请先在上方勾选漏打日期并写明原因'}
            </button>
          </form>

          {/* Recent records */}
          {history.length > 0 && (
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#334155', marginBottom: 8 }}>
                补卡记录（最近 {Math.min(history.length, 10)} 条）
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {history.slice(0, 10).map((item) => {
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
                        gap: 8,
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: isApproved ? '#f0fdf4' : isPending ? '#fffbeb' : '#fef2f2',
                        border: `1px solid ${isApproved ? '#bbf7d0' : isPending ? '#fde68a' : '#fecaca'}`,
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 900, fontSize: 13.5, color: '#0f172a' }}>
                            {item.date}
                          </span>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11.5,
                              fontWeight: 800,
                              color: isApproved ? '#047857' : isPending ? '#b45309' : '#b91c1c',
                            }}
                          >
                            {isApproved ? (
                              <>
                                <CheckCircle2 size={13} /> 家长已同意
                              </>
                            ) : isPending ? (
                              <>
                                <Clock size={13} /> 等待家长同意
                              </>
                            ) : (
                              <>
                                <XCircle size={13} /> 已驳回
                              </>
                            )}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: '#475569' }}>
                          原因：{item.reason}
                          {item.parentNote ? ` · 家长留言：${item.parentNote}` : ''}
                        </div>
                      </div>

                      {isPending && (
                        <button
                          type="button"
                          onClick={() => void handleWithdraw(item)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '5px 10px',
                            borderRadius: 9,
                            border: '1px solid #fcd34d',
                            background: '#ffffff',
                            color: '#92400e',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Undo2 size={13} /> 撤回
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};
