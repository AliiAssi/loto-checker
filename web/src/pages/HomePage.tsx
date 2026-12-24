import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Layout } from '../components/Layout';
import { NextPick } from '../components/NextPick';
import { TicketStubs } from '../components/TicketStubs';
import { type ApiError, type NextPickDto, type TicketSummaryDto, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { photoToBase64 } from '../lib/image';

const SLOW_AFTER_MS = 25_000;

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retake, setRetake] = useState<{ message: string; tips: string[] } | null>(null);
  const [recent, setRecent] = useState<TicketSummaryDto[] | null>(null);
  const [pick, setPick] = useState<NextPickDto | null>(null);

  useEffect(() => {
    api.tickets().then((r) => setRecent(r.tickets.slice(0, 5)), () => setRecent([]));
    api.nextPick().then((r) => setPick(r.pick), () => setPick(null));
  }, []);

  async function onPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setRetake(null);
    setReading(true);
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    try {
      const outcome = await api.scan(await photoToBase64(file));
      if (outcome.kind === 'ticket') navigate(`/ticket/${outcome.ticket.id}`, { state: { fresh: true } });
      else setRetake({ message: outcome.message, tips: outcome.tips });
    } catch (err) {
      setError((err as ApiError).display ?? 'ما قدرنا نقرا الصورة. جرّب مرة تانية.');
    } finally {
      clearTimeout(timer);
      setReading(false);
    }
  }

  if (user?.status === 'pending') {
    return (
      <Layout>
        <h1>أهلا {user.name}</h1>
        <p className="notice warn">حسابك ناطر موافقة المسؤول. بس يوافق، فيك تبلّش تفحص أوراقك.</p>
      </Layout>
    );
  }

  return (
    <Layout>
      <h1>شو بدك تفحص اليوم؟</h1>

      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={onPhoto} />
      <button className="btn primary big-action" onClick={() => camera.current?.click()}>
        <span className="emoji" aria-hidden>
          📷
        </span>
        صوّر ورقة اللوتو
      </button>
      <button className="btn big-action" onClick={() => gallery.current?.click()}>
        <span className="emoji" aria-hidden>
          🖼️
        </span>
        اختار صورة
      </button>

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {retake && (
        <div className="notice warn" role="alert">
          <p>
            <strong>{retake.message}</strong>
          </p>
          <ul>
            {retake.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="section">
        <h2>آخر أوراقك</h2>
        {recent === null ? <p className="muted">عم نجيب أوراقك…</p> : <TicketStubs tickets={recent} />}
        {recent && recent.length === 5 && <Link to="/history">كل أوراقي</Link>}
      </section>

      {recent && pick && <NextPick pick={pick} />}

      {reading && (
        <div className="reading" role="status" aria-live="polite">
          <div>
            <div className="spinner" />
            <h2>عم نقرا الورقة…</h2>
            <p>{slow ? 'عم ياخد وقت أكتر من العادة. خليك ناطر شوي.' : 'بتاخد كم ثانية.'}</p>
          </div>
        </div>
      )}
    </Layout>
  );
}
