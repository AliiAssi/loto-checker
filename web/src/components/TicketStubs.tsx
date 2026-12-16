import { Link } from 'react-router';
import type { TicketSummaryDto } from '../lib/api';
import { Ball } from './Ball';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric' });

export function TicketStubs({ tickets }: { tickets: TicketSummaryDto[] }) {
  if (tickets.length === 0) {
    return <p className="empty">ما في أوراق بعد. صوّر أول ورقة من فوق.</p>;
  }
  return (
    <ul className="stub-list">
      {tickets.map((t) => (
        <li key={t.id}>
          <Link to={`/ticket/${t.id}`} className={`stub ${t.headline.verdict === 'won' ? 'won' : t.status}`}>
            <div>
              <strong>{t.drawTitle}</strong>
              <div className="meta">صوّرتها {day(t.createdAt)}</div>
              <div className="balls" style={{ justifyContent: 'flex-start', marginTop: 6, gap: 4 }}>
                {(t.lines[0] ?? []).map((n) => (
                  <Ball key={n} n={n} small />
                ))}
              </div>
            </div>
            <span className="badge">{t.headline.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
