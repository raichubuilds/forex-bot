import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { TrendingUp, Lock, Eye, EyeOff, AlertCircle } from 'lucide-react';

export default function LoginPage() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    console.log('[LoginPage] Form submit edildi:', email);
    setError('');
    setLoading(true);
    try {
      await signIn(email, password);
      console.log('[LoginPage] signIn başarılı, yönlendirme bekleniyor...');
    } catch (err) {
      console.error('[LoginPage] signIn başarısız oldu:', err);
      setError('E-posta veya şifre hatalı.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-bg">
      <div className="login-card">
        {/* Logo */}
        <div className="login-logo">
          <div className="logo-icon">
            <TrendingUp size={28} />
          </div>
          <div>
            <h1 className="login-title">ForexBot</h1>
            <p className="login-sub">AI-Powered Trading Intelligence</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <div className="field-group">
            <label className="field-label">E-posta</label>
            <input
              className="field-input"
              type="email"
              placeholder="tapswap@tapswap.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="field-group">
            <label className="field-label">Şifre</label>
            <div className="pass-wrapper">
              <input
                className="field-input"
                type={showPass ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="pass-toggle"
                onClick={() => setShowPass(v => !v)}
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <div className="login-error">
              <AlertCircle size={14} />
              <span>{error}</span>
            </div>
          )}

          <button className="btn-login" type="submit" disabled={loading}>
            {loading ? (
              <span className="spinner-sm" />
            ) : (
              <>
                <Lock size={16} />
                Giriş Yap
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
