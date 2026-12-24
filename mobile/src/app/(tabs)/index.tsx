import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { NextPick } from '@/components/NextPick';
import { Text } from '@/components/Text';
import { TicketList } from '@/components/TicketList';
import { Button, Notice, OfflineMessage, Screen } from '@/components/ui';
import { colors, fontSize } from '@/constants/theme';
import { type ApiError, type NextPickDto, type TicketSummaryDto, api } from '@/lib/api';
import { useScan } from '@/lib/scan';
import { useLoadOnFocus } from '@/lib/useLoadOnFocus';

const RECENT = 3;

export default function HomeScreen() {
  const { scan } = useScan();
  const [recent, setRecent] = useState<TicketSummaryDto[] | null>(null);
  const [pick, setPick] = useState<NextPickDto | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.tickets().then(
      (r) => {
        setOffline(false);
        setError(null);
        setRecent(r.tickets.slice(0, RECENT));
      },
      (e: ApiError) => (e.offline ? setOffline(true) : setError(e.display)),
    );
    api.nextPick().then((r) => setPick(r.pick), () => setPick(null));
  }, []);
  useLoadOnFocus(load);

  if (offline) return <OfflineMessage onRetry={load} inTabs />;

  return (
    <Screen
      inTabs
      top={
        <View style={st.hero}>
          <Text weight="semibold" color="#fff">
            فحص اللوتو
          </Text>
          <Text size={fontSize.title} weight="bold" color="#fff" accessibilityRole="header" style={{ lineHeight: 41 }}>
            صوّر ورقتك ومنقلّك إذا ربحت
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="صوّر ورقة اللوتو"
            onPress={() => scan('camera')}
            style={({ pressed }) => [st.camera, pressed && { opacity: 0.85 }]}
          >
            <Icon name="camera" size={72} color={colors.cedar} />
            <Text size={28} weight="bold" color={colors.cedar} center>
              صوّر ورقة اللوتو
            </Text>
          </Pressable>
          <Button kind="onGreen" icon="image" label="اختار صورة من التلفون" onPress={() => scan('gallery')} />
        </View>
      }
    >
      <Text size={fontSize.large} weight="bold" accessibilityRole="header">
        آخر أوراقك
      </Text>
      {error && <Notice kind="error">{error}</Notice>}
      {recent ? (
        <TicketList tickets={recent} emptyText="ما في أوراق بعد. صوّر أول ورقة من فوق." />
      ) : (
        !error && <Text color={colors.muted}>عم نجيب أوراقك…</Text>
      )}
      {recent && pick && <NextPick pick={pick} />}
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { backgroundColor: colors.cedar, padding: 20, gap: 14 },
  camera: { minHeight: 168, borderRadius: 20, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 12 },
});
