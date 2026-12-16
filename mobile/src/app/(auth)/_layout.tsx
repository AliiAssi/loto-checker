import { Stack } from 'expo-router';

import { colors } from '@/constants/theme';

// Signed out, the app always opens on the welcome screen.
export const unstable_settings = { anchor: 'welcome' };

export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page }, animation: 'fade' }} />;
}
