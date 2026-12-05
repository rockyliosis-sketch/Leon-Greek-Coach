/**
 * Vercel Serverless Function: /api/send-weekly-report
 *
 * 支持两种模式：
 *   1) POST /api/send-weekly-report
 *      家长后台一键点击发送本周/历史周双维学情报告邮件：
 *      Body: { toEmail, subject, html, text, weekKey }
 *   2) GET /api/send-weekly-report（由 Vercel Cron 每周日 18:00 UTC = 希腊时间 20:00 自动触发）
 *      自动读取云端 Firestore 分片，汇总本周（周一至周日）双维学情报告并推送至家长邮箱。
 *
 * 环境变量要求（在 Vercel Project Settings -> Environment Variables 配置）：
 *   - RESEND_API_KEY       : Resend 邮件服务密钥（免费档 3,000 封/月）
 *   - REPORT_FROM_EMAIL    : 可选，发件人地址（默认 "Leon Greek Coach <onboarding@resend.dev>"）
 *   - REPORT_RECIPIENT_EMAIL: 可选，兜底收件邮箱（优先读取家长后台保存的 weekly_report_config.recipientEmail）
 *   - FIREBASE_API_KEY     : 可选，Cron 服务端直读 Firestore 用（默认回退项目公开 Web API Key）
 */

function sendJson(res, statusCode, payload) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(payload);
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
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

function fromFsVal(v) {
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

function getGreeceTodayStr() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Athens',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function addDaysStr(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function getMondayStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}

async function fetchFirestoreDoc(projectId, apiKey, docId) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/leon_greek_coach/${encodeURIComponent(docId)}?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url);
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`Firestore read ${docId} failed (${resp.status})`);
  const raw = await resp.json();
  return fromFsVal({ mapValue: { fields: raw.fields || {} } });
}

async function sendViaResend({ apiKey, from, to, subject, html, text }) {
  const resp = await fetch('https://api.resend.com/emails', {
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

function buildServerCronEmail({ mondayStr, sundayStr, logs, mistakes, mastery, missions }) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(mondayStr, i));
  const daySet = new Set(days);
  const inWeek = (logs || []).filter((e) => e?.d && daySet.has(e.d) && !e.s);
  const pct = (ok, total) => (total > 0 ? `${Math.round((ok / total) * 100)}%` : '—');

  const totalQ = inWeek.length;
  const okQ = inWeek.filter((e) => e.ok).length;
  const csLogs = inWeek.filter((e) => e.cs && !e.fu && !e.bc);
  const csOk = csLogs.filter((e) => e.ok && !e.h).length;
  const fuLogs = inWeek.filter((e) => e.fu);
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
  for (const d of days) {
    const m = missions?.[d];
    if (!m?.blocks) continue;
    for (const b of Object.values(m.blocks)) {
      totalBlockMin += Math.round((Number(b?.elapsedSec) || 0) / 60);
    }
  }

  const frontier = mastery?.curriculumFrontier || {};
  const frontierLines = ['glossa', 'math', 'istoria']
    .map((k) => {
      const tr = frontier[k];
      if (!tr) return null;
      const nm = k === 'glossa' ? '希腊语' : k === 'math' ? '数学' : '历史';
      return `${nm}：${tr.bookId} 第 ${tr.currentPage} 页（⚡快进 ${tr.fastTrackedCount || 0} 节 / 🛡️加固 ${tr.reinforcedCount || 0} 节）`;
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
        <td style="padding:7px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">${MOD_LABELS[m] || m}</td>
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
        for (const b of Object.values(m.blocks)) {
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
        <strong>本周总览：</strong>全站共完成 <strong>${totalQ}</strong> 题（整体正确率 <strong>${pct(okQ, totalQ)}</strong>），三大区块累计专注 <strong>${totalBlockMin}</strong> 分钟，提示使用 ${hintCount} 次，&lt;2.5s 盲点秒错 ${blindClicks} 次。
      </div>
      <h2 style="font-size:15px;color:#0b4f9c;border-left:4px solid #0b4f9c;padding-left:8px;">一、旧知留存与易错销账</h2>
      <ul>
        <li>隔期冷启动裸测留存率（≥3天零提示）：<strong>${pct(csOk, csLogs.length)}</strong>（${csOk}/${csLogs.length}）｜ 3–6天 ${pct(cs3to6.filter((x) => x.ok && !x.h).length, cs3to6.length)} · 7–14天 ${pct(cs7to14.filter((x) => x.ok && !x.h).length, cs7to14.length)} · 15天+ ${pct(cs15p.filter((x) => x.ok && !x.h).length, cs15p.length)}</li>
        <li>永久易错本：真销账 <strong>${graduated}</strong> 项 ｜ 假懂复发 <strong>${relapsed}</strong> 项 ｜ &lt;2.5s 盲点秒错 <strong>${blindClicks}</strong> 次</li>
        <li>示范中学双主科：数学 ${mgMath.length} 题（${pct(mgMath.filter((x) => x.ok).length, mgMath.length)}）｜ 现代希腊语 ${mgGreek.length} 题（${pct(mgGreek.filter((x) => x.ok).length, mgGreek.length)}）</li>
        ${stubbornTop.length ? `<li>高频未销账错题：${stubbornTop.map((s) => `${s.q}(×${s.wrongCount})`).join('、')}</li>` : ''}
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
  const text = `Leon 每周综合双维学情报告 (${mondayStr} ~ ${sundayStr})\n总做题：${totalQ} 题（${pct(okQ, totalQ)}），三大区块专注：${totalBlockMin} 分钟。\n冷启动留存：${pct(csOk, csLogs.length)} | 一点就透率：${pct(fuOk, fuLogs.length)} | 48h留存：${pct(ret48Ok, ret48Logs.length)}\n后台详情：https://leon-greek-coach.vercel.app/admin`;
  return { subject, html, text };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const resendKey = process.env.RESEND_API_KEY || '';
  const fromEmail = process.env.REPORT_FROM_EMAIL || 'Leon Greek Coach <onboarding@resend.dev>';

  // =========================================================================
  // 1) POST: 家长后台一键手动发送完整双维周报 HTML 邮件
  // =========================================================================
  if (req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: '请求体 JSON 格式不正确' });
    }

    const toEmail = String(body?.toEmail || process.env.REPORT_RECIPIENT_EMAIL || '').trim();
    const subject = String(body?.subject || 'Leon 每周综合学情深度分析报告').trim();
    const html = String(body?.html || '').trim();
    const text = String(body?.text || '').trim();

    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return sendJson(res, 400, { ok: false, error: '请填写有效的收件邮箱地址' });
    }
    if (!html) {
      return sendJson(res, 400, { ok: false, error: '缺少周报 HTML 内容' });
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
      const sent = await sendViaResend({
        apiKey: resendKey,
        from: fromEmail,
        to: toEmail,
        subject,
        html,
        text,
      });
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
  // 2) GET: Vercel Cron 每周日 20:00（希腊时间）自动汇总并发送周报邮件
  // =========================================================================
  if (req.method === 'GET') {
    if (!resendKey) {
      return sendJson(res, 200, {
        ok: false,
        skipped: true,
        reason: 'RESEND_API_KEY not configured',
      });
    }
    const projectId = process.env.FIREBASE_PROJECT_ID || 'leon-greek-coach';
    const fbApiKey = process.env.FIREBASE_API_KEY || '';
    if (!fbApiKey) {
      return sendJson(res, 200, {
        ok: false,
        skipped: true,
        reason: 'FIREBASE_API_KEY not configured for server-side cron read',
      });
    }

    try {
      const shared = await fetchFirestoreDoc(projectId, fbApiKey, 'shared_state');
      const cfg = shared?.weekly_report_config || {};
      const toEmail = String(cfg.recipientEmail || process.env.REPORT_RECIPIENT_EMAIL || '').trim();
      if (!toEmail) {
        return sendJson(res, 200, { ok: false, skipped: true, reason: 'No recipientEmail configured' });
      }
      if (cfg.autoSendSunday === false) {
        return sendJson(res, 200, { ok: false, skipped: true, reason: 'autoSendSunday disabled by parent' });
      }

      const todayStr = getGreeceTodayStr();
      const mondayStr = getMondayStr(todayStr);
      const sundayStr = addDaysStr(mondayStr, 6);
      const months = Array.from(new Set([mondayStr.slice(0, 7), sundayStr.slice(0, 7)]));

      let logs = [];
      for (const mk of months) {
        const docData = await fetchFirestoreDoc(projectId, fbApiKey, `answer_log_${mk}`);
        if (Array.isArray(docData?.entries)) logs.push(...docData.entries);
      }
      const mistakesDoc = await fetchFirestoreDoc(projectId, fbApiKey, 'answer_log_mistakes');
      const masteryDoc = await fetchFirestoreDoc(projectId, fbApiKey, 'model_gym_mastery');
      const missions = { ...(shared?.daily_missions || {}) };
      for (const mk of months) {
        const mDoc = await fetchFirestoreDoc(projectId, fbApiKey, `missions_${mk}`);
        if (mDoc?.daily_missions) Object.assign(missions, mDoc.daily_missions);
      }

      const emailPayload = buildServerCronEmail({
        mondayStr,
        sundayStr,
        logs,
        mistakes: mistakesDoc?.mistakes || {},
        mastery: masteryDoc?.state || null,
        missions,
      });

      const sent = await sendViaResend({
        apiKey: resendKey,
        from: fromEmail,
        to: toEmail,
        subject: emailPayload.subject,
        html: emailPayload.html,
        text: emailPayload.text,
      });
      return sendJson(res, 200, {
        ok: true,
        id: sent?.id || null,
        week: `${mondayStr}_${sundayStr}`,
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
