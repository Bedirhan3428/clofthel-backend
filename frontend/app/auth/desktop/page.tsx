'use client';

import React, { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';

const API_BASE = 'https://api.clofthel.com.tr/api';
const GOOGLE_WEB_CLIENT_ID = '732024089569-c3cnb2soqe1me7ilp5k714nh7crdgth3.apps.googleusercontent.com';

function DesktopAuthInner() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('s') || '';
  const sig = searchParams.get('sig') || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const isLinkValid = Boolean(sessionId && sig);

  const finalizeDesktopSession = async (token: string) => {
    const compRes = await fetch(`${API_BASE}/auth/desktop-session/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sessionId, sig }),
    });
    const compJson = await compRes.json();
    if (!compJson.success) {
      throw new Error(compJson.error || 'Masaüstü oturumu doğrulanamadı.');
    }
    setDone(true);
  };

  useEffect(() => {
    if (!isLinkValid || done) return;
    const scriptId = 'google-gsi-client';
    const initGsi = () => {
      const g = (window as unknown as { google?: { accounts?: { id?: { initialize: (opts: unknown) => void; renderButton: (el: HTMLElement, opts: unknown) => void } } } }).google;
      if (!g?.accounts?.id || !googleBtnRef.current) return;
      g.accounts.id.initialize({
        client_id: GOOGLE_WEB_CLIENT_ID,
        callback: async (response: { credential?: string }) => {
          if (!response?.credential) return;
          setError('');
          setLoading(true);
          try {
            const res = await fetch(`${API_BASE}/auth/google`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken: response.credential }),
            });
            const data = await res.json();
            if (!data.success || !data.token) {
              throw new Error(data.error || 'Google ile giriş başarısız.');
            }
            await finalizeDesktopSession(data.token);
          } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Google ile giriş tamamlanamadı.');
          } finally {
            setLoading(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      g.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        width: 320,
      });
    };

    if (document.getElementById(scriptId)) {
      initGsi();
      return;
    }
    const script = document.createElement('script');
    script.id = scriptId;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    document.head.appendChild(script);
  }, [isLinkValid, done]);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('E-posta ve şifre girin.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      const data = await res.json();
      if (!data.success || !data.token) {
        throw new Error(data.error || 'Giriş yapılamadı.');
      }
      await finalizeDesktopSession(data.token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Bağlantı hatası oluştu.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#0A0A0C] text-[#F5F5F7] flex items-center justify-center p-6">
      <div className="w-full max-w-[400px] rounded-2xl bg-[#131318] border border-white/10 p-8 shadow-2xl">
        <div className="flex flex-col items-center mb-6">
          <img
            src="/clofthel-wordmark-brush.png"
            alt="Clofthel"
            className="h-10 w-auto object-contain mb-3"
          />
          <h1 className="text-xl font-bold tracking-tight">Masaüstü Girişi</h1>
        </div>

        {!isLinkValid ? (
          <p className="text-sm text-rose-400 text-center">Geçersiz veya eksik oturum bağlantısı.</p>
        ) : done ? (
          <div className="text-center space-y-3 py-4">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto text-xl font-bold">
              ✓
            </div>
            <p className="text-base font-semibold">Giriş tamamlandı</p>
            <p className="text-sm text-zinc-400">
              Clofthel masaüstü uygulamasına dönebilirsiniz.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex justify-center">
              <div ref={googleBtnRef} />
            </div>

            <div className="flex items-center gap-3 text-xs text-zinc-500">
              <div className="h-px flex-1 bg-white/10" />
              <span>veya</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <form onSubmit={handleEmailLogin} className="space-y-3">
              <input
                type="email"
                placeholder="E-posta"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 rounded-xl bg-[#0A0A0C] border border-white/10 px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
              />
              <input
                type="password"
                placeholder="Şifre"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 rounded-xl bg-[#0A0A0C] border border-white/10 px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
              />
              {error ? <p className="text-xs text-rose-400">{error}</p> : null}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#F5F5F7] text-[#0A0A0C] font-semibold text-sm hover:bg-white transition disabled:opacity-50"
              >
                {loading ? 'Giriş yapılıyor...' : 'Giriş Yap'}
              </button>
            </form>
          </div>
        )}
      </div>
    </main>
  );
}

export default function DesktopAuthPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0A0A0C]" />}>
      <DesktopAuthInner />
    </Suspense>
  );
}
