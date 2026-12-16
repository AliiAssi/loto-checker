import { I18nManager } from 'react-native';

// Same identity as the web app: cedar green, receipt-white, lottery balls.
// Elderly-friendly: body ≥ 20, results ≥ 34, tap targets ≥ 64, high contrast.
export const colors = {
  cedar: '#0E5B43',
  cedarDark: '#08412F',
  tint: '#DCE9E2',
  page: '#E9EFEA',
  paper: '#FFFFFF',
  ink: '#000000',
  muted: '#4A5550',
  line: '#C9D3CD',
  bonus: '#C8102E',
  uncertain: '#FFE066',
  win: '#F2B705',
  winPale: '#FFF3C4',
  danger: '#A4161A',
} as const;

export const fontSize = {
  small: 17,
  body: 20,
  large: 24,
  title: 30,
  result: 40,
} as const;

/** One font file per weight: on Android, `fontWeight` doesn't pick the right file by itself. */
export const fonts = {
  regular: 'IBMPlexSansArabic_400Regular',
  medium: 'IBMPlexSansArabic_500Medium',
  semibold: 'IBMPlexSansArabic_600SemiBold',
  bold: 'IBMPlexSansArabic_700Bold',
} as const;

/** Minimum height of anything tappable. */
export const tapTarget = 64;
export const radius = 14;

/**
 * `textAlign: 'start'` for text inputs. Everywhere else, use 'start' and 'end' directly. In an Android
 * input, though, 'start' follows the language being typed (a Latin email would sit on the opposite
 * side from an Arabic name), so here it is resolved from the app's direction, once.
 */
export const inputStart = I18nManager.isRTL ? 'right' : 'left';
