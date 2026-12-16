import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontSize, radius } from '@/constants/theme';
import type { TicketSummaryDto } from '@/lib/api';
import { VERDICT_LOOK } from '@/lib/verdict';
import { Icon } from './Icon';
import { Text } from './Text';
import { Card, IconDot } from './ui';

/** The tickets: the answer first, with an icon and words (never colour alone), then the draw. */
export function TicketList({ tickets, emptyText }: { tickets: TicketSummaryDto[]; emptyText: string }) {
  if (tickets.length === 0) {
    return (
      <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Icon name="ticket" size={44} color={colors.muted} />
        <Text center>{emptyText}</Text>
      </Card>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      {tickets.map((t) => {
        const look = VERDICT_LOOK[t.headline.verdict];
        const draw = t.drawDay ? `${t.drawTitle} · ${t.drawDay}` : t.drawTitle;
        return (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={`${t.headline.label}، ${draw}`}
            onPress={() => router.push(`/ticket/${t.id}`)}
            style={({ pressed }) => [st.row, pressed && { opacity: 0.8 }]}
          >
            <IconDot icon={look.icon} color={look.dot} />
            <View style={{ flex: 1 }}>
              <Text weight="bold">{t.headline.label}</Text>
              <Text size={fontSize.small} color={colors.muted}>
                {draw}
              </Text>
            </View>
            <Icon name="next" color={colors.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  row: { minHeight: 88, backgroundColor: colors.paper, borderRadius: radius, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
});
