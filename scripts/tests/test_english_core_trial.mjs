#!/usr/bin/env node
/**
 * 英语区块四 · iPad 试用版安全与端到端测试：
 *   1. 验证编译产物已替换为假登录、假数据库，不含真实 Firebase Auth/Firestore 端点；
 *   2. 验证临时自签 HTTPS 证书仅存在于系统临时目录，且包含 localhost/127.0.0.1 SAN；
 *   3. 验证所有回应均带 CSP（connect-src 'self' https://firebasestorage.googleapis.com），所有 /api/* 均回 503；
 *   4. 在无头 Chrome 中：
 *      - 验证顶部常驻「试用版，不记成绩」横幅；
 *      - 故意向 firestore.googleapis.com 发起原生 fetch，验证被浏览器 CSP 拦下并触发 securitypolicyviolation；
 *      - 完整走通摸底 + 第 1 周第 1 课（含新词、听力、假麦克风跟读、拼写）；
 *      - 验证 ?day=2 直达第 2 课、?day=check 直达第 1 周周测。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startTrialServer, TRIAL_CSP, getAthensTodayStr } from '../english_core/trial_server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const CORE_BANK = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'frontend/public/question_banks/english_core.json'), 'utf8')
);
const WORDS_BY_ID = new Map(CORE_BANK.words.map((w) => [w.id, w]));
const ITEMS_BY_ID = new Map(CORE_BANK.items.map((q) => [q.id, q]));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const root = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const dirs = fs.existsSync(root)
    ? fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
    : [];
  const app = 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  return [
    ...dirs.flatMap((d) => ['chrome-mac-arm64', 'chrome-mac'].map((a) => path.join(root, d, a, app))),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));
}

function httpsReq(urlStr, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        rejectUnauthorized: false,
        headers: body ? { 'content-type': 'application/json' } : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const chromePath = findChrome();
if (!chromePath) {
  console.error('❌ 这台电脑没有可用的 Chrome，试用版浏览器测试未运行');
  process.exit(2);
}

let srv = await startTrialServer({ port: 0, host: '127.0.0.1', quiet: true });
const chromeProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-trial-chrome-'));
let chrome = null;

try {
  // ── 1. 验证证书位置与 SAN（绝不在仓库目录内） ──
  assert.ok(!srv.certPath.startsWith(REPO_ROOT), '自签证书不能生成在仓库目录内');
  assert.ok(!srv.keyPath.startsWith(REPO_ROOT), '自签私钥不能生成在仓库目录内');
  assert.ok(fs.existsSync(srv.certPath) && fs.existsSync(srv.keyPath), '临时证书文件不存在');
  const certText = execFileSync('openssl', ['x509', '-in', srv.certPath, '-noout', '-text'], { encoding: 'utf8' });
  assert.ok(certText.includes('DNS:localhost'), '证书缺少 DNS:localhost SAN');
  assert.ok(certText.includes('IP Address:127.0.0.1'), '证书缺少 IP:127.0.0.1 SAN');

  // ── 2. 验证编译产物中的登录和数据库都是假的 ──
  const assetsDir = path.join(srv.distDir, 'assets');
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.length > 0, '未找到编译产物 JS');
  const allJs = jsFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n');
  assert.ok(allJs.includes('__trialFakeAuth') && allJs.includes('trial-fake-token'), '编译产物未替换假登录');
  assert.ok(allJs.includes('__trialFakeFirestore') && allJs.includes('/__fs/op?mode='), '编译产物未替换假数据库');
  for (const forbidden of [
    'identitytoolkit.googleapis.com',
    'securetoken.googleapis.com',
    'firebaseinstallations.googleapis.com',
    'google.firestore.v1.Firestore',
  ]) {
    assert.ok(!allJs.includes(forbidden), `编译产物不应包含真实 Firebase SDK 地址：${forbidden}`);
  }

  // ── 3. 验证所有回应均带 CSP，且 /api/* 一律返回 503 ──
  const checkPaths = [
    ['GET', '/', 200],
    ['GET', '/?day=2', 200],
    ['GET', '/?day=check', 200],
    ['GET', '/question_banks/english_core.json', 200],
    ['GET', '/__fs/get?mode=default&id=shared_state', 200],
    ['GET', '/api/textbook-assist', 503],
    ['POST', '/api/textbook-assist', 503],
    ['POST', '/api/translate', 503],
    ['GET', '/api/send-weekly-report', 503],
    ['GET', '/does-not-exist.png', 404],
  ];
  for (const [method, p, expectedStatus] of checkPaths) {
    const r = await httpsReq(`${srv.localUrl}${p}`, method, method === 'POST' ? '{}' : null);
    assert.equal(r.status, expectedStatus, `${method} ${p} 状态码应为 ${expectedStatus}，实际 ${r.status}`);
    assert.equal(
      r.headers['content-security-policy'],
      TRIAL_CSP,
      `${method} ${p} 缺少或错误的 CSP 头：${r.headers['content-security-policy']}`
    );
  }

  // ── 4. 无头 Chrome 端到端 + CSP 真实拦网测试 ──
  chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${chromeProfileDir}`,
      '--no-first-run',
      '--ignore-certificate-errors',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1180,820',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  const devtools = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome 启动超时')), 20000);
    chrome.stderr.on('data', (d) => {
      buf += d.toString();
      const m = buf.match(/ws:\/\/(127\.0\.0\.1:\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(`http://${m[1]}`);
      }
    });
  });

  const target = await (await fetch(`${devtools}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });

  let msgId = 0;
  const pending = new Map();
  const runtimeErrors = [];
  const firestoreNetEvents = [];
  ws.onmessage = (ev) => {
    const d = JSON.parse(ev.data);
    if (d.id) {
      pending.get(d.id)?.(d);
      pending.delete(d.id);
    }
    if (d.method === 'Runtime.exceptionThrown') {
      runtimeErrors.push(d.params.exceptionDetails?.exception?.description || 'unknown exception');
    }
    if (d.method === 'Network.responseReceived' && String(d.params.response?.url || '').includes('firestore.googleapis.com')) {
      firestoreNetEvents.push(`response:${d.params.response.status}`);
    }
    if (d.method === 'Network.loadingFailed' && d.params.blockedReason === 'csp') {
      firestoreNetEvents.push(`blocked:${d.params.blockedReason}`);
    }
  };
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++msgId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP 超时：${method}`));
      }, 15000);
      pending.set(id, (resp) => {
        clearTimeout(timer);
        resolve(resp);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJs = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails));
    }
    return r.result?.result?.value;
  };
  const waitFor = async (fnExpr, label, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await evalJs(fnExpr);
      if (val) return val;
      await sleep(120);
    }
    const diag = await evalJs(`document.body?.innerText?.slice(0, 300) || ''`);
    throw new Error(`等待超时（${label}），当前页面：${diag}`);
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });

  // 4a. 打开默认页：检查顶部横幅、原生 fetch、故意连 firestore.googleapis.com 被 CSP 拦下、/api/ 回 503
  await cdp('Page.navigate', { url: `${srv.localUrl}/` });
  await waitFor(`Boolean(document.querySelector('[data-english-block-card="true"]'))`, '首页区块四卡片');
  const bannerText = await evalJs(`document.querySelector('[data-trial-banner="true"]')?.textContent || ''`);
  assert.ok(bannerText.includes('试用版，不记成绩'), `顶部横幅文案不对：${bannerText}`);

  const cspCheck = await evalJs(`(async () => {
    const isNativeFetch = String(window.fetch).includes('[native code]');
    const violations = [];
    const onViol = (e) => violations.push({
      effectiveDirective: e.effectiveDirective || e.violatedDirective,
      blockedURI: e.blockedURI,
      originalPolicy: e.originalPolicy,
    });
    window.addEventListener('securitypolicyviolation', onViol);
    let fetchError = '';
    try {
      await window.fetch('https://firestore.googleapis.com/v1/projects/leon-greek-coach/databases/(default)/documents/leon_greek_coach/shared_state');
    } catch (err) {
      fetchError = String(err);
    }
    await new Promise((r) => setTimeout(r, 150));
    window.removeEventListener('securitypolicyviolation', onViol);
    const apiResp = await window.fetch('/api/textbook-assist', { method: 'POST', body: '{}' });
    return { isNativeFetch, fetchError, violations, apiStatus: apiResp.status };
  })()`);
  assert.equal(cspCheck.isNativeFetch, true, 'window.fetch 被篡改，无法证明是浏览器 CSP 拦下');
  assert.ok(cspCheck.fetchError.length > 0, '发往 firestore.googleapis.com 的请求竟然没有失败');
  assert.ok(
    cspCheck.violations.some((v) => String(v.effectiveDirective).includes('connect-src') && String(v.blockedURI).includes('firestore.googleapis.com')),
    `未收到浏览器 CSP connect-src 拦截事件：${JSON.stringify(cspCheck.violations)}`
  );
  assert.ok(
    !firestoreNetEvents.some((x) => x.startsWith('response:')),
    `不应该收到任何来自 firestore.googleapis.com 的网络回应：${JSON.stringify(firestoreNetEvents)}`
  );
  assert.equal(cspCheck.apiStatus, 503, `浏览器内调用 /api/textbook-assist 应返回 503，实际 ${cspCheck.apiStatus}`);

  // 4b. 点进区块四 → 先点「开始计时」→ 走完摸底（点 6 次「不会」，停在第 1 周）→ 完整走完第 1 课
  await evalJs(`document.querySelector('[data-open-english-block="true"]').click()`);
  await waitFor(`document.querySelector('[data-english-core="placement-intro"]') !== null`, '摸底欢迎页');
  await evalJs(`document.querySelector('[data-english-timer-toggle="true"]').click()`);
  await sleep(150);
  await evalJs(`Array.from(document.querySelectorAll('[data-english-core="placement-intro"] button')).find(b => b.textContent.trim() === '开始').click()`);
  await waitFor(`document.querySelector('[data-english-core="placement"]') !== null`, '摸底第 1 题');

  for (let i = 0; i < 6; i++) {
    await waitFor(`document.querySelector('[data-placement-dunno="true"]') !== null`, `摸底第 ${i + 1} 题`);
    await evalJs(`document.querySelector('[data-placement-dunno="true"]').click()`);
    await sleep(100);
  }
  await waitFor(`document.querySelector('[data-english-core="start"]') !== null`, '摸底完成后的开课页');
  const startText = await evalJs(`document.querySelector('[data-english-core="start"]').textContent`);
  assert.ok(startText.includes('从第 1 周开始'), `摸底结果应显示从第 1 周开始，实际：${startText}`);
  await evalJs(`document.querySelector('[data-core-start="true"]').click()`);

  const typeInto = (sel, value) => evalJs(`(() => {
    const inp = document.querySelector(${JSON.stringify(sel)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, ${JSON.stringify(value)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const shot = async (name) => {
    if (!process.env.SHOT_DIR) return;
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.SHOT_DIR, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  };

  // 单词默写拼错 → 停在「照着拼」→ 刷新后还在 → 照着拼对才往下走 → 隔几个词再考
  const wordAt = () => evalJs(`(() => { const e = document.querySelector('[data-english-core]'); return { mode: e?.getAttribute('data-english-core'), kind: e?.getAttribute('data-slot-kind') || '', id: e?.getAttribute('data-word-id') || '' }; })()`);
  const answerWordOnce = async (value) => {
    await typeInto('[data-english-core] input', value);
    await evalJs(`document.querySelector('[data-core-submit="true"]').click()`);
  };
  const passMeans = async () => {
    for (let i = 0; i < 12; i++) {
      const w = await wordAt();
      if (w.kind === 'word_spell') return w.id;
      if (w.mode === 'ask') {
        const zh = WORDS_BY_ID.get(w.id).zh;
        await evalJs(`Array.from(document.querySelectorAll('[data-english-core] button')).find((b) => b.textContent.trim().endsWith(${JSON.stringify(zh)})).click()`);
        await evalJs(`document.querySelector('[data-core-submit="true"]').click()`);
        await waitFor(`document.querySelector('[data-english-core="ok"]') !== null`, '认意思');
      }
      await evalJs(`document.querySelector('[data-core-next="true"]')?.click()`);
      await sleep(80);
    }
    throw new Error('没有走到默写');
  };
  const checkWrongWordCannotBeDodged = async () => {
    await waitFor(`document.querySelector('[data-english-core="ask"]') !== null`, '第 1 个词');
    await shot('01_新词');
    const id = await passMeans();
    const en = WORDS_BY_ID.get(id).en;
    await shot('02_默写');
    assert.ok(!(await evalJs(`document.querySelector('[data-english-core]').innerText`)).toLowerCase().split(/[^a-z]+/).includes(en), '默写页露出了答案');
    await answerWordOnce('zzz');
    await waitFor(`document.querySelector('[data-english-core="word-fix"]') !== null`, '照着拼页面');
    await shot('03_拼错后照着拼');
    await sleep(400);
    await cdp('Page.reload');
    await waitFor(`document.querySelector('[data-english-core="word-fix"]')?.getAttribute('data-word-id') === ${JSON.stringify(id)}`, '刷新后仍停在照着拼');
    await typeInto('[data-word-fix-input="true"]', `${en}\\`); // 误带一个反斜杠也算对
    await evalJs(`document.querySelector('[data-word-fix-submit="true"]').click()`);
    await waitFor(`document.querySelector('[data-english-core="ask"]') !== null`, '照着拼完往下走');
    assert.notEqual((await wordAt()).id, id, '刚照着拼完就考同一个词');
  };

  const sentenceChecked = new Set();
  const solveCurrentCourse = async (labelPrefix) => {
    let solved = 0;
    let sawSpeak = false;
    let sawWrite = false;
    for (let step = 0; step < 150; step++) {
      const state = await waitFor(
        `(() => {
          const el = document.querySelector('[data-english-core]');
          if (!el) return null;
          return {
            mode: el.getAttribute('data-english-core'),
            slotKind: el.getAttribute('data-slot-kind') || '',
            wordId: el.getAttribute('data-word-id') || '',
            itemId: el.getAttribute('data-item-id') || '',
            variant: el.getAttribute('data-item-variant') === '1',
          };
        })()`,
        `${labelPrefix} 第 ${step + 1} 步`
      );
      if (state.mode === 'done') break;
      if (state.mode === 'ok') {
        await evalJs(`document.querySelector('[data-core-next="true"]')?.click()`);
        await sleep(100);
        continue;
      }

      if (state.wordId) {
        const w = WORDS_BY_ID.get(state.wordId);
        assert.ok(w, `找不到单词 ${state.wordId}`);
        if (state.slotKind === 'word_spell') {
          await evalJs(`(() => {
            const inp = document.querySelector('[data-english-core] input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(inp, ${JSON.stringify(w.en)});
            inp.dispatchEvent(new Event('input', { bubbles: true }));
          })()`);
        } else {
          const ans = state.slotKind === 'word_hear' ? w.en : w.zh;
          const clicked = await evalJs(`(() => {
            const btns = Array.from(document.querySelectorAll('[data-english-core] button'));
            const hit = btns.find((b) => b.textContent.trim().endsWith(${JSON.stringify(ans)}) || b.textContent.trim() === ${JSON.stringify(ans)});
            if (hit) { hit.click(); return true; }
            return false;
          })()`);
          assert.equal(clicked, true, `未找到单词选项：${ans}`);
        }
        await evalJs(`document.querySelector('[data-core-submit="true"]').click()`);
        await waitFor(`document.querySelector('[data-english-core="ok"]') !== null`, `单词 ${w.en} 提交结果`);
        await evalJs(`document.querySelector('[data-core-next="true"]').click()`);
        solved += 1;
      } else if (/^es-/.test(state.itemId)) {
        const kind = state.slotKind;
        const ex = WORDS_BY_ID.get(state.itemId.replace(/^es-(order|dict)-/, 'ew-')).ex;
        const plain = ex.split(/\s+/).map((x) => x.replace(/[.,!?]/g, ''));
        const answer = async (words) => {
          if (kind === 'dict') await typeInto('[data-dict-input="true"]', words.join(' '));
          else for (const w of words) {
            assert.equal(await evalJs(`(() => { const b = Array.from(document.querySelectorAll('[data-tile]')).find((x) => x.textContent.trim() === ${JSON.stringify(w)}); b?.click(); return Boolean(b); })()`), true, `${state.itemId} 没有词块 ${w}`);
            await sleep(15);
          }
          await evalJs(`document.querySelector('[data-core-submit="true"]').click()`);
        };
        // 每种第一次遇到时，先故意写错两次：不能过，第二次才给原句，刷新后还停在这题
        if (!sentenceChecked.has(kind)) {
          sentenceChecked.add(kind);
          await shot(`05_${kind}`);
          assert.ok(!(await evalJs(`document.querySelector('[data-english-core]').innerText`)).includes(ex), `${kind} 题目露出原句`);
          const wrongWords = kind === 'order' ? [...plain].reverse() : plain.map(() => 'zzz');
          for (const n of [1, 2]) {
            await answer(wrongWords);
            await waitFor(`document.querySelector('[data-english-core="wrong"]') !== null && Boolean(document.querySelector('[data-sentence-answer="true"]')) === ${n === 2}`, `${kind} 第 ${n} 次写错`);
            await sleep(120);
          }
          await shot(`06_${kind}_写错两次`);
          await sleep(400);
          await cdp('Page.reload');
          await waitFor(`document.querySelector('[data-english-core="wrong"]')?.getAttribute('data-item-id') === ${JSON.stringify(state.itemId)}`, `${kind} 刷新后还停在这题`);
        }
        await answer(plain);
        await waitFor(`document.querySelector('[data-english-core="ok"]') !== null`, `${state.itemId} 提交结果`);
        await evalJs(`document.querySelector('[data-core-next="true"]').click()`);
        solved += 1;
      } else if (state.itemId) {
        const base = ITEMS_BY_ID.get(state.itemId);
        const item = state.variant ? { ...base, ...base.followUp } : base;
        assert.ok(item, `找不到题目 ${state.itemId}`);
        if (state.slotKind === 'speak') {
          sawSpeak = true;
          await evalJs(`Array.from(document.querySelectorAll('[data-english-core] button')).find(b => b.textContent.includes('开始录音')).click()`);
          await waitFor(`document.querySelector('[data-speak="rec"]') !== null`, '进入录音中');
          await sleep(1600);
          await evalJs(`Array.from(document.querySelectorAll('[data-english-core] button')).find(b => b.textContent.includes('说完了')).click()`);
          await waitFor(`(() => { const b = document.querySelector('[data-speak-next="true"]'); return b && !b.disabled; })()`, '跟读录到声音', 10000);
          // 光录到声音不能过：空着点一次要被拦下，写出句子里的词才放行
          await evalJs(`document.querySelector('[data-speak-next="true"]').click()`);
          await waitFor(`document.querySelector('[data-english-core] [role="alert"]') !== null`, '跟读没写词要被拦下');
          const key = item.expectedAnswer.match(/[A-Za-z']+/g).reduce((a, b) => (b.length > a.length ? b : a), '');
          assert.ok(!(await evalJs(`document.querySelector('[data-speak-sentence="true"]').textContent`)).includes(key), '要写的词没有挖空');
          await typeInto('[data-speak-key="true"]', key);
          await evalJs(`document.querySelector('[data-speak-next="true"]').click()`);
          solved += 1;
        } else if (state.slotKind === 'write') {
          sawWrite = true;
          await evalJs(`(() => {
            const ta = document.querySelector('[data-english-core] textarea, [data-english-core] input');
            const proto = ta.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
            setter.call(ta, ${JSON.stringify(item.expectedAnswer || 'My friend is happy.')});
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          })()`);
          await evalJs(`document.querySelector('[data-core-submit="true"]').click()`);
          // 试用版 /api/textbook-assist 返回 503，写句应无阻塞允许「先存下」或直接进入下一步
          await waitFor(`Boolean(document.querySelector('[data-core-next="true"]') || Array.from(document.querySelectorAll('[data-english-core] button')).find(b => b.textContent.includes('先存下')))`, '写句 503 兜底按钮');
          assert.equal(await evalJs(`(() => {
            const named = document.querySelector('[data-english-core] [role="alert"]')?.textContent.match(/「(.+?)」/)?.[1];
            return Boolean(named) && Array.from(document.querySelectorAll('[data-english-core] button')).some((b) => b.textContent.trim() === named);
          })()`), true, '写句没回应时，提示里让点的按钮在页面上找不到');
          await evalJs(`(() => {
            const saveBtn = Array.from(document.querySelectorAll('[data-english-core] button')).find(b => b.textContent.includes('先存下'));
            if (saveBtn) saveBtn.click();
            else document.querySelector('[data-core-next="true"]')?.click();
          })()`);
          solved += 1;
        } else {
          const ans = item.options[item.answerIndex];
          const clicked = await evalJs(`(() => {
            const btns = Array.from(document.querySelectorAll('[data-english-core] button'));
            const hit = btns.find((b) => b.textContent.trim().endsWith(${JSON.stringify(ans)}) || b.textContent.trim() === ${JSON.stringify(ans)});
            if (hit) { hit.click(); return true; }
            return false;
          })()`);
          assert.equal(clicked, true, `未找到题目 ${item.id} 选项：${ans}`);
          await evalJs(`document.querySelector('[data-core-submit="true"]').click()`);
          await waitFor(`document.querySelector('[data-english-core="ok"]') !== null`, `题目 ${item.id} 提交结果`);
          await evalJs(`document.querySelector('[data-core-next="true"]').click()`);
          solved += 1;
        }
      }
      await sleep(80);
    }
    await waitFor(`document.querySelector('[data-english-core="done"]') !== null`, `${labelPrefix} 完成页`);
    await shot(`09_${labelPrefix}完成`);
    return { solved, sawSpeak, sawWrite };
  };

  await checkWrongWordCannotBeDodged();
  const day1Res = await solveCurrentCourse('第 1 课');
  assert.ok(day1Res.solved >= 9, `第 1 课完成的格子数过少：${day1Res.solved}`);
  const savedCore = srv.stores.get('default')?.docs?.model_gym_mastery?.state?.englishCore;
  assert.equal(savedCore?.placed, getAthensTodayStr(), '内存假数据库未保存摸底日期');
  assert.equal(savedCore?.days?.[getAthensTodayStr()]?.done, 1, '内存假数据库未保存第 1 课完成');

  // 4c. 验证 ?day=2 直接跳到第 1 周第 2 课（无需摸底），并完整走完含假麦克风跟读与 503 写句兜底
  await cdp('Page.navigate', { url: `${srv.localUrl}/?day=2` });
  await waitFor(`Boolean(document.querySelector('[data-open-english-block="true"]'))`, '?day=2 首页');
  const d2Banner = await evalJs(`document.querySelector('[data-trial-banner="true"]')?.textContent || ''`);
  assert.ok(d2Banner.includes('试用版，不记成绩') && d2Banner.includes('第 2 课'), `?day=2 横幅不对：${d2Banner}`);
  await evalJs(`document.querySelector('[data-open-english-block="true"]').click()`);
  await waitFor(`document.querySelector('[data-english-core="start"]') !== null`, '?day=2 开课页');
  await evalJs(`document.querySelector('[data-english-timer-toggle="true"]').click()`);
  await sleep(120);
  const d2Start = await evalJs(`document.querySelector('[data-english-core="start"]').textContent`);
  assert.ok(d2Start.includes('第 1 周 · 第 2 课'), `?day=2 未跳到第 2 课：${d2Start}`);
  await evalJs(`document.querySelector('[data-core-start="true"]').click()`);
  const day2Res = await solveCurrentCourse('第 2 课');
  assert.equal(day2Res.sawSpeak, true, '?day=2 未出现跟读题');
  assert.equal(day2Res.sawWrite, true, '?day=2 未出现写句题');
  await waitFor(`document.querySelector('[data-english-block-page="true"]')?.getAttribute('data-english-block-done') === '1'`, '?day=2 区块四完成状态');
  // 日报要列出区块四每一部分做了几题；设了 SHOT_DIR 时把日报页面和导出的 PNG 存下来看
  await evalJs(`(() => { window.__png = null; const old = URL.createObjectURL; URL.createObjectURL = (b) => { if (b.type === 'image/png') { const r = new FileReader(); r.onload = () => { window.__png = r.result; }; r.readAsDataURL(b); } return old.call(URL, b); }; Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('返回首页')).click(); })()`);
  await waitFor(`document.querySelector('[data-report-english-block="true"]') !== null`, '日报里的区块四');
  const reportText = await evalJs(`document.querySelector('[data-report-english-block="true"]').innerText`);
  for (const x of ['单词', '连词成句', '听写句子', '听力', '句型', '跟读']) assert.ok(reportText.includes(x), `日报没写${x}：${reportText}`);
  assert.ok(!(await evalJs(`document.querySelector('[data-english-block-card="true"]').innerText`)).includes('选做'), '首页还写着选做');
  if (process.env.SHOT_DIR) {
    await evalJs(`document.querySelector('[data-english-block-card="true"]').scrollIntoView({ block: 'center' })`);
    await sleep(300);
    await shot('10_首页区块四');
    await evalJs(`document.querySelector('[data-report-english-block="true"]').scrollIntoView({ block: 'center' })`);
    await sleep(300);
    await shot('11_日报区块四');
    await evalJs(`Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('导出高清 PNG 日报')).click()`);
    const png = await waitFor(`window.__png`, '导出 PNG', 20000);
    fs.writeFileSync(path.join(process.env.SHOT_DIR, '12_导出日报.png'), Buffer.from(png.split(',')[1], 'base64'));
  }

  // 4d. 验证 ?day=check 直接跳到第 1 周周测
  await cdp('Page.navigate', { url: `${srv.localUrl}/?day=check` });
  await waitFor(`Boolean(document.querySelector('[data-open-english-block="true"]'))`, '?day=check 首页');
  const ckBanner = await evalJs(`document.querySelector('[data-trial-banner="true"]')?.textContent || ''`);
  assert.ok(ckBanner.includes('试用版，不记成绩') && ckBanner.includes('周测'), `?day=check 横幅不对：${ckBanner}`);
  await evalJs(`document.querySelector('[data-open-english-block="true"]').click()`);
  await waitFor(`document.querySelector('[data-english-core="start"]') !== null`, '?day=check 开课页');
  await evalJs(`document.querySelector('[data-english-timer-toggle="true"]').click()`);
  await sleep(120);
  const ckStart = await evalJs(`document.querySelector('[data-english-core="start"]').textContent`);
  assert.ok(ckStart.includes('第 1 周 · 周测'), `?day=check 未跳到周测：${ckStart}`);
  await evalJs(`document.querySelector('[data-core-start="true"]').click()`);
  await waitFor(`document.querySelector('[data-english-core="ask"]') !== null`, '?day=check 第 1 题');

  // 4e. 关掉再启动：iPad 还连着（含只连上、没发请求的连接）也要马上关掉；重启后从头开始，不留上次的进度
  const idle = tls.connect({ port: srv.port, host: '127.0.0.1', rejectUnauthorized: false });
  idle.on('error', () => {});
  await new Promise((r) => idle.once('secureConnect', r));
  await cdp('Page.navigate', { url: `${srv.localUrl}/?day=2` });
  await waitFor(`(document.querySelector('[data-english-core]')?.textContent || document.querySelector('[data-english-block-card="true"]')?.textContent || '').includes('完成')`, '重启前第 2 课应为已完成');
  const closed = await Promise.race([srv.close().then(() => true), sleep(3000).then(() => false)]);
  idle.destroy();
  assert.equal(closed, true, 'iPad 还开着页面时，试用版 3 秒内关不掉');
  srv = await startTrialServer({ port: srv.port, host: '127.0.0.1', quiet: true });
  await cdp('Page.navigate', { url: `${srv.localUrl}/?day=2` });
  await waitFor(`Boolean(document.querySelector('[data-open-english-block="true"], [data-english-core]'))`, '重启后的页面');
  await sleep(2500);
  await evalJs(`document.querySelector('[data-open-english-block="true"]')?.click()`);
  await waitFor(`(document.querySelector('[data-english-core]')?.getAttribute('data-english-core') || 'loading') !== 'loading'`, '重启后的英语页');
  assert.equal(await evalJs(`document.querySelector('[data-english-core]').getAttribute('data-english-core')`), 'start', '重启后还留着上次做完的进度');

  assert.equal(runtimeErrors.length, 0, `页面存在未捕获异常：${runtimeErrors.join(' | ')}`);
  ws.close();
  console.log(`✅ 英语区块四 iPad 试用版测试全部通过（含假登录/假库校验、全回应 CSP、/api 503、firestore.googleapis.com 浏览器拦截、摸底+第 1 课 ${day1Res.solved} 格、?day=2 ${day2Res.solved} 格含跟读与写句、?day=check）`);
} finally {
  if (chrome) {
    chrome.kill();
    await new Promise((r) => chrome.once('exit', r)).catch(() => {});
  }
  await srv.close();
  assert.equal(fs.existsSync(srv.tmpDir), false, '关闭试用版后临时目录与证书未清理干净');
  try {
    fs.rmSync(chromeProfileDir, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    // 临时目录系统会自动回收
  }
}
