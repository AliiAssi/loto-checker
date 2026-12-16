import { SymbolView } from 'expo-symbols';

import { colors } from '@/constants/theme';

// Google Material Symbols, through expo-symbols. "back" points right and "next" points left: the app is right-to-left.
const NAMES = {
  camera: 'photo_camera',
  image: 'image',
  home: 'home',
  ticket: 'receipt_long',
  user: 'person',
  back: 'chevron_right',
  next: 'chevron_left',
  down: 'keyboard_arrow_down',
  check: 'check',
  clock: 'schedule',
  minus: 'remove',
  alert: 'warning',
  bell: 'notifications',
  bellOff: 'notifications_off',
  zoomIn: 'zoom_in',
  zoomOut: 'zoom_out',
  noInternet: 'wifi_off',
  retry: 'refresh',
  light: 'light_mode',
  flat: 'table_restaurant',
  fill: 'fit_screen',
  still: 'vibration',
  star: 'star',
  settings: 'settings',
  close: 'close',
} as const;

export type IconName = keyof typeof NAMES;

/** Always decorative: the words next to it carry the meaning. */
export function Icon({ name, size = 28, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return <SymbolView name={{ android: NAMES[name], web: NAMES[name] }} size={size} tintColor={color} />;
}
