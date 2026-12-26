/**
 * 家庭登录：只有「孩子」和「家长」两个固定账号，密码由家长在 Firebase 后台设定，不进代码。
 * 账号名出现在公开代码里没关系，它们不是真实邮箱，没有密码登不进去。
 * 同一份名单还写在 firestore.rules 和 api/_auth.mjs，test_family_auth.mjs 会核对三处一致。
 */
import { useSyncExternalStore } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from '../firebase';

export const FAMILY_ACCOUNTS = {
  child: 'child@leon-greek-coach.firebaseapp.com',
  parent: 'parent@leon-greek-coach.firebaseapp.com',
} as const;

/**
 * false：没登录只在页面顶部提醒，照常能用。
 * true：没登录就挡住页面，防止孩子做了题却存不进云端。
 * 2026-12-26 两台设备登录后改为 true。要放开数据库时，先换回旧规则，再改回 false。
 */
export const LOGIN_REQUIRED = true;

export type FamilyRole = 'loading' | 'none' | 'child' | 'parent';

export const roleFromEmail = (email?: string | null): FamilyRole => {
  if (email === FAMILY_ACCOUNTS.parent) return 'parent';
  if (email === FAMILY_ACCOUNTS.child) return 'child';
  return 'none';
};

let currentRole: FamilyRole = 'loading';
const listeners = new Set<() => void>();
onAuthStateChanged(auth, (user) => {
  currentRole = roleFromEmail(user?.email);
  listeners.forEach((fn) => fn());
});

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const useFamilyRole = (): FamilyRole => useSyncExternalStore(subscribe, () => currentRole);

export const loginErrorZh = (code: string): string => {
  if (/invalid-credential|wrong-password|user-not-found/.test(code)) return '密码不对，请再试一次。';
  if (code.includes('too-many-requests')) return '试错次数太多，请过几分钟再试。';
  if (code.includes('network-request-failed')) return '网络连不上，请检查网络后再试。';
  return `登录没有成功（${code || '未知错误'}）。`;
};

/** 登录成功返回 null，失败返回中文原因 */
export const signInFamily = async (role: 'child' | 'parent', password: string): Promise<string | null> => {
  try {
    await signInWithEmailAndPassword(auth, FAMILY_ACCOUNTS[role], password);
    return null;
  } catch (err) {
    return loginErrorZh(String((err as { code?: string })?.code || ''));
  }
};

export const signOutDevice = () => signOut(auth);

/** 调用自家 AI 接口：带上登录凭证。凭证 4 秒内拿不到就不带，由接口决定放不放行 */
export const familyFetch = async (url: string, init: RequestInit): Promise<Response> => {
  let token: string | null = null;
  try {
    token = await Promise.race([
      auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
  } catch {
    // 断网时换不到新凭证，下面的请求自己会失败并走原有兜底
  }
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(url, { ...init, headers });
};
