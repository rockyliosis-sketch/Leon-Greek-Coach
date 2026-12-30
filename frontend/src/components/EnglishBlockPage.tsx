import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, Pause, Play } from 'lucide-react';
import type {
  AdaptiveMasteryState,
  AnswerLogEntry,
  DailyMissionBlockState,
  SharedState,
} from '../dbService';
import { formatDurationMinSec, getLiveElapsedSec } from '../lib/dailyMissionHelpers';
import { loadEnglishAudioIndex } from '../lib/englishAudio';
import { coreOf } from '../lib/englishCore';
import { englishNeed } from '../lib/englishSync';
import { ENGLISH_BLOCK_ID } from '../lib/optionalBlocks';
import { EnglishCorePanel } from './EnglishCorePanel';
import { EnglishSyncPanel } from './EnglishSyncPanel';

export interface EnglishBlockPageProps {
  todayStr: string;
  isWeekday: boolean;
  sharedState: SharedState;
  blockState?: DailyMissionBlockState;
  nowMs: number;
  onToggleTimer: () => void;
  onDone: () => void;
  onClose: () => void;
  onPersist: (next: AdaptiveMasteryState, logs: AnswerLogEntry[]) => void;
  onReport: (entry: any) => void;
}

const TARGET_MIN = 20;

export const EnglishBlockPage: React.FC<EnglishBlockPageProps> = ({
  todayStr,
  isWeekday,
  sharedState,
  blockState,
  nowMs,
  onToggleTimer,
  onDone,
  onClose,
  onPersist,
  onReport,
}) => {
  const [schoolUnavailable, setSchoolUnavailable] = useState(false);
  const doneCalledForRef = useRef('');

  useEffect(() => {
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
    void loadEnglishAudioIndex();
  }, []);

  const isRunning = Boolean(blockState?.runningSinceMs);
  const blockDone = blockState?.status === 'done';
  const liveElapsedSec = getLiveElapsedSec(blockState?.elapsedSec, blockState?.runningSinceMs, nowMs);
  const where = isWeekday ? 'b1' : 'b3';
  const schoolNeed = englishNeed(sharedState, todayStr, where);
  const schoolCleared = !schoolNeed.need || schoolNeed.done || schoolUnavailable;
  const coreDone = Boolean(coreOf(sharedState.adaptive_mastery_state).days[todayStr]?.done);

  // 今天的课程做完，并且学校英语不用做或已做完（或学校英语题库取不到），才调用一次 onDone
  useEffect(() => {
    if (!coreDone || !schoolCleared || blockDone) return;
    if (doneCalledForRef.current === todayStr) return;
    doneCalledForRef.current = todayStr;
    onDone();
  }, [coreDone, schoolCleared, blockDone, todayStr, onDone]);

  return (
    <div
      data-english-block-page="true"
      data-english-block-done={blockDone ? '1' : '0'}
      style={{
        minHeight: '100vh',
        background: '#f8fafc',
        padding: '16px 16px 140px',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: 920, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Top bar: back + title + timer controls */}
        <header
          data-timer-guard-ignore="true"
          style={{
            background: '#ffffff',
            borderRadius: 20,
            border: blockDone ? '2px solid #10b981' : isRunning ? '2px solid #2563eb' : '1.5px solid #e2e8f0',
            boxShadow: '0 6px 20px rgba(15, 23, 42, 0.05)',
            padding: '12px 16px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '9px 14px',
                minHeight: 44,
                borderRadius: 12,
                border: '1.5px solid #cbd5e1',
                background: '#f8fafc',
                color: '#0f172a',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={16} />
              返回首页
            </button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900, color: '#0f172a', lineHeight: 1.25 }}>
                  区块四：英语加练
                </h1>
                {blockDone && (
                  <span
                    data-english-done-badge="true"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: '#dcfce7',
                      color: '#166534',
                      fontSize: 12.5,
                      fontWeight: 800,
                    }}
                  >
                    <CheckCircle2 size={14} /> 已完成
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13, color: '#64748b', fontWeight: 700, marginTop: 2 }}>
                选做 · 建议 {TARGET_MIN} 分钟 · 不做不影响连胜和积分
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 14px',
                borderRadius: 14,
                background: isRunning ? '#eff6ff' : '#f1f5f9',
                border: isRunning ? '1.5px solid #93c5fd' : '1.5px solid #e2e8f0',
                color: isRunning ? '#1d4ed8' : '#334155',
              }}
            >
              <Clock size={17} />
              <span
                data-english-timer-display="true"
                style={{ fontSize: 22, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}
              >
                {formatDurationMinSec(liveElapsedSec)}
              </span>
              <span style={{ fontSize: 12, fontWeight: 800 }}>
                {isRunning ? '计时中' : blockDone ? '已完成' : liveElapsedSec > 0 ? '已暂停' : '未开始'}
              </span>
            </div>

            {!blockDone && (
              <button
                type="button"
                data-english-timer-toggle="true"
                onClick={onToggleTimer}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '10px 18px',
                  minHeight: 44,
                  borderRadius: 12,
                  border: 'none',
                  background: isRunning ? '#f59e0b' : '#2563eb',
                  color: '#ffffff',
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isRunning ? <Pause size={16} /> : <Play size={16} />}
                {isRunning ? '暂停计时' : liveElapsedSec > 0 ? '继续计时' : '开始计时'}
              </button>
            )}
          </div>
        </header>

        {/* Exercise area guarded by GlobalTimerWidget */}
        <main
          data-timer-guard-zone={`wizard:${ENGLISH_BLOCK_ID}`}
          data-timer-guard-target={`block:${ENGLISH_BLOCK_ID}`}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {/* 3B: 学校英语 6 题（上学日 b1 / 假日 b3） */}
          <EnglishSyncPanel
            where={where}
            todayStr={todayStr}
            sharedState={sharedState}
            onPersist={onPersist}
            onReport={onReport}
            onUnavailable={setSchoolUnavailable}
          />

          {!schoolNeed.need && (
            <section
              data-english-school-empty="true"
              style={{
                borderRadius: 16,
                border: '1.5px solid #e2e8f0',
                background: '#ffffff',
                padding: '12px 16px',
                fontSize: 14,
                fontWeight: 700,
                color: '#475569',
              }}
            >
              {isWeekday ? '今天没登记学校英语，没有学校英语题。' : '今天不用做学校英语。'}
            </section>
          )}

          {/* 3C & 3D: 摸底与每日英语课程 */}
          <EnglishCorePanel
            todayStr={todayStr}
            sharedState={sharedState}
            hasSchoolEnglish={schoolNeed.need}
            schoolPending={!schoolCleared}
            onPersist={onPersist}
            onReport={onReport}
          />
        </main>
      </div>
    </div>
  );
};
