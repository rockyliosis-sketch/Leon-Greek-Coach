/**
 * 历史故事馆 · 云端同步层（音频双轨 + 练习册小测 + 报错写入 user_feedback_0）
 */
import { lessons } from '../data/history';
import type { HistoryLesson } from '../data/history';
import historyVocabIndexData from '../data/history_vocab_index.json';
import { getInitialLocalState, mutateMissionTimersAtomic, saveSharedState } from '../dbService';
import {
  createDefaultMissionRecord,
  getMondayDateStr,
  getTodayStr,
  getWeeklyNoteUnit,
  normalizeGreekKey,
} from './dailyMissionHelpers';
import {
  aggregateLessonCloudProgress,
  applyHistoryStepToMission,
  type HistoryStepUpdate,
} from './historyQuizEngine';
import { APP_VERSION } from './autoUpdate';

export function syncHistoryStepToCloud(
  lesson: HistoryLesson,
  update: HistoryStepUpdate
): {
  allThreeDone: boolean;
  audioBothDone: boolean;
  newlyCompletedEpisode: boolean;
  syncedWords: number;
  entry: {
    zh: boolean;
    el: boolean;
    quizPassed: boolean;
    quizTotal?: number;
    quizFirstTryCorrect?: number;
    quizSkipped?: number;
  };
} {
  const todayStr = getTodayStr();
  const state = getInitialLocalState();
  const existingMissions = state.daily_missions || {};

  // 若本集尚未在更早日期完整通关，承接跨天/跨设备已完成的步骤（如昨天手机听完中/希双语，今天电脑做完小测即通关）
  const cum = aggregateLessonCloudProgress(existingMissions, lesson.id);
  const graduatedEarlier = cum.graduatedDates.some((d) => d < todayStr);
  const priorEntry = !graduatedEarlier && cum.hasAnyCloudProgress
    ? {
        zh: cum.zh,
        el: cum.el,
        zhHeardSec: cum.zhHeardSec,
        elHeardSec: cum.elHeardSec,
        quizPassed: cum.quizPassed,
        quizTotal: cum.quizTotal,
        quizFirstTryCorrect: cum.quizFirstTryCorrect,
        quizSkipped: cum.quizSkipped,
        quizPassedAt: cum.quizPassedAt,
      }
    : undefined;

  const result = applyHistoryStepToMission({
    todayStr,
    prevMission: existingMissions[todayStr],
    priorEntry,
    lesson,
    allLessons: lessons,
    update,
  });

  // 改用全站统一的 Firestore 原子事务队列更新 daily_missions[todayStr]，杜绝多设备同时开页互相覆盖
  void mutateMissionTimersAtomic(todayStr, createDefaultMissionRecord, (latestPrev) => {
    const merged = applyHistoryStepToMission({
      todayStr,
      prevMission: latestPrev,
      priorEntry,
      lesson,
      allLessons: lessons,
      update,
    });
    return merged.nextMission;
  });

  let syncedWords = 0;
  if (result.newlyCompletedEpisode) {
    const vocabIdx = historyVocabIndexData as Record<string, Array<{ el: string; zh: string }>>;
    const epWords = vocabIdx[lesson.id] || [];
    if (epWords.length > 0) {
      const existingCustom = state.custom_vocab || [];
      const seenNorm = new Set(existingCustom.map((w: any) => normalizeGreekKey(w?.word_greek || '')));
      let maxId = existingCustom.reduce((acc: number, w: any) => Math.max(acc, Number(w?.id) || 0), 90000);
      const toAdd: any[] = [];
      const histUnitNum = getWeeklyNoteUnit(todayStr, 500);
      for (const ew of epWords) {
        const cleanEl = String(ew.el || '').replace(/^\([^)]*\)\s*/, '').trim();
        const cleanZh = String(ew.zh || '').replace(/[\u0370-\u03FF\u1F00-\u1FFF]/g, '').trim();
        const norm = normalizeGreekKey(cleanEl);
        if (!norm || !cleanZh || seenNorm.has(norm)) continue;
        seenNorm.add(norm);
        maxId += 1;
        toAdd.push({
          id: maxId,
          book_id: '历史故事词汇',
          unit: histUnitNum,
          word_greek: cleanEl,
          word_chinese: cleanZh,
          pronunciation: 'new',
          example_greek: '',
          example_chinese: '',
          note_date: todayStr,
          source: 'history_story',
          history_lesson_id: lesson.id,
        });
      }
      if (toAdd.length > 0) {
        syncedWords = toAdd.length;
        void saveSharedState({
          custom_vocab: [...existingCustom, ...toAdd],
          unit_study_dates: {
            ...(state.unit_study_dates || {}),
            [`历史故事词汇_${histUnitNum}`]: getMondayDateStr(todayStr),
          },
        });
      }
    }
  }

  return {
    allThreeDone: result.allThreeDone,
    audioBothDone: result.audioBothDone,
    newlyCompletedEpisode: result.newlyCompletedEpisode,
    syncedWords,
    entry: {
      zh: Boolean(result.entry.zh),
      el: Boolean(result.entry.el),
      quizPassed: Boolean(result.entry.quizPassed),
      quizTotal: result.entry.quizTotal,
      quizFirstTryCorrect: result.entry.quizFirstTryCorrect,
      quizSkipped: result.entry.quizSkipped,
    },
  };
}

/** 将历史故事馆的题目报错写入现行分片 user_feedback_0（严禁泄露答案） */
export async function submitHistoryQuestionFeedback(params: {
  questionId: string;
  greek: string;
  expected: string;
  userTyped: string;
  lessonTitleZh: string;
}): Promise<void> {
  const date = getTodayStr();
  const state = getInitialLocalState();
  const existing = Array.isArray(state.user_feedback) ? state.user_feedback : [];
  const nextItem = {
    id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `hq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    questionId: params.questionId,
    greek: params.greek,
    expected: params.expected,
    userTyped: params.userTyped || '（未作答）',
    reason: 'other' as const,
    note: `历史故事馆 · ${params.lessonTitleZh} 官方练习册小测`,
    wordKey: params.greek,
    date,
    status: 'pending' as const,
    v: APP_VERSION,
  };
  await saveSharedState({
    user_feedback: [...existing, nextItem],
  });
}
