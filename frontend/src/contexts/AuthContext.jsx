import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { directus } from '../lib/directus';
import { login, logout, readMe } from '@directus/sdk';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const checkAuth = useCallback(async () => {
    try {
      console.log('[AuthContext] checkAuth çalıştı. Token kontrol ediliyor...');
      const token = await directus.getToken();
      if (!token) {
        console.log('[AuthContext] Token bulunamadı. Kullanıcı çıkış yapmış sayılıyor.');
        setUser(null);
        setLoading(false);
        return;
      }
      console.log('[AuthContext] Token var, kullanıcı bilgileri alınıyor...');
      const me = await directus.request(readMe());
      console.log('[AuthContext] Kullanıcı bilgileri alındı:', me);
      setUser(me);
    } catch (err) {
      console.error('[AuthContext] checkAuth hatası:', err);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { checkAuth(); }, [checkAuth]);

  const signIn = async (email, password) => {
    console.log('[AuthContext] signIn başlatıldı. Email:', email);
    try {
      const result = await directus.login({ email, password });
      console.log('[AuthContext] login başarılı, sonuç:', result);
      await checkAuth();
    } catch (err) {
      console.error('[AuthContext] directus.login hatası:', err);
      throw err;
    }
  };

  const signOut = async () => {
    try { await directus.logout(); } catch {}
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
