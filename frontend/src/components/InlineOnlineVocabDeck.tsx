import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import type { CircledBookWord, MistakeLedgerEntry, VocabSrsEntry } from '../dbService';
import {
  addDaysStr,
  computeNextSrs,
  normalizeGreekKey,
  speakGreekWord,
} from '../lib/dailyMissionHelpers';
import { daysBetween, EBBINGHAUS_DAYS } from '../lib/reviewUnits';

export interface InlineOnlineVocabDeckProps {
  slot: 'morning' | 'afternoon' | 'night';
  todayStr: string;
  customVocab: any[];
  circledWordsByBookPage?: Record<string, CircledBookWord[]>;
  vocabSrs: Record<string, VocabSrsEntry>;
  mistakeLedger?: Record<string, MistakeLedgerEntry>;
  onUpdateSrs: (nextSrs: Record<string, VocabSrsEntry>) => void;
}

interface OnlineVocabCard {
  key: string;
  greek: string;
  chinese: string;
  badge: string;
  priority: number;
}

export const InlineOnlineVocabDeck: React.FC<InlineOnlineVocabDeckProps> = ({
  slot,
  todayStr,
  customVocab,
  circledWordsByBookPage,
  vocabSrs,
  mistakeLedger,
  onUpdateSrs,
}) => {
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [sessionRated, setSessionRated] = useState<Record<string, 'good' | 'again'>>({});

  // 汇总全部线上自录生词 + 电子课本圈词，按 P0(白天点没背熟/易错) -> P1(今日&近3天新录/新圈) -> P2(艾宾浩斯到期) 精选 12 词
  const cards = useMemo<OnlineVocabCard[]>(() => {
    const map = new Map<string, OnlineVocabCard>();
    const threeDaysAgo = addDaysStr(todayStr, -3);

    const wrongKeySet = new Set<string>();
    if (mistakeLedger) {
      for (const entry of Object.values(mistakeLedger)) {
        if (!entry?.q || (entry.consecutiveOk || 0) >= 2) continue;
        const k = normalizeGreekKey(entry.q);
        if (k) wrongKeySet.add(k);
      }
    }

    const consider = (rawGreek: string, rawZh: string, dateAdded: string, sourceLabel: string) => {
      const gr = String(rawGreek || '').trim();
      const zh = String(rawZh || '').trim();
      if (!gr || !zh || /[\u4e00-\u9fa5]/.test(gr)) return;
      const key = normalizeGreekKey(gr);
      if (!key) return;

      const srs = vocabSrs?.[key];
      const diff = dateAdded ? daysBetween(dateAdded, todayStr) : 999;

      // P0: 今天白天刚点过「没背熟」（level === 0 且 lastReviewed === todayStr）或 Practice 未销账顽固错词
      let priority = 50;
      let badge = sourceLabel;
      if (srs && srs.level === 0 && srs.lastReviewed === todayStr) {
        priority = 0;
        badge = '🔥 今日待复查';
      } else if (srs && srs.level === 0 && srs.nextDue <= todayStr) {
        priority = 1;
        badge = '⚠️ 上次没背熟';
      } else if (wrongKeySet.has(key)) {
        priority = 2;
        badge = '🎯 刷题易错词';
      } else if (dateAdded === todayStr) {
        priority = 3;
        badge = `✨ 今日新录 · ${sourceLabel}`;
      } else if (dateAdded >= threeDaysAgo && dateAdded <= todayStr) {
        priority = 4;
        badge = `🆕 近3天新词 · ${sourceLabel}`;
      } else if (diff >= 4 && EBBINGHAUS_DAYS.includes(diff)) {
        priority = 5;
        badge = `⏰ 第${diff}天复习`;
      } else if (srs && srs.nextDue <= todayStr) {
        priority = 6;
        badge = '📅 到期回看';
      } else if (!srs) {
        priority = 8;
      } else {
        priority = 12;
      }

      // 若今天同一时段之前已经点过「记住了」（level >= 1 且 lastReviewed === todayStr），早/午不再重复占位，但睡前仍允许抽查今日新词
      if (srs && srs.level >= 1 && srs.lastReviewed === todayStr && slot !== 'night') {
        priority += 20;
      }

      const prev = map.get(key);
      if (!prev || priority < prev.priority) {
        map.set(key, { key, greek: gr, chinese: zh, badge, priority });
      }
    };

    // 1) 电子课本与四年级前哨卡圈出的生词
    if (circledWordsByBookPage) {
      for (const list of Object.values(circledWordsByBookPage)) {
        for (const cw of list || []) {
          consider(cw.lemma || cw.raw, cw.chinese, cw.date || '', '课本圈词');
        }
      }
    }

    // 2) Leon 线上录入的 custom_vocab（最新优先）
    const sortedCustom = [...(customVocab || [])].sort((a, b) =>
      String(b?.note_date || '').localeCompare(String(a?.note_date || ''))
    );
    for (const w of sortedCustom) {
      const label =
        w?.source === 'g4_outpost_preview' || w?.source === 'g4_step1_warmup'
          ? '四年级预习词'
          : w?.book_id === '今日生词笔记'
            ? '自录生词'
            : '课堂笔记';
      consider(w?.word_greek, w?.word_chinese, w?.note_date || '', label);
    }

    // 根据早/下午/睡前做微小的确定性错位，让 3 次既能追踪没背熟的词，又能覆盖更多近期线上自录词
    const slotSalt = slot === 'morning' ? 0 : slot === 'afternoon' ? 5 : 11;
    const allSorted = Array.from(map.values()).sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const ha = (a.key.charCodeAt(0) + slotSalt) % 13;
      const hb = (b.key.charCodeAt(0) + slotSalt) % 13;
      return ha - hb;
    });

    return allSorted.slice(0, 12);
    // 故意不把 vocabSrs 放进重排依赖，防止点完「记住了」卡片当场跳走导致误点下一张！
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customVocab, circledWordsByBookPage, mistakeLedger, slot, todayStr]);

  if (cards.length === 0) return null;

  const handleMark = (card: OnlineVocabCard, rating: 'good' | 'again') => {
    const nextEntry = computeNextSrs(vocabSrs?.[card.key], rating, todayStr);
    // 若点「没背熟」，设 level=0 且 nextDue=todayStr，下午/睡前自动排第一且次日 /practice 排第 0 优先级必考！
    const patchedEntry: VocabSrsEntry =
      rating === 'again'
        ? { level: 0, nextDue: todayStr, lastReviewed: todayStr }
        : nextEntry;
    setSessionRated((prev) => ({ ...prev, [card.key]: rating }));
    setRevealedKeys((prev) => ({ ...prev, [card.key]: true }));
    onUpdateSrs({
      ...(vocabSrs || {}),
      [card.key]: patchedEntry,
    });
  };

  const toggleRevealAll = () => {
    const anyHidden = cards.some((c) => !revealedKeys[c.key]);
    const next: Record<string, boolean> = {};
    if (anyHidden) {
      for (const c of cards) next[c.key] = true;
    }
    setRevealedKeys(next);
  };

  const doneCount = Object.keys(sessionRated).length;

  return (
    <div
      data-timer-guard-zone={`vocab_inline:${slot}`}
      data-timer-guard-target={`vocab:${slot}`}
      style={{
        marginTop: 12,
        padding: '14px 16px',
        borderRadius: 16,
        background: 'linear-gradient(180deg, #f8fafc 0%, #eff6ff 100%)',
        border: '1.5px solid #93c5fd',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 900, color: '#1e3a8a' }}>
          <Sparkles size={16} color="#2563eb" />
          <span>
            📌 本次必过：你在线上录入 & 课本圈出的重点词精选（已自测 {doneCount}/{cards.length} 词）
          </span>
        </div>

        <button
          type="button"
          onClick={toggleRevealAll}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '4px 10px',
            borderRadius: 999,
            border: '1px solid #93c5fd',
            background: '#fff',
            color: '#1d4ed8',
            fontSize: 12,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          {cards.some((c) => !revealedKeys[c.key]) ? <Eye size={13} /> : <EyeOff size={13} />}
          {cards.some((c) => !revealedKeys[c.key]) ? '全部显示中文' : '全部遮住自测'}
        </button>
      </div>

      <div style={{ fontSize: 12, color: '#475569', marginBottom: 10, fontWeight: 600 }}>
        用法：结合线下单词书计时，花 2 分钟把下面这 {cards.length} 个你亲手录的词看希想中过一遍！点「❌ 没背熟」的词会在下次背词置顶，并直接送进 `/practice` 必考默写！
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: 9,
        }}
      >
        {cards.map((card) => {
          const isRevealed = Boolean(revealedKeys[card.key]);
          const rated = sessionRated[card.key];
          return (
            <div
              key={card.key}
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background:
                  rated === 'good'
                    ? '#ecfdf5'
                    : rated === 'again'
                      ? '#fff7ed'
                      : '#ffffff',
                border:
                  rated === 'good'
                    ? '1.5px solid #6ee7b7'
                    : rated === 'again'
                      ? '1.5px solid #fdba74'
                      : '1px solid #cbd5e1',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 7,
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: '#eff6ff',
                      color: '#1d4ed8',
                    }}
                  >
                    {card.badge}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakGreekWord(card.greek)}
                    style={{
                      border: 'none',
                      background: '#f0f9ff',
                      color: '#0284c7',
                      borderRadius: 7,
                      width: 25,
                      height: 25,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                    title="听希腊语发音"
                  >
                    <Volume2 size={13} />
                  </button>
                </div>

                <div style={{ fontSize: 16.5, fontWeight: 900, color: '#0f172a', lineHeight: 1.35 }}>
                  {card.greek}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setRevealedKeys((prev) => ({ ...prev, [card.key]: !prev[card.key] }))
                  }
                  style={{
                    marginTop: 5,
                    width: '100%',
                    textAlign: 'left',
                    padding: '5px 8px',
                    borderRadius: 8,
                    border: '1px dashed #cbd5e1',
                    background: isRevealed ? '#f8fafc' : '#f1f5f9',
                    color: isRevealed ? '#0f172a' : '#64748b',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {isRevealed ? card.chinese : '🙈 点一下核对中文释义'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => handleMark(card, 'again')}
                  style={{
                    flex: 1,
                    padding: '5px 8px',
                    borderRadius: 8,
                    border: rated === 'again' ? '1.5px solid #ea580c' : '1px solid #fed7aa',
                    background: rated === 'again' ? '#ea580c' : '#fff7ed',
                    color: rated === 'again' ? '#fff' : '#9a3412',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                  }}
                >
                  <RotateCcw size={12} />
                  没背熟
                </button>
                <button
                  type="button"
                  onClick={() => handleMark(card, 'good')}
                  style={{
                    flex: 1,
                    padding: '5px 8px',
                    borderRadius: 8,
                    border: rated === 'good' ? '1.5px solid #059669' : '1px solid #a7f3d0',
                    background: rated === 'good' ? '#059669' : '#ecfdf5',
                    color: rated === 'good' ? '#fff' : '#065f46',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                  }}
                >
                  <CheckCircle2 size={12} />
                  记住了
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
