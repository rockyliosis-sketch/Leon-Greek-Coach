import { DailyReadingReportLine } from './DailyReadingReportLine';
import type { DailyReadingState } from '../lib/dailyReading';
import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, Copy, Download, Headphones, Printer, Share2, Sparkles, X } from 'lucide-react';
import { getInitialLocalState, type DailyMissionRecord, type VocabSrsEntry } from '../dbService';
import {
  formatElapsedHuman,
  formatGreeceHHMM,
  resolveActiveDayMode,
} from '../lib/dailyMissionHelpers';
import { buildDailyReportData, formatEnglishBlockReportLines } from '../lib/dailyReportData';
import {
  exportDailyReportPdf,
  exportDailyReportPng,
  isTouchMobileOrTablet,
  triggerPngBlobDownload,
  type GeneratedDailyReportPng,
} from '../lib/exportStudyReport';
import { getReportStationeryTheme } from '../lib/reportStationeryTheme';
import historyCatalogData from '../data/history_catalog.json';
import {
  computeHistoryMasteryProgress,
  formatHistoryMasteryLine,
  formatHistoryQuizShortTag,
} from '../lib/historyQuizEngine';

interface DailyStudyReportProps {
  todayStr: string;
  mission: DailyMissionRecord;
  dailyMissions?: Record<string, DailyMissionRecord>;
  todayWebCompleted: string[];
  todayWords: any[];
  pageProgress: any[];
  answerLog?: any[];
  dailyReading?: DailyReadingState;
  vocabSrs?: Record<string, VocabSrsEntry>;
  englishWordsDone?: boolean;
  customVocab?: any[];
  score?: number;
  streak?: number;
  reportExported?: boolean;
  earnedBaseToday?: number;
  comboBonusXp?: number;
  onReportExported?: () => void;
  onDeleteWord?: (wordId: any) => void;
  title?: string;
}

const TUTOR_MODE_LABEL: Record<string, string> = {
  preview: '课前预习',
  review: '课后复习',
  both: '预习 + 复习',
};

export const DailyStudyReport: React.FC<DailyStudyReportProps> = ({
  todayStr,
  mission,
  dailyMissions,
  todayWebCompleted,
  todayWords,
  pageProgress,
  answerLog,
  dailyReading,
  vocabSrs,
  englishWordsDone,
  customVocab,
  score = 0,
  streak = 0,
  reportExported,
  earnedBaseToday,
  comboBonusXp,
  onReportExported,
  onDeleteWord,
  title = 'Leon 今日学习报告',
}) => {
  const [copied, setCopied] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [pngPreview, setPngPreview] = useState<GeneratedDailyReportPng | null>(null);
  const [pngActionNote, setPngActionNote] = useState<string | null>(null);
  const [pngError, setPngError] = useState<string | null>(null);
  const stationeryTheme = useMemo(() => getReportStationeryTheme(score), [score]);

  useEffect(() => {
    return () => {
      if (pngPreview?.objectUrl) {
        URL.revokeObjectURL(pngPreview.objectUrl);
      }
    };
  }, [pngPreview]);

  const closePngPreview = () => {
    setPngPreview((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
    setPngActionNote(null);
  };

  const canNativeShareFile = useMemo(() => {
    if (!pngPreview?.file || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    try {
      if (typeof navigator.canShare === 'function') {
        return navigator.canShare({ files: [pngPreview.file] });
      }
      return true;
    } catch {
      return false;
    }
  }, [pngPreview]);

  const handleNativeSharePng = async () => {
    if (!pngPreview?.file || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      setPngActionNote('当前浏览器不支持一键分享，请直接长按下方日报图片 → 点「存储到“照片”」即可！');
      return;
    }
    try {
      setPngActionNote(null);
      await navigator.share({
        files: [pngPreview.file],
        title: `Leon 希腊语每日学习报告 (${todayStr})`,
      });
      setPngActionNote('✓ 已唤起系统菜单！选「存储图像」即可进相册，或直接点微信发到群里。');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setPngActionNote('系统分享未弹出时，直接长按下方日报图片 → 点「存储到“照片”」同样能高清保存！');
    }
  };

  const effectiveAnswerLog = useMemo(() => {
    if (Array.isArray(answerLog)) return answerLog;
    const fallback = (getInitialLocalState() as any).answer_log;
    return Array.isArray(fallback) ? fallback : [];
  }, [answerLog]);

  const effectiveVocabSrs = useMemo(() => {
    if (vocabSrs && typeof vocabSrs === 'object') return vocabSrs;
    return (getInitialLocalState() as any).vocab_srs || {};
  }, [vocabSrs]);

  const effectiveCustomVocab = useMemo(() => {
    if (Array.isArray(customVocab)) return customVocab;
    return (getInitialLocalState() as any).custom_vocab || [];
  }, [customVocab]);

  const effectiveDailyMissions = useMemo(() => {
    const base =
      dailyMissions && typeof dailyMissions === 'object'
        ? dailyMissions
        : (getInitialLocalState() as any).daily_missions || {};
    return { ...base, [todayStr]: mission };
  }, [dailyMissions, todayStr, mission]);

  const historyCatalog = historyCatalogData as Array<{ id: string; grade: number; unit: number; lesson: number; titleZh: string }>;
  const historyMastery = useMemo(
    () => computeHistoryMasteryProgress(effectiveDailyMissions, historyCatalog),
    [effectiveDailyMissions, historyCatalog]
  );
  const historyMasteryLine = useMemo(
    () => formatHistoryMasteryLine(historyMastery),
    [historyMastery]
  );

  const report = useMemo(
    () =>
      buildDailyReportData({
        todayStr,
        mission,
        todayWords,
        pageProgress,
        answerLog: effectiveAnswerLog,
        vocabSrs: effectiveVocabSrs,
        englishWordsDone,
        customVocab: effectiveCustomVocab,
      }),
    [todayStr, mission, todayWords, pageProgress, effectiveAnswerLog, effectiveVocabSrs, englishWordsDone, effectiveCustomVocab]
  );

  const {
    totalBlockSec,
    totalVocabSec,
    vocabDoneCount,
    vocabSlots,
    blocks,
    paperVocab,
    srsVocab,
    practice,
    adaptiveBlock1,
    adaptiveBlock3,
    englishBlock,
  } = report;
  const englishBlockLines = formatEnglishBlockReportLines(englishBlock, formatElapsedHuman);

  const isReportExported = Boolean(reportExported ?? mission.reportExportedAt);
  const exportedTimeLabel = useMemo(() => {
    if (!mission.reportExportedAt) return '';
    const ms = Date.parse(mission.reportExportedAt);
    return Number.isFinite(ms) ? formatGreeceHHMM(ms) : '';
  }, [mission.reportExportedAt]);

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
  const histQuizTags = useMemo(() => {
    const tcMap = histLog?.trackCompletion || {};
    const ids = histLog?.episodeIds || [];
    return ids
      .map((id) => formatHistoryQuizShortTag(tcMap[id]))
      .filter(Boolean);
  }, [histLog]);

  const buildPlainText = () => {
    const lines: string[] = [
      `【Leon 今日学习报告 · ${todayStr}（希腊时间）】`,
      `• 总专注时长：三大区块 ${formatElapsedHuman(totalBlockSec)} + 背单词 ${formatElapsedHuman(totalVocabSec)}`,
      `• 背单词（${vocabDoneCount}/3 次）：${vocabSlots
        .map((s) => `${s.label}${s.completed ? '✓' : '未完'}(${s.timeRange || '无时段'}·${formatElapsedHuman(s.elapsedSec)})`)
        .join('｜')}`,
      `• 纸质词表进度：A2 已背 ${paperVocab.a2Idx}/${paperVocab.a2Total} 词（剩 ${paperVocab.a2Remaining} 词未背${paperVocab.a2AnchorWord ? `，当前 ${paperVocab.a2AnchorWord.greek}` : ''}）` +
        (paperVocab.b1Idx > 0 ? `；B 词表 ${paperVocab.b1Idx}/${paperVocab.b1Total} 词` : ''),
    ];
    if (paperVocab.todayNewWords.length > 0) {
      lines.push(
        `• 今日纸质词表推进（${paperVocab.todayNewWords.length} 词）：${paperVocab.todayNewWords.slice(0, 20).map((w) => `${w.greek}(${w.chinese})`).join('、')}`
      );
    }
    if (srsVocab.masteredToday.length > 0) {
      lines.push(
        `• 今日自测已记住（${srsVocab.masteredToday.length} 词）：${srsVocab.masteredToday.slice(0, 20).map((w) => w.chinese ? `${w.greek}(${w.chinese})` : w.greek).join('、')}`
      );
    }
    if (srsVocab.unmasteredToday.length > 0) {
      lines.push(
        `• 今日忘了/未背牢（${srsVocab.unmasteredToday.length} 词）：${srsVocab.unmasteredToday.slice(0, 20).map((w) => w.chinese ? `${w.greek}(${w.chinese})` : w.greek).join('、')}`
      );
    }
    lines.push(
      `• 希腊历史故事：${histLog?.listened ? `已通关 ${histLog.episodesCount || 1} 集${histLog.episodeNote ? `（${histLog.episodeNote}）` : ''}` : '暂未打卡'}${historyMasteryLine ? `｜累计通关：${historyMasteryLine}` : ''}`,
      `• 语音入库新词：${todayWords.length} 个`
    );

    const b1Time = blocks.block_school.timeRange ? ` · ${blocks.block_school.timeRange}` : '';
    if (isHoliday || (holidayB1?.totalDone || 0) > 0) {
      lines.push(
        `• 区块一（假日强化营 · ${formatElapsedHuman(blocks.block_school.elapsedSec)}${b1Time}）：已完成 ${holidayB1?.totalDone || 0}/60 题（答对 ${holidayB1?.totalCorrect || 0} 题${holidayB1?.focusSummary ? ` · ${holidayB1.focusSummary}` : ''}）`
      );
    } else if (schoolLog && (schoolLog.subjects?.length || schoolLog.pages || schoolLog.summary)) {
      lines.push(
        `• 区块一（学校复习与作业 · ${formatElapsedHuman(blocks.block_school.elapsedSec)}${b1Time}）：科目 ${schoolLog.subjects?.join('、') || '未填'}｜页码 ${schoolLog.pages || '未填'}｜成果：${schoolLog.summary || '未填'}`
      );
    }
    if (adaptiveBlock1.mainTotal > 0) {
      lines.push(
        `  └ 三年级阶梯补课：主干题 ${adaptiveBlock1.mainTotal} 道（对 ${adaptiveBlock1.mainCorrect} / 错 ${adaptiveBlock1.mainWrong}，首答正确率 ${adaptiveBlock1.accuracy}%${adaptiveBlock1.fuTotal > 0 ? `，追问 ${adaptiveBlock1.fuCorrect}/${adaptiveBlock1.fuTotal} 对` : ''}，净用时 ${formatElapsedHuman(adaptiveBlock1.activeSec)}）｜${adaptiveBlock1.sections.map((s) => `${s.label} ${s.correct}/${s.total}(${s.accuracy}%)`).join('、')}`
      );
    }

    const b2Time = blocks.block_web.timeRange ? ` · ${blocks.block_web.timeRange}` : '';
    const webStatsTxt =
      practice.total > 0
        ? `（共做 ${practice.total} 题：新词 ${practice.newCount} / 复习 ${practice.reviewCount}，对 ${practice.correct} 错 ${practice.wrong}${practice.skipped > 0 ? ` 跳过 ${practice.skipped}` : ''}，正确率 ${practice.accuracy}%，净用时 ${formatElapsedHuman(practice.activeSec)}${practice.timeRange ? `，时段 ${practice.timeRange}` : ''}；各题型：${practice.modules.map((m) => `${m.label}${m.correct}/${m.total}`).join('、')}）`
        : '';
    lines.push(
      `• 区块二（网站刷题 + 私教课 · ${formatElapsedHuman(blocks.block_web.elapsedSec)}${b2Time}）：网站已完成 ${todayWebCompleted.length}/9 模块${webStatsTxt}` +
        (tutorLog && (tutorLog.pages || tutorLog.summary || tutorLog.questionMarks)
          ? `；私教课【${TUTOR_MODE_LABEL[tutorLog.mode] || '备课'}】页码 ${tutorLog.pages || '未填'}，标了 ${tutorLog.questionMarks || 0} 个问号，记录：${tutorLog.summary || '无'}`
          : '')
    );
    if (practice.wrongItems.length > 0) {
      lines.push(
        `• 今日刷题错题/卡壳词：${practice.wrongItems.slice(0, 15).map((w) => `${w.q}${w.chinese ? `(${w.chinese})` : ''}[${w.moduleLabel}]`).join('、')}`
      );
    }
    if (g3Challenge?.quizPassed) {
      lines.push(
        `• 三年级语言强制闯关：已通关 ${g3Challenge.unitTitle} · ${g3Challenge.lessonTitle}（课本 ${g3Challenge.tbPages} + 练习册 ${g3Challenge.wbPages}）`
      );
    }
    const b3Time = blocks.block_preview.timeRange ? ` · ${blocks.block_preview.timeRange}` : '';
    if (adaptiveBlock3.mainTotal > 0) {
      lines.push(
        `• 区块三（四年级超前探索 · ${formatElapsedHuman(blocks.block_preview.elapsedSec)}${b3Time}）：已探索主干题 ${adaptiveBlock3.mainTotal} 道${adaptiveBlock3.fuTotal > 0 ? `（含变式追问 ${adaptiveBlock3.fuTotal} 题）` : ''}（预习探索不计正确率考核）｜${adaptiveBlock3.sections.map((s) => `${s.label} 已探索 ${s.total} 题`).join('、')}`
      );
    }
    if (isHoliday || holidayB3) {
      lines.push(
        `• 区块三（假日阅读 & 历史 + 轻预习 · ${formatElapsedHuman(blocks.block_preview.elapsedSec)}${b3Time}）：阅读 ${holidayB3?.readingDone || 0}/5（对 ${holidayB3?.readingCorrect || 0}）｜历史 ${holidayB3?.historyDone || 0}/5（对 ${holidayB3?.historyCorrect || 0}）｜预习 ${holidayB3?.previewDone || 0}/6（对 ${holidayB3?.previewCorrect || 0}）`
      );
    }
    if (previews.length > 0) {
      lines.push(`• 区块三（下节课预习 · ${formatElapsedHuman(blocks.block_preview.elapsedSec)}${b3Time} · 共 ${previews.length} 科）：`);
      previews.forEach((p, i) => {
        lines.push(
          `  ${i + 1}. ${p.subject || '未选科目'}（页码：${p.pages || '未填'}，新词 ${p.newWordsCount || 0} 个，动作：${(p.actions || []).join('/') || '无'}）— 大意：${p.summary || '未填'}`
        );
      });
    }
    if (englishBlockLines.length) {
      lines.push(`• ${englishBlockLines[0]}`, ...englishBlockLines.slice(1).map((x) => `  - ${x}`));
    }
    if (todayWords.length > 0) {
      lines.push(
        `• 今日入库词表：${todayWords.map((w: any) => `${w.word_greek}(${w.word_chinese})`).join('；')}`
      );
    }
    return lines.join('\n');
  };

  const handleCopy = async () => {
    const txt = buildPlainText();
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // 移动端部分浏览器 / WebView 降级复制兜底
      try {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        // ignore clipboard errors
      }
    }
  };

  return (
    <section
      style={{
        backgroundColor: stationeryTheme.uiCardBg,
        borderRadius: 24,
        padding: 22,
        border: `2px solid ${stationeryTheme.frameOuter}`,
        boxShadow: `inset 0 0 0 4px #ffffff, inset 0 0 0 5px ${stationeryTheme.cardBorder}, 0 10px 28px rgba(15, 23, 42, 0.08)`,
      }}
    >
      {/* Bespoke Per-Level Stationery Grand Letterhead Banner (matches PNG/PDF export!) */}
      <div
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 18,
          border: `2px solid ${stationeryTheme.accentGold}`,
          marginBottom: 16,
          minHeight: stationeryTheme.isGoldSaint ? 240 : 148,
          background: `linear-gradient(135deg, ${stationeryTheme.heroGradStart}, ${stationeryTheme.heroGradEnd})`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          color: '#ffffff',
        }}
      >
        <img
          src={stationeryTheme.heroArtUrl}
          alt={stationeryTheme.stationeryTitleZh}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center 28%',
            opacity: stationeryTheme.isGoldSaint ? 0.94 : 0.36,
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: stationeryTheme.isGoldSaint
              ? `linear-gradient(180deg, rgba(${stationeryTheme.scrimRgb}, 0.62) 0%, rgba(${stationeryTheme.scrimRgb}, 0.06) 36%, rgba(${stationeryTheme.scrimRgb}, 0.86) 100%)`
              : `linear-gradient(135deg, rgba(${stationeryTheme.scrimRgb}, 0.78) 0%, rgba(${stationeryTheme.scrimRgb}, 0.54) 100%)`,
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            padding: '12px 16px 0',
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: '0.08em',
              padding: '4px 11px',
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.58)',
              border: '1px solid rgba(253, 224, 71, 0.65)',
              color: '#fef08a',
            }}
          >
            ✦ {stationeryTheme.stationeryRibbonEn}
          </span>
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              padding: '4px 11px',
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.54)',
              border: '1px solid rgba(255, 255, 255, 0.3)',
              color: '#f8fafc',
            }}
          >
            {stationeryTheme.sealText}
          </span>
        </div>

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: 12,
            padding: '18px 18px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img
              src="/leon_avatar.png"
              alt="Leon"
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                objectFit: 'cover',
                border: '2px solid #fde047',
                flexShrink: 0,
              }}
            />
            <div>
              <h2 style={{ margin: 0, fontSize: 21, color: '#ffffff', textShadow: '0 2px 10px rgba(0,0,0,0.45)' }}>
                {title}（{todayStr}）
              </h2>
              <div style={{ marginTop: 3, fontSize: 13, fontWeight: 800, color: '#fde047' }}>
                {stationeryTheme.stationeryTitleZh}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '7px 12px',
              borderRadius: 14,
              background: 'rgba(15, 23, 42, 0.58)',
              border: '1px solid rgba(253, 224, 71, 0.52)',
            }}
          >
            <img
              src={stationeryTheme.level.badgeUrl}
              alt={stationeryTheme.level.name}
              style={{ width: 38, height: 38, borderRadius: 10, objectFit: 'cover', border: '1.5px solid #fde047' }}
            />
            <div>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#fde047', lineHeight: 1.15 }}>
                {score.toLocaleString()} XP
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#f8fafc', marginTop: 2 }}>
                {stationeryTheme.nextLevel
                  ? `距下一级信纸还差 ${stationeryTheme.xpToNext.toLocaleString()} XP`
                  : '✦ 黄金十二宫巅峰信纸 ✦'}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: '#475569', fontWeight: 600 }}>
          {stationeryTheme.mottoZh} · 导出高清 PNG / PDF 将自动套用当前级别专属大表头荣誉信纸
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            disabled={exportingPng}
            onClick={async () => {
              setExportingPng(true);
              setPngError(null);
              setPngActionNote(null);
              try {
                const mobileOrTablet = isTouchMobileOrTablet();
                const generated = await exportDailyReportPng(
                  {
                    todayStr,
                    mission,
                    dailyMissions: effectiveDailyMissions,
                    todayWebCompleted,
                    todayWords,
                    pageProgress,
                    answerLog: effectiveAnswerLog,
                    vocabSrs: effectiveVocabSrs,
                    englishWordsDone,
                    customVocab: effectiveCustomVocab,
                    score,
                    streak,
                  },
                  { skipAutoDownload: mobileOrTablet }
                );
                onReportExported?.();
                if (mobileOrTablet) {
                  setPngPreview((prev) => {
                    if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
                    return generated;
                  });
                }
              } catch (err: any) {
                setPngError(err?.message || '生成日报图片失败，请稍后重试');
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
              border: !isReportExported && onReportExported ? '2px solid #f59e0b' : 'none',
              background: isReportExported ? '#059669' : '#0071E3',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: 13,
              cursor: exportingPng ? 'wait' : 'pointer',
              boxShadow: isReportExported
                ? '0 4px 12px rgba(5, 150, 105, 0.25)'
                : '0 4px 14px rgba(0, 113, 227, 0.32)',
            }}
          >
            <Download size={15} />
            {exportingPng
              ? '正在生成高清海报…'
              : isReportExported
                ? '重新导出高清 PNG 日报 ✓'
                : '导出高清 PNG 日报（解锁当日满分）'}
          </button>
          <button
            type="button"
            onClick={() =>
              exportDailyReportPdf({
                todayStr,
                mission,
                dailyMissions: effectiveDailyMissions,
                todayWebCompleted,
                todayWords,
                pageProgress,
                answerLog: effectiveAnswerLog,
                vocabSrs: effectiveVocabSrs,
                englishWordsDone,
                customVocab: effectiveCustomVocab,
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

      {/* PNG Report Gate Banner */}
      {pngError && (
        <div
          style={{
            marginBottom: 12,
            padding: '10px 14px',
            borderRadius: 12,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          ⚠️ {pngError}
        </div>
      )}
      <div
        style={{
          marginBottom: 14,
          padding: '10px 14px',
          borderRadius: 12,
          background: isReportExported ? '#ecfdf5' : '#fffbeb',
          border: `1px solid ${isReportExported ? '#86efac' : '#fcd34d'}`,
          color: isReportExported ? '#065f46' : '#92400e',
          fontSize: 12.5,
          fontWeight: 700,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <span>
          {isReportExported
            ? `✓ 今日高清 PNG 日报已导出${exportedTimeLabel ? `（希腊时间 ${exportedTimeLabel}）` : ''}，当日满分与连胜奖励关卡已解锁`
            : earnedBaseToday !== undefined && earnedBaseToday >= 20
              ? `⚡ 今日基础任务已拿满 ${earnedBaseToday}/20 XP！点击上方「导出高清 PNG 日报」即可解锁当日满分${comboBonusXp ? `与 +${comboBonusXp} XP 连胜加成` : '与连胜加成'}`
              : '📌 当日必做收尾关卡：完成所有任务后，必须点击「导出高清 PNG 日报」才可拿到当日满分与连胜奖励'}
        </span>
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
            A2 已背 {paperVocab.a2Idx}/{paperVocab.a2Total} 词（剩 {paperVocab.a2Remaining} 词）
          </div>
        </div>
        <div style={{ padding: '12px 14px', borderRadius: 14, background: '#edf5f0', border: '1px solid #c9ddd4' }}>
          <div style={{ fontSize: 11, color: '#224943', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <Headphones size={12} /> 希腊历史故事
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#13312c', marginTop: 3 }}>
            {histLog?.listened ? `${histLog.episodesCount || 1} 集通关` : '未完成'}
          </div>
          {histLog?.episodeNote && (
            <div style={{ fontSize: 11, color: '#134e4a', fontWeight: 600, marginTop: 2 }}>{histLog.episodeNote}</div>
          )}
          {!histLog?.episodeNote && histQuizTags.length > 0 && (
            <div style={{ fontSize: 11, color: '#0f766e', fontWeight: 700, marginTop: 2 }}>{histQuizTags.join(' · ')}</div>
          )}
          {historyMasteryLine && (
            <div style={{ fontSize: 10.5, color: '#3b645c', marginTop: 3 }}>
              累计：{historyMasteryLine}
            </div>
          )}
        </div>
        <div style={{ padding: '12px 14px', borderRadius: 14, background: '#f0f9ff', border: '1px solid #bae6fd' }}>
          <div style={{ fontSize: 11, color: '#0369a1', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <BookOpen size={12} /> 刷题与自录生词
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#0c4a6e', marginTop: 3 }}>
            {practice.total > 0 ? `${practice.total} 题 · ${practice.accuracy}%` : `${todayWords.length} 新词`}
          </div>
          <div style={{ fontSize: 11, color: '#0369a1', marginTop: 2 }}>
            {todayWebCompleted.length}/9 模块 · 今日新录 {todayWords.length} 词
          </div>
        </div>
      </div>

      {/* Dedicated Today's Vocab Details Panel (3 Greece time slots + mastered/unmastered words) */}
      <div
        style={{
          padding: 16,
          borderRadius: 16,
          background: 'rgba(255, 251, 235, 0.95)',
          border: '1px solid #fde68a',
          marginBottom: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#b45309' }}>
            📚 今日背单词明细（3 次希腊时间段 + 已背/未背牢词表）
          </div>
          <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#fef3c7', color: '#92400e' }}>
            总用时 {formatElapsedHuman(totalVocabSec)} · 完成 {vocabDoneCount}/3 次
          </span>
        </div>

        {/* 3 time slots */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
          {vocabSlots.map((slot) => (
            <div
              key={slot.key}
              style={{
                background: '#ffffff',
                borderRadius: 11,
                padding: '9px 12px',
                border: `1px solid ${slot.completed ? '#86efac' : '#fde68a'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: '#0f172a' }}>{slot.label}</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: slot.completed ? '#dcfce7' : slot.elapsedSec > 0 ? '#fef3c7' : '#f1f5f9',
                    color: slot.completed ? '#15803d' : slot.elapsedSec > 0 ? '#b45309' : '#64748b',
                  }}
                >
                  {slot.completed ? '已完成' : slot.elapsedSec > 0 ? '进行中' : '未开始'}
                </span>
              </div>
              <div style={{ fontSize: 12, color: '#334155', fontWeight: 600 }}>
                希腊时间：{slot.timeRange || (slot.elapsedSec > 0 ? '历史计时无时段' : '尚未开始')}
              </div>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>
                本次用时：{formatElapsedHuman(slot.elapsedSec)}
              </div>
            </div>
          ))}
        </div>

        {/* Paper glossary & SRS mastered/unmastered word breakdown */}
        <div style={{ background: '#ffffff', borderRadius: 12, padding: '10px 12px', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5, color: '#1e293b' }}>
          <div>
            <strong>纸质词表进度：</strong>
            A2 已背 <strong>{paperVocab.a2Idx}</strong>/{paperVocab.a2Total} 词（剩余 {paperVocab.a2Remaining} 词未背
            {paperVocab.a2AnchorWord ? `，当前停在 ${paperVocab.a2AnchorWord.greek} = ${paperVocab.a2AnchorWord.chinese}` : ''}）
            {paperVocab.b1Idx > 0 && (
              <span>
                ；B 词表已背 <strong>{paperVocab.b1Idx}</strong>/{paperVocab.b1Total} 词（剩 {paperVocab.b1Remaining} 词）
              </span>
            )}
          </div>

          {paperVocab.todayNewWords.length > 0 && (
            <div>
              <div style={{ fontWeight: 800, color: '#0369a1', marginBottom: 4 }}>
                今日纸质词表新背推进（{paperVocab.todayNewWords.length} 词）：
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {paperVocab.todayNewWords.slice(0, 30).map((w, idx) => (
                  <span key={`${w.greek}-${idx}`} style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 8, background: '#f0f9ff', border: '1px solid #bae6fd', color: '#0c4a6e' }}>
                    <strong>{w.greek}</strong> {w.chinese ? `= ${w.chinese}` : ''}
                  </span>
                ))}
                {paperVocab.todayNewWords.length > 30 && (
                  <span style={{ fontSize: 11.5, color: '#64748b', alignSelf: 'center' }}>
                    …共 {paperVocab.todayNewWords.length} 词
                  </span>
                )}
              </div>
            </div>
          )}

          {srsVocab.masteredToday.length > 0 && (
            <div>
              <div style={{ fontWeight: 800, color: '#15803d', marginBottom: 4 }}>
                ✓ 今日背过已记住（{srsVocab.masteredToday.length} 词）：
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {srsVocab.masteredToday.slice(0, 30).map((w, idx) => (
                  <span key={`m-${w.greek}-${idx}`} style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' }}>
                    <strong>{w.greek}</strong> {w.chinese ? `= ${w.chinese}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {srsVocab.unmasteredToday.length > 0 && (
            <div>
              <div style={{ fontWeight: 800, color: '#b91c1c', marginBottom: 4 }}>
                ✕ 今日忘了 / 未背牢（{srsVocab.unmasteredToday.length} 词，已自动安排重点重背）：
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {srsVocab.unmasteredToday.slice(0, 30).map((w, idx) => (
                  <span key={`u-${w.greek}-${idx}`} style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b' }}>
                    <strong>{w.greek}</strong> {w.chinese ? `= ${w.chinese}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {srsVocab.unreviewedTodayEntered.length > 0 && (
            <div>
              <div style={{ fontWeight: 800, color: '#b45309', marginBottom: 4 }}>
                ⏳ 今日新录但尚未自测的词（{srsVocab.unreviewedTodayEntered.length} 词）：
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {srsVocab.unreviewedTodayEntered.slice(0, 20).map((w, idx) => (
                  <span key={`ur-${w.greek}-${idx}`} style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
                    <strong>{w.greek}</strong> {w.chinese ? `= ${w.chinese}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {srsVocab.masteredToday.length === 0 && srsVocab.unmasteredToday.length === 0 && (
            <div style={{ fontSize: 12, color: '#64748b' }}>
              今日暂无电子闪卡自测记录（在上方点击「电子闪卡自测」后，将自动列出哪些词记住了、哪些词忘了）
              {srsVocab.duePendingCount > 0 ? ` · 当前另有 ${srsVocab.duePendingCount} 个到期旧词待复习` : ''}
            </div>
          )}
        </div>
      </div>

      {/* Detailed Content Output per Block — Bento 2+1 Layout */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: todayWords.length > 0 ? 16 : 0 }}>
        {/* Row 1: Block 1 & Block 2 Side-by-Side */}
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
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {blocks.block_school.timeRange && (
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid #99f6e4', color: '#0f766e' }}>
                    {blocks.block_school.timeRange}
                  </span>
                )}
                <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#ccfbf1', color: '#0f766e' }}>
                  用时 {formatElapsedHuman(blocks.block_school.elapsedSec)}
                </span>
              </div>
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

            {adaptiveBlock1.mainTotal > 0 && (
              <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #99f6e4', display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontWeight: 800, color: '#0f766e', fontSize: 12.5 }}>
                    三年级阶梯补课：主干题 {adaptiveBlock1.mainTotal} 道（{adaptiveBlock1.mainCorrect} 对 · {adaptiveBlock1.mainWrong} 错 · {adaptiveBlock1.accuracy}%）
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#047857' }}>
                    {adaptiveBlock1.fuTotal > 0 ? `追问 ${adaptiveBlock1.fuCorrect}/${adaptiveBlock1.fuTotal} 对 · ` : ''}
                    净用时 {formatElapsedHuman(adaptiveBlock1.activeSec)}
                  </span>
                </div>
                {adaptiveBlock1.sections.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {adaptiveBlock1.sections.map((s) => (
                      <span
                        key={s.label}
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: s.accuracy >= 80 ? '#ecfdf5' : s.accuracy >= 60 ? '#fffbeb' : '#fef2f2',
                          border: `1px solid ${s.accuracy >= 80 ? '#a7f3d0' : s.accuracy >= 60 ? '#fde68a' : '#fecaca'}`,
                          color: s.accuracy >= 80 ? '#047857' : s.accuracy >= 60 ? '#b45309' : '#b91c1c',
                        }}
                      >
                        {s.label}：{s.correct}/{s.total} 对 ({s.accuracy}%)
                      </span>
                    ))}
                  </div>
                )}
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
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {blocks.block_web.timeRange && (
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid #bfdbfe', color: '#1d4ed8' }}>
                    {blocks.block_web.timeRange}
                  </span>
                )}
                <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#dbeafe', color: '#1d4ed8' }}>
                  用时 {formatElapsedHuman(blocks.block_web.elapsedSec)}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {/* Sub-card 1: Website Drills with Full 9/9 Stats */}
              <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #dbeafe', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: '#1e3a8a' }}>
                    网站九大核心刷题（全模块统计）
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {practice.timeRange && (
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155' }}>
                        做题时段 {practice.timeRange}
                      </span>
                    )}
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 800,
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: todayWebCompleted.length >= 9 ? '#ecfdf5' : '#eff6ff',
                        color: todayWebCompleted.length >= 9 ? '#047857' : '#1d4ed8',
                        border: `1px solid ${todayWebCompleted.length >= 9 ? '#a7f3d0' : '#bfdbfe'}`,
                      }}
                    >
                      已完成 {todayWebCompleted.length} / 9 模块
                    </span>
                  </div>
                </div>

                <DailyReadingReportLine todayStr={todayStr} state={dailyReading || {}} />

                {practice.total > 0 ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 6 }}>
                      <div style={{ background: '#f8fafc', borderRadius: 9, padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>今日做题</div>
                        <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a' }}>{practice.total} 题</div>
                        <div style={{ fontSize: 10, color: '#64748b' }}>新词 {practice.newCount} · 复习 {practice.reviewCount}</div>
                      </div>
                      <div style={{ background: '#f0fdf4', borderRadius: 9, padding: '6px 8px', border: '1px solid #bbf7d0' }}>
                        <div style={{ fontSize: 10.5, color: '#15803d', fontWeight: 700 }}>答对 / 答错</div>
                        <div style={{ fontSize: 14, fontWeight: 900, color: '#15803d' }}>
                          {practice.correct} 对 · <span style={{ color: '#dc2626' }}>{practice.wrong} 错</span>
                        </div>
                        {practice.skipped > 0 && (
                          <div style={{ fontSize: 10, color: '#b91c1c' }}>跳过 {practice.skipped} 题</div>
                        )}
                      </div>
                      <div style={{ background: practice.accuracy >= 80 ? '#ecfdf5' : '#fffbeb', borderRadius: 9, padding: '6px 8px', border: `1px solid ${practice.accuracy >= 80 ? '#a7f3d0' : '#fde68a'}` }}>
                        <div style={{ fontSize: 10.5, color: practice.accuracy >= 80 ? '#047857' : '#b45309', fontWeight: 700 }}>正确率</div>
                        <div style={{ fontSize: 15, fontWeight: 900, color: practice.accuracy >= 80 ? '#047857' : '#b45309' }}>
                          {practice.accuracy}%
                        </div>
                      </div>
                      <div style={{ background: '#eff6ff', borderRadius: 9, padding: '6px 8px', border: '1px solid #bfdbfe' }}>
                        <div style={{ fontSize: 10.5, color: '#1d4ed8', fontWeight: 700 }}>答题净用时</div>
                        <div style={{ fontSize: 14, fontWeight: 900, color: '#1d4ed8' }}>
                          {formatElapsedHuman(practice.activeSec)}
                        </div>
                      </div>
                    </div>

                    {practice.modules.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {practice.modules.map((m) => (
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
                            {m.label} {m.correct}/{m.total} ({m.accuracy}%{m.activeSec > 0 ? ` · ${formatElapsedHuman(m.activeSec)}` : ''})
                          </span>
                        ))}
                      </div>
                    )}

                    {practice.wrongItems.length > 0 && (
                      <div style={{ paddingTop: 6, borderTop: '1px dashed #e2e8f0' }}>
                        <div style={{ fontSize: 11.5, fontWeight: 800, color: '#b91c1c', marginBottom: 4 }}>
                          今日错题 / 提示 / 跳过（已自动记入长期易错本）：
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {practice.wrongItems.slice(0, 16).map((w, idx) => (
                            <span
                              key={`${w.moduleLabel}-${w.q}-${idx}`}
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 8,
                                background: '#fef2f2',
                                border: '1px solid #fecaca',
                                color: '#991b1b',
                              }}
                            >
                              {w.q}
                              {w.chinese ? ` (${w.chinese})` : ''} · {w.moduleLabel}
                              {w.count > 1 ? ` ×${w.count}` : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    今日暂无刷题明细日志（开始在 /practice 答题后自动统计全部 9 大模块题数、时段、用时与正确率）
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
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {blocks.block_preview.timeRange && (
                <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#ffffff', border: '1px solid #ddd6fe', color: '#6d28d9' }}>
                  {blocks.block_preview.timeRange}
                </span>
              )}
              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9' }}>
                用时 {formatElapsedHuman(blocks.block_preview.elapsedSec)}
              </span>
            </div>
          </div>

          {previews.length === 0 && workbookChecks.length === 0 && !oldNotesReview && !g3Challenge && !holidayB3 && adaptiveBlock3.mainTotal === 0 ? (
            <div style={{ fontSize: 13, color: '#64748b' }}>
              {isHoliday
                ? '待 Leon 完成今日三年级闯关、希腊语阅读与历史问答及下周新课预习题'
                : '待 Leon 完成今日三年级语言闯关与下节课预习'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {adaptiveBlock3.mainTotal > 0 && (
                <div style={{ background: '#fff', padding: '10px 12px', borderRadius: 12, border: '1px solid #ddd6fe', display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontWeight: 800, color: '#6d28d9', fontSize: 12.5 }}>
                      🌱 四年级超前探索：已练 {adaptiveBlock3.mainTotal} 道主干题（预习探索 · 不计正确率考核）
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#5b21b6' }}>
                      {adaptiveBlock3.fuTotal > 0 ? `变式追问 ${adaptiveBlock3.fuTotal} 题 · ` : ''}
                      净用时 {formatElapsedHuman(adaptiveBlock3.activeSec)}
                    </span>
                  </div>
                  {adaptiveBlock3.sections.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {adaptiveBlock3.sections.map((s) => (
                        <span
                          key={s.label}
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: '#f5f3ff',
                            border: '1px solid #c4b5fd',
                            color: '#5b21b6',
                          }}
                        >
                          {s.label}：已探索 {s.total} 题
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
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

        {/* Row 3: 区块四英语：做过题，或到了必做的日子才显示 */}
        {englishBlockLines.length > 0 && (
          <div
            data-report-english-block="true"
            style={{
              padding: '13px 16px',
              borderRadius: 14,
              background: 'rgba(240, 249, 255, 0.96)',
              border: '1.5px solid #bae6fd',
              color: '#0369a1',
              fontSize: 13.5,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, lineHeight: 1.6 }}>
              {englishBlockLines.map((x, i) => (
                <div key={i} style={i ? { fontWeight: 600, color: '#334155' } : undefined}>{x}</div>
              ))}
            </div>
          </div>
        )}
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

      {/* 平板 / 手机专属：高清 PNG 日报保存相册 & 发微信预览弹窗 */}
      {pngPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="高清日报已生成"
          onClick={(e) => {
            if (e.target === e.currentTarget) closePngPreview();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(15, 23, 42, 0.8)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 620,
              maxHeight: '92vh',
              background: '#ffffff',
              borderRadius: 20,
              border: '2px solid #cbd5e1',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: '14px 16px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                background: '#f8fafc',
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 900, color: '#0f172a' }}>
                  🎉 高清学习日报已生成（{todayStr}）
                </div>
                <div style={{ fontSize: 12, color: '#475569', fontWeight: 600, marginTop: 2 }}>
                  分辨率 {pngPreview.width}×{pngPreview.height} · 可直接存入相册或发到微信群
                </div>
              </div>
              <button
                type="button"
                onClick={closePngPreview}
                aria-label="关闭预览"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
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

            {/* Action Bar */}
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                background: '#ffffff',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {canNativeShareFile && (
                  <button
                    type="button"
                    onClick={handleNativeSharePng}
                    style={{
                      flex: '1 1 220px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      padding: '12px 16px',
                      borderRadius: 12,
                      border: 'none',
                      background: '#059669',
                      color: '#ffffff',
                      fontWeight: 800,
                      fontSize: 15,
                      cursor: 'pointer',
                      boxShadow: '0 4px 14px rgba(5, 150, 105, 0.3)',
                    }}
                  >
                    <Share2 size={17} />
                    存入相册 / 发到微信
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    triggerPngBlobDownload(pngPreview.objectUrl, pngPreview.filename);
                    setPngActionNote('✓ 已触发文件下载（若 iPad 未进相册，点绿色按钮选「存储图像」或长按下方图片存相册）。');
                  }}
                  style={{
                    flex: canNativeShareFile ? '0 1 auto' : '1 1 200px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: '1.5px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#0f172a',
                    fontWeight: 800,
                    fontSize: 14,
                    cursor: 'pointer',
                  }}
                >
                  <Download size={16} />
                  下载图片文件
                </button>
              </div>

              <div
                style={{
                  padding: '8px 11px',
                  borderRadius: 10,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: 12.5,
                  fontWeight: 700,
                  lineHeight: 1.5,
                }}
              >
                {canNativeShareFile
                  ? '💡 平板 / 手机快捷步骤：① 点上方绿色「存入相册 / 发到微信」→ 点「存储图像」进相册，或直接点微信发送；② 也可以直接长按下方图片 → 点「存储到“照片”」。'
                  : '💡 平板 / 手机保存相册：请直接长按下方日报图片 → 点击「存储到“照片”」（或「保存图片」），即可发到微信群！'}
              </div>

              {pngActionNote && (
                <div
                  style={{
                    padding: '7px 10px',
                    borderRadius: 9,
                    background: '#ecfdf5',
                    border: '1px solid #a7f3d0',
                    color: '#047857',
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  {pngActionNote}
                </div>
              )}
            </div>

            {/* Scrollable High-Res Poster Preview (long-press friendly on iPadOS / iOS / Android) */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                WebkitOverflowScrolling: 'touch',
                padding: '14px',
                background: '#f1f5f9',
              }}
            >
              <img
                src={pngPreview.dataUrl}
                alt={`Leon 希腊语每日学习报告 ${todayStr}`}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  borderRadius: 12,
                  boxShadow: '0 6px 24px rgba(15, 23, 42, 0.14)',
                  WebkitTouchCallout: 'default',
                  userSelect: 'none',
                }}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
