import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Ball, Line } from '../components/Ball';
import { Layout } from '../components/Layout';
import { type ApiError, type TicketDetailDto, api } from '../lib/api';

export function TicketPage() {
  const { id = '' } = useParams();
  const fresh = Boolean((useLocation().state as { fresh?: boolean } | null)?.fresh);
  const [ticket, setTicket] = useState<TicketDetailDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.ticket(id).then((r) => setTicket(r.ticket), (e: ApiError) => setError(e.status === 404 ? 'ما لقينا هالورقة.' : e.display));
  }, [id]);

  return (
    <Layout>
      {error && <p className="notice error">{error}</p>}
      {!ticket && !error && <p className="muted">لحظة…</p>}
      {ticket &&
        (ticket.status === 'needs_confirm' ? (
          <ConfirmView ticket={ticket} onConfirmed={setTicket} />
        ) : (
          <ResultView ticket={ticket} reveal={fresh} />
        ))}
    </Layout>
  );
}

function ResultView({ ticket, reveal }: { ticket: TicketDetailDto; reveal: boolean }) {
  return (
    <>
      {ticket.draws.map((draw) => {
        const d = draw.display;
        return (
          <section key={draw.drawNumber} className="section" aria-labelledby={`draw-${draw.drawNumber}`}>
            <div className={`banner ${draw.verdict}`} id={`draw-${draw.drawNumber}`} role="status">
              {d.banner}
            </div>

            <div className="receipt">
              <div className="receipt-row">
                <span>رقم السحب</span>
                <strong className="mono">{draw.drawNumber}</strong>
              </div>
              {d.lines.map((line, i) => (
                <div key={i} className="section">
                  <Line numbers={line.numbers} matched={line.matched} bonus={line.bonusMatched ? d.winningNumbers?.bonus : null} reveal={reveal} />
                  {line.prizes.map((p) => (
                    <div key={p.tier} className="prize">
                      <span>
                        {p.label}
                        {p.count > 1 ? ` × ${p.count}` : ''}
                      </span>
                      <span className="amount mono">{p.amount}</span>
                    </div>
                  ))}
                </div>
              ))}
              {ticket.zeed && (
                <div className="receipt-row">
                  <span>زيد {ticket.zeed}</span>
                  <strong>{d.zeed ?? 'ناطر السحب'}</strong>
                </div>
              )}
              {d.total && (
                <div className="prize" style={{ fontSize: 'var(--large)' }}>
                  <span>المجموع</span>
                  <span className="amount mono">
                    {d.total}
                    {d.totalUsdApprox && <div className="muted" style={{ fontSize: 'var(--small)' }}>{d.totalUsdApprox}</div>}
                  </span>
                </div>
              )}
              {d.claimDeadline && <p className="muted">{d.claimDeadline}</p>}
            </div>

            {d.winningNumbers && (
              <div className="section">
                <h3>الأرقام اللي طلعت</h3>
                <div className="balls">
                  {d.winningNumbers.main.map((n) => (
                    <Ball key={n} n={n} state="drawn" small />
                  ))}
                  <Ball n={d.winningNumbers.bonus} state="bonus" small />
                </div>
                <p className="muted" style={{ textAlign: 'center' }}>
                  زيد: <span className="mono">{d.winningNumbers.zeed}</span>
                </p>
              </div>
            )}
            <p className="footer-warning">{d.footer}</p>
          </section>
        );
      })}
      <Link to="/" className="btn block">
        صوّر ورقة تانية
      </Link>
    </>
  );
}

/** The confirm screen: every number as a chip; the uncertain ones yellow. Tap one to fix it. */
function ConfirmView({ ticket, onConfirmed }: { ticket: TicketDetailDto; onConfirmed: (t: TicketDetailDto) => void }) {
  const navigate = useNavigate();
  const [lines, setLines] = useState(ticket.lines.map((l) => [...l]));
  const [zeed, setZeed] = useState(ticket.zeed ?? '');
  const [drawNumber, setDrawNumber] = useState(String(ticket.drawFrom ?? ''));
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const uncertain = new Set(ticket.uncertainFields);
  // Remember WHICH numbers were uncertain (not their positions): lines re-sort after an edit,
  // and a number the customer typed in themselves is no longer uncertain.
  const [doubtful] = useState(() =>
    ticket.lines.map((line, i) =>
      new Set(line.filter((_, j) => uncertain.has(`lines[${i}][${j}]`) || uncertain.has(`lines[${i}]`) || uncertain.has('lines'))),
    ),
  );
  const lineUncertain = (i: number, j: number) => doubtful[i]?.has(lines[i]?.[j] ?? -1) ?? false;
  const checkAll = uncertain.has('ticket_type');

  function setCell(i: number, j: number, value: string) {
    const n = Number(value);
    // Keep each line sorted, like the server, so a field such as "lines[0][3]" points at the same chip.
    setLines((ls) => ls.map((l, li) => (li === i ? l.map((x, lj) => (lj === j ? n : x)).sort((a, b) => a - b) : l)));
    setInvalid(new Set());
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.confirm(ticket.id, { drawNumber: Number(drawNumber), lines, zeed: zeed.trim() === '' ? null : zeed.trim() });
      onConfirmed(r.ticket);
    } catch (err) {
      const apiErr = err as ApiError;
      setError(apiErr.display);
      // The server lists which numbers are wrong: outline those.
      const fields = Array.isArray(apiErr.details) ? apiErr.details.map((d: { field?: string }) => d.field ?? '') : [];
      setInvalid(new Set(fields));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="banner needs_confirm">تأكّد من الأرقام</div>
      <p>
        {checkAll
          ? 'هيدا نوع ورقة لسا عم نتعلّمه. قارن كل الأرقام مع الورقة.'
          : 'قارن الأرقام مع الورقة. الأصفر مش أكيدين منه. كبس على أي رقم لتصحّحه.'}
      </p>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}

      <div className="receipt">
        <div className={`field${uncertain.has('draw_number') ? ' is-uncertain' : ''}`}>
          <label htmlFor="draw">رقم السحب (تحت «رقم السحب»)</label>
          <input
            id="draw"
            inputMode="numeric"
            dir="ltr"
            value={drawNumber}
            onChange={(e) => setDrawNumber(e.target.value.replace(/\D/g, ''))}
            style={uncertain.has('draw_number') ? { background: 'var(--uncertain)' } : undefined}
          />
        </div>

        {lines.map((line, i) => (
          <div key={i} className="balls" aria-label={`السطر ${i + 1}`}>
            {line.map((n, j) => {
              const key = `${i}-${j}`;
              return editing === key ? (
                <input
                  key={key}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  maxLength={2}
                  inputMode="numeric"
                  className="ball uncertain"
                  style={{ textAlign: 'center', font: 'inherit', fontWeight: 700 }}
                  defaultValue={n}
                  onBlur={(e) => {
                    setCell(i, j, e.target.value);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  aria-label="صحّح الرقم"
                />
              ) : (
                <button
                  key={key}
                  type="button"
                  className={`ball ${lineUncertain(i, j) || checkAll ? 'uncertain' : 'plain'}${invalid.has(`lines[${i}][${j}]`) ? ' invalid' : ''}`}
                  onClick={() => setEditing(key)}
                  aria-label={`${n}، كبس لتصحّح`}
                >
                  {String(n).padStart(2, '0')}
                </button>
              );
            })}
          </div>
        ))}

        <div className="field">
          <label htmlFor="zeed">رقم زيد (5 أرقام، فاضي إذا ما في زيد)</label>
          <input
            id="zeed"
            inputMode="numeric"
            dir="ltr"
            maxLength={5}
            value={zeed}
            onChange={(e) => setZeed(e.target.value.replace(/\D/g, ''))}
            style={{
              ...(uncertain.has('zeed') ? { background: 'var(--uncertain)' } : {}),
              ...(invalid.has('zeed') ? { borderColor: 'var(--danger)', borderWidth: 3 } : {}),
            }}
          />
        </div>
      </div>

      <button className="btn primary block" onClick={confirm} disabled={busy}>
        {busy ? 'لحظة…' : 'الأرقام صح ✓'}
      </button>
      <button className="btn block" onClick={() => navigate('/')}>
        صوّر مرة تانية
      </button>
    </>
  );
}
