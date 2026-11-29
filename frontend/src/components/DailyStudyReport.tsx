import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, Copy, Download, Headphones, Printer, Sparkles } from 'lucide-react';
import { getInitialLocalState, type DailyMissionRecord } from '../dbService';
import { formatElapsedHuman, getLiveElapsedSec, resolveActiveDayMode } from '../lib/dailyMissionHelpers';
import { getBookFrontier } from '../lib/pageProgress';
import { exportDailyReportPdf, exportDailyReportPng } from '../lib/exportStudyReport';
import glossaryV2Data from '../data/glossary_v2.json';

interface DailyStudyReportProps {
  todayStr: string;
  mission: DailyMissionRecord;
  todayWebCompleted: string[];
  todayWords: any[];
  pageProgress: any[];
  answerLog?: any[];
  score?: number;
  streak?: number;
  onDeleteWord?: (wordId: any) => void;
  title?: string;
}

const PRACTICE_MODULE_LABELS: Record<string, string> = {
  tf: '判断对错',
  truefalse: '判断对错',
  spelling: '拼字大作战',
  gr_zh: '希译中',
  translation_gr_zh: '希译中',
  zh_gr: '中译希',
  translation_zh_gr: '中译希',
  glossary: '单词表复习',
  glossary_review: '单词表复习',
  grammar: '语法特训',
  grammar_drill: '语法特训',
  quiz: '选择题',
  matching: '连连看',
  mg_math: '示范中学数学',
  mg_greek: '示范中学语文',
};

const TUTOR_MODE_LABEL: Record<string, string> = {
  preview: '课前预习',
  review: '课后复习',
  both: '预习 + 复习',
};

export const DailyStudyReport: React.FC<DailyStudyReportProps> = ({
  todayStr,
  mission,
  todayWebCompleted,
  todayWords,
  pageProgress,
  answerLog,
  score = 0,
  streak = 0,
  onDeleteWord,
  title = 'Leon 今日学习报告',
}) => {
  const [copied, setCopied] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);

  const webDrillStats = useMemo(() => {
    const rawLog = Array.isArray(answerLog)
      ? answerLog
      : Array.isArray((getInitialLocalState() as any).answer_log)
        ? (getInitialLocalState() as any).answer_log
        : [];
    const todayEntries = rawLog.filter((e: any) => e && String(e.d || '') === todayStr);
    let total = 0;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let totalMs = 0;
    const byMod: Record<string, { label: string; total: number; correct: number }> = {};

    for (const e of todayEntries) {
      total += 1;
      const isSkip = Boolean(e.s);
      const isOk = Boolean(e.ok);
      if (isSkip) skipped += 1;
      else if (isOk) correct += 1;
      else wrong += 1;

      const ms = Number(e.ms) || 0;
      if (ms > 0 && ms < 300000) totalMs += ms;

      const mKey = String(e.m || 'other');
      const label = PRACTICE_MODULE_LABELS[mKey] || mKey;
      if (!byMod[label]) byMod[label] = { label, total: 0, correct: 0 };
      byMod[label].total += 1;
      if (isOk && !isSkip) byMod[label].correct += 1;
    }

    const graded = correct + wrong;
    const accuracy = graded > 0 ? Math.round((correct / graded) * 1000) / 10 : 0;
    const activeSec = Math.round(totalMs / 1000);
    return {
      total,
      correct,
      wrong,
      skipped,
      accuracy,
      activeSec,
      modules: Object.values(byMod),
    };
  }, [answerLog, todayStr]);

  const nowMs = Date.now();
  const blockEntries = Object.entries(mission.blocks || {});
  const totalBlockSec = blockEntries.reduce(
    (sum, [, b]) => sum + getLiveElapsedSec(b?.elapsedSec, b?.runningSinceMs, nowMs),
    0
  );

  const vt = mission.vocabTimers || {
    morning: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(mission.vocabChecks?.morning) },
    afternoon: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(mission.vocabChecks?.afternoon) },
    night: { elapsedSec: 0, runningSinceMs: null, completed: Boolean(mission.vocabChecks?.night) },
  };
  const totalVocabSec =
    getLiveElapsedSec(vt.morning?.elapsedSec, vt.morning?.runningSinceMs, nowMs) +
    getLiveElapsedSec(vt.afternoon?.elapsedSec, vt.afternoon?.runningSinceMs, nowMs) +
    getLiveElapsedSec(vt.night?.elapsedSec, vt.night?.runningSinceMs, nowMs);
  const b1Elapsed = getLiveElapsedSec(mission.blocks?.block_school?.elapsedSec, mission.blocks?.block_school?.runningSinceMs, nowMs);
  const b2Elapsed = getLiveElapsedSec(mission.blocks?.block_web?.elapsedSec, mission.blocks?.block_web?.runningSinceMs, nowMs);
  const b3Elapsed = getLiveElapsedSec(mission.blocks?.block_preview?.elapsedSec, mission.blocks?.block_preview?.runningSinceMs, nowMs);
  const vocabDoneCount =
    (mission.vocabChecks?.morning ? 1 : 0) +
    (mission.vocabChecks?.afternoon ? 1 : 0) +
    (mission.vocabChecks?.night ? 1 : 0);

  const a2Idx = getBookFrontier(pageProgress || [], 'glossary-a2');
  const b1Idx = getBookFrontier(pageProgress || [], 'glossary-b1');
  const a2List = (((glossaryV2Data as any).lists || {}).A2 || []) as Array<{ idx: number; word_greek: string; word_chinese: string }>;
  const a2Word = a2Idx ? a2List.find((w) => w.idx === a2Idx) : null;

  const schoolLog = mission.blockLogs?.school;
  const schoolItems = schoolLog?.items || [];
  const tutorLog = mission.blockLogs?.tutor;
  const oldNotesReview = mission.blockLogs?.oldNotesReview;
  const g3Challenge = mission.blockLogs?.g3Challenge;
  const holidayB1 = mission.blockLogs?.holidayBlock1;
  const holidayB3 = mission.blockLogs?.holidayBlock3;
  const isHoliday = resolveActiveDayMode(todayStr, mission) === 'holiday';
  const workbookChecks =
    mission.blockLogs?.workbookChecks && mission.blockLogs.workbookChecks.length > 0
      ? mission.blockLogs.workbookChecks
      : mission.blockLogs?.workbookCheck
        ? [{ id: 'wb_legacy', ...mission.blockLogs.workbookCheck }]
        : [];
  const previews = (mission.blockLogs?.previews || []).filter(
    (p) => p.subject || p.pages || p.summary || (p.actions && p.actions.length > 0) || p.newWordsCount > 0
  );
  const histLog = mission.historyLog;

  const buildPlainText = () => {
    const lines: string[] = [
      `【Leon 今日学习报告 · ${todayStr}】`,
      `• 总专注时长：三大区块 ${formatElapsedHuman(totalBlockSec)} + 背单词 ${formatElapsedHuman(totalVocabSec)}`,
      `• 纸质背单词：${vocabDoneCount}/3 次（A2 词表当前背到第 ${a2Idx} 词${a2Word ? ` ${a2Word.word_greek}` : ''}${b1Idx ? `，B 词表第 ${b1Idx} 词` : ''}）`,
      `• 希腊历史故事：${histLog?.listened ? `已听 ${histLog.episodesCount || 1} 集${histLog.episodeNote ? `（${histLog.episodeNote}）` : ''}` : '暂未打卡'}`,
      `• 语音入库新词：${todayWords.length} 个`,
    ];
    if (isHoliday || (holidayB1?.totalDone || 0) > 0) {
      lines.push(
        `• 区块一（假日新词与新语法六大题型强化营）：已完成 ${holidayB1?.totalDone || 0}/60 题（答对 ${holidayB1?.totalCorrect || 0} 题${holidayB1?.focusSummary ? ` · ${holidayB1.focusSummary}` : ''}）`
      );
    } else if (schoolLog && (schoolLog.subjects?.length || schoolLog.pages || schoolLog.summary)) {
      lines.push(
        `• 区块一（学校复习与作业）：科目 ${schoolLog.subjects?.join('、') || '未填'}｜页码 ${schoolLog.pages || '未填'}｜成果：${schoolLog.summary || '未填'}`
      );
    }
    const webStatsTxt =
      webDrillStats.total > 0
        ? `（共做 ${webDrillStats.total} 题，对 ${webDrillStats.correct} 错 ${webDrillStats.wrong}${webDrillStats.skipped > 0 ? ` 跳过 ${webDrillStats.skipped}` : ''}，正确率 ${webDrillStats.accuracy}%，答题净用时 ${formatElapsedHuman(webDrillStats.activeSec)}）`
        : '';
    lines.push(
      `• 区块二（网站刷题 + 私教课）：网站已完成 ${todayWebCompleted.length}/8 模块${webStatsTxt}` +
        (tutorLog && (tutorLog.pages || tutorLog.summary || tutorLog.questionMarks)
          ? `；私教课【${TUTOR_MODE_LABEL[tutorLog.mode] || '备课'}】页码 ${tutorLog.pages || '未填'}，标了 ${tutorLog.questionMarks || 0} 个问号，记录：${tutorLog.summary || '无'}`
          : '')
    );
    if (g3Challenge?.quizPassed) {
      lines.push(
        `• 三年级语言强制闯关：已通关 ${g3Challenge.unitTitle} · ${g3Challenge.lessonTitle}（课本 ${g3Challenge.tbPages} + 练习册 ${g3Challenge.wbPages}）`
      );
    }
    if (isHoliday || holidayB3) {
      lines.push(
        `• 区块三（假日阅读理解 & 历史精讲 + 轻预习）：希腊语阅读 ${holidayB3?.readingDone || 0}/5（对 ${holidayB3?.readingCorrect || 0}）｜希腊历史问答 ${holidayB3?.historyDone || 0}/5（对 ${holidayB3?.historyCorrect || 0}）｜下周预习题 ${holidayB3?.previewDone || 0}/6（对 ${holidayB3?.previewCorrect || 0}）`
      );
    }
    if (previews.length > 0) {
      lines.push(`• 区块三（下节课预习 · 共 ${previews.length} 科）：`);
      previews.forEach((p, i) => {
        lines.push(
          `  ${i + 1}. ${p.subject || '未选科目'}（页码：${p.pages || '未填'}，新词 ${p.newWordsCount || 0} 个，动作：${(p.actions || []).join('/') || '无'}）— 大意：${p.summary || '未填'}`
        );
      });
    }
    if (todayWords.length > 0) {
      lines.push(
        `• 今日入库词表：${todayWords.map((w: any) => `${w.word_greek}(${w.word_chinese})`).join('；')}`
      );
    }
    return lines.join('\n');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section
      style={{
        backgroundColor: '#f8fafc',
        backgroundImage: 'url(/images/ui/bg_card_report.png)',
        backgroundSize: 'cover',
        backgroundPosition: 'right bottom',
        borderRadius: 22,
        padding: 22,
        border: '1.5px solid #cbd5e1',
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.05)',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src="/images/ui/icon_report.png" alt="" style={{ width: 32, height: 32, objectFit: 'contain' }} />
          <div>
            <h2 style={{ margin: 0, fontSize: 20, color: '#0f172a' }}>
              {title}（{todayStr}）
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b' }}>
              实时汇总 Leon 今天的实际学习内容、页码、新词数与中文复述，家长不用懂希腊语也能一眼看清学习质量
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            disabled={exportingPng}
            onClick={async () => {
              setExportingPng(true);
              try {
                await exportDailyReportPng({
                  todayStr,
                  mission,
                  todayWebCompleted,
                  todayWords,
                  pageProgress,
                  score,
                  streak,
                });
              } finally {
                setExportingPng(false);
              }
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 15px',
              borderRadius: 10,
              border: 'none',
              background: '#0071E3',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: 13,
              cursor: exportingPng ? 'wait' : 'pointer',
              boxShadow: '0 4px 12px rgba(0, 113, 227, 0.25)',
            }}
          >
            <Download size={15} />
            {exportingPng ? '正在生成高清海报…' : '导出高清 PNG 日报'}
          </button>
          <button
            type="button"
            onClick={() =>
              exportDailyReportPdf({
                todayStr,
                mission,
                todayWebCompleted,
                todayWords,
                pageProgress,
                score,
                streak,
              })
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 14px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#0f172a',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            <Printer size={15} />
            导出 PDF / 打印
          </button>
          <button
            type="button"
            onClick={handleCopy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 14px',
              borderRadius: 10,
              border: '1px solid #bfdbfe',
              background: copied ? '#ecfdf5' : '#eff6ff',
              color: copied ? '#047857' : '#1d4ed8',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            {copied ? <CheckCircle2 size={15} /> : <Copy size={15} />}
            {copied ? '已复制文本' : '复制文本'}
          </button>
        </div>
      </div>

      {/* Top KPI summary strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 16 }}>
        <div style={{ padding: '12px 14px', borderRadius: 14, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <Clock size={12} /> 三大区块总用时
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', marginTop: 3 }}>
            {formatElapsedHuman(totalBlockSec)}
          </div>
        </div>
        <div style={{ padding: '12px 14px', borderRadius: 14, background: '#fffbeb', border: '1px solid #fde68a' }}>
          <div style={{ fontSize: 11, color: '#b45309', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <Sparkles size={12} /> 背单词（{vocabDoneCount}/3 次）
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#92400e', marginTop: 3 }}>
            {formatElapsedHuman(totalVocabSec)}
          </div>
          <div style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>
            A2 背到第 {a2Idx || 0} 词{a2Word ? ` (${a2Word.word_greek})` : ''}
          </div>
        </div>
        <div style={{ padding: '12px 14px', borderRadius: 14, background: '#edf5f0', border: '1px solid #c9ddd4' }}>
          <div style={{ fontSize: 11, color: '#224943', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <Headphones size={12} /> 希腊历史故事
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#13312c', marginTop: 3 }}>
            {histLog?.listened ? `${histLog.episodesCount || 1} 集` : '未听'}
          </div>
          {histLog?.episodeNote && (
            <div style={{ fontSize: 11, color: '#3b645c', marginTop: 2 }}>{histLog.episodeNote}</div>
          )}
        </div>
        <div style={{ padding: '12px 14px', borderRadius: 14, background: '#f0f9ff', border: '1px solid #bae6fd' }}>
          <div style={{ fontSize: 11, color: '#0369a1', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <BookOpen size={12} /> 语音入库新词
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#0c4a6e', marginTop: 3 }}>
            {todayWords.length} 个
          </div>
          <div style={{ fontSize: 11, color: '#0369a1', marginTop: 2 }}>
            网站刷题：{todayWebCompleted.length}/8 模块
          </div>
        </div>
      </div>

      {/* Detailed Content Output per Block — Bento 2+1 Layout (Row 1: Block 1 + Block 2, Row 2: Block 3 Full-Width) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: todayWords.length > 0 ? 16 : 0 }}>
        {/* Row 1: Block 1 & Block 2 Side-by-Side (50% / 50%) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, alignItems: 'stretch' }}>
          {/* Block 1 Output */}
          <div style={{ padding: 16, borderRadius: 16, background: 'rgba(240, 253, 250, 0.94)', border: '1px solid #99f6e4', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f766e', display: 'flex', alignItems: 'center', gap: 6 }}>
                <img src="/images/ui/icon_block_school.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain' }} />
                {isHoliday || (holidayB1?.totalDone || 0) > 0
                  ? '区块一 · 假日新词与新语法强化营'
                  : '区块一 · 学校复习与作业'}
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#ccfbf1', color: '#0f766e' }}>
                用时 {formatElapsedHuman(b1Elapsed)}
              </span>
            </div>
            {isHoliday || (holidayB1?.totalDone || 0) > 0 ? (
              <div style={{ fontSize: 12.5, color: '#1e293b', background: '#fff', padding: '12px 14px', borderRadius: 12, border: '1px solid #ccfbf1', lineHeight: 1.65 }}>
                <div style={{ fontWeight: 800, color: '#0f766e', fontSize: 13.5 }}>
                  六大非选择题型（连连看/拼字/判断/希译中/中译希/语法写句）：已做 {holidayB1?.totalDone || 0} / 60 题
                </div>
                <div style={{ marginTop: 4 }}>
                  <strong>答对题数：</strong>{holidayB1?.totalCorrect || 0} 题
                  {holidayB1?.totalSkipped ? `（跳过 ${holidayB1.totalSkipped} 题）` : ''}
                  {holidayB1?.completedStages?.length
                    ? ` · 已满关 ${holidayB1.completedStages.length}/6 项`
                    : ''}
                </div>
                {holidayB1?.focusSummary && (
                  <div style={{ marginTop: 5, color: '#475569', fontSize: 12 }}>
                    <strong>聚焦重点：</strong>{holidayB1.focusSummary}
                  </div>
                )}
              </div>
            ) : schoolItems.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {schoolItems.map((it) => (
                  <div key={it.subject} style={{ fontSize: 12.5, color: '#1e293b', background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #ccfbf1', boxShadow: '0 1px 3px rgba(15, 118, 110, 0.05)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontWeight: 800, color: '#0f766e', fontSize: 13 }}>
                        {it.subject} · P.{it.fromPage}{it.toPage > it.fromPage ? `-${it.toPage}` : ''}
                      </span>
                      {it.questionMarks ? (
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: '#fef3c7', color: '#b45309' }}>
                          画了 {it.questionMarks} 个 ?
                        </span>
                      ) : null}
                    </div>
                    {it.hwActions && it.hwActions.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                        {it.hwActions.map((act) => (
                          <span
                            key={act}
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: '#f0fdfa',
                              border: '1px solid #99f6e4',
                              color: '#115e59',
                            }}
                          >
                            {act}
                          </span>
                        ))}
                      </div>
                    )}
                    {it.note && (
                      <div style={{ color: '#334155', marginTop: 6, fontSize: 12, background: '#f8fafc', padding: '5px 8px', borderRadius: 8 }}>
                        <strong>备注：</strong>{it.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: '#475569', background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #ccfbf1', lineHeight: 1.6 }}>
                <div><strong>科目：</strong>{schoolLog?.subjects?.length ? schoolLog.subjects.join('、') : '待点选'}</div>
                <div><strong>页码：</strong>{schoolLog?.pages || '待选择'}</div>
                {schoolLog?.summary && <div><strong>备注：</strong>{schoolLog.summary}</div>}
              </div>
            )}
          </div>

          {/* Block 2 Output */}
          <div style={{ padding: 16, borderRadius: 16, background: 'rgba(239, 246, 255, 0.94)', border: '1px solid #bfdbfe', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: '#1d4ed8', display: 'flex', alignItems: 'center', gap: 6 }}>
                <img src="/images/ui/icon_block_web.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain' }} />
                区块二 · 网站刷题 + 私教课
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#dbeafe', color: '#1d4ed8' }}>
                用时 {formatElapsedHuman(b2Elapsed)}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {/* Sub-card 1: Website Drills with Detailed Stats */}
              <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #dbeafe', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: '#1e3a8a' }}>网站八大核心刷题</span>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: todayWebCompleted.length >= 8 ? '#ecfdf5' : '#eff6ff',
                      color: todayWebCompleted.length >= 8 ? '#047857' : '#1d4ed8',
                      border: `1px solid ${todayWebCompleted.length >= 8 ? '#a7f3d0' : '#bfdbfe'}`,
                    }}
                  >
                    已完成 {todayWebCompleted.length} / 8 模块
                  </span>
                </div>

                {webDrillStats.total > 0 ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 6 }}>
                      <div style={{ background: '#f8fafc', borderRadius: 9, padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>今日做题</div>
                        <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a' }}>{webDrillStats.total} 题</div>
                      </div>
                      <div style={{ background: '#f0fdf4', borderRadius: 9, padding: '6px 8px', border: '1px solid #bbf7d0' }}>
                        <div style={{ fontSize: 10.5, color: '#15803d', fontWeight: 700 }}>答对 / 答错</div>
                        <div style={{ fontSize: 14, fontWeight: 900, color: '#15803d' }}>
                          {webDrillStats.correct} 对 · <span style={{ color: '#dc2626' }}>{webDrillStats.wrong} 错</span>
                        </div>
                      </div>
                      <div style={{ background: webDrillStats.accuracy >= 80 ? '#ecfdf5' : '#fffbeb', borderRadius: 9, padding: '6px 8px', border: `1px solid ${webDrillStats.accuracy >= 80 ? '#a7f3d0' : '#fde68a'}` }}>
                        <div style={{ fontSize: 10.5, color: webDrillStats.accuracy >= 80 ? '#047857' : '#b45309', fontWeight: 700 }}>正确率</div>
                        <div style={{ fontSize: 15, fontWeight: 900, color: webDrillStats.accuracy >= 80 ? '#047857' : '#b45309' }}>
                          {webDrillStats.accuracy}%
                        </div>
                      </div>
                      <div style={{ background: '#eff6ff', borderRadius: 9, padding: '6px 8px', border: '1px solid #bfdbfe' }}>
                        <div style={{ fontSize: 10.5, color: '#1d4ed8', fontWeight: 700 }}>答题净用时</div>
                        <div style={{ fontSize: 14, fontWeight: 900, color: '#1d4ed8' }}>
                          {formatElapsedHuman(webDrillStats.activeSec)}
                        </div>
                      </div>
                    </div>

                    {webDrillStats.modules.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {webDrillStats.modules.map((m) => {
                          const pct = m.total > 0 ? Math.round((m.correct / m.total) * 100) : 0;
                          return (
                            <span
                              key={m.label}
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                color: '#334155',
                              }}
                            >
                              {m.label} {m.correct}/{m.total} ({pct}%)
                            </span>
                          );
                        })}
                        {webDrillStats.skipped > 0 && (
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c' }}>
                            跳过 {webDrillStats.skipped} 题
                          </span>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    今日暂无刷题明细日志（开始在 /practice 答题后自动统计题数、用时与正确率）
                  </div>
                )}
              </div>

              {/* Sub-card 2: Tutor Review */}
              <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #dbeafe', fontSize: 12.5, color: '#1e293b' }}>
                <div style={{ fontWeight: 800, color: '#1d4ed8', fontSize: 13 }}>
                  私教课复习：
                  {tutorLog
                    ? `${tutorLog.book || 'B本'}${tutorLog.unitNo ? ` 第${tutorLog.unitNo}单元` : ''} P.${tutorLog.fromPage ?? ''}${tutorLog.toPage ? `-${tutorLog.toPage}` : ''}`
                    : '待记录'}
                </div>
                {tutorLog?.actions && tutorLog.actions.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                    {tutorLog.actions.map((act) => (
                      <span
                        key={act}
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          color: '#1e40af',
                        }}
                      >
                        {act}
                      </span>
                    ))}
                  </div>
                )}
                {tutorLog?.summary && (
                  <div style={{ color: '#334155', marginTop: 6, fontSize: 12, background: '#f8fafc', padding: '5px 8px', borderRadius: 8 }}>
                    <strong>复习备注：</strong>{tutorLog.summary}
                  </div>
                )}
              </div>

              {/* Sub-card 3: Tutor Preview (when mode === 'both') */}
              {tutorLog?.mode === 'both' && (
                <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #c7d2fe', fontSize: 12.5, color: '#1e293b' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontWeight: 800, color: '#4338ca', fontSize: 13 }}>
                      私教课预习：{tutorLog.previewBook || tutorLog.book || 'B本'} P.{tutorLog.previewFromPage ?? ''}{tutorLog.previewToPage ? `-${tutorLog.previewToPage}` : ''}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: '#fef3c7', color: '#b45309' }}>
                      标了 {tutorLog.previewQuestionMarks ?? tutorLog.questionMarks ?? 0} 个 ?
                    </span>
                  </div>
                  {tutorLog.previewActions && tutorLog.previewActions.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                      {tutorLog.previewActions.map((act) => (
                        <span
                          key={act}
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: '#eef2ff',
                            border: '1px solid #c7d2fe',
                            color: '#3730a3',
                          }}
                        >
                          {act}
                        </span>
                      ))}
                    </div>
                  )}
                  {tutorLog.previewSummary && (
                    <div style={{ color: '#334155', marginTop: 6, fontSize: 12, background: '#f8fafc', padding: '5px 8px', borderRadius: 8 }}>
                      <strong>预习备注：</strong>{tutorLog.previewSummary}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Block 3 Full-Width Bento Panel */}
        <div style={{ padding: 16, borderRadius: 16, background: 'rgba(245, 243, 255, 0.94)', border: '1px solid #ddd6fe', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#6d28d9', display: 'flex', alignItems: 'center', gap: 6 }}>
              <img src="/images/ui/icon_block_preview.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain' }} />
              {isHoliday || holidayB3
                ? '区块三 · 三年级闯关 + 希腊语阅读与历史精讲 + 下周轻预习'
                : '区块三 · 下节课多科预习 & 练习册扫雷'}
            </div>
            <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9' }}>
              用时 {formatElapsedHuman(b3Elapsed)}
            </span>
          </div>

          {previews.length === 0 && workbookChecks.length === 0 && !oldNotesReview && !g3Challenge && !holidayB3 ? (
            <div style={{ fontSize: 13, color: '#64748b' }}>
              {isHoliday
                ? '待 Leon 完成今日三年级闯关、希腊语阅读与历史问答及下周新课预习题'
                : '待 Leon 完成今日三年级语言闯关与下节课预习'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Mandatory Grade 3 Glossa Unit-Jump Challenge Banner */}
              {g3Challenge && (
                <div style={{ fontSize: 12.5, color: '#1e293b', background: '#ecfdf5', padding: '10px 14px', borderRadius: 12, border: '1.5px solid #6ee7b7', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontWeight: 800, color: '#065f46', fontSize: 13 }}>
                    🏆 三年级《语言+练习册》跳单元闯关：{g3Challenge.unitTitle} · {g3Challenge.lessonTitle}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#fff', border: '1px solid #6ee7b7', color: '#047857' }}>
                      课本 {g3Challenge.tbPages} + 练习册 {g3Challenge.wbPages}
                    </span>
                    <span style={{ fontSize: 11.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#10b981', color: '#fff' }}>
                      ✓ 3题全对通关
                    </span>
                  </div>
                </div>
              )}

              {holidayB3 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                  <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #ddd6fe', fontSize: 12.5, color: '#1e293b' }}>
                    <div style={{ fontWeight: 800, color: '#5b21b6', fontSize: 13 }}>
                      📘 希腊语阅读理解（希腊语问答）
                    </div>
                    <div style={{ marginTop: 4 }}>
                      {holidayB3.readingTitleZh || holidayB3.readingTitleEl || '定制短文'} · 已做{' '}
                      <strong>{holidayB3.readingDone || 0}/5</strong> 题（答对 {holidayB3.readingCorrect || 0}）
                    </div>
                  </div>
                  <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #99f6e4', fontSize: 12.5, color: '#1e293b' }}>
                    <div style={{ fontWeight: 800, color: '#0f766e', fontSize: 13 }}>
                      🏛️ 希腊历史专题（希腊语问答）
                    </div>
                    <div style={{ marginTop: 4 }}>
                      {holidayB3.historyTopicZh || holidayB3.historyTopicEl || '历史专题'} · 已做{' '}
                      <strong>{holidayB3.historyDone || 0}/5</strong> 题（答对 {holidayB3.historyCorrect || 0}）
                    </div>
                  </div>
                  <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12.5, color: '#1e293b' }}>
                    <div style={{ fontWeight: 800, color: '#4338ca', fontSize: 13 }}>
                      🧭 下周新课预习探路题
                    </div>
                    <div style={{ marginTop: 4 }}>
                      {holidayB3.previewSubject
                        ? `${holidayB3.previewSubject.split(' ')[0]} P.${holidayB3.previewFromPage || ''}-${holidayB3.previewToPage || ''}`
                        : '自动顺延新课'}{' '}
                      · 已做 <strong>{holidayB3.previewDone || 0}/6</strong> 题（答对 {holidayB3.previewCorrect || 0}）
                    </div>
                  </div>
                </div>
              )}

              {/* Full-width Old Notes Review Banner */}
              {oldNotesReview && (
                <div style={{ fontSize: 12.5, color: '#1e293b', background: '#fffbeb', padding: '10px 14px', borderRadius: 12, border: '1px solid #fde68a', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontWeight: 800, color: '#b45309', fontSize: 13 }}>
                    规律复习旧笔记：{oldNotesReview.subject} · P.{oldNotesReview.fromPage}{oldNotesReview.toPage > oldNotesReview.fromPage ? `-${oldNotesReview.toPage}` : ''}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                    {(oldNotesReview.actions || []).map((act) => (
                      <span
                        key={act}
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#ffffff',
                          border: '1px solid #fcd34d',
                          color: '#92400e',
                        }}
                      >
                        {act}
                      </span>
                    ))}
                    {oldNotesReview.note && (
                      <span style={{ fontSize: 12, color: '#78350f', marginLeft: 4 }}>备注：{oldNotesReview.note}</span>
                    )}
                  </div>
                </div>
              )}

              {/* 2-Column Sub-Grid: Previews (Left) & Workbook Checks (Right) */}
              {(() => {
                const activeWorkbooks = workbookChecks.filter((wb) => (wb.actions && wb.actions.length > 0) || wb.note);
                const hasPreviews = previews.length > 0;
                const hasWorkbooks = activeWorkbooks.length > 0;
                if (!hasPreviews && !hasWorkbooks) return null;

                return (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        hasPreviews && hasWorkbooks
                          ? 'repeat(auto-fit, minmax(300px, 1fr))'
                          : '1fr',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    {hasPreviews && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#5b21b6', paddingLeft: 2 }}>
                          下节课多科预习（{previews.length} 科）
                        </div>
                        {previews.map((p, idx) => (
                          <div key={p.id} style={{ fontSize: 12.5, color: '#1e293b', background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #ede9fe', boxShadow: '0 1px 3px rgba(109, 40, 217, 0.05)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                              <span style={{ fontWeight: 800, color: '#5b21b6', fontSize: 13 }}>
                                科目 {idx + 1}：{p.subject || '未选'} {p.pages ? `(${p.pages})` : ''}
                              </span>
                              <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: '#f5f3ff', color: '#6d28d9', border: '1px solid #ddd6fe' }}>
                                新学 {p.newWordsCount || 0} 词
                              </span>
                            </div>
                            {p.actions && p.actions.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                                {p.actions.map((act) => (
                                  <span
                                    key={act}
                                    style={{
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: '#faf5ff',
                                      border: '1px solid #e9d5ff',
                                      color: '#6b21a8',
                                    }}
                                  >
                                    {act}
                                  </span>
                                ))}
                              </div>
                            )}
                            {p.summary && (
                              <div style={{ marginTop: 7, fontSize: 12.5, color: '#1e293b', background: '#f8fafc', padding: '6px 9px', borderRadius: 8, lineHeight: 1.5 }}>
                                <strong style={{ color: '#4c1d95' }}>Leon 写的中文大意：</strong>{p.summary}
                              </div>
                            )}
                            {p.aiKeyPoints && p.aiKeyPoints.length > 0 && (
                              <div style={{ marginTop: 6, fontSize: 12, color: '#065f46', background: '#ecfdf5', padding: '6px 9px', borderRadius: 8, border: '1px solid #a7f3d0', lineHeight: 1.5 }}>
                                <strong>📖 课本该页真实内容对照：</strong>
                                {p.aiKeyPoints.join('；')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {hasWorkbooks && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#6d28d9', paddingLeft: 2 }}>
                          练习册扫雷（{activeWorkbooks.length} 本）
                        </div>
                        {activeWorkbooks.map((wb, i) => (
                          <div key={wb.id || i} style={{ fontSize: 12.5, color: '#1e293b', background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #ddd6fe', boxShadow: '0 1px 3px rgba(109, 40, 217, 0.05)' }}>
                            <div style={{ fontWeight: 800, color: '#6d28d9', fontSize: 13 }}>
                              练习册扫雷 {activeWorkbooks.length > 1 ? i + 1 : ''}：{wb.bookName} · P.{wb.fromPage}{wb.toPage > wb.fromPage ? `-${wb.toPage}` : ''}
                            </div>
                            {wb.actions?.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                                {wb.actions.map((act) => (
                                  <span
                                    key={act}
                                    style={{
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: '#f5f3ff',
                                      border: '1px solid #ddd6fe',
                                      color: '#5b21b6',
                                    }}
                                  >
                                    {act}
                                  </span>
                                ))}
                              </div>
                            )}
                            {wb.note && (
                              <div style={{ marginTop: 7, fontSize: 12.5, color: '#1e293b', background: '#f8fafc', padding: '6px 9px', borderRadius: 8, lineHeight: 1.5 }}>
                                <strong style={{ color: '#6d28d9' }}>重点问题：</strong>{wb.note}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Today's entered vocab list */}
      {todayWords.length > 0 && (
        <div style={{ paddingTop: 12, borderTop: '1px dashed #cbd5e1' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#334155', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
            <img src="/images/ui/icon_mic.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain' }} />
            今日语音入库的学校生词 &amp; 课堂笔记（共 {todayWords.length} 词，已自动进入训练池）：
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {todayWords.map((w: any) => {
              const isNote = w.book_id === '课堂笔记' || w.source === 'student_note';
              return (
                <span
                  key={w.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 13,
                    padding: '4px 10px',
                    borderRadius: 8,
                    background: isNote ? '#f5f0ff' : '#f0f9ff',
                    border: `1px solid ${isNote ? '#ddd6fe' : '#bae6fd'}`,
                    color: '#0f172a',
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 700, color: isNote ? '#6d28d9' : '#0369a1' }}>
                    {isNote ? '笔记' : '学校'}
                  </span>
                  <strong>{w.word_greek}</strong> = {w.word_chinese}
                  {onDeleteWord && (
                    <button
                      type="button"
                      onClick={() => onDeleteWord(w.id)}
                      style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer', fontSize: 12, padding: 0 }}
                      title="删除误录词"
                    >
                      ✕
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
