#!/usr/bin/env node
/**
 * 7 天过程数据定期瘦身 + 永久易错本提取脚本（v2.37.0）
 *
 * 遵循原则：
 *  1. 长期保留：自定义生词 (vocab_bank_*)、课本圈词 (textbook_notes_*)、闪卡记忆库 (textbook_notes_srs)、
 *     永久易错本 (answer_log_mistakes)、示范中学状态 (model_gym_state)、积分/连胜/页码进度、待处理报错。
 *  2. 7 天清理：常规答对的刷题流水 (answer_log_YYYY_MM 仅留近 7 天)、7 天前任务的计时分段/勾选明细/假日逐题明细、
 *     过期/超限 AI 缓存 (ai_cache_current 限 30 条 / 180 KB)、已处理的历史报错（保留全部 pending + 最近 30 条已处理）。
 *
 * 用法：
 *   node scripts/apply_7day_retention_cleanup.mjs          # 仅预览 dry-run，不写云端
 *   node scripts/apply_7day_retention_cleanup.mjs --apply  # 实际执行并落盘云端
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const { initializeApp } = require(path.join(repoRoot, 'frontend/node_modules/firebase/app'));
const { getFirestore, doc, getDoc, setDoc } = require(
  path.join(repoRoot, 'frontend/node_modules/firebase/firestore')
);

const firebaseTs = fs.readFileSync(path.join(repoRoot, 'frontend/src/firebase.ts'), 'utf8');
const cfg = {
  apiKey: firebaseTs.match(/apiKey:\s*"([^"]+)"/)[1],
  authDomain: firebaseTs.match(/authDomain:\s*"([^"]+)"/)[1],
  projectId: firebaseTs.match(/projectId:\s*"([^"]+)"/)[1],
};
const app = initializeApp(cfg);
const db = getFirestore(app);
const apply = process.argv.includes('--apply');

function getGreeceTodayStr() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Athens',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function makeMistakeKey(m, q) {
  const mod = String(m || 'other').trim().toLowerCase();
  const normQ = String(q || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return `${mod}::${normQ}`;
}

function slimExpiredMissionRecord(rec) {
  if (!rec || typeof rec !== 'object') return rec;
  const clone = JSON.parse(JSON.stringify(rec));
  delete clone.checkedItems;
  delete clone.reportExportedAt;
  if (clone.blocks && typeof clone.blocks === 'object') {
    for (const blk of Object.values(clone.blocks)) {
      if (blk && typeof blk === 'object') delete blk.sessions;
    }
  }
  if (clone.vocabTimers && typeof clone.vocabTimers === 'object') {
    for (const slot of Object.values(clone.vocabTimers)) {
      if (slot && typeof slot === 'object') delete slot.sessions;
    }
  }
  if (clone.oldNotesTimer && typeof clone.oldNotesTimer === 'object') {
    delete clone.oldNotesTimer.sessions;
  }
  if (clone.blockLogs?.holidayBlock1?.answeredMap) {
    delete clone.blockLogs.holidayBlock1.answeredMap;
  }
  if (clone.blockLogs?.holidayBlock3) {
    delete clone.blockLogs.holidayBlock3.readingAnsweredMap;
    delete clone.blockLogs.holidayBlock3.historyAnsweredMap;
    delete clone.blockLogs.holidayBlock3.previewAnsweredMap;
  }
  return clone;
}

const todayStr = getGreeceTodayStr();
const cutoffDate = addDaysStr(todayStr, -6); // 保留近 7 天（含今天）
console.log(`=== 7 天过程数据瘦身巡检（希腊今天 ${todayStr}，保留阈值 >= ${cutoffDate}，模式：${apply ? 'APPLY 实写' : 'DRY-RUN 预览'}）===`);

const mainRef = doc(db, 'leon_greek_coach', 'shared_state');
const mainSnap = await getDoc(mainRef);
if (!mainSnap.exists()) throw new Error('shared_state missing');
const mainData = mainSnap.data();
const mf = mainData.shard_manifest || {};

// 1. 提取全部历史易错题到 answer_log_mistakes，再按 7 天裁切 answer_log_YYYY_MM
const mistakesRef = doc(db, 'leon_greek_coach', 'answer_log_mistakes');
const mistakesSnap = await getDoc(mistakesRef);
const mistakeLedger = { ...(mistakesSnap.exists() ? (mistakesSnap.data().mistakes || {}) : {}) };

const answerMonths = Array.isArray(mf.activeAnswerMonths) ? mf.activeAnswerMonths : [];
let totalRawLogs = 0;
let totalKeptLogs = 0;
let totalExtractedMistakeRows = 0;
const answerUpdates = [];

for (const ym of answerMonths) {
  const docId = `answer_log_${ym}`;
  const snap = await getDoc(doc(db, 'leon_greek_coach', docId));
  if (!snap.exists()) continue;
  const entries = Array.isArray(snap.data().entries) ? snap.data().entries : [];
  totalRawLogs += entries.length;

  const kept = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const d = String(e.d || '');
    const isSkip = Boolean(e.s);
    const isHint = Boolean(e.h);
    const isWrong = !e.ok && !isSkip;

    if (isWrong || isHint || isSkip) {
      totalExtractedMistakeRows += 1;
      const qStr = String(e.q || '').trim();
      const mStr = String(e.m || 'other').trim();
      if (qStr) {
        const k = makeMistakeKey(mStr, qStr);
        const cur = mistakeLedger[k] || {
          q: qStr.slice(0, 140),
          m: mStr,
          wrongCount: 0,
          hintCount: 0,
          skipCount: 0,
          lastWrongDate: d || todayStr,
        };
        if (isWrong) cur.wrongCount = (cur.wrongCount || 0) + 1;
        if (isHint) cur.hintCount = (cur.hintCount || 0) + 1;
        if (isSkip) cur.skipCount = (cur.skipCount || 0) + 1;
        if (d && (!cur.lastWrongDate || d >= cur.lastWrongDate)) {
          cur.lastWrongDate = d;
          if (Array.isArray(e.w) && e.w.length > 0) {
            cur.lastWrongAns = String(e.w[e.w.length - 1]).slice(0, 60);
          }
        }
        mistakeLedger[k] = cur;
      }
    }

    if (!d || d >= cutoffDate) {
      kept.push(e);
    }
  }

  totalKeptLogs += kept.length;
  console.log(`  [answer_log] ${docId}: ${entries.length} 条 → 保留近 7 天 ${kept.length} 条（移除 ${entries.length - kept.length} 条常规旧日志）`);
  answerUpdates.push({ docId, ym, kept });
}

// Cap mistakeLedger to 1,200 most significant items if ever exceeded
const mistakeEntries = Object.entries(mistakeLedger);
const finalMistakes = Object.fromEntries(
  mistakeEntries
    .sort((a, b) => {
      const sa = (a[1].wrongCount || 0) * 3 + (a[1].skipCount || 0) * 2 + (a[1].hintCount || 0);
      const sb = (b[1].wrongCount || 0) * 3 + (b[1].skipCount || 0) * 2 + (b[1].hintCount || 0);
      return sb - sa || String(b[1].lastWrongDate || '').localeCompare(String(a[1].lastWrongDate || ''));
    })
    .slice(0, 1200)
);
console.log(`  [answer_log_mistakes] 从 ${totalRawLogs} 条历史记录中提取 ${totalExtractedMistakeRows} 次错/提示/跳过 → 永久易错本共 ${Object.keys(finalMistakes).length} 个去重条目`);

// 2. 7 天前的 missions_YYYY_MM 瘦身过程字段
const missionMonths = Array.isArray(mf.activeMissionMonths) ? mf.activeMissionMonths : [];
const missionUpdates = [];
for (const ym of missionMonths) {
  const docId = `missions_${ym}`;
  const snap = await getDoc(doc(db, 'leon_greek_coach', docId));
  if (!snap.exists()) continue;
  const missions = snap.data().missions || {};
  const beforeBytes = Buffer.byteLength(JSON.stringify(missions), 'utf8');
  const nextMissions = {};
  let slimmedDays = 0;
  for (const [d, rec] of Object.entries(missions)) {
    if (d < cutoffDate) {
      nextMissions[d] = slimExpiredMissionRecord(rec);
      slimmedDays += 1;
    } else {
      nextMissions[d] = rec;
    }
  }
  const afterBytes = Buffer.byteLength(JSON.stringify(nextMissions), 'utf8');
  console.log(`  [missions] ${docId}: ${Object.keys(missions).length} 天（瘦身 ${slimmedDays} 天过程字段），${(beforeBytes / 1024).toFixed(1)} KB → ${(afterBytes / 1024).toFixed(1)} KB`);
  missionUpdates.push({ docId, ym, nextMissions });
}

// 3. ai_cache_current 限 30 条 / 180 KB（优先清掉 >7 天假日缓存）
const aiRef = doc(db, 'leon_greek_coach', 'ai_cache_current');
const aiSnap = await getDoc(aiRef);
let nextAiCache = null;
if (aiSnap.exists()) {
  const rawCache = aiSnap.data().aiAssistCache || {};
  const beforeBytes = Buffer.byteLength(JSON.stringify(rawCache), 'utf8');
  const entries = Object.entries(rawCache).filter(([k]) => {
    const m = k.match(/^holiday_.*_(\d{4}-\d{2}-\d{2})$/);
    if (m && m[1] < cutoffDate) return false;
    return true;
  });
  entries.sort((a, b) => Number(b[1]?.savedAt || b[1]?.generatedAt || 0) - Number(a[1]?.savedAt || a[1]?.generatedAt || 0));
  const kept = {};
  let bytes = 0;
  for (const [k, v] of entries) {
    if (Object.keys(kept).length >= 30) break;
    const sz = Buffer.byteLength(JSON.stringify(v), 'utf8') + k.length + 16;
    if (bytes + sz > 180_000 && Object.keys(kept).length > 0) continue;
    kept[k] = v;
    bytes += sz;
  }
  console.log(`  [ai_cache_current] ${Object.keys(rawCache).length} 条 (${(beforeBytes / 1024).toFixed(1)} KB) → ${Object.keys(kept).length} 条 (${(bytes / 1024).toFixed(1)} KB)`);
  nextAiCache = kept;
}

// 4. user_feedback_0 保留全部 pending + 最近 30 条已处理
const fbRef = doc(db, 'leon_greek_coach', 'user_feedback_0');
const fbSnap = await getDoc(fbRef);
let nextFb = null;
if (fbSnap.exists()) {
  const list = Array.isArray(fbSnap.data().user_feedback) ? fbSnap.data().user_feedback : [];
  const pending = list.filter((it) => !it || it.status === 'pending' || !it.status);
  const resolved = list.filter((it) => it && it.status && it.status !== 'pending').slice(-30);
  nextFb = [...resolved, ...pending];
  console.log(`  [user_feedback_0] ${list.length} 条 → ${nextFb.length} 条（待处理 ${pending.length} + 已处理 ${resolved.length}）`);
}

if (!apply) {
  console.log('\n[DRY-RUN] 未修改云端数据。确认无误后运行：node scripts/apply_7day_retention_cleanup.mjs --apply');
  process.exit(0);
}

// Step A: FIRST write answer_log_mistakes and verify!
await setDoc(mistakesRef, {
  mistakes: finalMistakes,
  count: Object.keys(finalMistakes).length,
  updated_at: new Date().toISOString(),
});
const verifyMistakes = await getDoc(mistakesRef);
if (!verifyMistakes.exists() || Object.keys(verifyMistakes.data().mistakes || {}).length < Object.keys(finalMistakes).length) {
  throw new Error('Aborting: answer_log_mistakes verification failed!');
}
console.log('✓ Step A: answer_log_mistakes 已安全落盘并校验通过');

// Step B: Prune answer_log_YYYY_MM to recent 7 days
for (const u of answerUpdates) {
  await setDoc(doc(db, 'leon_greek_coach', u.docId), {
    month: u.ym,
    entries: u.kept,
    count: u.kept.length,
    updated_at: new Date().toISOString(),
  });
}
console.log('✓ Step B: answer_log_* 已按近 7 天裁切');

// Step C: Slim missions_YYYY_MM >7d process fields
for (const u of missionUpdates) {
  await setDoc(doc(db, 'leon_greek_coach', u.docId), {
    month: u.ym,
    missions: u.nextMissions,
    updated_at: new Date().toISOString(),
  });
}
console.log('✓ Step C: missions_* 7 天前过程字段已瘦身');

// Step D: Compact ai_cache_current
if (nextAiCache !== null) {
  await setDoc(aiRef, {
    aiAssistCache: nextAiCache,
    updated_at: new Date().toISOString(),
  });
  console.log('✓ Step D: ai_cache_current 已瘦身至 ≤30 条 / 180 KB');
}

// Step E: Compact user_feedback_0
if (nextFb !== null) {
  await setDoc(fbRef, {
    user_feedback: nextFb,
    updated_at: new Date().toISOString(),
  });
  console.log('✓ Step E: user_feedback_0 已清理旧已处理工单');
}

console.log('\n🎉 7 天过程数据瘦身与永久易错本迁移全部完成！');
process.exit(0);
