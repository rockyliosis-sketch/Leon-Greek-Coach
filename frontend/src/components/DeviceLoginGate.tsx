import { useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { LOGIN_REQUIRED, signInFamily, useFamilyRole } from '../lib/familyAuth';

/** 学生端的登录提醒。每台设备只需登录一次；家长后台有自己的登录页 */
export default function DeviceLoginGate() {
  const role = useFamilyRole();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<'child' | 'parent'>('child');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (role !== 'none' || pathname.startsWith('/admin')) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const problem = await signInFamily(account, password);
    setError(problem || '');
    if (!problem) {
      setPassword('');
      setOpen(false);
    }
    setBusy(false);
  };

  return (
    <>
      {!LOGIN_REQUIRED && (
        <div
          role="status"
          style={{
            display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'center',
            padding: '10px 16px', background: '#FFF4E0', color: '#5C3A00', fontSize: 15,
          }}
        >
          <span>这台设备还没登录，请爸爸妈妈登录一次。</span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            style={{
              minHeight: 44, padding: '0 20px', borderRadius: 12, border: 'none',
              background: '#0066CC', color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer',
            }}
          >
            登录
          </button>
        </div>
      )}
      {(open || LOGIN_REQUIRED) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="设备登录"
          style={{
            position: 'fixed', inset: 0, zIndex: 100000, display: 'flex', alignItems: 'center',
            justifyContent: 'center', padding: 24, background: 'rgba(0,0,0,0.55)',
          }}
        >
          <form
            onSubmit={submit}
            style={{
              width: '100%', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 16,
              padding: 28, borderRadius: 20, background: '#fff', color: '#1D1D1F',
            }}
          >
            <h2 style={{ margin: 0, fontSize: 22 }}>登录这台设备</h2>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>
              请爸爸妈妈输入密码。登录后学习进度才能存到云端，之后不用再登。
            </p>
            <div role="group" aria-label="选择账号" style={{ display: 'flex', gap: 10 }}>
              {([['child', '孩子用'], ['parent', '家长用']] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={account === key}
                  onClick={() => setAccount(key)}
                  style={{
                    flex: 1, minHeight: 48, borderRadius: 12, fontSize: 16, fontWeight: 700, cursor: 'pointer',
                    border: `2px solid ${account === key ? '#0066CC' : '#D2D2D7'}`,
                    background: account === key ? '#E8F2FC' : '#fff', color: '#1D1D1F',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="password"
              aria-label="密码"
              placeholder="密码"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ minHeight: 48, padding: '0 14px', borderRadius: 12, border: '1px solid #8E8E93', fontSize: 16 }}
            />
            {error && <p role="alert" style={{ margin: 0, color: '#C62828', fontSize: 14 }}>{error}</p>}
            <button
              type="submit"
              disabled={busy || !password}
              style={{
                minHeight: 48, borderRadius: 12, border: 'none', background: '#0066CC', color: '#fff',
                fontSize: 16, fontWeight: 700, cursor: 'pointer', opacity: busy || !password ? 0.5 : 1,
              }}
            >
              {busy ? '正在登录…' : '登录'}
            </button>
            {!LOGIN_REQUIRED && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{ minHeight: 44, border: 'none', background: 'none', color: '#0066CC', fontSize: 15, cursor: 'pointer' }}
              >
                先不登录
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}
