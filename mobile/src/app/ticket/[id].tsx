import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { ConfirmNumbers } from '@/components/ConfirmNumbers';
import { Text } from '@/components/Text';
import { TicketResult } from '@/components/TicketResult';
import { Button, Message, OfflineMessage, Screen, TopBar } from '@/components/ui';
import { colors } from '@/constants/theme';
import { type ApiError, type TicketDetailDto, api } from '@/lib/api';
import { useLoadOnFocus } from '@/lib/useLoadOnFocus';

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Ticket key={id} id={id} />;
}

function Ticket({ id }: { id: string }) {
  const [ticket, setTicket] = useState<TicketDetailDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(() => {
    api.ticket(id).then(
      (r) => {
        setOffline(false);
        setError(null);
        setTicket(r.ticket);
      },
      (e: ApiError) => (e.offline ? setOffline(true) : setError(e.status === 404 ? 'ما لقينا هالورقة.' : e.display)),
    );
  }, [id]);
  useLoadOnFocus(load);

  if (ticket) {
    return ticket.status === 'needs_confirm' ? <ConfirmNumbers ticket={ticket} onConfirmed={setTicket} /> : <TicketResult ticket={ticket} />;
  }
  const header = <TopBar title="ورقتك" />;
  if (offline) return <OfflineMessage header={header} onRetry={load} />;
  if (error) {
    return (
      <Message
        header={header}
        icon="alert"
        color={colors.uncertain}
        title="ما زبطت هالمرة"
        text={error}
        footer={<Button label="جرّب مرة تانية" icon="retry" onPress={load} />}
      />
    );
  }
  return (
    <Screen header={header}>
      <Text color={colors.muted}>لحظة…</Text>
    </Screen>
  );
}
