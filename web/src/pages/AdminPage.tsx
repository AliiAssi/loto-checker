import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { Layout } from '../components/Layout';
import { type ActivityEntry, type ApiError, type PicksDto, api } from '../lib/api';
import { useAuth } from '../lib/auth';

type Tab = 'customers' | 'activity' | 'wins' | 'picks' | 'problems';

// Dates stay left-to-right inside the Arabic text (e.g. "15/12 08:07").
const when = (iso: string | null | undefined) => {
  if (!iso) return '–';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `\u2066${d.getDate()}/${d.getMonth() + 1} ${pad(d.getHours())}:${pad(d.getMinutes())}\u2069`;
};

const ACTIVITY_AR: Record<string, string> = {
  signup: 'حساب جديد',
  login: 'دخول',
  account_linked: 'ربط حساب Google',
  scan: 'صوّر ورقة',
  scan_retake: 'صورة ما انقرت',
  scan_unavailable: 'ما في قارئ متاح',
  scan_limit: 'وصل للحد اليومي',
  global_cap: 'الحد اليومي للكل',
  confirm: 'تأكّد من الأرقام',
  result: 'نتيجة',
  notified: 'انبعت إشعار',
  notify_failed: 'الإشعار ما وصل',
  pick_sent: 'انبعتت أرقام مقترحة',
  draw_withdrawn: 'نتيجة انسحبت',
  blocked: 'انوقف',
  unblocked: 'رجع تفعّل',
  approved: 'انقبل',
};

const VERDICT_AR: Record<string, string> = {
  won: 'ربح',
  not_won: 'ما ربح',
  won_unconfirmed: 'شكلو ربح (غير مؤكد)',
  unconfirmed: 'غير مؤكد',
  waiting: 'ناطر',
  needs_confirm: 'ناطر تأكيد',
};

function describe(a: ActivityEntry): string {
  const p = (a.payload ?? {}) as Record<string, any>;
  if (a.type === 'scan') return `سحب ${p.drawNumber ?? '؟'}: ${(p.lines ?? []).map((l: number[]) => l.join(' ')).join(' / ')}${p.zeed ? ` · زيد ${p.zeed}` : ''}${p.agreed ? '' : ' (لازم تأكيد)'}`;
  if (a.type === 'pick_sent') return `سحب ${p.drawNumber}: ${(p.main ?? []).join(' ')}`;
  if (a.type === 'result') return `سحب ${p.drawNumber}: ${VERDICT_AR[p.verdict] ?? p.verdict}`;
  if (a.type === 'signup' || a.type === 'login') return `${p.email ?? ''} ${p.method === 'password' ? 'بالإيميل' : 'بـ Google'}`;
  return '';
}

export function AdminPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('customers');
  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  // Kept with the tab it belongs to: right after a tab change, the old tab's list must not be shown as the new one's.
  const [loaded, setLoaded] = useState<{ tab: Tab; data: any } | null>(null);
  const data = loaded?.tab === tab ? loaded.data : null;
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (t: Tab) => {
    setLoaded(null);
    setError(null);
    const show = (data: unknown) => setLoaded({ tab: t, data });
    try {
      setOverview(await api.admin.overview());
      if (t === 'customers') show((await api.admin.users()).users);
      if (t === 'activity') show((await api.admin.activity()).activity);
      if (t === 'wins') show((await api.admin.wins()).wins);
      if (t === 'picks') show(await api.admin.picks());
      if (t === 'problems') show(await api.admin.problems());
    } catch (e) {
      setError((e as ApiError).display);
    }
  }, []);

  useEffect(() => {
    load(tab);
  }, [tab, load]);

  if (user && user.role !== 'admin') return <Navigate to="/" replace />;

  async function setStatus(id: string, status: 'active' | 'blocked') {
    try {
      await api.admin.setStatus(id, status);
      load(tab);
    } catch (e) {
      setError((e as ApiError).display);
    }
  }

  return (
    <Layout wide>
      <h1>الإدارة</h1>
      {overview && (
        <div className="stats">
          <Stat value={overview.users.active} label="زبائن مفعّلين" />
          <Stat value={overview.newUsersToday} label="حسابات جديدة اليوم" />
          <Stat value={`${overview.scansToday} / ${overview.scanCapPerDay}`} label="فحوصات اليوم من الحد" />
          <Stat value={overview.ticketsWaiting} label="أوراق ناطرة السحب" />
          <Stat value={overview.ticketsNeedingConfirm} label="أوراق ناطرة تأكيد" />
          <Stat value={overview.winsLast30Days} label="ربح بآخر 30 يوم" />
          <Stat value={overview.latestDraw ? overview.latestDraw.drawNumber : '–'} label="آخر سحب محفوظ" />
        </div>
      )}

      <div className="tabs" role="tablist">
        {(
          [
            ['customers', 'الزبائن'],
            ['activity', 'النشاط'],
            ['wins', 'الربح'],
            ['picks', 'الاقتراحات'],
            ['problems', 'مشاكل'],
          ] as const
        ).map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>

      {error && <p className="notice error">{error}</p>}
      {data === null && !error && <p className="muted">لحظة…</p>}

      {tab === 'customers' && Array.isArray(data) && (
        <Table
          head={['الاسم', 'الإيميل', 'الحالة', 'أوراق', 'فحوصات اليوم', 'آخر نشاط', '']}
          rows={data.map((u: any) => [
            u.name + (u.role === 'admin' ? ' (مسؤول)' : ''),
            <span className="mono">{u.email}</span>,
            u.status === 'active' ? 'مفعّل' : u.status === 'pending' ? 'ناطر موافقة' : 'موقوف',
            u.tickets,
            u.scansToday,
            when(u.lastActivityAt),
            u.role === 'admin' ? null : u.status === 'blocked' || u.status === 'pending' ? (
              <button className="btn small" onClick={() => setStatus(u.id, 'active')}>
                {u.status === 'pending' ? 'اقبل' : 'رجّع فعّل'}
              </button>
            ) : (
              <button className="btn small danger" onClick={() => setStatus(u.id, 'blocked')}>
                وقّف
              </button>
            ),
          ])}
        />
      )}

      {tab === 'activity' && Array.isArray(data) && (
        <Table
          head={['الوقت', 'شو صار', 'التفاصيل']}
          rows={data.map((a: ActivityEntry) => [when(a.createdAt), ACTIVITY_AR[a.type] ?? a.type, describe(a)])}
        />
      )}

      {tab === 'wins' && Array.isArray(data) && (
        <Table
          head={['السحب', 'الزبون', 'شو ربح', 'المبلغ', 'النتيجة']}
          rows={data.map((w: any) => [w.drawNumber, `${w.user.name} (${w.user.email})`, w.prizes.join('، '), w.total, w.label])}
        />
      )}

      {tab === 'picks' && data && <Picks data={data} />}

      {tab === 'problems' && data && !Array.isArray(data) && <Problems data={data} />}
    </Layout>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="stat">
      <div className="value">
        <bdi>{value}</bdi>
      </div>
      <div className="label">{label}</div>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: unknown[][] }) {
  if (rows.length === 0) return <p className="empty">ما في شي هون بعد.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell as React.ReactNode}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LEVEL_AR = { weak: 'ضعيف', usual: 'عادي', good: 'منيح' };
const billions = (lbp: number) => `${Math.round(lbp / 1e9)} مليار`;
const reached = (phones: number) =>
  phones === 0 ? 'ما وصل لحدا' : phones === 1 ? 'وصل لتلفون واحد' : phones === 2 ? 'وصل لتلفونين' : `وصل لـ ${phones} تلفونات`;

/** The predictor's numbers: for the next draw, and how the earlier ones did. */
function Picks({ data: { next, past, total } }: { data: PicksDto }) {
  const pick = next?.pick;
  const outlook = pick?.outlook;
  return (
    <>
      {next && !pick && (
        <p className={next.lateUrl ? 'notice warn' : 'notice'}>
          أرقام سحب {next.drawNumber} ({next.day}) {next.lateUrl ? <Late url={next.lateUrl} /> : 'بتوصل الصبح حوالي الساعة 10.'}
        </p>
      )}
      {next && pick && (
        <div className="stats wide">
          <Stat value={next.drawNumber} label={`السحب الجاي، ${next.day}`} />
          <Stat value={pick.main.join(' ')} label="الأرقام المقترحة" />
          <Stat value={outlook ? `سحب ${LEVEL_AR[outlook.level]}` : '–'} label="التقييم: ضعيف، عادي أو منيح" />
          <Stat value={outlook ? `${outlook.paysBack} / 100` : '–'} label="شو بيرجع بالمعدّل بعد الضريبة" />
          <Stat
            value={outlook ? billions(outlook.jackpotLbp) : 'ما انعلنت بعد'}
            label={`الجايزة الكبيرة${outlook && outlook.level !== 'good' ? `. السحب بيصير منيح من ${billions(outlook.goodFromLbp)}` : ''}`}
          />
          <Stat
            value={reached(pick.phones)}
            label={pick.sentAt ? `الإشعار: ${pick.sentTo.join('، ')} ${when(pick.sentAt)}` : 'الإشعار بيرجع يجرّب كل يوم الصبح لحد السحب'}
          />
        </div>
      )}
      <h2>الاقتراحات السابقة</h2>
      <Table
        head={['السحب', 'الأرقام', 'التقييم', 'كم رقم صح', 'شو ربحت الورقة']}
        rows={past.map((p) => [
          p.drawNumber,
          <span className="mono nowrap">{p.main.join(' ')}</span>,
          p.level ? LEVEL_AR[p.level] : '–',
          p.matched === null ? '–' : `${p.matched} من 6`,
          p.result,
        ])}
      />
      {total && (
        <p>
          لو لعبت كل الاقتراحات السابقة ({total.draws}): بتكون دفعت {total.paid} وربحت {total.won} قبل الضريبة.
        </p>
      )}
    </>
  );
}

function Late({ url }: { url: string }) {
  return (
    <>
      تأخّرت. بيرجع يجرّب لحالو كل يوم الصبح.{' '}
      <a href={url} target="_blank" rel="noreferrer">
        شوف ليش
      </a>
    </>
  );
}

function Problems({ data }: { data: Record<string, any> }) {
  const groups: [string, unknown[], (x: any) => React.ReactNode][] = [
    ['الأرقام المقترحة', data.latePicks, (x) => <>سحب {x.drawNumber} <Late url={x.url} /></>],
    ['مواقع النتائج: اختلاف أو عطل', data.resultsSiteIssues, (x) => `سحب ${x.drawNumber}: ${x.outcome} (${when(x.checkedAt)})`],
    ['سحوبات بمصدر واحد (غير مؤكدة)', data.unconfirmedDraws, (x) => `سحب ${x.drawNumber} (${x.drawDate})`],
    ['قارئات ذكاء اصطناعي واقفة مؤقتاً', data.aiModelsOnCooldown, (x) => `${x.model} لحد ${when(x.until)}: ${x.lastError ?? ''}`],
    ['أوراق ناطرة تأكيد من أكتر من ساعتين', data.ticketsStuckOnConfirm, (x) => `${x.userName} (${when(x.createdAt)})`],
    ['إشعارات ما وصلت', data.failedNotifications, (x) => `${when(x.createdAt)}: ${(x.payload?.errors ?? []).join(', ')}`],
    ['فحوصات ما في قارئ جاوب عليها', data.scansNoModelAnswered, (x) => when(x.createdAt)],
    ['وصلنا للحد اليومي للكل', data.dailyCapReached, (x) => when(x.createdAt)],
  ];
  const any = groups.some(([, items]) => items?.length);
  if (!any) return <p className="empty">ما في مشاكل. كل شي ماشي.</p>;
  return (
    <>
      {groups
        .filter(([, items]) => items?.length)
        .map(([title, items, line]) => (
          <section key={title} className="section">
            <h3>{title}</h3>
            <ul>
              {items.map((x, i) => (
                <li key={i}>{line(x)}</li>
              ))}
            </ul>
          </section>
        ))}
    </>
  );
}
