import { Text as RNText, type TextProps } from 'react-native';

import { colors, fontSize, fonts } from '@/constants/theme';

export interface AppTextProps extends TextProps {
  size?: number;
  weight?: keyof typeof fonts;
  color?: string;
  center?: boolean;
}

/** All text in the app, aligned to the start of the line (the right side, in Arabic). */
export function Text({ size = fontSize.body, weight = 'regular', color = colors.ink, center, style, ...rest }: AppTextProps) {
  return (
    <RNText
      // The text is already large; very large phone settings would push buttons off the screen.
      maxFontSizeMultiplier={1.3}
      {...rest}
      style={[{ fontFamily: fonts[weight], fontSize: size, lineHeight: Math.round(size * 1.5), color, textAlign: center ? 'center' : 'start' }, style]}
    />
  );
}
