import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { two } from '@/components/Ball';
import { PRIVACY_REQUIRED, PrivacyConsent } from '@/components/PrivacyConsent';
import { Text } from '@/components/Text';
import { Button, Notice, Screen, TextLink, Title } from '@/components/ui';
import { colors } from '@/constants/theme';
import { ApiError, type AuthConfigDto, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { googleIdToken } from '@/lib/google';

/**
 * Google or email, like the web app. The Google button shows once the API has a client ID.
 * Someone new who comes with Google accepts the privacy note first.
 */
export default function WelcomeScreen() {
  const { top, bottom } = useSafeAreaInsets();
  const { signedIn } = useAuth();
  const [config, setConfig] = useState<AuthConfigDto | null>(null);
  const [newGoogleToken, setNewGoogleToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // If this fails, the email buttons still show and report their own errors.
  useEffect(() => {
    api.authConfig().then(setConfig, () => undefined);
  }, []);

  const clientId = config?.googleClientId ?? null;
  const email = config?.passwordSignIn ?? true;

  async function withGoogle() {
    if (!clientId) return;
    setError(null);
    setBusy(true);
    try {
      const idToken = await googleIdToken(clientId);
      if (!idToken) return;
      try {
        await signedIn(await api.google(idToken, false));
      } catch (e) {
        if ((e as ApiError).status !== 400) throw e;
        setNewGoogleToken(idToken);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.display : 'ما قدرنا نفوت بـ Google. جرّب مرة تانية أو فوت بالإيميل.');
    } finally {
      setBusy(false);
    }
  }

  if (newGoogleToken) return <GooglePrivacy idToken={newGoogleToken} onCancel={() => setNewGoogleToken(null)} />;

  return (
    <View style={[st.screen, { paddingTop: top, paddingBottom: bottom + 20 }]}>
      <Balls />
      <View style={st.body}>
        <Text size={42} weight="bold" color="#fff" accessibilityRole="header">
          فحص اللوتو
        </Text>
        <Text size={22} color="#fff">
          صوّر ورقة اللوتو ومنقلّك إذا ربحت، ومنبعتلك خبر لما تطلع النتيجة.
        </Text>
        <View style={{ flex: 1 }} />
        {error && <Notice kind="error">{error}</Notice>}
        {clientId && <Button kind="white" label="كمّل بحساب Google" onPress={withGoogle} busy={busy} />}
        {email && (
          <>
            <Button kind={clientId ? 'onGreen' : 'white'} label="فوت بالإيميل" onPress={() => router.push('/sign-in')} />
            <TextLink color="#fff" label="ما عندي حساب، بدي افتح واحد" onPress={() => router.push('/sign-up')} />
          </>
        )}
      </View>
    </View>
  );
}

/** The one step left for a new customer who came with Google. */
function GooglePrivacy({ idToken, onCancel }: { idToken: string; onCancel: () => void }) {
  const { signedIn } = useAuth();
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function open() {
    if (!accepted) return setError(PRIVACY_REQUIRED);
    setError(null);
    setBusy(true);
    try {
      await signedIn(await api.google(idToken, true));
    } catch (e) {
      setError((e as ApiError).display);
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <>
          {error && <Notice kind="error">{error}</Notice>}
          <Button label="افتح حساب" onPress={open} busy={busy} />
          <Button label="رجوع" kind="secondary" onPress={onCancel} />
        </>
      }
    >
      <Title>أهلا فيك</Title>
      <PrivacyConsent accepted={accepted} onChange={setAccepted} />
    </Screen>
  );
}

// Placed on a 390-wide drawing, scaled to the phone.
const BALLS = [
  { n: 7, x: 24, y: 34, size: 84, bg: colors.paper, fg: colors.ink },
  { n: 13, x: 128, y: 84, size: 112, bg: colors.win, fg: colors.ink },
  { n: 41, x: 262, y: 30, size: 92, bg: colors.paper, fg: colors.ink },
  { n: 22, x: 54, y: 176, size: 72, bg: colors.bonus, fg: '#fff' },
  { n: 36, x: 258, y: 172, size: 84, bg: colors.paper, fg: colors.ink },
];

function Balls() {
  const scale = Math.min(useWindowDimensions().width / 390, 1.2);
  return (
    <View style={{ width: 390 * scale, height: 270 * scale, alignSelf: 'center', direction: 'ltr' }} importantForAccessibility="no-hide-descendants">
      {BALLS.map(({ n, x, y, size, bg, fg }) => (
        <View
          key={n}
          style={[st.ball, { start: x * scale, top: y * scale, width: size * scale, height: size * scale, borderRadius: size, backgroundColor: bg }]}
        >
          <Text allowFontScaling={false} weight="bold" size={Math.round(size * 0.42 * scale)} color={fg} style={{ lineHeight: undefined, includeFontPadding: false }}>
            {two(n)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cedar },
  body: { flex: 1, paddingHorizontal: 20, gap: 12 },
  ball: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
