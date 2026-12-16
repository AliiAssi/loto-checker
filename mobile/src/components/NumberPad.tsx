import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fontSize, radius, tapTarget } from '@/constants/theme';
import { Text } from './Text';
import { Button } from './ui';

export interface NumberPadProps {
  /** What to type, e.g. "شو الرقم المكتوب على الورقة؟" */
  title: string;
  /** What the app read, to compare with. */
  current: string;
  maxLength: number;
  /** Zeed can be left empty: not every ticket has it. */
  emptyLabel?: string;
  onSave: (value: string) => void;
  onClose: () => void;
}

/** A big number pad from the bottom of the screen, for fixing one number. */
export function NumberPad({ title, current, maxLength, emptyLabel, onSave, onClose }: NumberPadProps) {
  const { bottom } = useSafeAreaInsets();
  const [draft, setDraft] = useState('');
  const press = (digit: string) => setDraft((d) => (d.length >= maxLength ? d : d + digit));
  return (
    <Modal transparent visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={st.shade}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="إلغاء" />
        <View style={st.sheet}>
          <ScrollView contentContainerStyle={[st.content, { paddingBottom: 20 + bottom }]}>
            <Text size={fontSize.large} weight="bold" center accessibilityRole="header">
              {title}
            </Text>
            <View style={st.draftRow}>
              {current !== '' && <Text color={colors.muted}>قرينا {current}</Text>}
              <View style={[st.draft, { minWidth: 56 + maxLength * 24 }]} accessibilityLiveRegion="polite" accessible accessibilityLabel={draft}>
                <Text size={36} weight="bold" center maxFontSizeMultiplier={1}>
                  {draft}
                </Text>
              </View>
            </View>
            <View style={st.keys}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <Key key={d} label={d} onPress={() => press(d)} />
              ))}
              <Key label="امحي" small onPress={() => setDraft('')} />
              <Key label="0" onPress={() => press('0')} />
              <Key label="إلغاء" small onPress={onClose} />
            </View>
            {draft !== '' && <Button label="خلص" icon="check" onPress={() => onSave(draft)} />}
            {draft === '' && emptyLabel && <Button label={emptyLabel} kind="secondary" onPress={() => onSave('')} />}
            {draft === '' && !emptyLabel && <View style={{ height: tapTarget }} />}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Key({ label, small, onPress }: { label: string; small?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [st.key, pressed && { backgroundColor: colors.tint }]}>
      <Text size={small ? 20 : 28} weight="bold" maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '92%', backgroundColor: colors.paper, borderTopStartRadius: 20, borderTopEndRadius: 20 },
  content: { padding: 20, gap: 14 },
  draftRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 16 },
  draft: { minHeight: 72, borderRadius: radius, borderWidth: 4, borderColor: colors.cedar, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  // Keys read left to right, like the phone's own number pad.
  keys: { direction: 'ltr', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  key: { width: '32%', minHeight: tapTarget, borderRadius: radius, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.page, alignItems: 'center', justifyContent: 'center' },
});
