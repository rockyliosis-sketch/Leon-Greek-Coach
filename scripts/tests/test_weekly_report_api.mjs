import assert from 'node:assert/strict';
import {
  handleWeeklyReportRequest,
  monthKeyFromDate,
  getWeekMonthKeys,
  mergeMissionsFromShards,
} from '../../api/send-weekly-report.mjs';

function toFsVal(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsVal) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toFsVal(val);
    }
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}

function makeRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
    end(raw) {
      if (raw && !body) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = raw;
        }
      }
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    set statusCode(v) {
      statusCode = v;
    },
    get body() {
      return body;
    },
  };
}

// Mirror firestore.rules regex exactly
const FIRESTORE_ALLOWED_DOC = /^(shared_state|(vocab_bank|textbook_notes|ai_cache|answer_log|missions|user_feedback|model_gym)_[a-z0-9_]+)$/;

function createMockFetch(docs) {
  const requestedDocs = [];
  const resendCalls = [];

  const mockFetch = async (url, options = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.resend.com/emails')) {
      const payload = JSON.parse(options.body || '{}');
      resendCalls.push({ headers: options.headers || {}, payload });
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: 'mock_email_id_123' };
        },
      };
    }

    const m = u.match(/\/documents\/leon_greek_coach\/([^?]+)/);
    assert.ok(m, `Unexpected fetch URL: ${u}`);
    const docId = decodeURIComponent(m[1]);
    requestedDocs.push(docId);

    // Enforce firestore.rules strictly! Hyphens like answer_log_2026-11 MUST return 403!
    if (!FIRESTORE_ALLOWED_DOC.test(docId)) {
      return {
        ok: false,
        status: 403,
        async json() {
          return { error: { code: 403, message: `Missing or insufficient permissions for ${docId}` } };
        },
      };
    }

    if (!(docId in docs)) {
      return {
        ok: false,
        status: 404,
        async json() {
          return { error: { code: 404, message: 'Not Found' } };
        },
      };
    }

    return {
      ok: true,
      status: 200,
      async json() {
        return { fields: toFsVal(docs[docId]).mapValue.fields };
      },
    };
  };

  return { mockFetch, requestedDocs, resendCalls };
}

// 1. Unit tests for monthKeyFromDate & mergeMissionsFromShards
assert.equal(monthKeyFromDate('2026-11-30'), '2026_11');
assert.equal(monthKeyFromDate('2026-12-06'), '2026_12');
assert.deepEqual(getWeekMonthKeys('2026-11-30', '2026-12-06'), ['2026_11', '2026_12']);
assert.deepEqual(getWeekMonthKeys('2026-12-07', '2026-12-13'), ['2026_12']);

const mergedMissions = mergeMissionsFromShards(
  [
    { month: '2026_11', missions: { '2026-11-30': { blocks: { b1: { elapsedSec: 1800, status: 'done' } } } } },
    { month: '2026_12', missions: { '2026-12-05': { blocks: { b1: { elapsedSec: 600, status: 'idle' } } } } },
  ],
  {
    '2026-12-05': { blocks: { b1: { elapsedSec: 2400, status: 'done' } } },
  }
);
assert.equal(mergedMissions['2026-11-30'].blocks.b1.elapsedSec, 1800);
assert.equal(mergedMissions['2026-12-05'].blocks.b1.elapsedSec, 2400, 'shared_state must override stale archive mirror');

// 2. Fail-closed auth checks
{
  const { mockFetch, resendCalls } = createMockFetch({});
  const res = makeRes();
  await handleWeeklyReportRequest(
    { method: 'GET', headers: {}, url: '/api/send-weekly-report' },
    res,
    { fetch: mockFetch, env: { RESEND_API_KEY: 're_test' } }
  );
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'MISSING_CRON_SECRET');
  assert.equal(resendCalls.length, 0);
}

{
  const { mockFetch, resendCalls } = createMockFetch({});
  const res = makeRes();
  await handleWeeklyReportRequest(
    { method: 'GET', headers: { authorization: 'Bearer wrong' }, url: '/api/send-weekly-report' },
    res,
    { fetch: mockFetch, env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' } }
  );
  assert.equal(res.statusCode, 401);
  assert.equal(resendCalls.length, 0);
}

{
  const { mockFetch, resendCalls } = createMockFetch({});
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'POST',
      headers: {},
      body: { toEmail: 'evil@example.com', html: '<h1>phishing</h1>' },
    },
    res,
    { fetch: mockFetch, env: { RESEND_API_KEY: 're_test' } }
  );
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'MISSING_AUTH_SECRET');
  assert.equal(resendCalls.length, 0);
}

{
  const { mockFetch, resendCalls } = createMockFetch({});
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'POST',
      headers: { authorization: 'Bearer nope' },
      body: { toEmail: 'evil@example.com', html: '<h1>phishing</h1>' },
    },
    res,
    { fetch: mockFetch, env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' } }
  );
  assert.equal(res.statusCode, 401);
  assert.equal(resendCalls.length, 0);
}

// 3. Authenticated POST succeeds via mock Resend
{
  const { mockFetch, resendCalls } = createMockFetch({});
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'POST',
      headers: {
        authorization: 'Bearer super-secret-123',
        origin: 'https://leon-greek-coach.vercel.app',
      },
      body: {
        toEmail: 'parent@example.com',
        subject: '测试周报',
        html: '<p>hello</p>',
        text: 'hello',
      },
    },
    res,
    { fetch: mockFetch, env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' } }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.headers['access-control-allow-origin'], 'https://leon-greek-coach.vercel.app');
  assert.equal(resendCalls.length, 1);
  assert.deepEqual(resendCalls[0].payload.to, ['parent@example.com']);
}

// 4. Cross-month Sunday Cron test: 2026-12-06 (week 2026-11-30 ~ 2026-12-06)
// Notice: FIREBASE_API_KEY intentionally omitted to verify default Web API Key fallback!
const crossMonthDocs = {
  shared_state: {
    weekly_report_config: {
      recipientEmail: 'parent@example.com',
      autoSendSunday: true,
    },
    daily_missions: {
      // 2026-11-30 intentionally NOT in shared_state (must be read from missions_2026_11.missions!)
      '2026-12-05': {
        blocks: { b1: { elapsedSec: 2400, status: 'done' }, b2: { elapsedSec: 1800, status: 'done' } },
        vocabTimers: { morning: { elapsedSec: 600 }, afternoon: { elapsedSec: 600 }, night: { elapsedSec: 600 } },
      },
    },
  },
  answer_log_2026_11: {
    month: '2026_11',
    entries: [
      { d: '2026-11-29', m: 'quiz', q: 'old_outside_week', ok: true, ms: 3000 },
      { d: '2026-11-30', m: 'quiz', q: 'nov30_q1', ok: true, ms: 4000, cs: true, age: 5 },
      { d: '2026-11-30', m: 'grammar_drill', q: 'nov30_q2', ok: false, ms: 2000, bc: true },
    ],
  },
  answer_log_2026_12: {
    month: '2026_12',
    entries: [
      { d: '2026-12-01', m: 'mg_math', q: 'mg_m_01', ok: true, ms: 12000 },
      { d: '2026-12-05', m: 'adaptive_frontier', q: 'dec05_fu', ok: true, ms: 5000, fu: true },
      { d: '2026-12-06', m: 'adaptive_frontier', q: 'dec06_ret', ok: true, ms: 6000, ret48h: true },
    ],
  },
  missions_2026_11: {
    month: '2026_11',
    missions: {
      '2026-11-30': {
        blocks: { b1: { elapsedSec: 1800, status: 'done' }, block_english: { elapsedSec: 0, status: 'done' } },
        vocabTimers: { morning: { elapsedSec: 900 } },
      },
    },
  },
  missions_2026_12: {
    month: '2026_12',
    missions: {
      // Stale mirror value (600s) MUST be overridden by shared_state's 2400s + 1800s!
      '2026-12-05': {
        blocks: { b1: { elapsedSec: 600, status: 'idle' } },
      },
      '2026-12-02': {
        blocks: { b1: { elapsedSec: 1200, status: 'done' } },
      },
    },
  },
  answer_log_mistakes: {
    mistakes: {
      'grammar_drill::nov30_q2': { q: 'nov30_q2 <tag>', wrongCount: 3, consecutiveOk: 0, relapseCount: 1 },
    },
  },
  model_gym_mastery: {
    state: {
      curriculumFrontier: {
        math: { bookId: 'g4-math', currentPage: 22, fastTrackedCount: 4, reinforcedCount: 1 },
      },
    },
  },
  model_gym_state: {
    outcomes: {
      mg_g_02: { d: '2026-12-04', m: 'mg_greek', q: 'mg_g_02', ok: true, ms: 9000 },
    },
  },
};

// 4a. Dry-run cross-month test (NO Resend call!)
{
  const { mockFetch, requestedDocs, resendCalls } = createMockFetch(crossMonthDocs);
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'GET',
      headers: { authorization: 'Bearer super-secret-123' },
      url: '/api/send-weekly-report?dryRun=1&date=2026-12-06',
    },
    res,
    {
      fetch: mockFetch,
      env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' },
      now: new Date('2026-12-06T18:00:00Z'),
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.dryRun, true);
  assert.equal(res.body.week, '2026-11-30_to_2026-12-06');
  assert.deepEqual(res.body.months, ['2026_11', '2026_12']);
  assert.ok(requestedDocs.includes('answer_log_2026_11'));
  assert.ok(requestedDocs.includes('answer_log_2026_12'));
  assert.ok(requestedDocs.includes('missions_2026_11'));
  assert.ok(requestedDocs.includes('missions_2026_12'));
  assert.equal(requestedDocs.some((d) => d.includes('-')), false, 'Must never request hyphenated doc IDs');
  // 2 from Nov 30 + 3 from Dec + 1 from model_gym_state (Dec 4) = 6 questions
  assert.equal(res.body.stats.totalQuestions, 6);
  assert.equal(res.body.stats.okQuestions, 5);
  // Blocks: Nov 30 (30m) + Dec 2 (20m) + Dec 5 from shared_state (40m + 30m = 70m) = 120m
  assert.equal(res.body.stats.totalBlockMin, 120);
  // Vocab: Nov 30 (15m) + Dec 5 (30m) = 45m
  assert.equal(res.body.stats.totalVocabMin, 45);
  assert.equal(resendCalls.length, 0, 'dryRun must NOT call Resend');
}

// 4b. Actual Cron run (mocked Resend) on Sunday 2026-12-06 18:00 UTC (20:00 Athens)
{
  const { mockFetch, resendCalls } = createMockFetch(crossMonthDocs);
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'GET',
      headers: { authorization: 'Bearer super-secret-123' },
      url: '/api/send-weekly-report',
    },
    res,
    {
      fetch: mockFetch,
      env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' },
      now: new Date('2026-12-06T18:00:00Z'),
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.week, '2026-11-30_to_2026-12-06');
  assert.equal(resendCalls.length, 1);
  const html = resendCalls[0].payload.html;
  assert.ok(html.includes('2026-11-30 至 2026-12-06'));
  assert.ok(html.includes('11-30 (周一)'));
  assert.ok(html.includes('30 分 (1块)'), 'Nov 30 mission from missions_2026_11.missions must appear');
  assert.ok(html.includes('70 分 (2块)'), 'Dec 5 live mission from shared_state must override stale mirror');
  assert.ok(html.includes('nov30_q2 &lt;tag&gt;'), 'Stubborn mistake HTML must be escaped');
}

// 4c. Deduplication: skip if lastSentWeekKey matches AND was already sent on Sunday itself
{
  const alreadySentSundayDocs = {
    ...crossMonthDocs,
    shared_state: {
      ...crossMonthDocs.shared_state,
      weekly_report_config: {
        recipientEmail: 'parent@example.com',
        autoSendSunday: true,
        lastSentWeekKey: '2026-11-30_to_2026-12-06',
        lastSentAt: '2026-12-06T12:00:00.000Z',
      },
    },
  };
  const { mockFetch, resendCalls } = createMockFetch(alreadySentSundayDocs);
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'GET',
      headers: { authorization: 'Bearer super-secret-123' },
      url: '/api/send-weekly-report',
    },
    res,
    {
      fetch: mockFetch,
      env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' },
      now: new Date('2026-12-06T18:00:00Z'),
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.skipped, true);
  assert.equal(resendCalls.length, 0);
}

// 4d. Saturday manual test MUST NOT suppress Sunday 20:00 final auto report
{
  const sentSaturdayDocs = {
    ...crossMonthDocs,
    shared_state: {
      ...crossMonthDocs.shared_state,
      weekly_report_config: {
        recipientEmail: 'parent@example.com',
        autoSendSunday: true,
        lastSentWeekKey: '2026-11-30_to_2026-12-06',
        lastSentAt: '2026-12-05T13:20:00.000Z',
      },
    },
  };
  const { mockFetch, resendCalls } = createMockFetch(sentSaturdayDocs);
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'GET',
      headers: { authorization: 'Bearer super-secret-123' },
      url: '/api/send-weekly-report',
    },
    res,
    {
      fetch: mockFetch,
      env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' },
      now: new Date('2026-12-06T18:00:00Z'),
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(resendCalls.length, 1);
}

// 5. 批次 4：每周邮件排除带 extra 和 fu 的英语记录，与日报/周报口径一致（7 题，首答对 5 题）
{
  const D4 = '2027-01-12';
  const emailDocs = {
    shared_state: {
      weekly_report_config: { recipientEmail: 'parent@example.com', autoSendSunday: true },
      daily_missions: {
        [D4]: {
          blocks: {
            block_school: { elapsedSec: 1800, status: 'done' },
            block_english: { elapsedSec: 900, status: 'done' },
          },
        },
      },
    },
    answer_log_2027_01: {
      month: '2027_01',
      entries: [
        { d: D4, m: 'english_b1', q: 'en-b1-01', ok: true, h: false, ms: 5000, t: 101 },
        { d: D4, m: 'english_b1', q: 'en-b1-02', ok: false, h: false, ms: 5000, t: 102 },
        { d: D4, m: 'english_b1', q: 'en-b1-02_fu', ok: true, h: false, fu: true, ms: 4000, t: 103 },
        { d: D4, m: 'english_b3', q: 'en-b3-01', ok: true, h: false, ms: 5000, t: 104 },
        { d: D4, m: 'english_b1', q: 'en-b1-skip', ok: false, h: false, s: true, ms: 0, t: 105 },
        { d: D4, m: 'english_core', q: 'ep-1-01', ok: true, h: false, extra: true, ms: 3000, t: 201 },
        { d: D4, m: 'english_core', q: 'ew-01-01#mean', ok: true, h: false, ms: 4000, t: 202 },
        { d: D4, m: 'english_core', q: 'ew-01-01#spell', ok: false, h: false, ms: 6000, t: 203 },
        { d: D4, m: 'english_core', q: 'ew-01-01#spell', ok: true, h: false, fu: true, ms: 5000, t: 204 },
        { d: D4, m: 'english_core', q: 'ec-listen-01-1', ok: true, h: false, ms: 5000, t: 205 },
        { d: D4, m: 'english_core', q: 'ec-pattern-01-1', ok: true, h: false, ms: 5000, t: 206 },
        { d: D4, m: 'english_core', q: 'ec-pattern-01-1_fu', ok: true, h: false, fu: true, ms: 4000, t: 207 },
        { d: D4, m: 'english_core', q: 'ec-speak-01-1', ok: true, h: false, extra: true, ms: 5000, t: 208 },
      ],
    },
    missions_2027_01: { month: '2027_01', missions: {} },
    answer_log_mistakes: { mistakes: {} },
    model_gym_mastery: { state: {} },
    model_gym_state: { outcomes: {} },
  };
  const { mockFetch, resendCalls } = createMockFetch(emailDocs);
  const res = makeRes();
  await handleWeeklyReportRequest(
    {
      method: 'GET',
      headers: { authorization: 'Bearer super-secret-123' },
      url: '/api/send-weekly-report?date=2027-01-17',
    },
    res,
    {
      fetch: mockFetch,
      env: { RESEND_API_KEY: 're_test', CRON_SECRET: 'super-secret-123' },
      now: new Date('2027-01-17T18:00:00Z'),
    }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(resendCalls.length, 1);
  const html = resendCalls[0].payload.html;
  // 排除 extra（2 条）和 fu（3 条）和 skip（1 条）后，总题数应为 7 题（正确率 71% = 5/7）
  assert.ok(html.includes('<strong>7</strong> 题'), `邮件总题数应为 7 题，实际片段: ${html.slice(html.indexOf('本周总览'), html.indexOf('本周总览') + 160)}`);
  assert.ok(html.includes('<strong>71%</strong>'), '邮件首答正确率应为 71% (5/7)');
  assert.ok(html.includes('英语区块四'), '邮件模块表应显示「英语区块四」');
  assert.ok(!html.includes('>english_core<'), '邮件模块表不应露出原始键 english_core');
  // 一点就透率说的是前三个区块，英语重考不算
  assert.match(html, /当场一点就透率（错后平行追问）：<strong>—<\/strong>（0\/0）/, '英语重考混进了一点就透率');
}

// 2026-12-26：拼装云端状态时漏掉 weekly_report_config，后台邮箱框永远是空的，空着保存会清掉已存邮箱
{
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../frontend/src/dbService.ts', import.meta.url), 'utf8');
  assert.match(src, /weekly_report_config: m\.weekly_report_config/);
}
console.log('✅ All 12 weekly report API security & cross-month tests passed!');
