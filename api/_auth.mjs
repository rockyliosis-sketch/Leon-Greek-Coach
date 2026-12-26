/**
 * 核对 Firebase 登录凭证，只放行自家两个账号。文件名以下划线开头，Vercel 不会把它当成公开接口。
 * 校验项按 Firebase 官方文档「用第三方 JWT 库验证 ID 令牌」：RS256 签名、aud、iss、exp、iat、sub。
 */
import crypto from 'node:crypto';

const PROJECT_ID = 'leon-greek-coach';
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
export const FAMILY_EMAILS = [
  'child@leon-greek-coach.firebaseapp.com',
  'parent@leon-greek-coach.firebaseapp.com',
];

/** 与 frontend/src/lib/familyAuth.ts 的同名开关一起改：两台设备都登录成功后才改成 true */
export const LOGIN_REQUIRED = false;

let keyCache = { keys: [], expiresAt: 0 };

async function getSigningKey(kid, fetchImpl, nowMs) {
  if (nowMs >= keyCache.expiresAt || !keyCache.keys.some((k) => k.kid === kid)) {
    const resp = await fetchImpl(JWK_URL);
    if (!resp.ok) throw new Error(`Google 公钥读取失败 (${resp.status})`);
    const maxAge = Number(/max-age=(\d+)/.exec(resp.headers.get('cache-control') || '')?.[1]) || 300;
    keyCache = { keys: (await resp.json()).keys || [], expiresAt: nowMs + maxAge * 1000 };
  }
  return keyCache.keys.find((k) => k.kid === kid) || null;
}

const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/** 凭证有效且属于自家账号时返回邮箱，否则返回 null。读不到 Google 公钥时抛错 */
export async function verifyFamilyToken(token, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  let header;
  let claims;
  try {
    header = decodePart(parts[0]);
    claims = decodePart(parts[1]);
  } catch {
    return null;
  }
  const now = Math.floor(nowMs / 1000);
  if (
    header?.alg !== 'RS256' ||
    !header.kid ||
    claims?.aud !== PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
    !(claims.exp > now) ||
    !(claims.iat <= now + 60) ||
    !claims.sub ||
    !FAMILY_EMAILS.includes(claims.email)
  ) {
    return null;
  }
  const jwk = await getSigningKey(header.kid, fetchImpl, nowMs);
  if (!jwk) return null;
  const valid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    crypto.createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(parts[2], 'base64url')
  );
  return valid ? claims.email : null;
}

/** 放行返回 null；不放行返回 { status, body } */
export async function checkFamilyAccess(req, { required = LOGIN_REQUIRED, ...deps } = {}) {
  if (!required) return null;
  const token = /^Bearer (.+)$/i.exec(String(req?.headers?.authorization || ''))?.[1];
  try {
    if (token && (await verifyFamilyToken(token.trim(), deps))) return null;
  } catch {
    return { status: 503, body: { error: '暂时无法确认登录状态，请稍后再试。', code: 'AUTH_UNAVAILABLE' } };
  }
  return { status: 401, body: { error: '请先登录这台设备，再使用智能助教。', code: 'LOGIN_REQUIRED' } };
}
