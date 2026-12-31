import type { DailyMissionRecord, VocabSrsEntry } from '../dbService';
import {
  formatElapsedHuman,
  getWeekdayLabel,
  resolveActiveDayMode,
} from './dailyMissionHelpers';
import {
  buildDailyReportData,
  formatEnglishBlockReportLines,
  type AdaptiveBlockReportSummary,
  type ReportWordPair,
} from './dailyReportData';
import { getScoutLevelInfo } from './levelSystem';
import { getReportStationeryTheme } from './reportStationeryTheme';
import historyCatalogData from '../data/history_catalog.json';
import {
  computeHistoryMasteryProgress,
  formatHistoryMasteryLine,
} from './historyQuizEngine';

export interface ExportReportPayload {
  todayStr: string;
  mission: DailyMissionRecord;
  dailyMissions?: Record<string, DailyMissionRecord>;
  todayWebCompleted: string[];
  todayWords: any[];
  pageProgress: any[];
  answerLog?: any[];
  vocabSrs?: Record<string, VocabSrsEntry>;
  englishWordsDone?: boolean;
  customVocab?: any[];
  score: number;
  streak: number;
}

const TUTOR_MODE_LABEL: Record<string, string> = {
  preview: '课前预习',
  review: '课后复习',
  both: '预习 + 复习',
};

function formatWordPairList(items: ReportWordPair[], maxItems = 14): string {
  if (!items.length) return '';
  const shown = items.slice(0, maxItems).map((w) => (w.chinese ? `${w.greek} (${w.chinese})` : w.greek));
  const extra = items.length > maxItems ? ` 等共 ${items.length} 词` : '';
  return shown.join('、') + extra;
}

export interface GeneratedDailyReportPng {
  blob: Blob;
  file: File | null;
  objectUrl: string;
  dataUrl: string;
  filename: string;
  width: number;
  height: number;
}

/**
 * 准确识别手机与平板（含 iPadOS 13+ 伪装成 Macintosh 的 Safari 桌面 UA）
 */
export function isTouchMobileOrTablet(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIpadDesktopUa = /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  return /Android|iPhone|iPad|iPod|Mobile|Tablet|MicroMessenger/i.test(ua) || isIpadDesktopUa;
}

function loadImage(src: string, timeoutMs = 6000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img.naturalWidth > 0 ? img : null);
    img.onerror = () => done(null);
    img.src = src;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      try {
        canvas.toBlob((blob) => {
          if (blob && blob.size > 0) {
            resolve(blob);
          } else {
            resolve(null);
          }
        }, 'image/png');
        return;
      } catch {
        // fall through to dataURL fallback
      }
    }
    try {
      const dataUrl = canvas.toDataURL('image/png');
      if (!dataUrl || dataUrl === 'data:,' || !dataUrl.startsWith('data:image/png;base64,')) {
        resolve(null);
        return;
      }
      const bin = atob(dataUrl.slice('data:image/png;base64,'.length));
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      resolve(new Blob([arr], { type: 'image/png' }));
    } catch {
      resolve(null);
    }
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('无法读取 PNG 预览数据'));
    };
    reader.onerror = () => reject(new Error('无法读取 PNG 预览数据'));
    reader.readAsDataURL(blob);
  });
}

export function triggerPngBlobDownload(objectUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Token-aware line wrapper: keeps numbers/percentages/units (e.g. 100%, P.14-15, 29/41),
 * Greek/Latin words, and attached closing punctuation together so lines never split mid-number.
 */
function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  const lines: string[] = [];
  const tokenRe = /([A-Za-z0-9\u0370-\u03ff\u1f00-\u1fff._:/%+-]+[)）\]」%.,，、。；：]*|\s+|.)/gu;
  const attachOnlyRe = /^[)）\]」%.,，、。；：]+$/;

  for (const para of String(text).split('\n')) {
    const rawTokens = para.match(tokenRe) || [];
    const tokens: string[] = [];
    for (const tk of rawTokens) {
      if (attachOnlyRe.test(tk) && tokens.length > 0) {
        tokens[tokens.length - 1] += tk;
      } else {
        tokens.push(tk);
      }
    }

    let line = '';
    for (const tk of tokens) {
      if (!line && /^\s+$/.test(tk)) continue;
      const test = line + tk;
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line.trimEnd());
        if (/^\s+$/.test(tk)) {
          line = '';
          continue;
        }
        if (ctx.measureText(tk).width > maxWidth) {
          let sub = '';
          for (const ch of tk) {
            if (ctx.measureText(sub + ch).width > maxWidth && sub.length > 0) {
              lines.push(sub);
              sub = ch;
            } else {
              sub += ch;
            }
          }
          line = sub;
        } else {
          line = tk;
        }
      } else {
        line = test;
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
  }
  return lines;
}

function getAccuracyTone(accuracy: number): { bg: string; border: string; color: string } {
  if (accuracy >= 80) {
    return { bg: '#ecfdf5', border: '#a7f3d0', color: '#047857' };
  }
  if (accuracy >= 60) {
    return { bg: '#fffbeb', border: '#fde68a', color: '#b45309' };
  }
  return { bg: '#fef2f2', border: '#fecaca', color: '#b91c1c' };
}

function formatAdaptiveSummaryText(prefix: string, ad: AdaptiveBlockReportSummary): string {
  const fuStr = ad.fuTotal > 0 ? ` · 错后变式追问 ${ad.fuCorrect}/${ad.fuTotal} 对` : '';
  const timeStr = ad.activeSec > 0 ? ` · 净用时 ${formatElapsedHuman(ad.activeSec)}` : '';
  const rangeStr = ad.timeRange ? `（时段 ${ad.timeRange}）` : '';
  return `${prefix}：主干题 ${ad.mainTotal} 道（对 ${ad.mainCorrect} / 错 ${ad.mainWrong}，首答正确率 ${ad.accuracy}%）${fuStr}${timeStr}${rangeStr}`;
}

function formatAdaptiveSectionPill(s: AdaptiveBlockReportSummary['sections'][number]): string {
  const tierNotes: string[] = [];
  if (s.baseWrong > 0) tierNotes.push(`Base错${s.baseWrong}`);
  if (s.extWrong > 0) tierNotes.push(`Ext错${s.extWrong}`);
  const tierStr = tierNotes.length > 0 ? ` · ${tierNotes.join('/')}` : '';
  return `${s.label}：${s.correct}/${s.total} 对 (${s.accuracy}%)${tierStr}`;
}

interface PillSpec {
  text: string;
  bg: string;
  border: string;
  color: string;
}

interface MiniCardSpec {
  title: string;
  badge: string;
  badgeBg: string;
  badgeColor: string;
  line1: string;
  line2: string;
}

type SectionBlock =
  | { kind: 'line'; text: string; boldPrefix?: string; color?: string }
  | { kind: 'subTitle'; text: string; color?: string }
  | { kind: 'pills'; pills: PillSpec[] }
  | { kind: 'miniGrid'; cards: MiniCardSpec[] }
  | { kind: 'divider' };

/**
 * 渲染高清竖版 PNG 学习日报（自动适配 iPad/iOS Canvas 像素安全上限，桌面端直接下载，移动端返回结果供预览长按存相册/系统分享至微信）
 */
export async function exportDailyReportPng(
  payload: ExportReportPayload,
  options?: { skipAutoDownload?: boolean }
): Promise<GeneratedDailyReportPng> {
  const {
    todayStr,
    mission,
    dailyMissions,
    todayWebCompleted,
    todayWords,
    pageProgress,
    answerLog,
    vocabSrs,
    englishWordsDone,
    customVocab,
    score,
    streak,
  } = payload;

  const nowMs = Date.now();
  const level = getScoutLevelInfo(score);
  const theme = getReportStationeryTheme(score);
  const report = buildDailyReportData({
    todayStr,
    mission,
    todayWords,
    pageProgress,
    answerLog,
    vocabSrs,
    englishWordsDone,
    customVocab,
    nowMs,
  });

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

  const schoolLog = mission.blockLogs?.school;
  const schoolItems = schoolLog?.items || [];
  const tutorLog = mission.blockLogs?.tutor;
  const oldNotesReview = mission.blockLogs?.oldNotesReview;
  const previews = (mission.blockLogs?.previews || []).filter(
    (p) => p.subject || p.pages || p.summary || (p.actions && p.actions.length > 0) || p.newWordsCount > 0
  );
  const workbookChecks = (
    mission.blockLogs?.workbookChecks && mission.blockLogs.workbookChecks.length > 0
      ? mission.blockLogs.workbookChecks
      : mission.blockLogs?.workbookCheck
        ? [{ id: 'wb_legacy', ...mission.blockLogs.workbookCheck }]
        : []
  ).filter((wb) => (wb.actions && wb.actions.length > 0) || wb.note);
  const histLog = mission.historyLog;
  const historyMastery = computeHistoryMasteryProgress(
    { ...(dailyMissions || {}), [todayStr]: mission },
    historyCatalogData as Array<{ id: string; grade: number }>
  );
  const historyMasteryLine = formatHistoryMasteryLine(historyMastery);
  const holidayB1 = mission.blockLogs?.holidayBlock1;
  const holidayB3 = mission.blockLogs?.holidayBlock3;
  const isHoliday = resolveActiveDayMode(todayStr, mission) === 'holiday';

  const [posterBg, avatarImg, rankImg, heroArtImg] = await Promise.all([
    loadImage('/images/ui/bg_report_poster.png'),
    loadImage('/leon_avatar.png'),
    loadImage(level.badgeUrl),
    loadImage(theme.heroArtUrl),
  ]);

  const W = 1080;
  const PAD = 56;
  const INNER_W = W - PAD * 2;
  const FONT = '"Microsoft YaHei", "PingFang SC", -apple-system, BlinkMacSystemFont, sans-serif';

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d')!;

  interface SectionSpec {
    title: string;
    accent: string;
    bg: string;
    border: string;
    blocks: SectionBlock[];
  }

  const sections: SectionSpec[] = [];

  // Section 0: Vocab 3x sessions & words memorized / unmastered
  const vocabBlocks: SectionBlock[] = [
    {
      kind: 'miniGrid',
      cards: vocabSlots.map((slot) => {
        const status = slot.completed ? '已完成' : slot.elapsedSec > 0 ? '进行中' : '未开始';
        const badgeBg = slot.completed ? '#dcfce7' : slot.elapsedSec > 0 ? '#fef3c7' : '#f1f5f9';
        const badgeColor = slot.completed ? '#15803d' : slot.elapsedSec > 0 ? '#b45309' : '#64748b';
        return {
          title: slot.label,
          badge: status,
          badgeBg,
          badgeColor,
          line1: slot.timeRange ? `希腊时间 ${slot.timeRange}` : slot.elapsedSec > 0 ? '已计时（无时段）' : '暂未开始',
          line2: `用时 ${formatElapsedHuman(slot.elapsedSec)}`,
        };
      }),
    },
    {
      kind: 'line',
      boldPrefix: '• 纸质词表进度：',
      text:
        `A2 已背 ${paperVocab.a2Idx}/${paperVocab.a2Total} 词（剩 ${paperVocab.a2Remaining} 词未背${paperVocab.a2AnchorWord ? `，当前锚点 ${paperVocab.a2AnchorWord.greek}` : ''}）` +
        (paperVocab.b1Idx > 0 ? `；B 词表已背 ${paperVocab.b1Idx}/${paperVocab.b1Total} 词（剩 ${paperVocab.b1Remaining} 词）` : ''),
    },
  ];
  if (paperVocab.todayNewWords.length > 0) {
    vocabBlocks.push({
      kind: 'line',
      boldPrefix: `• 今日纸质词表新推进（${paperVocab.todayNewWords.length} 词）：`,
      text: formatWordPairList(paperVocab.todayNewWords, 14),
    });
  }
  if (srsVocab.masteredToday.length > 0) {
    vocabBlocks.push({
      kind: 'line',
      boldPrefix: `• 今日自测已记住（${srsVocab.masteredToday.length} 词）：`,
      text: formatWordPairList(srsVocab.masteredToday, 14),
    });
  }
  if (srsVocab.unmasteredToday.length > 0) {
    vocabBlocks.push({
      kind: 'line',
      boldPrefix: `• 今日忘了 / 未背牢（${srsVocab.unmasteredToday.length} 词）：`,
      text: formatWordPairList(srsVocab.unmasteredToday, 14),
      color: '#b91c1c',
    });
  }
  if (srsVocab.unreviewedTodayEntered.length > 0) {
    vocabBlocks.push({
      kind: 'line',
      boldPrefix: `• 今日新录尚未自测（${srsVocab.unreviewedTodayEntered.length} 词）：`,
      text: formatWordPairList(srsVocab.unreviewedTodayEntered, 10),
    });
  }
  if (srsVocab.masteredToday.length === 0 && srsVocab.unmasteredToday.length === 0) {
    vocabBlocks.push({
      kind: 'line',
      boldPrefix: '• 电子闪卡自测：',
      text: `今日暂无闪卡自测记录${srsVocab.duePendingCount > 0 ? `（当前到期未背 ${srsVocab.duePendingCount} 词）` : ''}`,
    });
  } else if (srsVocab.duePendingCount > 0) {
    vocabBlocks.push({
      kind: 'line',
      boldPrefix: '• 待复习提醒：',
      text: `仍有 ${srsVocab.duePendingCount} 个到期旧词尚未复习`,
    });
  }
  sections.push({
    title: `今日背单词明细（${vocabDoneCount}/3 次 · 总用时 ${formatElapsedHuman(totalVocabSec)}）`,
    accent: '#b45309',
    bg: '#fffbeb',
    border: '#fde68a',
    blocks: vocabBlocks,
  });

  // Block 1: School review + Adaptive Grade 3 / Cycle Clearing
  const b1TimeTag = blocks.block_school.timeRange ? ` · ${blocks.block_school.timeRange}` : '';
  const b1Blocks: SectionBlock[] = [];
  if (isHoliday || (holidayB1?.totalDone || 0) > 0) {
    b1Blocks.push({
      kind: 'line',
      boldPrefix: '• 假日六大非选择题型：',
      text: `已完成 ${holidayB1?.totalDone || 0} / 60 题（答对 ${holidayB1?.totalCorrect || 0} 题）`,
    });
    if (holidayB1?.focusSummary) {
      b1Blocks.push({ kind: 'line', boldPrefix: '  聚焦重点：', text: holidayB1.focusSummary });
    }
  } else if (schoolItems.length > 0) {
    for (const it of schoolItems) {
      const pageStr = `P.${it.fromPage}${it.toPage > it.fromPage ? `-${it.toPage}` : ''}`;
      const qStr = it.questionMarks ? ` · 标了 ${it.questionMarks} 个问号` : '';
      b1Blocks.push({ kind: 'line', boldPrefix: `• ${it.subject}`, text: `（${pageStr}${qStr}）` });
      if (it.hwActions?.length) {
        b1Blocks.push({ kind: 'line', boldPrefix: '  完成动作：', text: it.hwActions.join(' / ') });
      }
      if (it.note) {
        b1Blocks.push({ kind: 'line', boldPrefix: '  备注：', text: it.note });
      }
    }
  } else if (schoolLog?.subjects?.length || schoolLog?.pages || schoolLog?.summary) {
    b1Blocks.push({
      kind: 'line',
      boldPrefix: '• 学校复习：',
      text: `科目 ${schoolLog.subjects?.join('、') || '未选'}   页码 ${schoolLog.pages || '未填'}`,
    });
    if (schoolLog.summary) b1Blocks.push({ kind: 'line', boldPrefix: '• 备注：', text: schoolLog.summary });
  }

  if (adaptiveBlock1.mainTotal > 0) {
    if (b1Blocks.length > 0) b1Blocks.push({ kind: 'divider' });
    b1Blocks.push({
      kind: 'line',
      boldPrefix: '• 三年级阶梯补课：',
      text: formatAdaptiveSummaryText('本场作答', adaptiveBlock1).replace(/^本场作答：/, ''),
    });
    if (adaptiveBlock1.sections.length > 0) {
      b1Blocks.push({
        kind: 'pills',
        pills: adaptiveBlock1.sections.map((s) => {
          const tone = getAccuracyTone(s.accuracy);
          return { text: formatAdaptiveSectionPill(s), ...tone };
        }),
      });
    }
  }

  if (b1Blocks.length === 0) {
    b1Blocks.push({ kind: 'line', text: '• 暂无记录' });
  }

  sections.push({
    title:
      isHoliday || (holidayB1?.totalDone || 0) > 0
        ? `区块一 · 假日强化营（用时 ${formatElapsedHuman(blocks.block_school.elapsedSec)}${b1TimeTag}）`
        : adaptiveBlock1.mainTotal > 0
          ? `区块一 · 学校复习与三年级阶梯补课（用时 ${formatElapsedHuman(blocks.block_school.elapsedSec)}${b1TimeTag}）`
          : `区块一 · 学校复习与作业（用时 ${formatElapsedHuman(blocks.block_school.elapsedSec)}${b1TimeTag}）`,
    accent: '#0f766e',
    bg: '#f0fdfa',
    border: '#99f6e4',
    blocks: b1Blocks,
  });

  // Block 2: Pure /practice 9 modules + Tutor
  const b2TimeTag = blocks.block_web.timeRange ? ` · ${blocks.block_web.timeRange}` : '';
  const b2Blocks: SectionBlock[] = [
    {
      kind: 'line',
      boldPrefix: '• 网站刷题模块：',
      text: `已完成 ${todayWebCompleted.length} / 9 个模块${practice.timeRange ? `（做题时段 ${practice.timeRange}）` : ''}`,
    },
  ];
  if (practice.total > 0) {
    b2Blocks.push({
      kind: 'line',
      boldPrefix: '• 刷题总览：',
      text: `共做 ${practice.total} 题（新词 ${practice.newCount} 道 · 复习 ${practice.reviewCount} 道），对 ${practice.correct} 题 / 错 ${practice.wrong} 题${practice.skipped > 0 ? ` / 跳过 ${practice.skipped} 题` : ''} · 正确率 ${practice.accuracy}% · 净用时 ${formatElapsedHuman(practice.activeSec)}`,
    });
    if (practice.modules.length > 0) {
      b2Blocks.push({ kind: 'subTitle', text: '各题型明细', color: '#1e3a8a' });
      b2Blocks.push({
        kind: 'pills',
        pills: practice.modules.map((m) => {
          const tone = getAccuracyTone(m.accuracy);
          const tStr = m.activeSec > 0 ? ` · ${formatElapsedHuman(m.activeSec)}` : '';
          return {
            text: `${m.label} ${m.correct}/${m.total} (${m.accuracy}%${tStr})`,
            ...tone,
          };
        }),
      });
    }
    if (practice.wrongItems.length > 0) {
      b2Blocks.push({
        kind: 'subTitle',
        text: `今日错题 / 卡壳词（共 ${practice.wrongItems.length} 项）`,
        color: '#b91c1c',
      });
      const wrongPills: PillSpec[] = practice.wrongItems.slice(0, 10).map((w) => ({
        text: `${w.q}${w.chinese ? ` (${w.chinese})` : ''} · ${w.moduleLabel}${w.count > 1 ? ` ×${w.count}` : ''}`,
        bg: '#fef2f2',
        border: '#fecaca',
        color: '#991b1b',
      }));
      if (practice.wrongItems.length > 10) {
        wrongPills.push({
          text: `其余 ${practice.wrongItems.length - 10} 项已记入长期易错本`,
          bg: '#fff1f2',
          border: '#fecdd3',
          color: '#be123c',
        });
      }
      b2Blocks.push({ kind: 'pills', pills: wrongPills });
    }
  } else {
    b2Blocks.push({ kind: 'line', boldPrefix: '• 刷题明细：', text: '今日暂无 /practice 答题日志' });
  }

  b2Blocks.push({ kind: 'divider' });
  if (tutorLog) {
    const tPage = tutorLog.fromPage
      ? `P.${tutorLog.fromPage}${tutorLog.toPage && tutorLog.toPage > tutorLog.fromPage ? `-${tutorLog.toPage}` : ''}`
      : tutorLog.pages || '未填';
    b2Blocks.push({
      kind: 'line',
      boldPrefix: '• 私教课复习：',
      text: `${tutorLog.book || 'B本'}${tutorLog.unitNo ? ` 第${tutorLog.unitNo}单元` : ''} ${tPage}`,
    });
    if (tutorLog.actions?.length) {
      b2Blocks.push({ kind: 'line', boldPrefix: '  复习动作：', text: tutorLog.actions.join(' / ') });
    }
    if (tutorLog.summary) {
      b2Blocks.push({ kind: 'line', boldPrefix: '  复习备注：', text: tutorLog.summary });
    }
    if (tutorLog.mode === 'both') {
      const pvPage = tutorLog.previewFromPage
        ? `P.${tutorLog.previewFromPage}${tutorLog.previewToPage && tutorLog.previewToPage > tutorLog.previewFromPage ? `-${tutorLog.previewToPage}` : ''}`
        : '未填';
      b2Blocks.push({
        kind: 'line',
        boldPrefix: '• 私教课预习：',
        text: `${tutorLog.previewBook || tutorLog.book || 'B本'} ${pvPage} · 标了 ${tutorLog.previewQuestionMarks ?? tutorLog.questionMarks ?? 0} 个问号`,
      });
      if (tutorLog.previewActions?.length) {
        b2Blocks.push({ kind: 'line', boldPrefix: '  预习动作：', text: tutorLog.previewActions.join(' / ') });
      }
      if (tutorLog.previewSummary) {
        b2Blocks.push({ kind: 'line', boldPrefix: '  预习备注：', text: tutorLog.previewSummary });
      }
    }
  } else {
    b2Blocks.push({ kind: 'line', boldPrefix: '• 希腊语私教课：', text: '暂无记录' });
  }

  sections.push({
    title: `区块二 · 网站刷题 + 希腊语私教课（用时 ${formatElapsedHuman(blocks.block_web.elapsedSec)}${b2TimeTag}）`,
    accent: '#1d4ed8',
    bg: '#eff6ff',
    border: '#bfdbfe',
    blocks: b2Blocks,
  });

  // Block 3: Adaptive Grade 4 Frontier + Previews + Workbook Checks
  const b3TimeTag = blocks.block_preview.timeRange ? ` · ${blocks.block_preview.timeRange}` : '';
  const b3Blocks: SectionBlock[] = [];
  if (adaptiveBlock3.mainTotal > 0) {
    b3Blocks.push({
      kind: 'line',
      boldPrefix: '• 四年级超前探索：',
      text: `已探索 ${adaptiveBlock3.mainTotal} 道主干题${adaptiveBlock3.fuTotal > 0 ? `（含变式追问 ${adaptiveBlock3.fuTotal} 题）` : ''} · 净用时 ${formatElapsedHuman(adaptiveBlock3.activeSec)}（预习探索不计正确率考核）`,
    });
    if (adaptiveBlock3.sections.length > 0) {
      b3Blocks.push({
        kind: 'pills',
        pills: adaptiveBlock3.sections.map((s) => ({
          text: `${s.label} · 已探索 ${s.total} 题`,
          bg: '#f5f3ff',
          border: '#c4b5fd',
          color: '#5b21b6',
        })),
      });
    }
  }
  if (mission.blockLogs?.g3Challenge?.quizPassed) {
    b3Blocks.push({
      kind: 'line',
      boldPrefix: '• 三年级跳单元闯关：',
      text: `已通关 ${mission.blockLogs.g3Challenge.unitTitle} · ${mission.blockLogs.g3Challenge.lessonTitle}`,
    });
  }
  if (holidayB3) {
    b3Blocks.push({
      kind: 'line',
      boldPrefix: '• 希腊语阅读理解：',
      text: `已做 ${holidayB3.readingDone || 0}/5 题（答对 ${holidayB3.readingCorrect || 0}）`,
    });
    b3Blocks.push({
      kind: 'line',
      boldPrefix: '• 希腊历史专题：',
      text: `已做 ${holidayB3.historyDone || 0}/5 题（答对 ${holidayB3.historyCorrect || 0}）`,
    });
    b3Blocks.push({
      kind: 'line',
      boldPrefix: '• 下周新课预习探路：',
      text: `已做 ${holidayB3.previewDone || 0}/6 题（答对 ${holidayB3.previewCorrect || 0}）`,
    });
  }
  if (oldNotesReview) {
    b3Blocks.push({
      kind: 'line',
      boldPrefix: '• 规律复习旧笔记：',
      text: `${oldNotesReview.subject} P.${oldNotesReview.fromPage}${oldNotesReview.toPage > oldNotesReview.fromPage ? `-${oldNotesReview.toPage}` : ''}`,
    });
    if (oldNotesReview.actions?.length) {
      b3Blocks.push({ kind: 'line', boldPrefix: '  复习内容：', text: oldNotesReview.actions.join(' / ') });
    }
    if (oldNotesReview.note) {
      b3Blocks.push({ kind: 'line', boldPrefix: '  备注：', text: oldNotesReview.note });
    }
  }
  if (previews.length > 0) {
    previews.forEach((p, idx) => {
      b3Blocks.push({
        kind: 'line',
        boldPrefix: `• 预习科目 ${idx + 1}：`,
        text: `${p.subject || '未选'} ${p.pages ? `(${p.pages})` : ''} · 新学 ${p.newWordsCount || 0} 词`,
      });
      if (p.actions?.length) {
        b3Blocks.push({ kind: 'line', boldPrefix: '  动作：', text: p.actions.join(' / ') });
      }
      if (p.summary) {
        b3Blocks.push({ kind: 'line', boldPrefix: '  中文大意：', text: p.summary });
      }
    });
  }
  workbookChecks.forEach((wb, idx) => {
    const pStr = `P.${wb.fromPage}${wb.toPage > wb.fromPage ? `-${wb.toPage}` : ''}`;
    b3Blocks.push({
      kind: 'line',
      boldPrefix: `• 练习册扫雷${workbookChecks.length > 1 ? ` ${idx + 1}` : ''}：`,
      text: `${wb.bookName} ${pStr}`,
    });
    if (wb.actions?.length) {
      b3Blocks.push({ kind: 'line', boldPrefix: '  发现：', text: wb.actions.join(' / ') });
    }
    if (wb.note) {
      b3Blocks.push({ kind: 'line', boldPrefix: '  重点问题：', text: wb.note });
    }
  });
  if (b3Blocks.length === 0) {
    b3Blocks.push({ kind: 'line', text: '• 暂无记录' });
  }
  sections.push({
    title:
      adaptiveBlock3.mainTotal > 0
        ? `区块三 · 四年级超前闯关 & 下节课预习（用时 ${formatElapsedHuman(blocks.block_preview.elapsedSec)}${b3TimeTag}）`
        : `区块三 · 学校下节课预习 & 练习册扫雷（用时 ${formatElapsedHuman(blocks.block_preview.elapsedSec)}${b3TimeTag}）`,
    accent: '#6d28d9',
    bg: '#f5f3ff',
    border: '#ddd6fe',
    blocks: b3Blocks,
  });

  // 区块四英语：做过题，或到了必做的日子才显示
  if (englishBlockLines.length) {
    sections.push({
      title: '区块四 · 英语',
      accent: '#0369a1',
      bg: '#f0f9ff',
      border: '#bae6fd',
      blocks: englishBlockLines.map((text) => ({ kind: 'line' as const, text })),
    });
  }

  // History Story Listening + Workbook Quiz (Outside Block)
  if (histLog?.listened || historyMastery.completedTotal > 0) {
    const histBlocks: SectionBlock[] = [
      {
        kind: 'line',
        boldPrefix: '今日完成：',
        text: histLog?.listened
          ? histLog.episodeNote || `已完成今日 ${histLog.episodesCount || 1} 集历史故事听读与练习`
          : '今日暂未打卡',
      },
    ];
    if (historyMasteryLine) {
      histBlocks.push({
        kind: 'line',
        boldPrefix: '累计通关：',
        text: historyMasteryLine,
        color: '#0f766e',
      });
    }
    sections.push({
      title: `区块外日常 · 希腊语历史故事与练习册小测（今日 ${histLog?.listened ? histLog.episodesCount || 1 : 0} 集）`,
      accent: '#1f4b43',
      bg: '#edf5f0',
      border: '#a7d3c0',
      blocks: histBlocks,
    });
  }

  // Layout measurement for structured SectionBlocks
  const SEC_PAD_X = 32;
  const SEC_PAD_Y = 26;
  const CONTENT_W = INNER_W - SEC_PAD_X * 2;
  const LINE_H = 34;
  const ITEM_GAP = 10;
  const PILL_H = 34;
  const PILL_GAP_X = 10;
  const PILL_GAP_Y = 10;
  const MINI_CARD_H = 92;

  type LaidOutBlock =
    | { kind: 'line'; lines: string[]; boldPrefix?: string; firstLinePrefixW: number; color?: string; h: number }
    | { kind: 'subTitle'; text: string; color?: string; h: number }
    | { kind: 'pills'; rows: Array<Array<PillSpec & { w: number }>>; h: number }
    | { kind: 'miniGrid'; cards: MiniCardSpec[]; h: number }
    | { kind: 'divider'; h: number };

  const wrappedSections = sections.map((sec) => {
    mctx.font = `800 24px ${FONT}`;
    const titleLines = wrapTextLines(mctx, sec.title, CONTENT_W);
    const titleBlockH = titleLines.length * 34 + 14;

    const laidOut: LaidOutBlock[] = [];
    for (const blk of sec.blocks) {
      if (blk.kind === 'miniGrid') {
        laidOut.push({ kind: 'miniGrid', cards: blk.cards, h: MINI_CARD_H + 12 });
      } else if (blk.kind === 'divider') {
        laidOut.push({ kind: 'divider', h: 18 });
      } else if (blk.kind === 'subTitle') {
        laidOut.push({ kind: 'subTitle', text: blk.text, color: blk.color, h: 34 });
      } else if (blk.kind === 'pills') {
        mctx.font = `700 18px ${FONT}`;
        const rows: Array<Array<PillSpec & { w: number }>> = [];
        let curRow: Array<PillSpec & { w: number }> = [];
        let curX = 0;
        for (const p of blk.pills) {
          const pw = Math.min(CONTENT_W, Math.ceil(mctx.measureText(p.text).width) + 24);
          if (curRow.length > 0 && curX + pw > CONTENT_W) {
            rows.push(curRow);
            curRow = [{ ...p, w: pw }];
            curX = pw + PILL_GAP_X;
          } else {
            curRow.push({ ...p, w: pw });
            curX += pw + PILL_GAP_X;
          }
        }
        if (curRow.length > 0) rows.push(curRow);
        const h = rows.length * PILL_H + Math.max(0, rows.length - 1) * PILL_GAP_Y + 12;
        laidOut.push({ kind: 'pills', rows, h });
      } else {
        const prefix = blk.boldPrefix || '';
        mctx.font = `700 20px ${FONT}`;
        const prefixW = prefix ? mctx.measureText(prefix).width : 0;
        mctx.font = `500 20px ${FONT}`;
        const fullText = prefix + blk.text;
        const lines = wrapTextLines(mctx, fullText, CONTENT_W);
        laidOut.push({
          kind: 'line',
          lines,
          boldPrefix: blk.boldPrefix,
          firstLinePrefixW: prefixW,
          color: blk.color,
          h: lines.length * LINE_H + ITEM_GAP,
        });
      }
    }

    const bodyH = laidOut.reduce((acc, b) => acc + b.h, 0);
    const height = SEC_PAD_Y * 2 + titleBlockH + 14 + bodyH;
    return { ...sec, titleLines, titleBlockH, laidOut, height };
  });

  const wordRows = Math.ceil(todayWords.length / 2);
  const wordsBoxH = todayWords.length > 0 ? 94 + wordRows * 48 : 0;

  // Grand cinema letterhead: 16:9 full artwork (968x544) for Gold Saints, elevated 320px honor banner for standard tiers
  const HEADER_H = theme.isGoldSaint ? 544 : 320;
  const KPI_H = 148;
  const FOOTER_H = 132;
  const totalSectionsH = wrappedSections.reduce((acc, s) => acc + s.height + 26, 0);
  const H = Math.max(
    1440,
    PAD + HEADER_H + 28 + KPI_H + 28 + totalSectionsH + (wordsBoxH ? wordsBoxH + 26 : 0) + FOOTER_H
  );

  // 动态计算安全高清倍率：严格低于 iOS/iPadOS Safari 16,777,216 像素硬上限，杜绝平板/手机导出空白图
  const MAX_CANVAS_AREA = 13_500_000;
  const MAX_CANVAS_DIM = 8192;
  const areaScale = Math.sqrt(MAX_CANVAS_AREA / Math.max(1, W * H));
  const dimScale = MAX_CANVAS_DIM / Math.max(W, H);
  const preferredScale = Math.max(1, Math.min(2, areaScale, dimScale));

  const renderAtScale = (scale: number): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器暂不支持创建画布上下文');
    }
    ctx.scale(scale, scale);

  // 1. Bespoke Per-Level Stationery Paper Background
  ctx.fillStyle = theme.paperBg;
  ctx.fillRect(0, 0, W, H);
  if (posterBg) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.drawImage(posterBg, 0, 0, W, H);
    ctx.restore();
  }
  // Subtle top paper wash glow
  const topWash = ctx.createLinearGradient(0, 0, 0, HEADER_H + 180);
  topWash.addColorStop(0, theme.paperWash);
  topWash.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = topWash;
  ctx.fillRect(0, 0, W, HEADER_H + 180);

  // Ornate Double Stationery Border (unique colors per level!)
  ctx.strokeStyle = theme.frameOuter;
  ctx.globalAlpha = 0.62;
  ctx.lineWidth = 3.5;
  drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 28);
  ctx.stroke();

  ctx.strokeStyle = theme.frameInner;
  ctx.globalAlpha = 0.52;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 22);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Four-Corner Greek Gilded Flourishes + 4-Point Constellation Stars
  const drawCornerOrnament = (cx: number, cy: number, dx: number, dy: number) => {
    ctx.save();
    ctx.strokeStyle = theme.frameOuter;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * 26);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * 26, cy);
    ctx.stroke();

    // Small 4-point star inside corner
    const sx = cx + dx * 12;
    const sy = cy + dy * 12;
    const sr = 5.5;
    ctx.fillStyle = theme.accentGold;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sr);
    ctx.quadraticCurveTo(sx + 1.2, sy - 1.2, sx + sr, sy);
    ctx.quadraticCurveTo(sx + 1.2, sy + 1.2, sx, sy + sr);
    ctx.quadraticCurveTo(sx - 1.2, sy + 1.2, sx - sr, sy);
    ctx.quadraticCurveTo(sx - 1.2, sy - 1.2, sx, sy - sr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawCornerOrnament(36, 36, 1, 1);
  drawCornerOrnament(W - 36, 36, -1, 1);
  drawCornerOrnament(36, H - 36, 1, -1);
  drawCornerOrnament(W - 36, H - 36, -1, -1);

  let cursorY = PAD;

  // 2. Grand Per-Level Stationery Letterhead Banner
  ctx.save();
  drawRoundedRect(ctx, PAD, cursorY, INNER_W, HEADER_H, 28);
  ctx.clip();

  const grad = ctx.createLinearGradient(PAD, cursorY, PAD + INNER_W, cursorY + HEADER_H);
  grad.addColorStop(0, theme.heroGradStart);
  grad.addColorStop(1, theme.heroGradEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(PAD, cursorY, INNER_W, HEADER_H);

  if (heroArtImg) {
    // Aspect-preserving cover draw so 16:9 Gold Saint art renders uncropped & razor sharp
    const imgRatio = heroArtImg.width / Math.max(1, heroArtImg.height);
    const boxRatio = INNER_W / HEADER_H;
    let drawW = INNER_W;
    let drawH = HEADER_H;
    let drawX = PAD;
    let drawY = cursorY;
    if (imgRatio > boxRatio) {
      drawH = HEADER_H;
      drawW = HEADER_H * imgRatio;
      drawX = PAD - (drawW - INNER_W) / 2;
    } else {
      drawW = INNER_W;
      drawH = INNER_W / imgRatio;
      drawY = cursorY - (drawH - HEADER_H) / 2;
    }
    ctx.globalAlpha = theme.isGoldSaint ? 0.98 : 0.42;
    ctx.drawImage(heroArtImg, drawX, drawY, drawW, drawH);
    ctx.globalAlpha = 1;
  }

  if (theme.isGoldSaint) {
    // Top subtle ribbon scrim (keeps center Gold Saint face & constellation 100% unobstructed!)
    const topScrim = ctx.createLinearGradient(PAD, cursorY, PAD, cursorY + 104);
    topScrim.addColorStop(0, `rgba(${theme.scrimRgb}, 0.72)`);
    topScrim.addColorStop(1, `rgba(${theme.scrimRgb}, 0)`);
    ctx.fillStyle = topScrim;
    ctx.fillRect(PAD, cursorY, INNER_W, 104);

    // Bottom velvet scrim for grand title & sanctuary rank crest
    const botScrim = ctx.createLinearGradient(PAD, cursorY + HEADER_H * 0.56, PAD, cursorY + HEADER_H);
    botScrim.addColorStop(0, `rgba(${theme.scrimRgb}, 0)`);
    botScrim.addColorStop(0.42, `rgba(${theme.scrimRgb}, 0.68)`);
    botScrim.addColorStop(1, `rgba(${theme.scrimRgb}, 0.92)`);
    ctx.fillStyle = botScrim;
    ctx.fillRect(PAD, cursorY + HEADER_H * 0.56, INNER_W, HEADER_H * 0.44);
  } else {
    const stdScrim = ctx.createLinearGradient(PAD, cursorY, PAD + INNER_W, cursorY + HEADER_H);
    stdScrim.addColorStop(0, `rgba(${theme.scrimRgb}, 0.78)`);
    stdScrim.addColorStop(0.6, `rgba(${theme.scrimRgb}, 0.52)`);
    stdScrim.addColorStop(1, `rgba(${theme.scrimRgb}, 0.68)`);
    ctx.fillStyle = stdScrim;
    ctx.fillRect(PAD, cursorY, INNER_W, HEADER_H);
  }

  // Top Stationery Ribbon Capsules
  const ribbonText = `✦ ${theme.stationeryRibbonEn}`;
  ctx.font = `800 15px ${FONT}`;
  const ribW = Math.min(540, Math.ceil(ctx.measureText(ribbonText).width) + 34);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
  drawRoundedRect(ctx, PAD + 24, cursorY + 20, ribW, 34, 17);
  ctx.fill();
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.fillText(ribbonText, PAD + 41, cursorY + 42);

  const dateRibbon = `${todayStr} · ${getWeekdayLabel(todayStr)} · 连续通关 ${streak} 天`;
  ctx.font = `700 16px ${FONT}`;
  const dateW = Math.ceil(ctx.measureText(dateRibbon).width) + 32;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
  drawRoundedRect(ctx, PAD + INNER_W - dateW - 24, cursorY + 20, dateW, 34, 17);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(dateRibbon, PAD + INNER_W - dateW - 8, cursorY + 42);

  // Bottom Title Block & Rank Crest (positioned cleanly in bottom zone of letterhead)
  const bottomBaseY = cursorY + HEADER_H - 148;

  if (avatarImg) {
    const avCx = PAD + 74;
    const avCy = bottomBaseY + 72;
    const avR = 46;
    ctx.save();
    ctx.beginPath();
    ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatarImg, avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.restore();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(avCx, avCy, avR + 1, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Main Headline + Bespoke Stationery Honor Title
  const textX = PAD + 138;
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 38px ${FONT}`;
  ctx.fillText('Leon 希腊语每日学习报告', textX, bottomBaseY + 54);

  ctx.fillStyle = '#fde047';
  ctx.font = `800 20px ${FONT}`;
  const honorSub = theme.isGoldSaint
    ? theme.stationeryTitleZh
    : `${theme.stationeryTitleZh}  ${'★'.repeat(Math.min(9, level.stars || 1))}`;
  ctx.fillText(honorSub, textX, bottomBaseY + 90);

  ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText(`${level.nameEl} · LEON GREEK COACH · 希腊时间学习明细单`, textX, bottomBaseY + 120);

  // Right Floating Glassmorphic Rank Crest + Next-Level Charge Bar
  const rkW = 282;
  const rkH = 122;
  const rkX = PAD + INNER_W - rkW - 24;
  const rkY = bottomBaseY + 10;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
  drawRoundedRect(ctx, rkX, rkY, rkW, rkH, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.56)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  if (rankImg) {
    ctx.save();
    drawRoundedRect(ctx, rkX + 14, rkY + 16, 70, 70, 16);
    ctx.clip();
    ctx.drawImage(rankImg, rkX + 14, rkY + 16, 70, 70);
    ctx.restore();
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.7)';
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, rkX + 14, rkY + 16, 70, 70, 16);
    ctx.stroke();
  }

  ctx.fillStyle = '#fde047';
  ctx.font = `900 23px ${FONT}`;
  ctx.fillText(`${score.toLocaleString()} XP`, rkX + 96, rkY + 42);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 17px ${FONT}`;
  const shortRankName = (level.saintTitle || level.name).replace(/（.*?）/g, '');
  ctx.fillText(shortRankName.length > 10 ? `${shortRankName.slice(0, 10)}…` : shortRankName, rkX + 96, rkY + 70);

  // Mini progress bar inside crest
  const barX = rkX + 14;
  const barY = rkY + 96;
  const barW = rkW - 28;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  drawRoundedRect(ctx, barX, barY, barW, 8, 4);
  ctx.fill();
  ctx.fillStyle = '#fde047';
  drawRoundedRect(ctx, barX, barY, Math.max(12, (barW * theme.levelProgressPct) / 100), 8, 4);
  ctx.fill();

  ctx.fillStyle = 'rgba(254, 249, 195, 0.92)';
  ctx.font = `700 12.5px ${FONT}`;
  const nextLabel = theme.nextLevel
    ? `距下一阶还差 ${theme.xpToNext.toLocaleString()} XP`
    : '✦ 黄金十二宫终极巅峰 ✦';
  ctx.fillText(nextLabel, rkX + 96, rkY + 89);

  ctx.restore();

  // Gilded outer frame around hero letterhead
  ctx.strokeStyle = theme.accentGold;
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, PAD, cursorY, INNER_W, HEADER_H, 28);
  ctx.stroke();

  cursorY += HEADER_H + 28;

  // 3. 4-Card KPI Summary Row (harmonized with current level stationery theme)
  const adaptiveTotal = adaptiveBlock1.mainTotal + adaptiveBlock3.mainTotal;
  const kpis = [
    {
      label: '三大区块总用时',
      val: formatElapsedHuman(totalBlockSec),
      sub: adaptiveTotal > 0 ? `校内阶梯 ${adaptiveTotal} 题` : '3×40分主学习',
      bg: theme.kpiTintBg,
      border: theme.cardBorder,
      color: theme.accentPrimary,
    },
    {
      label: `背单词 (${vocabDoneCount}/3次)`,
      val: formatElapsedHuman(totalVocabSec),
      sub: `A2 #${paperVocab.a2Idx}/${paperVocab.a2Total}`,
      bg: '#fffbeb',
      border: '#fde68a',
      color: '#92400e',
    },
    {
      label: '网站刷题 (9模块)',
      val: practice.total > 0 ? `${practice.total} 题` : `${todayWebCompleted.length}/9 项`,
      sub: practice.total > 0 ? `正确率 ${practice.accuracy}% · ${formatElapsedHuman(practice.activeSec)}` : `已完成 ${todayWebCompleted.length}/9 模块`,
      bg: '#eff6ff',
      border: '#bfdbfe',
      color: '#1d4ed8',
    },
    {
      label: '历史故事 & 自录词',
      val: `${histLog?.listened ? histLog.episodesCount || 1 : 0}集 / ${todayWords.length}词`,
      sub: `自测记住 ${srsVocab.masteredToday.length} · 忘了 ${srsVocab.unmasteredToday.length}`,
      bg: '#edf5f0',
      border: '#a7d3c0',
      color: '#13312c',
    },
  ];
  const kpiGap = 16;
  const kpiW = (INNER_W - kpiGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const kx = PAD + idx * (kpiW + kpiGap);
    ctx.fillStyle = k.bg;
    drawRoundedRect(ctx, kx, cursorY, kpiW, KPI_H, 18);
    ctx.fill();
    ctx.strokeStyle = k.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top level-themed accent pinstripe
    ctx.fillStyle = idx === 0 ? theme.accentPrimary : k.color;
    drawRoundedRect(ctx, kx + 14, cursorY + 2, kpiW - 28, 4, 2);
    ctx.fill();

    ctx.fillStyle = '#64748b';
    ctx.font = `700 17px ${FONT}`;
    ctx.fillText(k.label, kx + 16, cursorY + 38);

    ctx.fillStyle = k.color;
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(k.val, kx + 16, cursorY + 88);

    ctx.fillStyle = '#475569';
    ctx.font = `600 15px ${FONT}`;
    const subTrim = k.sub.length > 18 ? `${k.sub.slice(0, 18)}…` : k.sub;
    ctx.fillText(subTrim, kx + 16, cursorY + 126);
  });

  cursorY += KPI_H + 28;

  // 4. Detailed Structured Section Cards
  for (const sec of wrappedSections) {
    ctx.fillStyle = sec.bg;
    drawRoundedRect(ctx, PAD, cursorY, INNER_W, sec.height, 22);
    ctx.fill();
    ctx.strokeStyle = sec.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = sec.accent;
    drawRoundedRect(ctx, PAD, cursorY + 18, 8, sec.height - 36, 4);
    ctx.fill();

    // Section title
    ctx.fillStyle = sec.accent;
    ctx.font = `800 24px ${FONT}`;
    sec.titleLines.forEach((tl, ti) => {
      ctx.fillText(tl, PAD + SEC_PAD_X, cursorY + SEC_PAD_Y + 24 + ti * 34);
    });

    // Subtle divider below title
    const titleBottomY = cursorY + SEC_PAD_Y + sec.titleBlockH - 4;
    ctx.strokeStyle = sec.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(PAD + SEC_PAD_X, titleBottomY);
    ctx.lineTo(PAD + INNER_W - SEC_PAD_X, titleBottomY);
    ctx.stroke();

    let by = titleBottomY + 18;
    const bx = PAD + SEC_PAD_X;

    for (const blk of sec.laidOut) {
      if (blk.kind === 'miniGrid') {
        const gap = 14;
        const cw = (CONTENT_W - gap * (blk.cards.length - 1)) / blk.cards.length;
        blk.cards.forEach((card, ci) => {
          const cx = bx + ci * (cw + gap);
          ctx.fillStyle = '#ffffff';
          drawRoundedRect(ctx, cx, by, cw, MINI_CARD_H, 14);
          ctx.fill();
          ctx.strokeStyle = sec.border;
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#0f172a';
          ctx.font = `800 18px ${FONT}`;
          ctx.fillText(card.title, cx + 14, by + 28);

          // Status badge
          ctx.font = `700 14px ${FONT}`;
          const bw = Math.ceil(ctx.measureText(card.badge).width) + 16;
          ctx.fillStyle = card.badgeBg;
          drawRoundedRect(ctx, cx + cw - bw - 12, by + 10, bw, 24, 12);
          ctx.fill();
          ctx.fillStyle = card.badgeColor;
          ctx.fillText(card.badge, cx + cw - bw - 4, by + 27);

          ctx.fillStyle = '#475569';
          ctx.font = `500 15px ${FONT}`;
          ctx.fillText(card.line1, cx + 14, by + 56);

          ctx.fillStyle = sec.accent;
          ctx.font = `700 16px ${FONT}`;
          ctx.fillText(card.line2, cx + 14, by + 79);
        });
        by += blk.h;
      } else if (blk.kind === 'divider') {
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = sec.border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(bx, by + 5);
        ctx.lineTo(bx + CONTENT_W, by + 5);
        ctx.stroke();
        ctx.restore();
        by += blk.h;
      } else if (blk.kind === 'subTitle') {
        ctx.fillStyle = blk.color || sec.accent;
        ctx.font = `800 19px ${FONT}`;
        ctx.fillText(blk.text, bx, by + 22);
        by += blk.h;
      } else if (blk.kind === 'pills') {
        let py = by;
        for (const row of blk.rows) {
          let px = bx;
          for (const p of row) {
            ctx.fillStyle = p.bg;
            drawRoundedRect(ctx, px, py, p.w, PILL_H, 10);
            ctx.fill();
            ctx.strokeStyle = p.border;
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.fillStyle = p.color;
            ctx.font = `700 18px ${FONT}`;
            ctx.fillText(p.text, px + 12, py + 23);
            px += p.w + PILL_GAP_X;
          }
          py += PILL_H + PILL_GAP_Y;
        }
        by += blk.h;
      } else {
        const lineColor = blk.color || '#1e293b';
        blk.lines.forEach((line, li) => {
          const ly = by + 22 + li * LINE_H;
          if (li === 0 && blk.boldPrefix && line.startsWith(blk.boldPrefix)) {
            const rest = line.slice(blk.boldPrefix.length);
            ctx.fillStyle = blk.color || '#0f172a';
            ctx.font = `700 20px ${FONT}`;
            ctx.fillText(blk.boldPrefix, bx, ly);
            ctx.fillStyle = lineColor;
            ctx.font = `500 20px ${FONT}`;
            ctx.fillText(rest, bx + blk.firstLinePrefixW, ly);
          } else {
            ctx.fillStyle = lineColor;
            ctx.font = `500 20px ${FONT}`;
            ctx.fillText(line, bx, ly);
          }
        });
        by += blk.h;
      }
    }

    cursorY += sec.height + 26;
  }

  // 5. Today's Manually Entered Words (2-column clean table)
  if (todayWords.length > 0) {
    ctx.fillStyle = '#ffffff';
    drawRoundedRect(ctx, PAD, cursorY, INNER_W, wordsBoxH, 22);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 24px ${FONT}`;
    ctx.fillText(`今日 Leon 自录学校生词 & 课堂笔记（共 ${todayWords.length} 词）`, PAD + 30, cursorY + 46);

    const colW = (INNER_W - 76) / 2;
    todayWords.forEach((w: any, idx: number) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const wx = PAD + 30 + col * (colW + 16);
      const wy = cursorY + 72 + row * 48;

      ctx.fillStyle = '#f8fafc';
      drawRoundedRect(ctx, wx, wy, colW, 40, 10);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 19px ${FONT}`;
      const pair = `${w.word_greek}  =  ${w.word_chinese}`;
      ctx.fillText(pair.length > 26 ? `${pair.slice(0, 26)}…` : pair, wx + 14, wy + 27);
    });
    cursorY += wordsBoxH + 26;
  }

  // 6. Bespoke Stationery Footer Seal & Motto
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = theme.frameInner;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(PAD, H - 102);
  ctx.lineTo(W - PAD, H - 102);
  ctx.stroke();
  ctx.restore();

  // Official Stationery Seal Pill
  ctx.font = `800 16px ${FONT}`;
  const sealW = Math.min(480, Math.ceil(ctx.measureText(theme.sealText).width) + 28);
  ctx.fillStyle = theme.paperWash;
  drawRoundedRect(ctx, PAD, H - 88, sealW, 30, 15);
  ctx.fill();
  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = theme.accentPrimary;
  ctx.fillText(theme.sealText, PAD + 14, H - 68);

  ctx.fillStyle = '#475569';
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText(theme.mottoZh, PAD, H - 36);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText(`生成日期：${todayStr}（希腊时间）`, W - PAD, H - 68);
  ctx.font = `600 16px ${FONT}`;
  ctx.fillText('Leon Greek Coach · 雅典比雷埃夫斯54小学四年级专属日报', W - PAD, H - 36);
  ctx.textAlign = 'left';

  // Subtle corner zodiac watermark
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = theme.accentPrimary;
  ctx.font = `900 72px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(theme.zodiacWatermark, W - PAD + 6, H - 108);
  ctx.restore();

    return canvas;
  };

  let canvas = renderAtScale(preferredScale);
  let blob = await canvasToPngBlob(canvas);
  // 极端低内存平板兜底：若首次导出失败或产出异常空图，自动降级至 1x 重绘确保一定成功
  if ((!blob || blob.size < 2048) && preferredScale > 1.05) {
    canvas.width = 1;
    canvas.height = 1;
    canvas = renderAtScale(1);
    blob = await canvasToPngBlob(canvas);
  }
  if (!blob || blob.size < 2048) {
    throw new Error('生成高清学习日报图片失败，请刷新页面后重试');
  }

  const filename = `Leon学习日报_${todayStr}.png`;
  const objectUrl = URL.createObjectURL(blob);
  const dataUrl = await blobToDataUrl(blob);
  const file = typeof File !== 'undefined' ? new File([blob], filename, { type: 'image/png' }) : null;
  const result: GeneratedDailyReportPng = {
    blob,
    file,
    objectUrl,
    dataUrl,
    filename,
    width: canvas.width,
    height: canvas.height,
  };

  // 释放离屏画布显存，避免 iPad Safari 连续导出时内存堆积
  canvas.width = 1;
  canvas.height = 1;

  // 桌面端维持一键直接下载；手机/平板交由前端打开「存相册 / 发微信」预览弹窗，彻底绕开 iOS 异步下载拦截
  if (!options?.skipAutoDownload && !isTouchMobileOrTablet()) {
    triggerPngBlobDownload(objectUrl, filename);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  }

  return result;
}

/**
 * 弹出高颜值 A4 排版打印 / 另存为 PDF 窗口
 */
export function exportDailyReportPdf(payload: ExportReportPayload): void {
  const {
    todayStr,
    mission,
    todayWebCompleted,
    todayWords,
    pageProgress,
    answerLog,
    vocabSrs,
    englishWordsDone,
    customVocab,
    score,
    streak,
  } = payload;
  const nowMs = Date.now();
  const level = getScoutLevelInfo(score);
  const theme = getReportStationeryTheme(score);
  const report = buildDailyReportData({
    todayStr,
    mission,
    todayWords,
    pageProgress,
    answerLog,
    vocabSrs,
    englishWordsDone,
    customVocab,
    nowMs,
  });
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

  const schoolItems = mission.blockLogs?.school?.items || [];
  const tutorLog = mission.blockLogs?.tutor;
  const oldNotesReview = mission.blockLogs?.oldNotesReview;
  const previews = (mission.blockLogs?.previews || []).filter(
    (p) => p.subject || p.pages || p.summary || (p.actions && p.actions.length > 0) || p.newWordsCount > 0
  );
  const workbookChecks = (
    mission.blockLogs?.workbookChecks && mission.blockLogs.workbookChecks.length > 0
      ? mission.blockLogs.workbookChecks
      : mission.blockLogs?.workbookCheck
        ? [{ id: 'wb_legacy', ...mission.blockLogs.workbookCheck }]
        : []
  ).filter((wb) => (wb.actions && wb.actions.length > 0) || wb.note);
  const histLog = mission.historyLog;
  const pdfHistoryMastery = computeHistoryMasteryProgress(
    { ...(payload.dailyMissions || {}), [todayStr]: mission },
    historyCatalogData as Array<{ id: string; grade: number }>
  );
  const pdfHistoryMasteryLine = formatHistoryMasteryLine(pdfHistoryMastery);
  const holidayB1 = mission.blockLogs?.holidayBlock1;
  const holidayB3 = mission.blockLogs?.holidayBlock3;
  const isHoliday = resolveActiveDayMode(todayStr, mission) === 'holiday';

  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const toAbsUrl = (p: string) => {
    try {
      return new URL(p, window.location.origin).href;
    } catch {
      return p;
    }
  };

  const renderAdaptiveHtml = (title: string, ad: AdaptiveBlockReportSummary) => {
    if (ad.mainTotal <= 0) return '';
    return `
      <div class="subblock">
        <p><strong>${esc(title)}：</strong>${esc(formatAdaptiveSummaryText('本场作答', ad).replace(/^本场作答：/, ''))}</p>
        ${
          ad.sections.length > 0
            ? `<div class="pills">${ad.sections
                .map((s) => {
                  const cls = s.accuracy >= 80 ? 'good' : s.accuracy >= 60 ? 'warn' : 'bad';
                  return `<span class="pill ${cls}">${esc(formatAdaptiveSectionPill(s))}</span>`;
                })
                .join('')}</div>`
            : ''
        }
      </div>
    `;
  };

  const adaptiveTotal = adaptiveBlock1.mainTotal + adaptiveBlock3.mainTotal;
  const shortRankName = (level.saintTitle || level.name).replace(/（.*?）/g, '');
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Leon 希腊语每日学习报告 - ${esc(todayStr)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; color: #0f172a; margin: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { max-width: 800px; margin: 0 auto; border: 2.5px solid ${esc(theme.frameOuter)}; box-shadow: inset 0 0 0 4px #fff, inset 0 0 0 5.5px ${esc(theme.frameInner)}; border-radius: 20px; padding: 24px; background: ${esc(theme.paperBg)}; }
  .hero { position: relative; overflow: hidden; border-radius: 18px; border: 2px solid ${esc(theme.accentGold)}; margin-bottom: 18px; min-height: ${theme.isGoldSaint ? '370px' : '205px'}; background: linear-gradient(135deg, ${esc(theme.heroGradStart)}, ${esc(theme.heroGradEnd)}); color: #fff; display: flex; flex-direction: column; justify-content: space-between; }
  .hero-art { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: ${theme.isGoldSaint ? '0.96' : '0.38'}; }
  .hero-top-scrim { position: absolute; top: 0; left: 0; right: 0; height: 84px; background: linear-gradient(180deg, rgba(${esc(theme.scrimRgb)}, 0.72), rgba(${esc(theme.scrimRgb)}, 0)); }
  .hero-bot-scrim { position: absolute; left: 0; right: 0; bottom: 0; height: ${theme.isGoldSaint ? '48%' : '100%'}; background: linear-gradient(180deg, rgba(${esc(theme.scrimRgb)}, ${theme.isGoldSaint ? '0' : '0.52'}) 0%, rgba(${esc(theme.scrimRgb)}, 0.88) 100%); }
  .hero-top { position: relative; z-index: 2; display: flex; justify-content: space-between; align-items: center; padding: 14px 18px; gap: 8px; }
  .ribbon-pill { font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; padding: 4px 12px; border-radius: 999px; background: rgba(15,23,42,0.6); border: 1px solid rgba(253,224,71,0.65); color: #fef08a; }
  .date-pill { font-size: 11px; font-weight: 700; padding: 4px 12px; border-radius: 999px; background: rgba(15,23,42,0.58); border: 1px solid rgba(255,255,255,0.34); color: #fff; }
  .hero-bottom { position: relative; z-index: 2; display: flex; justify-content: space-between; align-items: flex-end; padding: 16px 20px; gap: 14px; }
  .hero-title-wrap { display: flex; align-items: center; gap: 12px; }
  .hero-avatar { width: 58px; height: 58px; border-radius: 50%; object-fit: cover; border: 2.5px solid #fde047; flex-shrink: 0; }
  .hero h1 { margin: 0; font-size: 24px; line-height: 1.2; text-shadow: 0 2px 10px rgba(0,0,0,0.45); }
  .hero .honor { font-size: 13px; font-weight: 800; color: #fde047; margin-top: 4px; }
  .hero .sub { font-size: 11px; opacity: 0.9; margin-top: 2px; }
  .rank { display: flex; align-items: center; gap: 10px; background: rgba(15,23,42,0.62); border: 1px solid rgba(253,224,71,0.55); padding: 9px 12px; border-radius: 14px; min-width: 196px; }
  .rank img { width: 46px; height: 46px; border-radius: 10px; object-fit: cover; border: 1.5px solid rgba(253,224,71,0.7); }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi { background: #fff; border: 1.5px solid ${esc(theme.cardBorder)}; border-top: 3.5px solid ${esc(theme.accentPrimary)}; border-radius: 12px; padding: 10px 12px; }
  .kpi .lbl { font-size: 11px; color: #64748b; font-weight: 700; }
  .kpi .val { font-size: 17px; font-weight: 800; margin-top: 4px; color: ${esc(theme.accentPrimary)}; }
  .sec { background: #fff; border: 1px solid #cbd5e1; border-left: 5px solid ${esc(theme.accentPrimary)}; border-radius: 12px; padding: 18px 20px; margin-bottom: 14px; }
  .sec.sv { border-left-color: #d97706; }
  .sec.s1 { border-left-color: #0f766e; }
  .sec.s3 { border-left-color: #6d28d9; }
  .sec.sh { border-left-color: #1f4b43; }
  .sec h3 { margin: 0 0 12px; padding-bottom: 8px; border-bottom: 1px solid #e2e8f0; font-size: 15px; }
  .sec p, .sec li { font-size: 12.5px; line-height: 1.75; margin: 6px 0; }
  .subblock { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #cbd5e1; }
  .vocab-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; }
  .vcard { background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 8px 10px; font-size: 11.5px; }
  .vcard .vt { font-weight: 800; color: #0f172a; margin-bottom: 3px; display: flex; justify-content: space-between; }
  .pills { display: flex; flex-wrap: wrap; gap: 7px; margin: 8px 0; }
  .pill { font-size: 11.5px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 3px 10px; font-weight: 600; }
  .pill.good { background: #ecfdf5; border-color: #a7f3d0; color: #047857; }
  .pill.warn { background: #fffbeb; border-color: #fde68a; color: #b45309; }
  .pill.bad { background: #fef2f2; border-color: #fecaca; color: #b91c1c; }
  .words { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-top: 8px; }
  .word { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 10px; font-size: 12.5px; }
  .foot { margin-top: 16px; padding-top: 12px; border-top: 1.5px dashed ${esc(theme.frameInner)}; display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 11px; color: #64748b; }
  .seal { display: inline-block; padding: 3px 11px; border-radius: 999px; background: ${esc(theme.paperWash)}; border: 1px solid ${esc(theme.cardBorder)}; color: ${esc(theme.accentPrimary)}; font-weight: 800; font-size: 11.5px; margin-bottom: 4px; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hero">
      <img class="hero-art" src="${esc(toAbsUrl(theme.heroArtUrl))}" alt="" />
      <div class="hero-top-scrim"></div>
      <div class="hero-bot-scrim"></div>
      <div class="hero-top">
        <span class="ribbon-pill">✦ ${esc(theme.stationeryRibbonEn)}</span>
        <span class="date-pill">${esc(todayStr)} · ${esc(getWeekdayLabel(todayStr))} · 连续通关 ${streak} 天</span>
      </div>
      <div class="hero-bottom">
        <div class="hero-title-wrap">
          <img class="hero-avatar" src="${esc(toAbsUrl('/leon_avatar.png'))}" alt="" />
          <div>
            <h1>Leon 希腊语每日学习报告</h1>
            <div class="honor">${esc(theme.stationeryTitleZh)}</div>
            <div class="sub">${esc(level.nameEl)} · Leon Greek Coach · 希腊时间学习成果单</div>
          </div>
        </div>
        <div class="rank">
          <img src="${esc(toAbsUrl(level.badgeUrl))}" alt="" />
          <div>
            <div style="font-size:17px;font-weight:900;color:#fde047;">${score.toLocaleString()} XP</div>
            <div style="font-size:12px;font-weight:800;color:#fff;">${esc(shortRankName)}</div>
            <div style="font-size:10px;color:#fef08a;margin-top:2px;">${theme.nextLevel ? `距下一阶还差 ${theme.xpToNext.toLocaleString()} XP` : '✦ 圣域十二宫巅峰 ✦'}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="lbl">三大区块总用时</div><div class="val">${esc(formatElapsedHuman(totalBlockSec))}</div>${adaptiveTotal > 0 ? `<div class="lbl" style="margin-top:3px;">校内阶梯 ${adaptiveTotal} 题</div>` : ''}</div>
      <div class="kpi"><div class="lbl">背单词 (${vocabDoneCount}/3次)</div><div class="val">${esc(formatElapsedHuman(totalVocabSec))}</div></div>
      <div class="kpi"><div class="lbl">网站刷题 (9模块)</div><div class="val">${practice.total > 0 ? `${practice.total}题 (${practice.accuracy}%)` : `${todayWebCompleted.length}/9 项`}</div></div>
      <div class="kpi"><div class="lbl">历史故事 &amp; 自录词</div><div class="val">${histLog?.listened ? histLog.episodesCount || 1 : 0}集 · ${todayWords.length}词</div></div>
    </div>

    <div class="sec sv">
      <h3>今日背单词明细（${vocabDoneCount}/3 次 · 总用时 ${esc(formatElapsedHuman(totalVocabSec))}）</h3>
      <div class="vocab-grid">
        ${vocabSlots
          .map(
            (slot) =>
              `<div class="vcard"><div class="vt"><span>${esc(slot.label)}</span><span>${slot.completed ? '已完成' : slot.elapsedSec > 0 ? '进行中' : '未开始'}</span></div><div>${esc(slot.timeRange ? `希腊时间 ${slot.timeRange}` : '暂未计时')}</div><div style="font-weight:700;color:#b45309;margin-top:2px;">用时 ${esc(formatElapsedHuman(slot.elapsedSec))}</div></div>`
          )
          .join('')}
      </div>
      <p><strong>纸质词表进度：</strong>A2 已背 ${paperVocab.a2Idx}/${paperVocab.a2Total} 词（剩 ${paperVocab.a2Remaining} 词未背）${paperVocab.b1Idx > 0 ? `；B 词表已背 ${paperVocab.b1Idx}/${paperVocab.b1Total} 词（剩 ${paperVocab.b1Remaining} 词）` : ''}</p>
      ${paperVocab.todayNewWords.length > 0 ? `<p><strong>今日纸质词表推进（${paperVocab.todayNewWords.length} 词）：</strong>${esc(formatWordPairList(paperVocab.todayNewWords, 18))}</p>` : ''}
      ${srsVocab.masteredToday.length > 0 ? `<p><strong>今日自测已记住（${srsVocab.masteredToday.length} 词）：</strong>${esc(formatWordPairList(srsVocab.masteredToday, 18))}</p>` : ''}
      ${srsVocab.unmasteredToday.length > 0 ? `<p style="color:#b91c1c;"><strong>今日忘了 / 未背牢（${srsVocab.unmasteredToday.length} 词）：</strong>${esc(formatWordPairList(srsVocab.unmasteredToday, 18))}</p>` : ''}
      ${srsVocab.unreviewedTodayEntered.length > 0 ? `<p><strong>今日新录尚未自测（${srsVocab.unreviewedTodayEntered.length} 词）：</strong>${esc(formatWordPairList(srsVocab.unreviewedTodayEntered, 12))}</p>` : ''}
    </div>

    <div class="sec s1">
      <h3>${isHoliday || (holidayB1?.totalDone || 0) > 0 ? '区块一 · 假日新词与新语法强化营' : adaptiveBlock1.mainTotal > 0 ? '区块一 · 学校复习与三年级阶梯补课' : '区块一 · 学校复习与作业'}（用时 ${esc(formatElapsedHuman(blocks.block_school.elapsedSec))}${blocks.block_school.timeRange ? ` · ${esc(blocks.block_school.timeRange)}` : ''}）</h3>
      ${
        isHoliday || (holidayB1?.totalDone || 0) > 0
          ? `<p><strong>六大非选择题型复习：</strong>已完成 ${holidayB1?.totalDone || 0} / 60 题（答对 ${holidayB1?.totalCorrect || 0} 题）${holidayB1?.focusSummary ? `<br/>聚焦重点：${esc(holidayB1.focusSummary)}` : ''}</p>`
          : schoolItems.length > 0
            ? schoolItems
                .map(
                  (it) =>
                    `<p><strong>${esc(it.subject)}</strong>（P.${it.fromPage}${it.toPage > it.fromPage ? `-${it.toPage}` : ''}${it.questionMarks ? ` · 问号 ${it.questionMarks} 个` : ''}）${it.hwActions?.length ? ` — ${esc(it.hwActions.join(' / '))}` : ''}${it.note ? `<br/>备注：${esc(it.note)}` : ''}</p>`
                )
                .join('')
            : adaptiveBlock1.mainTotal > 0
              ? ''
              : `<p>暂无记录</p>`
      }
      ${renderAdaptiveHtml('三年级阶梯补课', adaptiveBlock1)}
    </div>

    <div class="sec">
      <h3>区块二 · 网站刷题 + 希腊语私教课（用时 ${esc(formatElapsedHuman(blocks.block_web.elapsedSec))}${blocks.block_web.timeRange ? ` · ${esc(blocks.block_web.timeRange)}` : ''}）</h3>
      <p><strong>网站刷题：</strong>已完成 ${todayWebCompleted.length} / 9 模块${practice.timeRange ? ` · 做题时段 ${esc(practice.timeRange)}` : ''}</p>
      ${
        practice.total > 0
          ? `<p><strong>题量与正确率：</strong>共做 ${practice.total} 题（新词题 ${practice.newCount} · 复习巩固题 ${practice.reviewCount}），答对 ${practice.correct} 题 / 答错 ${practice.wrong} 题${practice.skipped > 0 ? ` / 跳过 ${practice.skipped} 题` : ''}，正确率 <strong>${practice.accuracy}%</strong>，答题净用时 ${esc(formatElapsedHuman(practice.activeSec))}</p>
             <div class="pills">${practice.modules
               .map((m) => {
                 const cls = m.accuracy >= 80 ? 'good' : m.accuracy >= 60 ? 'warn' : 'bad';
                 return `<span class="pill ${cls}">${esc(m.label)} ${m.correct}/${m.total} (${m.accuracy}%${m.activeSec > 0 ? ` · ${esc(formatElapsedHuman(m.activeSec))}` : ''})</span>`;
               })
               .join('')}</div>
             ${
               practice.wrongItems.length > 0
                 ? `<div class="subblock"><p style="color:#b91c1c;"><strong>今日错题 / 卡壳词（共 ${practice.wrongItems.length} 项）：</strong></p><div class="pills">${practice.wrongItems
                     .slice(0, 12)
                     .map((w) => `<span class="pill bad">${esc(w.q)}${w.chinese ? ` (${esc(w.chinese)})` : ''} · ${esc(w.moduleLabel)}${w.count > 1 ? ` ×${w.count}` : ''}</span>`)
                     .join('')}</div></div>`
                 : ''
             }`
          : `<p>今日暂无 /practice 答题明细日志</p>`
      }
      <div class="subblock">
      ${
        tutorLog
          ? `<p><strong>希腊语私教课：</strong>${esc(TUTOR_MODE_LABEL[tutorLog.mode] || '备课')} · ${esc(tutorLog.book || 'B本')} P.${tutorLog.fromPage ?? ''}${tutorLog.toPage ? `-${tutorLog.toPage}` : ''} · 问号 ${tutorLog.questionMarks || 0} 个${tutorLog.actions?.length ? `<br/>动作：${esc(tutorLog.actions.join(' / '))}` : ''}${tutorLog.summary ? `<br/>备注：${esc(tutorLog.summary)}` : ''}</p>`
          : `<p><strong>希腊语私教课：</strong>暂无记录</p>`
      }
      </div>
    </div>

    <div class="sec s3">
      <h3>${isHoliday || holidayB3 ? '区块三 · 四年级超前探索 + 希腊语阅读与历史精讲 + 轻预习' : adaptiveBlock3.mainTotal > 0 ? '区块三 · 四年级超前探索 &amp; 下节课预习' : '区块三 · 下节课多科预习 &amp; 练习册扫雷'}（用时 ${esc(formatElapsedHuman(blocks.block_preview.elapsedSec))}${blocks.block_preview.timeRange ? ` · ${esc(blocks.block_preview.timeRange)}` : ''}）</h3>
      ${
        adaptiveBlock3.mainTotal > 0
          ? `<p><strong>四年级超前探索（预习不计正确率考核）：</strong>已探索主干题 ${adaptiveBlock3.mainTotal} 道${adaptiveBlock3.fuTotal > 0 ? `（含变式追问 ${adaptiveBlock3.fuTotal} 题）` : ''} · 净用时 ${esc(formatElapsedHuman(adaptiveBlock3.activeSec))}${adaptiveBlock3.sections.length > 0 ? `<br/>小节推进：${adaptiveBlock3.sections.map((s) => `${esc(s.label)}（${s.total}题）`).join('、')}` : ''}</p>`
          : ''
      }
      ${
        holidayB3
          ? `<p><strong>希腊语阅读理解：</strong>已做 ${holidayB3.readingDone || 0}/5 题（答对 ${holidayB3.readingCorrect || 0}）｜<strong>希腊历史问答：</strong>已做 ${holidayB3.historyDone || 0}/5 题（答对 ${holidayB3.historyCorrect || 0}）｜<strong>下周预习题：</strong>已做 ${holidayB3.previewDone || 0}/6 题（答对 ${holidayB3.previewCorrect || 0}）</p>`
          : ''
      }
      ${
        oldNotesReview
          ? `<p><strong>规律复习旧笔记：</strong>${esc(oldNotesReview.subject)} P.${oldNotesReview.fromPage}${oldNotesReview.toPage > oldNotesReview.fromPage ? `-${oldNotesReview.toPage}` : ''}${oldNotesReview.actions?.length ? `（${esc(oldNotesReview.actions.join(' / '))}）` : ''}</p>`
          : ''
      }
      ${
        previews.length > 0
          ? previews
              .map(
                (p, i) =>
                  `<p><strong>科目 ${i + 1}：${esc(p.subject || '未选')}</strong> ${esc(p.pages || '')} · 新学 ${p.newWordsCount || 0} 词${p.actions?.length ? `（${esc(p.actions.join(' / '))}）` : ''}${p.summary ? `<br/>中文大意：${esc(p.summary)}` : ''}</p>`
              )
              .join('')
          : holidayB3 || adaptiveBlock3.mainTotal > 0
            ? ''
            : '<p>暂无预习记录</p>'
      }
      ${workbookChecks
        .map(
          (wb) =>
            `<p><strong>练习册扫雷：</strong>${esc(wb.bookName)} P.${wb.fromPage}${wb.toPage > wb.fromPage ? `-${wb.toPage}` : ''}${wb.actions?.length ? ` — ${esc(wb.actions.join(' / '))}` : ''}${wb.note ? `<br/>重点问题：${esc(wb.note)}` : ''}</p>`
        )
        .join('')}
    </div>

    ${
      englishBlockLines.length
        ? `<div class="sec" style="border-left-color:#0284c7;"><h3>区块四 · 英语</h3>${englishBlockLines.map((x) => `<p>${esc(x)}</p>`).join('')}</div>`
        : ''
    }

    ${
      histLog?.listened || pdfHistoryMastery.completedTotal > 0
        ? `<div class="sec sh"><h3>区块外日常 · 希腊语历史故事与练习册小测（今日 ${histLog?.listened ? histLog.episodesCount || 1 : 0} 集）</h3><p><strong>今日完成：</strong>${esc(histLog?.listened ? histLog.episodeNote || '已完成今日双语听读与练习册小测' : '今日暂未打卡')}</p>${pdfHistoryMasteryLine ? `<p><strong>累计通关：</strong>${esc(pdfHistoryMasteryLine)}</p>` : ''}</div>`
        : ''
    }

    ${
      todayWords.length > 0
        ? `<div class="sec"><h3>今日自录学校生词 &amp; 课堂笔记（共 ${todayWords.length} 词）</h3><div class="words">${todayWords
            .map((w: any) => `<div class="word"><strong>${esc(w.word_greek)}</strong> = ${esc(w.word_chinese)}</div>`)
            .join('')}</div></div>`
        : ''
    }

    <div class="foot">
      <div>
        <div class="seal">${esc(theme.sealText)}</div>
        <div>${esc(theme.mottoZh)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-weight:700;color:#475569;">生成日期：${esc(todayStr)}（希腊时间）</div>
        <div>Leon Greek Coach · 每日学习报告单</div>
      </div>
    </div>
  </div>
  <script>
    window.onload = function() {
      var imgs = Array.prototype.slice.call(document.images || []);
      var waitImgs = Promise.all(imgs.map(function(img) {
        if (img.complete) return Promise.resolve();
        return new Promise(function(res) {
          img.onload = res;
          img.onerror = res;
          setTimeout(res, 2500);
        });
      }));
      waitImgs.then(function() { setTimeout(function() { window.print(); }, 250); });
    };
  </script>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=900,height=1100');
  if (!w) {
    alert('浏览器拦截了弹出打印窗口，请允许弹窗后重试，或直接使用「导出长图 (PNG)」按钮。');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
