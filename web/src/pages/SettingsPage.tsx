import { type FormEvent, useState } from 'react';
import { Layout } from '../components/Layout';
import { type ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';

export function SettingsPage() {
  const { user, refresh, signOut } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api.updateMe({ name });
      await refresh();
      setMessage({ text: 'انحفظ الاسم.', error: false });
    } catch (err) {
      setMessage({ text: (err as ApiError).display, error: true });
    }
  }

  if (!user) return null;
  return (
    <Layout>
      <h1>حسابي</h1>
      <p className="muted">
        <span className="mono">{user.email}</span>
        {user.signInMethods.includes('google') ? ' (بـ Google)' : ''}
      </p>
      {message && <p className={`notice${message.error ? ' error' : ''}`}>{message.text}</p>}
      <form onSubmit={save} className="section">
        <div className="field">
          <label htmlFor="name">الاسم</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn primary block">احفظ الاسم</button>
      </form>
      <p className="notice">الإشعارات بتوصل على تطبيق التلفون. على الويب، النتيجة بتبيّن بأوراقك لما تفتح الموقع.</p>
      <button className="btn danger block" onClick={() => signOut()}>
        اطلع من الحساب
      </button>
    </Layout>
  );
}
