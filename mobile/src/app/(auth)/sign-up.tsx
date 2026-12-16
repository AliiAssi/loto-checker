import { useEffect, useState } from 'react';

import { Field } from '@/components/Field';
import { PRIVACY_REQUIRED, PrivacyConsent } from '@/components/PrivacyConsent';
import { Button, Notice, Screen, TopBar } from '@/components/ui';
import { type ApiError, type AuthConfigDto, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function SignUpScreen() {
  const { signedIn } = useAuth();
  const [config, setConfig] = useState<AuthConfigDto | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Only for the password length hint; signing up reports its own errors.
  useEffect(() => {
    api.authConfig().then(setConfig, () => undefined);
  }, []);

  async function submit() {
    setError(null);
    if (!accepted) return setError(PRIVACY_REQUIRED);
    setBusy(true);
    try {
      await signedIn(await api.signUp({ name: name.trim(), email: email.trim(), password, acceptedPrivacy: accepted }));
    } catch (e) {
      setError((e as ApiError).display);
      setBusy(false);
    }
  }

  return (
    <Screen
      header={<TopBar title="حساب جديد" />}
      footer={
        <>
          {error && <Notice kind="error">{error}</Notice>}
          <Button label="افتح حساب" onPress={submit} busy={busy} />
        </>
      }
    >
      <Field label="الاسم" value={name} onChange={setName} autoComplete="name" />
      <Field label="الإيميل" value={email} onChange={setEmail} autoComplete="email" keyboard="email-address" ltr />
      <Field
        label="كلمة السر"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        secure
        ltr
        hint={`${config?.passwordMinLength ?? 8} حروف أو أرقام على الأقل`}
      />
      <PrivacyConsent accepted={accepted} onChange={setAccepted} />
    </Screen>
  );
}
