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

/** 登录页上输入的账号名。以后加别的孩子时，先把资料库按孩子分开，再在这里加 */
const LOGIN_NAMES: Record<string, 'child' | 'parent'> = { leon: 'child', parent: 'parent' };

export type FamilyRole = 'loading' | 'none' | 'child' | 'parent';

export const roleFromEmail = (email?: string | null): FamilyRole => {
  if (email === FAMILY_ACCOUNTS.parent) return 'parent';
  if (email === FAMILY_ACCOUNTS.child) return 'child';
  return 'none';
};

const LAST_ROLE_KEY = 'leon_last_role';

/**
 * 网络慢时确认登录可能要等很久。上次在这台设备登录过，就先打开学习页面，确认没登录再回登录页。
 * 这只管显示；能不能存数据由数据库规则决定。家长后台不走这条捷径。
 */
export const wasSignedIn = (): boolean => {
  try {
    return Boolean(localStorage.getItem(LAST_ROLE_KEY));
  } catch {
    return false;
  }
};

let currentRole: FamilyRole = 'loading';
const listeners = new Set<() => void>();
onAuthStateChanged(auth, (user) => {
  currentRole = roleFromEmail(user?.email);
  try {
    if (currentRole === 'none') localStorage.removeItem(LAST_ROLE_KEY);
    else localStorage.setItem(LAST_ROLE_KEY, currentRole);
  } catch {
    // 存不了只是下次要多等一下
  }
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
  if (/invalid-credential|wrong-password|user-not-found/.test(code)) return '账号或密码不对，请再试一次。';
  if (code.includes('too-many-requests')) return '试错次数太多，请过几分钟再试。';
  if (code.includes('network-request-failed')) return '网络连不上，请检查网络后再试。';
  return `登录没有成功（${code || '未知错误'}）。`;
};

export const signInFamily = async (
  username: string,
  password: string
): Promise<{ role?: 'child' | 'parent'; error?: string }> => {
  const role = LOGIN_NAMES[username.trim().toLowerCase()];
  if (!role) return { error: loginErrorZh('user-not-found') };
  try {
    await signInWithEmailAndPassword(auth, FAMILY_ACCOUNTS[role], password);
    return { role };
  } catch (err) {
    return { error: loginErrorZh(String((err as { code?: string })?.code || '')) };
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
