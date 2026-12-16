import { StyleSheet, TextInput, View } from 'react-native';

import { colors, fontSize, fonts, inputStart, radius, tapTarget } from '@/constants/theme';
import { Text } from './Text';

export function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: 'name' | 'email' | 'new-password' | 'current-password';
  keyboard?: 'email-address';
  secure?: boolean;
  /** Emails and passwords read in Latin order, but start on the same side as every other field. */
  ltr?: boolean;
  hint?: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text weight="semibold">{props.label}</Text>
      <TextInput
        accessibilityLabel={props.label}
        value={props.value}
        onChangeText={props.onChange}
        autoComplete={props.autoComplete}
        keyboardType={props.keyboard}
        secureTextEntry={props.secure}
        autoCapitalize="none"
        maxFontSizeMultiplier={1.3}
        style={[f.input, props.ltr && { writingDirection: 'ltr' }]}
      />
      {props.hint && (
        <Text size={fontSize.small} color={colors.muted}>
          {props.hint}
        </Text>
      )}
    </View>
  );
}

const f = StyleSheet.create({
  input: {
    minHeight: tapTarget,
    borderWidth: 2,
    borderColor: colors.muted,
    borderRadius: radius,
    backgroundColor: colors.paper,
    paddingHorizontal: 16,
    textAlign: inputStart,
    fontFamily: fonts.regular,
    fontSize: fontSize.body,
    color: colors.ink,
  },
});
