import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { Layout } from '../components/Layout';
import { type AuthConfigDto, ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { renderGoogleButton } from '../lib/google';

type Mode = 'signin' | 'signup';

const PRIVACY =
  'منحفظ اسمك وإيميلك وأرقام أوراقك لنفحصها. صور الأوراق ما بتنحفظ عنا. الصورة بتنقرا ببرامج ذكاء اصطناعي، والمسؤول عن التطبيق بيقدر يشوف الفحوصات.';

export function AuthPage() {
  const { user, signedIn } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [config, setConfig] = useState<AuthConfigDto | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const googleBox = useRef<HTMLDivElement>(null);
  const acceptedRef = useRef(accepted);
  acceptedRef.current = accepted;

  useEffect(() => {
    api.authConfig().then(setConfig, (e: ApiError) => setError(e.display));
  }, []);

  useEffect(() => {
    if (!config?.googleClientId || !googleBox.current) return;
    renderGoogleButton(googleBox.current, config.googleClientId, async (idToken) => {
      setError(null);
      try {
        signedIn(await api.google(idToken, acceptedRef.current));
      } catch (e) {
        const err = e as ApiError;
        setError(err.status === 400 ? 'وافق على شرح الخصوصية تحت، وبعدين كمّل بـ Google.' : err.display);
      }
    }).catch(() => undefined);
  }, [config, signedIn]);

  if (user) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      signedIn(mode === 'signup' ? await api.signUp({ name, email, password, acceptedPrivacy: accepted }) : await api.logIn({ email, password }));
    } catch (err) {
      const apiErr = err as ApiError;
      setError(apiErr.status === 400 && mode === 'signup' && !accepted ? 'لازم توافق على شرح الخصوصية.' : apiErr.display);
    } finally {
      setBusy(false);
    }
  }

  const minLength = config?.passwordMinLength ?? 8;

  return (
    <Layout>
      <h1>{mode === 'signin' ? 'أهلا فيك' : 'حساب جديد'}</h1>
      <p>صوّر ورقة اللوتو ومنقلّك إذا ربحت، ومنبعتلك خبر لما تطلع النتيجة.</p>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'signin'} onClick={() => setMode('signin')} type="button">
          تسجيل الدخول
        </button>
        <button role="tab" aria-selected={mode === 'signup'} onClick={() => setMode('signup')} type="button">
          حساب جديد
        </button>
      </div>

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}

      {config && !config.passwordSignIn ? (
        <p className="notice warn">الدخول بالإيميل وكلمة السر مش مفعّل بعد.</p>
      ) : (
        <form onSubmit={submit} className="section" noValidate>
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="name">الاسم</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">الإيميل</label>
            <input
              id="email"
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="password">كلمة السر</label>
            <input
              id="password"
              type="password"
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              minLength={mode === 'signup' ? minLength : undefined}
              required
            />
            {mode === 'signup' && <span className="hint">{minLength} حروف أو أرقام على الأقل</span>}
          </div>
          {mode === 'signup' && (
            <label className="check">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>{PRIVACY} موافق.</span>
            </label>
          )}
          <button className="btn primary block" disabled={busy}>
            {busy ? 'لحظة…' : mode === 'signin' ? 'فوت' : 'افتح حساب'}
          </button>
        </form>
      )}

      {config?.googleClientId && (
        <>
          <div className="or">أو</div>
          {mode === 'signin' && (
            <label className="check">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>إذا أول مرة بتفوت: {PRIVACY} موافق.</span>
            </label>
          )}
          <div ref={googleBox} style={{ display: 'flex', justifyContent: 'center', minHeight: 44 }} />
        </>
      )}
    </Layout>
  );
}
