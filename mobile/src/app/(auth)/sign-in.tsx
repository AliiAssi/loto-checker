import { router } from 'expo-router';
import { useState } from 'react';

import { Field } from '@/components/Field';
import { Button, Notice, Screen, TextLink, TopBar } from '@/components/ui';
import { type ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function SignInScreen() {
  const { signedIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      await signedIn(await api.logIn({ email: email.trim(), password }));
    } catch (e) {
      setError((e as ApiError).display);
      setBusy(false);
    }
  }

  return (
    <Screen header={<TopBar title="تسجيل الدخول" />}>
      {error && <Notice kind="error">{error}</Notice>}
      <Field label="الإيميل" value={email} onChange={setEmail} autoComplete="email" keyboard="email-address" ltr />
      <Field label="كلمة السر" value={password} onChange={setPassword} autoComplete="current-password" secure ltr />
      <Button label="فوت" onPress={submit} busy={busy} />
      <TextLink label="ما عندي حساب، بدي افتح واحد" onPress={() => router.replace('/sign-up')} />
    </Screen>
  );
}
