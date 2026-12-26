import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { signInFamily, type FamilyRole } from '../lib/familyAuth';

/** 全站唯一的登录页。没登录时任何网址都先到这里，登录前不加载学习内容 */
export default function LoginPage({ currentRole }: { currentRole: FamilyRole }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError('请输入账号和密码。');
      return;
    }
    setBusy(true);
    setError('');
    const result = await signInFamily(username, password);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.role === 'parent') navigate('/admin/dashboard', { replace: true });
    else if (pathname.startsWith('/admin')) navigate('/', { replace: true });
  };

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={submit}>
        <h1>Leon Greek Coach</h1>
        {currentRole === 'child' && (
          <p className="login-note">家长后台需要家长账号。登录后，这台设备会换成家长账号。</p>
        )}
        <label htmlFor="login-username">账号</label>
        <input
          id="login-username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <label htmlFor="login-password">密码</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p role="alert" className="login-error">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
        {currentRole === 'child' && (
          <button type="button" className="login-back" onClick={() => navigate('/')}>返回学习首页</button>
        )}
      </form>
    </main>
  );
}
