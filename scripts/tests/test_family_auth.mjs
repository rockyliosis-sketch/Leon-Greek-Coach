#!/usr/bin/env node
/**
 * 家庭登录与接口验证回归测试（全程离线，用自造的钥匙签凭证，不碰真账号）。
 * 1) 只有自家两个账号的有效凭证能通过；伪造、过期、别家项目、陌生账号一律拦下
 * 2) 账号名单在前端、接口、数据库规则三处一致；前后端开关一致；代码里没有旧密码
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFamilyAccess, FAMILY_EMAILS, LOGIN_REQUIRED, verifyFamilyToken } from '../../api/_auth.mjs';
import translate from '../../api/translate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const good = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const evil = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
let keyFetches = 0;
const fetchImpl = async () => {
  keyFetches += 1;
  return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=3600' } });
};
const now = Math.floor(Date.now() / 1000);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const make = (claims = {}, header = {}, key = good.privateKey) => {
  const body = `${b64({ alg: 'RS256', kid: 'k1', ...header })}.${b64({
    aud: 'leon-greek-coach', iss: 'https://securetoken.google.com/leon-greek-coach',
    sub: 'u1', iat: now - 10, exp: now + 3600, email: FAMILY_EMAILS[0], ...claims,
  })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
};
const verify = (t) => verifyFamilyToken(t, { fetchImpl });

for (const email of FAMILY_EMAILS) assert.equal(await verify(make({ email })), email);
assert.equal(keyFetches, 1, 'Google 公钥要缓存');
const bad = {
  '空': '', '乱写': 'a.b.c', '过期': make({ exp: now - 1 }), '别家项目': make({ aud: 'other' }),
  '签发方不对': make({ iss: 'https://evil.example' }), '陌生账号': make({ email: 'x@example.com' }),
  '没有邮箱': make({ email: undefined }), '没有 sub': make({ sub: '' }), '未来签发': make({ iat: now + 999 }),
  '别人的钥匙': make({}, {}, evil.privateKey), '未知钥匙编号': make({}, { kid: 'k2' }),
  '声明不签名': make({}, { alg: 'none' }), '对称算法': make({}, { alg: 'HS256' }),
};
for (const [name, t] of Object.entries(bad)) assert.equal(await verify(t), null, `应拦下：${name}`);
const [h, , s] = make().split('.');
assert.equal(await verify(`${h}.${make({ sub: 'changed' }).split('.')[1]}.${s}`), null, '改过内容的凭证应拦下');

const req = (t) => ({ headers: t ? { authorization: `Bearer ${t}` } : {} });
const on = { required: true, fetchImpl };
assert.equal(await checkFamilyAccess(req(make()), on), null);
assert.equal((await checkFamilyAccess(req(), on)).status, 401);
assert.equal((await checkFamilyAccess(req(bad['陌生账号']), on)).status, 401);
assert.equal(await checkFamilyAccess(req(), { required: false }), null, '过渡期不拦没登录的设备');
const down = await checkFamilyAccess(req(make({}, { kid: 'k3' })), { required: true, fetchImpl: async () => new Response('', { status: 500 }) });
assert.equal(down.status, 503, '读不到 Google 公钥时不放行');

// 真接口：开关打开后，没登录的请求到不了 Gemini
const res = { setHeader() {}, end(b) { this.body = b; } };
await translate({ method: 'POST', headers: {}, body: { words: [] } }, res);
assert.equal(res.statusCode, LOGIN_REQUIRED ? 401 : process.env.GEMINI_API_KEY ? 400 : 503);

const client = read('frontend/src/lib/familyAuth.ts');
const rules = fs.existsSync(path.join(root, 'firestore.locked.rules')) ? read('firestore.locked.rules') : read('firestore.rules');
for (const e of FAMILY_EMAILS) {
  assert.ok(client.includes(`'${e}'`), `前端缺账号 ${e}`);
  assert.ok(rules.includes(`'${e}'`), `规则缺账号 ${e}`);
}
assert.ok(client.includes(`LOGIN_REQUIRED = ${LOGIN_REQUIRED};`), '前后端 LOGIN_REQUIRED 必须一起改');
for (const f of ['api/translate.mjs', 'api/textbook-assist.mjs']) {
  assert.match(read(f), /const denied = await checkFamilyAccess\(req\);/, `${f} 没有验证登录`);
}
assert.doesNotMatch(read('frontend/src/pages/admin/AdminLogin.tsx') + read('frontend/src/App.tsx'), /123456|admin123|setItem\('leon_admin_auth'/);
console.log('✅ 家庭登录：凭证校验、接口拦截、三处名单一致，全部通过');
