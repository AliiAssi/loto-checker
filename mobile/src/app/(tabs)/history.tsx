import { useCallback, useState } from 'react';

import { Text } from '@/components/Text';
import { TicketList } from '@/components/TicketList';
import { Button, Notice, OfflineMessage, Screen, TabHeader } from '@/components/ui';
import { colors } from '@/constants/theme';
import { type ApiError, type TicketSummaryDto, api } from '@/lib/api';
import { useLoadOnFocus } from '@/lib/useLoadOnFocus';

export default function HistoryScreen() {
  const [tickets, setTickets] = useState<TicketSummaryDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async (before?: string) => {
    try {
      const r = await api.tickets(before);
      setOffline(false);
      setError(null);
      setTickets((t) => [...(before ? (t ?? []) : []), ...r.tickets]);
      setNext(r.nextBefore);
    } catch (e) {
      const err = e as ApiError;
      if (err.offline) setOffline(true);
      else setError(err.display);
    }
  }, []);

  const reload = useCallback(() => void load(), [load]);
  useLoadOnFocus(reload);

  const header = <TabHeader title="أوراقي" />;
  if (offline) return <OfflineMessage onRetry={reload} header={header} inTabs />;

  return (
    <Screen header={header} inTabs footer={next && <Button label="ورجيني أوراق أقدم" kind="secondary" onPress={() => load(next)} />}>
      {error && <Notice kind="error">{error}</Notice>}
      {tickets ? (
        <TicketList tickets={tickets} emptyText="ما في أوراق بعد. صوّر أول ورقة من الصفحة الرئيسية." />
      ) : (
        !error && <Text color={colors.muted}>لحظة…</Text>
      )}
    </Screen>
  );
}
