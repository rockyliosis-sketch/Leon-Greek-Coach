import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { signInFamily, type FamilyRole } from '../../lib/familyAuth';

interface AdminLoginProps {
  currentRole: FamilyRole;
}

export default function AdminLogin({ currentRole }: AdminLoginProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // 登录成功后 App 会自动切到后台页面
    setError((await signInFamily('parent', password)) || '');
    setBusy(false);
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#F5F5F7',
      padding: '24px'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '400px',
        backgroundColor: '#FFFFFF',
        borderRadius: '24px',
        border: '1px solid rgba(0,0,0,0.06)',
        boxShadow: '0 20px 40px rgba(0,0,0,0.05)',
        padding: '40px'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '32px' }}>
          <div style={{
            width: '64px',
            height: '64px',
            borderRadius: '16px',
            background: 'linear-gradient(135deg, #FF9500, #FF3B30)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#FFFFFF',
            marginBottom: '16px',
            boxShadow: '0 8px 20px rgba(255,149,0,0.2)'
          }}>
            <ShieldCheck size={32} />
          </div>
          <h2 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '26px', fontWeight: 800, color: '#1D1D1F' }}>家长控制中心</h2>
          <p style={{ fontSize: '14px', color: '#86868B', marginTop: '4px' }}>请输入家长密码</p>
        </div>

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {currentRole === 'child' && (
            <p style={{ color: '#B25000', fontSize: '13px', lineHeight: 1.6 }}>
              这台设备现在登录的是孩子账号。继续会换成家长账号，孩子用之前请退出后台，再用孩子账号登录。
            </p>
          )}

          <div className="admin-input-group" style={{ marginBottom: 0 }}>
            <label className="admin-label">登录密码</label>
            <input
              type="password"
              placeholder="家长密码"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="admin-input"
              style={{ width: '100%', padding: '12px 16px', fontSize: '15px' }}
            />
          </div>

          {error && (
            <p style={{ color: '#FF3B30', fontSize: '13px', fontWeight: 'bold', textAlign: 'center' }}>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !password}
            className="btn-premium btn-blue-filled"
            style={{ padding: '14px', fontSize: '15px', fontWeight: 'bold', cursor: 'pointer', border: 'none', borderRadius: '12px', marginTop: '8px' }}
          >
            {busy ? '正在登录…' : '登录后台'}
          </button>
        </form>
      </div>
    </div>
  );
}
