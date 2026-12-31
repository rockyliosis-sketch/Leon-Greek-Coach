import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  Lock,
  Mail,
  Send,
  Sparkles,
} from 'lucide-react';
import type { AnswerLogEntry, SharedState, WeeklyReportConfig } from '../dbService';
import {
  buildWeeklyReportEmailHtml,
  buildWeeklyReportMarkdown,
  computeWeeklyDiagnosticReport,
} from '../lib/weeklyReportEngine';

interface WeeklyDiagnosticReportPanelProps {
  sharedState: SharedState;
  answerLog: AnswerLogEntry[];
  weekStartDate: string; // Monday YYYY-MM-DD
  reportWeekOffset: number;
  onChangeWeekOffset: (updater: (prev: number) => number) => void;
  onSaveReportConfig: (nextCfg: WeeklyReportConfig) => void;
}

export const WeeklyDiagnosticReportPanel: React.FC<WeeklyDiagnosticReportPanelProps> = ({
  sharedState,
  answerLog,
  weekStartDate,
  reportWeekOffset,
  onChangeWeekOffset,
  onSaveReportConfig,
}) => {
  const savedCfg = sharedState.weekly_report_config || {};
  const [emailInput, setEmailInput] = useState(savedCfg.recipientEmail || '');
  const [sendSecret, setSendSecret] = useState(() => {
    try {
      return localStorage.getItem('leon_weekly_report_secret') || '';
    } catch {
      return '';
    }
  });
  const [autoSendSunday, setAutoSendSunday] = useState(savedCfg.autoSendSunday !== false);
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [copiedToast, setCopiedToast] = useState(false);

  const handleSecretChange = (val: string) => {
    setSendSecret(val);
    try {
      if (val.trim()) {
        localStorage.setItem('leon_weekly_report_secret', val.trim());
      } else {
        localStorage.removeItem('leon_weekly_report_secret');
      }
    } catch {}
  };

  useEffect(() => {
    if (savedCfg.recipientEmail && !emailInput) {
      setEmailInput(savedCfg.recipientEmail);
    }
    if (typeof savedCfg.autoSendSunday === 'boolean') {
      setAutoSendSunday(savedCfg.autoSendSunday);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedCfg.recipientEmail, savedCfg.autoSendSunday]);

  const report = useMemo(
    () =>
      computeWeeklyDiagnosticReport({
        sharedState,
        answerLog,
        weekStartDate,
      }),
    [sharedState, answerLog, weekStartDate]
  );

  const emailHtml = useMemo(() => buildWeeklyReportEmailHtml(report), [report]);
  const markdownText = useMemo(() => buildWeeklyReportMarkdown(report), [report]);
  const fmtPct = (v: number | null) => (v === null ? '—' : `${v}%`);

  const handleSaveEmailSettings = (nextAuto = autoSendSunday) => {
    const cleaned = emailInput.trim();
    // 空着保存会把云端已存的邮箱清掉；不想收邮件时取消勾选即可
    if (!cleaned) {
      setAutoSendSunday(savedCfg.autoSendSunday !== false);
      setSendFeedback({ ok: false, msg: '请先填写家长收件邮箱，再保存。' });
      return;
    }
    onSaveReportConfig({
      ...savedCfg,
      recipientEmail: cleaned,
      autoSendSunday: nextAuto,
    });
    setSendFeedback({ ok: true, msg: '✓ 家长邮箱与周日自动推送设置已同步云端！' });
    setTimeout(() => setSendFeedback(null), 3500);
  };

  const handleSendEmailNow = async () => {
    const targetEmail = emailInput.trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setSendFeedback({ ok: false, msg: '请先填写有效的家长收件邮箱地址（如 name@example.com）' });
      return;
    }
    const cleanSecret = sendSecret.trim();
    if (!cleanSecret) {
      setSendFeedback({
        ok: false,
        msg: '请先填写「发信口令」（与您在 Vercel 环境变量中设置的 CRON_SECRET 一致；仅保存在本机浏览器，不上云）。',
      });
      return;
    }
    // 自动顺手保存邮箱
    if (targetEmail !== savedCfg.recipientEmail || autoSendSunday !== savedCfg.autoSendSunday) {
      onSaveReportConfig({
        ...savedCfg,
        recipientEmail: targetEmail,
        autoSendSunday,
      });
    }

    setSending(true);
    setSendFeedback(null);
    try {
      const resp = await fetch('/api/send-weekly-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanSecret}`,
        },
        body: JSON.stringify({
          toEmail: targetEmail,
          subject: `📊 Leon 每周双维学情深度分析报告（${report.startDate} ~ ${report.endDate}）`,
          html: emailHtml,
          text: markdownText,
          weekKey: report.weekKey,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok) {
        onSaveReportConfig({
          ...savedCfg,
          recipientEmail: targetEmail,
          autoSendSunday,
          lastSentWeekKey: report.weekKey,
          lastSentAt: data.sentAt || new Date().toISOString(),
        });
        setSendFeedback({
          ok: true,
          msg: `✅ 已成功发送本周双维学情报告至 ${targetEmail}！`,
        });
      } else {
        setSendFeedback({
          ok: false,
          msg: data?.error || `发送失败（HTTP ${resp.status}）`,
        });
      }
    } catch (e: any) {
      setSendFeedback({
        ok: false,
        msg: `网络请求失败：${e?.message || '请稍后重试'}`,
      });
    } finally {
      setSending(false);
    }
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownText);
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2600);
    } catch {
      setSendFeedback({ ok: false, msg: '浏览器限制了剪贴板访问，可点右侧下载离线 HTML 报告' });
    }
  };

  const handleDownloadHtml = () => {
    const blob = new Blob([emailHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Leon_Weekly_Report_${report.startDate}_${report.endDate}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="admin-panel mb-8" style={{ border: '1.5px solid #cbd5e1', borderRadius: 18 }}>
      {/* Header + Week Switcher */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 16,
          paddingBottom: 14,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div>
          <h3 className="admin-panel-title" style={{ marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#0b4f9c" />
            <span>每周综合双维学情深度分析报告（/practice + 三大区块全覆盖）</span>
          </h3>
          <div style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>
            统计周期：{report.startDate} 至 {report.endDate} · 双核心标准：① 旧知留存与易错销账 ② 超前推进速度与一点就透率
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={() => onChangeWeekOffset((v) => v - 1)}
            style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 12.5, fontWeight: 700 }}
          >
            ← 上一周
          </button>
          <button
            type="button"
            onClick={() => onChangeWeekOffset(() => 0)}
            style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: reportWeekOffset === 0 ? '#eff6ff' : '#fff', color: reportWeekOffset === 0 ? '#0b4f9c' : '#0f172a', cursor: 'pointer', fontSize: 12.5, fontWeight: 800 }}
          >
            本周
          </button>
          <button
            type="button"
            onClick={() => onChangeWeekOffset((v) => Math.min(0, v + 1))}
            disabled={reportWeekOffset >= 0}
            style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: reportWeekOffset >= 0 ? 'not-allowed' : 'pointer', fontSize: 12.5, fontWeight: 700, opacity: reportWeekOffset >= 0 ? 0.4 : 1 }}
          >
            下一周 →
          </button>
        </div>
      </div>

      {/* Email Config & Action Bar */}
      <div
        style={{
          padding: '13px 16px',
          borderRadius: 14,
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          marginBottom: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
            <Mail size={15} color="#0b4f9c" />
            <span>家长收件邮箱：</span>
          </div>
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="输入您的邮箱（如 parent@gmail.com）…"
            style={{
              flex: '1 1 220px',
              minWidth: 200,
              padding: '8px 12px',
              borderRadius: 9,
              border: '1.5px solid #cbd5e1',
              fontSize: 13.5,
              fontWeight: 600,
              background: '#fff',
            }}
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoSendSunday}
              onChange={(e) => {
                const v = e.target.checked;
                setAutoSendSunday(v);
                handleSaveEmailSettings(v);
              }}
            />
            每周日 20:00（希腊时间）自动发邮件
          </label>
          <button
            type="button"
            onClick={() => handleSaveEmailSettings(autoSendSunday)}
            style={{ padding: '7px 12px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
          >
            保存配置
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 800, color: '#0f172a' }}>
            <Lock size={14} color="#047857" />
            <span>发信口令：</span>
          </div>
          <input
            type="password"
            value={sendSecret}
            onChange={(e) => handleSecretChange(e.target.value)}
            placeholder="填入与 Vercel CRON_SECRET 一致的口令（仅存本机，不上云）…"
            autoComplete="off"
            style={{
              flex: '1 1 260px',
              minWidth: 220,
              padding: '7px 12px',
              borderRadius: 9,
              border: '1.5px solid #cbd5e1',
              fontSize: 13,
              fontWeight: 600,
              background: '#fff',
            }}
          />
          <span style={{ fontSize: 11.5, color: '#475569', fontWeight: 600 }}>
            🔒 服务端防盗刷校验 · 填一次自动记在本机浏览器
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleSendEmailNow()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 16px',
              borderRadius: 10,
              border: 'none',
              background: '#0b4f9c',
              color: '#fff',
              fontSize: 13,
              fontWeight: 800,
              cursor: sending ? 'wait' : 'pointer',
            }}
          >
            <Send size={14} />
            {sending ? '正在发送邮件…' : '立即发送本周报告到邮箱'}
          </button>
          <button
            type="button"
            onClick={() => setShowEmailPreview((v) => !v)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '8px 14px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: showEmailPreview ? '#0f172a' : '#fff',
              color: showEmailPreview ? '#fff' : '#334155',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Eye size={14} />
            {showEmailPreview ? '收起邮件预览' : '预览邮件排版'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyMarkdown()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '8px 14px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Copy size={14} />
            {copiedToast ? '✓ 已复制 Markdown' : '复制周报 Markdown'}
          </button>
          <button
            type="button"
            onClick={handleDownloadHtml}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '8px 14px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Download size={14} />
            下载离线 HTML 报告
          </button>
          {savedCfg.lastSentAt && (
            <span style={{ fontSize: 11.5, color: '#64748b', marginLeft: 'auto' }}>
              上次发信：{savedCfg.lastSentAt.slice(0, 16).replace('T', ' ')} UTC
            </span>
          )}
        </div>

        {sendFeedback && (
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 10,
              background: sendFeedback.ok ? '#ecfdf5' : '#fff7ed',
              border: `1px solid ${sendFeedback.ok ? '#6ee7b7' : '#fdba74'}`,
              color: sendFeedback.ok ? '#065f46' : '#9a3412',
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            {sendFeedback.msg}
          </div>
        )}
      </div>

      {/* Sandboxed Email HTML Preview */}
      {showEmailPreview && (
        <div style={{ marginBottom: 18, border: '1.5px solid #94a3b8', borderRadius: 14, overflow: 'hidden' }}>
          <div style={{ padding: '8px 14px', background: '#0f172a', color: '#fff', fontSize: 12, fontWeight: 700 }}>
            📧 邮件正文实时预览（与推送至您邮箱的 HTML 排版 100% 一致）
          </div>
          <iframe
            title="Weekly Report Email Preview"
            srcDoc={emailHtml}
            style={{ width: '100%', height: 560, border: 'none', background: '#f1f5f9' }}
          />
        </div>
      )}

      {/* 2026-12-15 学习习惯与各科均衡体检卡（家长大白话版） */}
      {report.habitSignals && (
        <div
          style={{
            marginBottom: 16,
            padding: '14px 16px',
            borderRadius: 14,
            background: 'linear-gradient(135deg, #fffbeb 0%, #f8fafc 100%)',
            border: '1.5px solid #fde68a',
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 900, color: '#92400e', marginBottom: 8 }}>
            🩺 学习习惯与各科均衡体检（定期复盘专用指标）
          </div>
          <div style={{ fontSize: 12.5, color: '#334155', fontWeight: 700, marginBottom: 10 }}>
            {report.habitSignals.subjectBalanceAlertZh}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 8 }}>
            <div style={{ padding: '8px 10px', borderRadius: 10, background: '#fff', border: '1px solid #e2e8f0', fontSize: 12 }}>
              <div style={{ color: '#64748b', fontWeight: 700 }}>三年级各科出题比</div>
              <div style={{ fontWeight: 900, color: '#0f172a', marginTop: 2 }}>
                语 {report.habitSignals.g3SubjectCounts.glossa} · 史 {report.habitSignals.g3SubjectCounts.istoria} · 数 {report.habitSignals.g3SubjectCounts.math}
              </div>
            </div>
            <div style={{ padding: '8px 10px', borderRadius: 10, background: '#fff', border: '1px solid #e2e8f0', fontSize: 12 }}>
              <div style={{ color: '#64748b', fontWeight: 700 }}>四年级各科出题比</div>
              <div style={{ fontWeight: 900, color: '#0f172a', marginTop: 2 }}>
                语 {report.habitSignals.g4SubjectCounts.glossa} · 数 {report.habitSignals.g4SubjectCounts.math} · 史 {report.habitSignals.g4SubjectCounts.istoria} · 英 {report.habitSignals.g4SubjectCounts.agglika}
              </div>
            </div>
            <div style={{ padding: '8px 10px', borderRadius: 10, background: '#fff', border: '1px solid #e2e8f0', fontSize: 12 }}>
              <div style={{ color: '#64748b', fontWeight: 700 }}>示范中学中文依赖率</div>
              <div style={{ fontWeight: 900, color: (report.habitSignals.mgChineseHintRatePct ?? 0) >= 60 ? '#dc2626' : '#047857', marginTop: 2 }}>
                {report.habitSignals.mgChineseHintRatePct === null ? '暂无' : `${report.habitSignals.mgChineseHintRatePct}%`}
              </div>
            </div>
            <div style={{ padding: '8px 10px', borderRadius: 10, background: '#fff', border: '1px solid #e2e8f0', fontSize: 12 }}>
              <div style={{ color: '#64748b', fontWeight: 700 }}>默写诚实度 / 拼字手误救回</div>
              <div style={{ fontWeight: 900, color: '#0f172a', marginTop: 2 }}>
                诚实点忘 {report.habitSignals.honestForgotCount} · 疑似乱敲 {report.habitSignals.suspectedProbeMashCount} · 拼字手误 {report.habitSignals.spellingSlipPassCount}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Executive Conclusions Callout */}
      <div
        style={{
          padding: '14px 16px',
          borderRadius: 14,
          background: '#f0fdf4',
          border: '1.5px solid #86efac',
          marginBottom: 18,
        }}
      >
        <div style={{ fontWeight: 900, fontSize: 14, color: '#166534', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
          <CheckCircle2 size={16} />
          <span>本周核心学情结论与下周节奏建议</span>
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: '#14532d', lineHeight: 1.65 }}>
          {report.executiveConclusions.map((c, idx) => (
            <li key={idx}>{c}</li>
          ))}
        </ul>
      </div>

      {/* Top 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 20 }}>
        {[
          { label: '本周有效学习天数', val: `${report.overview.activeDays} / 7 天`, sub: `背词累计 ${report.overview.totalVocabMinutes} 分钟`, color: '#0b4f9c' },
          { label: '全站总做题量', val: `${report.overview.totalQuestions} 题`, sub: `整体正确率 ${fmtPct(report.overview.overallAccPct)}`, color: '#0f766e' },
          { label: '三大区块总专注', val: `${report.overview.totalBlockMinutes} 分钟`, sub: `先测后教池 ${report.overview.adaptiveQuestions} 题${report.overview.englishQuestions ? ` · 英语 ${report.overview.englishQuestions} 题` : ''}`, color: '#6d28d9' },
          { label: '新增词 / 课本圈词', val: `+${report.overview.newWordsAddedThisWeek} / +${report.overview.circledWordsThisWeek}`, sub: `在库 ${report.overview.totalCustomVocabSize} 词 + ${report.overview.totalCircledWordsSize} 圈词`, color: '#b45309' },
        ].map((k) => (
          <div key={k.label} style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid #e2e8f0', background: '#fff' }}>
            <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 700 }}>{k.label}</div>
            <div style={{ fontSize: 21, fontWeight: 900, color: k.color, marginTop: 3 }}>{k.val}</div>
            <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* ================= STANDARD 1: OLD KNOWLEDGE RETENTION ================= */}
      <div style={{ marginBottom: 22 }}>
        <h4 style={{ margin: '0 0 10px', fontSize: 15.5, color: '#0b4f9c', borderLeft: '4px solid #0b4f9c', paddingLeft: 10 }}>
          一、评定标准一：以前学的掌握得怎么样？忘了没有？易错的现在还错不错？
        </h4>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginBottom: 14 }}>
          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#eff6ff', border: '1px solid #bfdbfe' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#1d4ed8' }}>🧊 隔期冷启动裸测留存率（≥3天零提示）</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: '#0f172a', margin: '4px 0' }}>
              {fmtPct(report.retentionStandard.coldStartRatePct)}
            </div>
            <div style={{ fontSize: 12, color: '#475569' }}>
              {report.retentionStandard.retentionBuckets.map((b) => `${b.label} ${fmtPct(b.ratePct)}`).join(' · ')}
            </div>
          </div>

          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#fef2f2', border: '1px solid #fecaca' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#b91c1c' }}>🔁 永久易错本：真销账 vs. 假懂复发</div>
            <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a', margin: '6px 0' }}>
              ✅ 真销账 {report.retentionStandard.mistakesGraduatedCount} 项 · ⚠️ 复发 {report.retentionStandard.mistakesRelapsedCount} 项
            </div>
            <div style={{ fontSize: 12, color: '#64748b' }}>
              当前待攻克顽固错题 {report.retentionStandard.activeStubbornCount} 项 · &lt;2.5s 盲点 {report.retentionStandard.blindClickTotal} 次（{report.retentionStandard.blindClickRatePct}%）
            </div>
          </div>

          <div style={{ padding: '12px 14px', borderRadius: 12, background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#047857' }}>🏛️ 示范中学双主科专项（4+2 锁单）</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', marginTop: 6 }}>
              数学：{report.retentionStandard.modelGymBreakdown.mathTotal} 题 · {fmtPct(report.retentionStandard.modelGymBreakdown.mathAccPct)}（均时 {report.retentionStandard.modelGymBreakdown.mathAvgSec}s）
            </div>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', marginTop: 3 }}>
              希腊语：{report.retentionStandard.modelGymBreakdown.greekTotal} 题 · {fmtPct(report.retentionStandard.modelGymBreakdown.greekAccPct)}（均时 {report.retentionStandard.modelGymBreakdown.greekAvgSec}s）
            </div>
          </div>
        </div>

        {/* Module Breakdown Table */}
        {report.retentionStandard.practiceModuleStats.length > 0 && (
          <div style={{ overflowX: 'auto', marginBottom: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 540 }}>
              <thead>
                <tr style={{ background: '#f1f5f9', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '8px 10px' }}>训练模块</th>
                  <th style={{ padding: '8px 10px' }}>题量</th>
                  <th style={{ padding: '8px 10px' }}>正确率</th>
                  <th style={{ padding: '8px 10px' }}>均时</th>
                  <th style={{ padding: '8px 10px' }}>提示 / 盲点(&lt;2.5s)</th>
                </tr>
              </thead>
              <tbody>
                {report.retentionStandard.practiceModuleStats.map((m) => (
                  <tr key={m.moduleKey} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '8px 10px', fontWeight: 700 }}>{m.label}</td>
                    <td style={{ padding: '8px 10px' }}>{m.total} 题</td>
                    <td style={{ padding: '8px 10px', fontWeight: 800, color: m.accuracyPct >= 80 ? '#047857' : m.accuracyPct >= 60 ? '#b45309' : '#dc2626' }}>
                      {m.accuracyPct}%
                    </td>
                    <td style={{ padding: '8px 10px' }}>{m.avgSec}s</td>
                    <td style={{ padding: '8px 10px', color: '#475569' }}>
                      提示 {m.hinted} · <span style={{ color: m.blindClickCount > 0 ? '#dc2626' : '#64748b', fontWeight: m.blindClickCount > 0 ? 800 : 400 }}>盲点 {m.blindClickCount}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Top Stubborn Mistakes */}
        {report.retentionStandard.topStubbornList.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: '#991b1b' }}>🎯 重点顽固错题：</span>
            {report.retentionStandard.topStubbornList.map((s) => (
              <span
                key={`${s.moduleLabel}_${s.q}`}
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#991b1b',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {s.q} · {s.moduleLabel}（错{s.wrongCount}次{s.relapseCount ? ` · 复发${s.relapseCount}` : ''}）
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ================= STANDARD 2: AHEAD-OF-SCHOOL ADVANCE & UPTAKE ================= */}
      <div style={{ marginBottom: 22 }}>
        <h4 style={{ margin: '0 0 10px', fontSize: 15.5, color: '#6d28d9', borderLeft: '4px solid #6d28d9', paddingLeft: 10 }}>
          二、评定标准二：超前预习掌握得如何？进度如何？速度如何？接受能力如何？
        </h4>

        <div
          style={{
            padding: '10px 14px',
            borderRadius: 12,
            background: '#f5f3ff',
            border: '1.5px solid #c4b5fd',
            marginBottom: 12,
            fontSize: 13.5,
            fontWeight: 700,
            color: '#4c1d95',
          }}
        >
          {report.advanceStandard.paceVerdict.badge} —— {report.advanceStandard.paceVerdict.summaryZh}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 10, marginBottom: 14 }}>
          <div style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid #ddd6fe', background: '#fff' }}>
            <div style={{ fontSize: 12, color: '#6d28d9', fontWeight: 800 }}>🎯 初见裸测免修率</div>
            <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginTop: 3 }}>
              {fmtPct(report.advanceStandard.baselineMasteryPct)}
            </div>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>
              {report.advanceStandard.baselineProbeCorrect}/{report.advanceStandard.baselineProbeTotal} 题一次免修
            </div>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid #ddd6fe', background: '#fff' }}>
            <div style={{ fontSize: 12, color: '#6d28d9', fontWeight: 800 }}>💡 当场一点就透率（探针 fu）</div>
            <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginTop: 3 }}>
              {fmtPct(report.advanceStandard.immediateUptakePct)}
            </div>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>
              错后平行变式追问 {report.advanceStandard.followUpCorrect}/{report.advanceStandard.followUpTotal} 题通过
            </div>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid #ddd6fe', background: '#fff' }}>
            <div style={{ fontSize: 12, color: '#6d28d9', fontWeight: 800 }}>⏰ 48h 跨日留存核验率</div>
            <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginTop: 3 }}>
              {fmtPct(report.advanceStandard.ret48hRetentionPct)}
            </div>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>
              隔日复验 {report.advanceStandard.ret48hCorrect}/{report.advanceStandard.ret48hTotal} · 待检 {report.advanceStandard.pending48hCount} 题
            </div>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid #ddd6fe', background: '#fff' }}>
            <div style={{ fontSize: 12, color: '#6d28d9', fontWeight: 800 }}>🧱 三年级夯底 &amp; 顺延池储备</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#0f172a', marginTop: 4 }}>
              G3 {report.advanceStandard.g3CompletedLessons}/{report.advanceStandard.g3TotalLessons} 课
            </div>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>
              本周 +{report.advanceStandard.g3WeeklyPassedCount} 课 · 顺延池存 {report.advanceStandard.pendingOverflowCount} 题
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {report.advanceStandard.frontierTracks.map((tr) => (
            <div key={tr.subjectKey} style={{ padding: '11px 14px', borderRadius: 12, border: '1px solid #e2e8f0', background: '#faf8ff' }}>
              <div style={{ fontWeight: 800, fontSize: 13.5, color: '#4c1d95' }}>{tr.subjectLabel}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', margin: '3px 0' }}>
                {tr.bookTitle} · 第 {tr.currentPage} / {tr.maxPage} 页（{tr.progressPct}%）
              </div>
              <div style={{ height: 6, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden', margin: '6px 0' }}>
                <div style={{ width: `${tr.progressPct}%`, height: '100%', background: '#7c3aed' }} />
              </div>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>
                ⚡快进 {tr.fastTrackedCount} 节 · 🛡️加固 {tr.reinforcedCount} 节
                {tr.needsReinforcement ? ' · ⚠️当前页待巩固' : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ================= DAILY BREAKDOWN TABLE ================= */}
      <div>
        <h4 style={{ margin: '0 0 10px', fontSize: 15, color: '#0f766e', borderLeft: '4px solid #0f766e', paddingLeft: 10 }}>
          三、本周每日综合出勤与执行明细（周一至周日）
        </h4>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 620 }}>
            <thead>
              <tr style={{ background: '#f1f5f9', textAlign: 'left', color: '#475569' }}>
                <th style={{ padding: '8px 10px' }}>日期</th>
                <th style={{ padding: '8px 10px' }}>模式</th>
                <th style={{ padding: '8px 10px' }}>/practice 刷题</th>
                <th style={{ padding: '8px 10px' }}>先测后教池</th>
                <th style={{ padding: '8px 10px' }}>区块四英语</th>
                <th style={{ padding: '8px 10px' }}>三大区块</th>
                <th style={{ padding: '8px 10px' }}>背词</th>
                <th style={{ padding: '8px 10px' }}>盲点</th>
              </tr>
            </thead>
            <tbody>
              {report.dailyRows.map((r) => (
                <tr key={r.date} style={{ borderBottom: '1px solid #e2e8f0', opacity: r.practiceCount + r.adaptiveCount + r.englishCount + r.blocksTotalMin > 0 ? 1 : 0.45 }}>
                  <td style={{ padding: '8px 10px', fontWeight: 700 }}>{r.date.slice(5)} ({r.weekdayShort})</td>
                  <td style={{ padding: '8px 10px' }}>{r.modeLabel}</td>
                  <td style={{ padding: '8px 10px' }}>{r.practiceCount ? `${r.practiceCount} 题 (${fmtPct(r.practiceAccPct)})` : '—'}</td>
                  <td style={{ padding: '8px 10px' }}>{r.adaptiveCount ? `${r.adaptiveCount} 题 (${fmtPct(r.adaptiveAccPct)})` : '—'}</td>
                  <td style={{ padding: '8px 10px' }}>{r.englishCount ? `${r.englishCount} 题 (${fmtPct(r.englishAccPct)})` : '—'}</td>
                  <td style={{ padding: '8px 10px' }}>{r.blocksTotalMin ? `${r.blocksTotalMin} 分 (${r.blocksDoneCount}块)` : '—'}</td>
                  <td style={{ padding: '8px 10px' }}>{r.vocabTotalMin ? `${r.vocabTotalMin} 分` : '—'}</td>
                  <td style={{ padding: '8px 10px', fontWeight: 700, color: r.blindClickCount > 0 ? '#dc2626' : '#64748b' }}>
                    {r.blindClickCount || '0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
