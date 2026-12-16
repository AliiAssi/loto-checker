import { useEffect, useState } from 'react';
import { Layout } from '../components/Layout';
import { TicketStubs } from '../components/TicketStubs';
import { type ApiError, type TicketSummaryDto, api } from '../lib/api';

export function HistoryPage() {
  const [tickets, setTickets] = useState<TicketSummaryDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(before?: string) {
    try {
      const r = await api.tickets(before);
      setTickets((t) => [...(before ? (t ?? []) : []), ...r.tickets]);
      setNext(r.nextBefore);
    } catch (e) {
      setError((e as ApiError).display);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <Layout>
      <h1>أوراقي</h1>
      {error && <p className="notice error">{error}</p>}
      {tickets === null ? <p className="muted">لحظة…</p> : <TicketStubs tickets={tickets} />}
      {next && (
        <button className="btn block" onClick={() => load(next)}>
          ورجيني أوراق أقدم
        </button>
      )}
    </Layout>
  );
}
