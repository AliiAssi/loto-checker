import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { colors } from '@/constants/theme';
import { Text } from './Text';

export type BallState = 'plain' | 'match' | 'bonus' | 'drawn';

export const two = (n: number) => String(n).padStart(2, '0');

const LABEL: Partial<Record<BallState, string>> = { match: '، طلع بالسحب', bonus: '، الرقم الإضافي' };

/** The width inside a card: the screen minus the page and card padding. */
const useCardWidth = () => useWindowDimensions().width - 2 * 20 - 2 * 16;

function Ball({ n, state = 'plain', size }: { n: number; state?: BallState; size: number }) {
  return (
    <View
      accessible
      accessibilityLabel={`${n}${LABEL[state] ?? ''}`}
      style={[b.ball, { width: size, height: size, borderRadius: size / 2 }, b[state]]}
    >
      <Text allowFontScaling={false} weight="bold" size={Math.round(size * 0.43)} color={state === 'plain' ? colors.ink : '#fff'} style={b.text}>
        {two(n)}
      </Text>
    </View>
  );
}

/** A ticket line. Numbers read left to right, as printed on the ticket; longer lines wrap. */
export function BallLine({ numbers, matched = [], bonus }: { numbers: number[]; matched?: number[]; bonus?: number | null }) {
  const size = Math.min(46, Math.floor((useCardWidth() - 5 * 8) / 6));
  return (
    <View style={b.row}>
      {numbers.map((n) => (
        <Ball key={n} n={n} size={size} state={matched.includes(n) ? 'match' : n === bonus ? 'bonus' : 'plain'} />
      ))}
    </View>
  );
}

/** The numbers of the draw: 6 black balls, then the bonus in red. */
export function DrawnBalls({ main, bonus }: { main: number[]; bonus: number }) {
  const size = Math.min(36, Math.floor((useCardWidth() - 7 * 6 - 14) / 7));
  return (
    <View style={[b.row, { gap: 6, flexWrap: 'nowrap' }]}>
      {main.map((n) => (
        <Ball key={n} n={n} size={size} state="drawn" />
      ))}
      <Text allowFontScaling={false} weight="bold" style={b.text}>
        +
      </Text>
      <Ball n={bonus} size={size} state="bonus" />
    </View>
  );
}

/** The 5 Zeed digits; the last `won` ones are highlighted. */
export function ZeedDigits({ zeed, won = 0 }: { zeed: string; won?: number }) {
  return (
    <View style={b.row} accessible accessibilityLabel={`زيد ${zeed}`}>
      {[...zeed].map((digit, i) => {
        const hit = i >= zeed.length - won;
        return (
          <View key={i} style={[b.digit, hit && b.match]}>
            <Text allowFontScaling={false} weight="bold" size={22} color={hit ? '#fff' : colors.ink} style={b.text}>
              {digit}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const b = StyleSheet.create({
  row: { direction: 'ltr', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ball: { borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  text: { lineHeight: undefined, textAlign: 'center', includeFontPadding: false },
  plain: {},
  match: { backgroundColor: colors.cedar, borderColor: colors.cedar },
  bonus: { backgroundColor: colors.bonus, borderColor: colors.bonus },
  drawn: { backgroundColor: colors.ink, borderColor: colors.ink },
  digit: { width: 44, height: 48, borderRadius: 8, borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
});
