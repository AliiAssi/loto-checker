// One weight per import: importing from the package root would put all 7 weights in the app.
import { IBMPlexSansArabic_400Regular } from '@expo-google-fonts/ibm-plex-sans-arabic/400Regular';
import { IBMPlexSansArabic_500Medium } from '@expo-google-fonts/ibm-plex-sans-arabic/500Medium';
import { IBMPlexSansArabic_600SemiBold } from '@expo-google-fonts/ibm-plex-sans-arabic/600SemiBold';
import { IBMPlexSansArabic_700Bold } from '@expo-google-fonts/ibm-plex-sans-arabic/700Bold';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { OfflineMessage } from '@/components/ui';
import { colors } from '@/constants/theme';
import { useAppUpdates } from '@/lib/appUpdates';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ScanProvider } from '@/lib/scan';

SplashScreen.preventAutoHideAsync();

// Right-to-left layout is forced for the whole app by the expo-localization plugin (app.json).
export default function RootLayout() {
  useAppUpdates();
  const [fontsLoaded, fontsFailed] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  // Without the fonts the app still works, in the phone's own font.
  if (!fontsLoaded && !fontsFailed) return null;
  return (
    <AuthProvider>
      <StatusBar style="light" />
      <Navigation />
    </AuthProvider>
  );
}

/** Signed out → the welcome screens; signed in → the app. Tapping a result notification opens its ticket. */
function Navigation() {
  const { user, loading, offline, refresh } = useAuth();

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync();
  }, [loading]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const ticketId = response.notification.request.content.data?.ticketId;
      if (typeof ticketId === 'string') router.push(`/ticket/${ticketId}`);
    });
    return () => sub.remove();
  }, []);

  if (loading) return null;
  // Signed in before, but the phone can't reach the server: don't send them to the sign-in screen.
  if (offline && !user) return <OfflineMessage onRetry={refresh} />;

  return (
    <ScanProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page }, animation: 'fade' }}>
        <Stack.Protected guard={user !== null}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="ticket/[id]" />
          <Stack.Screen name="retake" />
          <Stack.Screen name="problem" />
        </Stack.Protected>
        <Stack.Protected guard={user === null}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </ScanProvider>
  );
}
