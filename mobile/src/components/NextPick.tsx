import { StyleSheet, View } from 'react-native';

import { colors, fontSize } from '@/constants/theme';
import type { NextPickDto } from '@/lib/api';
import { BallLine } from './Ball';
import { Text } from './Text';
import { Card } from './ui';

/** Suggested numbers for the next draw, at the bottom of the home page. Only a few accounts get any. */
export function NextPick({ pick }: { pick: NextPickDto }) {
  return (
    <>
      <Text size={fontSize.large} weight="bold" accessibilityRole="header">
        أرقام مقترحة
      </Text>
      <Card>
        <View style={st.draw}>
          <Text weight="bold">{pick.drawTitle}</Text>
          <Text size={fontSize.small} color={colors.muted}>
            {pick.drawDay}
          </Text>
        </View>
        <BallLine numbers={pick.main} />
        <Text size={fontSize.small} color={colors.muted}>
          {pick.note}
        </Text>
      </Card>
    </>
  );
}

const st = StyleSheet.create({
  draw: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12 },
});
