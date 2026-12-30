/**
 * Vercel Serverless Function: /api/send-weekly-report
 *
 * 支持两种模式（均强制服务端身份校验，未配置密钥时默认拒绝发送）：
 *   1) POST /api/send-weekly-report
 *      家长后台一键点击发送本周/历史周双维学情报告邮件：
 *      Headers: Authorization: Bearer <WEEKLY_REPORT_SECRET 或 CRON_SECRET>
 *      Body: { toEmail, subject, html, text, weekKey }
 *   2) GET /api/send-weekly-report（由 Vercel Cron 每周日 18:00 UTC = 希腊冬令时 20:00 自动触发）
 *      Headers: Authorization: Bearer <CRON_SECRET>（Vercel Cron 自动注入）
 *      自动读取云端 Firestore 分片（answer_log_YYYY_MM / missions_YYYY_MM 等），汇总本周双维学情报告并推送至家长邮箱。
 *      支持认证后的 ?dryRun=1 仅预览汇总 JSON、不发真邮件。
 *
 * 环境变量要求（在 Vercel Project Settings -> Environment Variables 配置）：
 *   - RESEND_API_KEY       : Resend 邮件服务密钥（免费档 3,000 封/月）
 *   - CRON_SECRET          : 必填，用于 Vercel Cron 鉴权；未单独配 WEEKLY_REPORT_SECRET 时也复用于后台手动发信口令
 *   - WEEKLY_REPORT_SECRET : 可选，若希望后台手动发信口令与 Cron 密钥分离，可单独配置
 *   - REPORT_FROM_EMAIL    : 可选，发件人地址（默认 "Leon Greek Coach <onboarding@resend.dev>"）
 *   - REPORT_RECIPIENT_EMAIL: 可选，兜底收件邮箱（优先读取家长后台保存的 weekly_report_config.recipientEmail）
 *   - FIREBASE_API_KEY     : 可选，Cron 服务端直读 Firestore 用（默认回退项目公开 Web API Key）
 */

import crypto from 'node:crypto';

const DEFAULT_FIREBASE_PROJECT_ID = 'leon-greek-coach';
const DEFAULT_FIREBASE_WEB_API_KEY = 'AIzaSyBi-33g2KtgcmjtieZGs9cAl0TadT4nL_I';
const MAX_HTML_BYTES = 250 * 1024;
const MAX_SUBJECT_LEN = 200;

function sendJson(res, statusCode, payload) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(payload);
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function resolveAllowedOrigin(req) {
  const origin = String(req?.headers?.origin || '').trim();
  if (!origin) return '';
  const allowList = new Set([
    'https://leon-greek-coach.vercel.app',
    'http://localhost:5173',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
  ]);
  if (process.env.VERCEL_URL) {
    allowList.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.APP_ORIGIN) {
    allowList.add(String(process.env.APP_ORIGIN).trim());
  }
  return allowList.has(origin) ? origin : '';
}

export function timingSafeEqualStr(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb) return false;
  const bufA = Buffer.from(sa, 'utf8');
  const bufB = Buffer.from(sb, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractRequestToken(req) {
  const headers = req?.headers || {};
  const auth = String(headers.authorization || headers.Authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const alt = String(headers['x-report-secret'] || headers['X-Report-Secret'] || '').trim();
  return alt;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

export function fromFsVal(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsVal);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
      out[k] = fromFsVal(fv);
    }
    return out;
  }
  return null;
}

export function getGreeceTodayStr(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Athens',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function addDaysStr(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function getMondayStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}

/** 与前端 dbService.ts 的 monthKeyFromDate 严格对齐：YYYY-MM-DD -> YYYY_MM */
export function monthKeyFromDate(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}_${m[2]}` : '';
}

export function getWeekMonthKeys(mondayStr, sundayStr) {
  return Array.from(
    new Set([monthKeyFromDate(mondayStr), monthKeyFromDate(sundayStr)].filter(Boolean))
  );
}

/**
 * 合并月度归档分片 missions_YYYY_MM 与实时 shared_state.daily_missions：
 * - App 写入 missions_YYYY_MM 时字段名为 `missions`（同时兼容可能存在的旧字段 `daily_missions`）
 * - 实时 shared_state.daily_missions 覆盖在归档之上，与前端 ShardedStoreHub 优先级完全一致
 */
export function mergeMissionsFromShards(archivedDocs, sharedDailyMissions) {
  const merged = {};
  for (const mDoc of archivedDocs || []) {
    if (!mDoc || typeof mDoc !== 'object') continue;
    const monthMap =
      mDoc.missions && typeof mDoc.missions === 'object'
        ? mDoc.missions
        : mDoc.daily_missions && typeof mDoc.daily_missions === 'object'
          ? mDoc.daily_missions
          : null;
    if (monthMap) Object.assign(merged, monthMap);
  }
  if (sharedDailyMissions && typeof sharedDailyMissions === 'object') {
    Object.assign(merged, sharedDailyMissions);
  }
  return merged;
}

export function assembleWeeklyLogs(monthDocs, mgOutcomes, fallbackSharedLogs) {
  const merged = [];
  const seenSig = new Set();
  const presentMgIds = new Set();
  const sig = (e) => `${e?.d}|${e?.m}|${e?.q}|${e?.ms}|${e?.t ?? ''}`;

  for (const docData of monthDocs || []) {
    const entries = Array.isArray(docData?.entries) ? docData.entries : [];
    for (const e of entries) {
      if (!e || !e.d) continue;
      const s = sig(e);
      if (seenSig.has(s)) continue;
      seenSig.add(s);
      merged.push(e);
      const q = String(e.q || '');
      if (q.startsWith('mg_')) presentMgIds.add(q);
    }
  }

  if (merged.length === 0 && Array.isArray(fallbackSharedLogs) && fallbackSharedLogs.length > 0) {
    for (const e of fallbackSharedLogs) {
      if (!e || !e.d) continue;
      const s = sig(e);
      if (seenSig.has(s)) continue;
      seenSig.add(s);
      merged.push(e);
      const q = String(e.q || '');
      if (q.startsWith('mg_')) presentMgIds.add(q);
    }
  }

  if (mgOutcomes && typeof mgOutcomes === 'object') {
    for (const [qid, entry] of Object.entries(mgOutcomes)) {
      if (!presentMgIds.has(qid) && entry && entry.d && entry.q) {
        merged.push(entry);
      }
    }
  }
  return merged;
}

async function fetchFirestoreDoc(projectId, apiKey, docId, fetchImpl = fetch) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/leon_greek_coach/${encodeURIComponent(docId)}?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetchImpl(url);
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`Firestore read ${docId} failed (${resp.status})`);
  const raw = await resp.json();
  return fromFsVal({ mapValue: { fields: raw.fields || {} } });
}

async function sendViaResend({ apiKey, from, to, subject, html, text }, fetchImpl = fetch) {
  const resp = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      html,
      text: text || undefined,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || data?.error?.message || `Resend HTTP ${resp.status}`);
  }
  return data;
}

export function buildServerCronEmail({ mondayStr, sundayStr, logs, mistakes, mastery, missions }) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(mondayStr, i));
  const daySet = new Set(days);
  const isEnglish = (e) => /^english_/.test(String(e?.m || ''));
  const inWeekRaw = (logs || []).filter(
    (e) => e?.d && daySet.has(e.d) && !e.s && !e.hg && !(isEnglish(e) && e.extra)
  );
  // 英语题数与首答正确率排除 extra 和 fu，与日报、周报口径一致
  const inWeek = inWeekRaw.filter((e) => !(isEnglish(e) && e.fu));
  const pct = (ok, total) => (total > 0 ? `${Math.round((ok / total) * 100)}%` : '—');

  const totalQ = inWeek.length;
  const okQ = inWeek.filter((e) => e.ok).length;
  const englishLogs = inWeek.filter(isEnglish);
  const englishQ = englishLogs.length;
  const englishOk = englishLogs.filter((e) => e.ok).length;
  const csLogs = inWeek.filter((e) => e.cs && !e.fu && !e.bc);
  const csOk = csLogs.filter((e) => e.ok && !e.h).length;
  const fuLogs = inWeekRaw.filter((e) => e.fu);
  const fuOk = fuLogs.filter((e) => e.ok).length;
  const ret48Logs = inWeek.filter((e) => e.ret48h);
  const ret48Ok = ret48Logs.filter((e) => e.ok && !e.h).length;
  const blindClicks = inWeek.filter((e) => e.bc).length;

  const mgMath = inWeek.filter((e) => e.m === 'mg_math');
  const mgGreek = inWeek.filter((e) => e.m === 'mg_greek');

  const ledgerArr = Object.values(mistakes || {});
  const graduated = ledgerArr.filter((m) => (m.consecutiveOk || 0) >= 2 && (!m.lastOkDate || daySet.has(m.lastOkDate))).length;
  const relapsed = ledgerArr.filter((m) => (m.relapseCount || 0) >= 1).length;
  const stubbornTop = ledgerArr
    .filter((m) => (m.wrongCount || 0) >= 2 && (m.consecutiveOk || 0) < 2)
    .sort((a, b) => (b.wrongCount || 0) - (a.wrongCount || 0))
    .slice(0, 8);

  let totalBlockMin = 0;
  let totalVocabMin = 0;
  let activeMissionDays = 0;
  for (const d of days) {
    const m = missions?.[d];
    if (!m) continue;
    let dayMin = 0;
    if (m.blocks) {
      for (const [id, b] of Object.entries(m.blocks)) {
        if (id === 'block_english') continue;
        dayMin += Math.round((Number(b?.elapsedSec) || 0) / 60);
      }
    }
    const vt = m.vocabTimers || {};
    const vMin = Math.round(
      ((Number(vt?.morning?.elapsedSec) || 0) +
        (Number(vt?.afternoon?.elapsedSec) || 0) +
        (Number(vt?.night?.elapsedSec) || 0)) /
        60
    );
    totalBlockMin += dayMin;
    totalVocabMin += vMin;
    if (dayMin > 0 || vMin > 0) activeMissionDays += 1;
  }

  const frontier = mastery?.curriculumFrontier || {};
  const frontierLines = ['glossa', 'math', 'istoria']
    .map((k) => {
      const tr = frontier[k];
      if (!tr) return null;
      const nm = k === 'glossa' ? '希腊语' : k === 'math' ? '数学' : '历史';
      return `${nm}：${escapeHtml(tr.bookId)} 第 ${Number(tr.currentPage) || 1} 页（⚡快进 ${Number(tr.fastTrackedCount) || 0} 节 / 🛡️加固 ${Number(tr.reinforcedCount) || 0} 节）`;
    })
    .filter(Boolean);

  const cs3to6 = csLogs.filter((e) => (e.age || 3) >= 3 && (e.age || 3) <= 6);
  const cs7to14 = csLogs.filter((e) => (e.age || 0) >= 7 && (e.age || 0) <= 14);
  const cs15p = csLogs.filter((e) => (e.age || 0) >= 15);
  const hintCount = inWeek.filter((e) => e.h).length;

  const MOD_LABELS = {
    matching: '连连看',
    spelling: '拼字大作战',
    quiz: '词义选择题',
    tf: '判断对错',
    reading: '每日一篇阅读',
    grzh: '希→中翻译',
    zhgr: '中→希翻译',
    glossary: '纸质词表自测',
    grammar_drill: '核心语法特训',
    mg_math: '示范中学 · 数学',
    mg_greek: '示范中学 · 希腊语',
    adaptive_b1: '区块一 · 以题代学池',
    adaptive_cycle: '单休/周末 · 周期清账池',
    adaptive_frontier: '区块三/长假 · 超前先测后教',
    adaptive_mock: '示范中学 · 结营迷你模考',
    english_b1: '区块四 · 学校英语（上学日）',
    english_b3: '区块四 · 学校英语（假日）',
    english_core: '英语区块四',
  };
  const byMod = new Map();
  for (const e of inWeek) {
    const k = e.m || 'other';
    if (!byMod.has(k)) byMod.set(k, []);
    byMod.get(k).push(e);
  }
  const modRowsHtml = Array.from(byMod.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .map(([m, arr]) => {
      const ok = arr.filter((x) => x.ok).length;
      const avgS = arr.length ? (arr.reduce((s, x) => s + (x.ms || 0), 0) / arr.length / 1000).toFixed(1) : '0.0';
      const hCnt = arr.filter((x) => x.h).length;
      const bcCnt = arr.filter((x) => x.bc).length;
      return `<tr>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">${escapeHtml(MOD_LABELS[m] || m)}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">${arr.length} 题</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:${ok / Math.max(1, arr.length) >= 0.8 ? '#047857' : '#b45309'};">${pct(ok, arr.length)}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">${avgS}s</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">提示 ${hCnt} · 盲点 ${bcCnt}</td>
      </tr>`;
    })
    .join('');

  const wdCn = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const dailyRowsHtml = days
    .map((d) => {
      const [yy, mm, dd] = d.split('-').map(Number);
      const wd = wdCn[new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay()] || '';
      const dLogs = inWeek.filter((x) => x.d === d);
      const dOk = dLogs.filter((x) => x.ok).length;
      const dBc = dLogs.filter((x) => x.bc).length;
      const m = missions?.[d];
      let bMin = 0;
      let bDone = 0;
      if (m?.blocks) {
        for (const [id, b] of Object.entries(m.blocks)) {
          if (id === 'block_english') continue;
          bMin += Math.round((Number(b?.elapsedSec) || 0) / 60);
          if (b?.status === 'done') bDone += 1;
        }
      }
      return `<tr>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">${d.slice(5)} (${wd})</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">${dLogs.length} 题 (${pct(dOk, dLogs.length)})</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;">${bMin} 分 (${bDone}块)</td>
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;color:${dBc > 0 ? '#dc2626' : '#047857'};font-weight:700;">${dBc}</td>
      </tr>`;
    })
    .join('');

  const subject = `📊 Leon 每周双维学情深度报告（${mondayStr} ~ ${sundayStr}）`;
  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" /></head>
<body style="margin:0;padding:16px;background:#f1f5f9;font-family:'Microsoft YaHei',-apple-system,sans-serif;color:#0f172a;">
  <div style="max-width:720px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #cbd5e1;">
    <div style="background:linear-gradient(120deg,#0b4f9c 0%,#1e3a8a 100%);padding:22px 26px;color:#fff;">
      <div style="font-size:12px;opacity:0.85;">LEON GREEK COACH · SUNDAY AUTO REPORT</div>
      <h1 style="margin:6px 0 4px;font-size:21px;">Leon 每周综合双维学情深度报告</h1>
      <div style="font-size:13px;opacity:0.92;">统计周期：${mondayStr} 至 ${sundayStr}（/practice 全模块 + 三大区块）</div>
    </div>
    <div style="padding:20px 24px;font-size:13.5px;line-height:1.7;">
      <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:10px;padding:12px 14px;margin-bottom:16px;">
        <strong>本周总览：</strong>全站共完成 <strong>${totalQ}</strong> 题（整体正确率 <strong>${pct(okQ, totalQ)}</strong>），三大区块累计专注 <strong>${totalBlockMin}</strong> 分钟（背词 ${totalVocabMin} 分钟），提示使用 ${hintCount} 次，&lt;2.5s 盲点秒错 ${blindClicks} 次。
      </div>
      <h2 style="font-size:15px;color:#0b4f9c;border-left:4px solid #0b4f9c;padding-left:8px;">一、旧知留存与易错销账</h2>
      <ul>
        <li>隔期冷启动裸测留存率（≥3天零提示）：<strong>${pct(csOk, csLogs.length)}</strong>（${csOk}/${csLogs.length}）｜ 3–6天 ${pct(cs3to6.filter((x) => x.ok && !x.h).length, cs3to6.length)} · 7–14天 ${pct(cs7to14.filter((x) => x.ok && !x.h).length, cs7to14.length)} · 15天+ ${pct(cs15p.filter((x) => x.ok && !x.h).length, cs15p.length)}</li>
        <li>永久易错本：真销账 <strong>${graduated}</strong> 项 ｜ 假懂复发 <strong>${relapsed}</strong> 项 ｜ &lt;2.5s 盲点秒错 <strong>${blindClicks}</strong> 次</li>
        <li>示范中学双主科：数学 ${mgMath.length} 题（${pct(mgMath.filter((x) => x.ok).length, mgMath.length)}）｜ 现代希腊语 ${mgGreek.length} 题（${pct(mgGreek.filter((x) => x.ok).length, mgGreek.length)}）</li>
        ${stubbornTop.length ? `<li>高频未销账错题：${stubbornTop.map((s) => `${escapeHtml(s.q)}(×${Number(s.wrongCount) || 0})`).join('、')}</li>` : ''}
      </ul>
      ${modRowsHtml ? `<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px;"><thead><tr style="background:#f1f5f9;text-align:left;color:#475569;"><th style="padding:7px 10px;">模块</th><th style="padding:7px 10px;">题量</th><th style="padding:7px 10px;">正确率</th><th style="padding:7px 10px;">均时</th><th style="padding:7px 10px;">提示与盲点</th></tr></thead><tbody>${modRowsHtml}</tbody></table>` : ''}
      <h2 style="font-size:15px;color:#6d28d9;border-left:4px solid #6d28d9;padding-left:8px;">二、超前预习进度与接受能力</h2>
      <ul>
        <li>当场一点就透率（错后平行追问）：<strong>${pct(fuOk, fuLogs.length)}</strong>（${fuOk}/${fuLogs.length}）</li>
        <li>48 小时跨日留存核验率：<strong>${pct(ret48Ok, ret48Logs.length)}</strong>（${ret48Ok}/${ret48Logs.length}）</li>
        ${frontierLines.map((l) => `<li>${l}</li>`).join('')}
      </ul>
      <h2 style="font-size:15px;color:#0f766e;border-left:4px solid #0f766e;padding-left:8px;">三、本周每日出勤与执行明细</h2>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px;">
        <thead><tr style="background:#f1f5f9;text-align:left;color:#475569;"><th style="padding:7px 10px;">日期</th><th style="padding:7px 10px;">全站做题</th><th style="padding:7px 10px;">三大区块</th><th style="padding:7px 10px;">盲点</th></tr></thead>
        <tbody>${dailyRowsHtml}</tbody>
      </table>
      <div style="margin-top:18px;padding-top:12px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b;">
        登录家长后台查看完整交互图表与历史周对比：<a href="https://leon-greek-coach.vercel.app/admin" style="color:#0b4f9c;">https://leon-greek-coach.vercel.app/admin</a>
      </div>
    </div>
  </div>
</body></html>`;
  const text = `Leon 每周综合双维学情报告 (${mondayStr} ~ ${sundayStr})\n总做题：${totalQ} 题（${pct(okQ, totalQ)}），三大区块专注：${totalBlockMin} 分钟（背词 ${totalVocabMin} 分钟）。\n冷启动留存：${pct(csOk, csLogs.length)} | 一点就透率：${pct(fuOk, fuLogs.length)} | 48h留存：${pct(ret48Ok, ret48Logs.length)}\n后台详情：https://leon-greek-coach.vercel.app/admin`;
  return {
    subject,
    html,
    text,
    stats: {
      totalQuestions: totalQ,
      okQuestions: okQ,
      englishQuestions: englishQ,
      englishOk,
      totalBlockMin,
      totalVocabMin,
      activeMissionDays,
      coldStartTotal: csLogs.length,
      followUpTotal: fuLogs.length,
      ret48hTotal: ret48Logs.length,
    },
  };
}

function getQueryParam(req, name) {
  if (req?.query && name in req.query) return String(req.query[name] ?? '');
  try {
    const u = new URL(String(req?.url || '/'), 'http://localhost');
    return String(u.searchParams.get(name) || '');
  } catch {
    return '';
  }
}

export async function handleWeeklyReportRequest(req, res, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const env = deps.env || process.env;
  const now = deps.now || new Date();

  const allowedOrigin = resolveAllowedOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Report-Secret');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const resendKey = String(env.RESEND_API_KEY || '').trim();
  const fromEmail = String(env.REPORT_FROM_EMAIL || 'Leon Greek Coach <onboarding@resend.dev>').trim();
  const cronSecret = String(env.CRON_SECRET || '').trim();
  const manualSecret = String(env.WEEKLY_REPORT_SECRET || cronSecret).trim();

  // =========================================================================
  // 1) POST: 家长后台一键手动发送完整双维周报 HTML 邮件（强制口令鉴权）
  // =========================================================================
  if (req.method === 'POST') {
    if (!manualSecret) {
      return sendJson(res, 503, {
        ok: false,
        code: 'MISSING_AUTH_SECRET',
        error:
          '服务端尚未配置发信口令（CRON_SECRET 或 WEEKLY_REPORT_SECRET）。为防止陌生人盗用您的 Resend 邮件额度，手动发信已自动锁定。请在 Vercel 环境变量中添加 CRON_SECRET（任意自设强口令）并重新部署，随后在后台填入同一口令即可发送。',
      });
    }
    const providedToken = extractRequestToken(req);
    if (!timingSafeEqualStr(providedToken, manualSecret)) {
      return sendJson(res, 401, {
        ok: false,
        code: 'UNAUTHORIZED',
        error: '发信口令不正确或未填写，请核对 Vercel 环境变量中的 CRON_SECRET（或 WEEKLY_REPORT_SECRET）。',
      });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: '请求体 JSON 格式不正确' });
    }

    const toEmail = String(body?.toEmail || env.REPORT_RECIPIENT_EMAIL || '').trim();
    const subject = String(body?.subject || 'Leon 每周综合学情深度分析报告').trim().slice(0, MAX_SUBJECT_LEN);
    const html = String(body?.html || '').trim();
    const text = String(body?.text || '').trim();

    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return sendJson(res, 400, { ok: false, error: '请填写有效的收件邮箱地址' });
    }
    if (!html) {
      return sendJson(res, 400, { ok: false, error: '缺少周报 HTML 内容' });
    }
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
      return sendJson(res, 413, { ok: false, error: '周报 HTML 内容超过大小上限' });
    }
    if (!resendKey) {
      return sendJson(res, 503, {
        ok: false,
        code: 'MISSING_EMAIL_PROVIDER',
        error:
          '尚未在 Vercel 环境变量中配置 RESEND_API_KEY。请在 Vercel 后台添加 RESEND_API_KEY（Resend 免费额度 3,000 封/月）后即可一键发送及每周日自动发信；当前可直接使用下方「预览邮件排版」或「复制周报 Markdown」。',
      });
    }

    try {
      const sent = await sendViaResend(
        {
          apiKey: resendKey,
          from: fromEmail,
          to: toEmail,
          subject,
          html,
          text,
        },
        fetchImpl
      );
      return sendJson(res, 200, {
        ok: true,
        id: sent?.id || null,
        toEmail,
        sentAt: new Date().toISOString(),
      });
    } catch (err) {
      return sendJson(res, 502, {
        ok: false,
        error: `邮件发送失败：${err?.message || '未知错误'}`,
      });
    }
  }

  // =========================================================================
  // 2) GET: Vercel Cron 每周日 20:00（希腊冬令时）自动汇总并发送周报邮件（强制 CRON_SECRET 鉴权）
  // =========================================================================
  if (req.method === 'GET') {
    if (!cronSecret) {
      return sendJson(res, 503, {
        ok: false,
        code: 'MISSING_CRON_SECRET',
        error: 'CRON_SECRET 未配置，为防止未授权触发，已暂停自动周报发送。',
      });
    }
    const providedToken = extractRequestToken(req);
    if (!timingSafeEqualStr(providedToken, cronSecret)) {
      return sendJson(res, 401, {
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Unauthorized',
      });
    }

    const dryRun = getQueryParam(req, 'dryRun') === '1' || getQueryParam(req, 'dryRun') === 'true';
    const overrideDate = dryRun ? getQueryParam(req, 'date') : '';
    const force = getQueryParam(req, 'force') === '1';

    if (!dryRun && !resendKey) {
      return sendJson(res, 200, {
        ok: false,
        skipped: true,
        reason: 'RESEND_API_KEY not configured',
      });
    }

    const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
    const fbApiKey = String(env.FIREBASE_API_KEY || DEFAULT_FIREBASE_WEB_API_KEY).trim();

    try {
      const shared = await fetchFirestoreDoc(projectId, fbApiKey, 'shared_state', fetchImpl);
      const cfg = shared?.weekly_report_config || {};
      const toEmail = String(cfg.recipientEmail || env.REPORT_RECIPIENT_EMAIL || '').trim();
      if (!dryRun && !toEmail) {
        return sendJson(res, 200, { ok: false, skipped: true, reason: 'No recipientEmail configured' });
      }
      if (!dryRun && !force && cfg.autoSendSunday === false) {
        return sendJson(res, 200, { ok: false, skipped: true, reason: 'autoSendSunday disabled by parent' });
      }

      const todayStr =
        /^\d{4}-\d{2}-\d{2}$/.test(overrideDate) ? overrideDate : getGreeceTodayStr(now);
      const mondayStr = getMondayStr(todayStr);
      const sundayStr = addDaysStr(mondayStr, 6);
      const weekKey = `${mondayStr}_to_${sundayStr}`;
      const months = getWeekMonthKeys(mondayStr, sundayStr);

      const lastSentGreeceDate = cfg.lastSentAt
        ? getGreeceTodayStr(new Date(cfg.lastSentAt))
        : '';
      if (!dryRun && !force && cfg.lastSentWeekKey === weekKey && lastSentGreeceDate === sundayStr) {
        return sendJson(res, 200, {
          ok: true,
          skipped: true,
          reason: `Week ${weekKey} already sent on ${sundayStr}`,
          week: weekKey,
        });
      }

      const [logDocs, missionDocs, mistakesDoc, masteryDoc, mgStateDoc] = await Promise.all([
        Promise.all(months.map((mk) => fetchFirestoreDoc(projectId, fbApiKey, `answer_log_${mk}`, fetchImpl))),
        Promise.all(months.map((mk) => fetchFirestoreDoc(projectId, fbApiKey, `missions_${mk}`, fetchImpl))),
        fetchFirestoreDoc(projectId, fbApiKey, 'answer_log_mistakes', fetchImpl),
        fetchFirestoreDoc(projectId, fbApiKey, 'model_gym_mastery', fetchImpl),
        fetchFirestoreDoc(projectId, fbApiKey, 'model_gym_state', fetchImpl),
      ]);

      const logs = assembleWeeklyLogs(logDocs, mgStateDoc?.outcomes || null, shared?.answer_log || null);
      const missions = mergeMissionsFromShards(missionDocs, shared?.daily_missions || {});

      const emailPayload = buildServerCronEmail({
        mondayStr,
        sundayStr,
        logs,
        mistakes: mistakesDoc?.mistakes || {},
        mastery: masteryDoc?.state || null,
        missions,
      });

      if (dryRun) {
        return sendJson(res, 200, {
          ok: true,
          dryRun: true,
          week: weekKey,
          months,
          toEmail: toEmail || null,
          subject: emailPayload.subject,
          stats: emailPayload.stats,
        });
      }

      const sent = await sendViaResend(
        {
          apiKey: resendKey,
          from: fromEmail,
          to: toEmail,
          subject: emailPayload.subject,
          html: emailPayload.html,
          text: emailPayload.text,
        },
        fetchImpl
      );
      return sendJson(res, 200, {
        ok: true,
        id: sent?.id || null,
        week: weekKey,
        months,
        toEmail,
      });
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: err?.message || 'Cron weekly report failed',
      });
    }
  }

  return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
}

export default async function handler(req, res) {
  return handleWeeklyReportRequest(req, res);
}
