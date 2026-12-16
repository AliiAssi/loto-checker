import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Button, Notice, Screen, TabHeader } from '@/components/ui';
import { colors, fontSize, radius } from '@/constants/theme';
import { type ApiError, api } from '@/lib/api';
import { appVersion } from '@/lib/appUpdates';
import { useAuth } from '@/lib/auth';
import { registerForPush } from '@/lib/push';

export default function SettingsScreen() {
  const { user, refresh, signOut } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState<'name' | 'notify' | null>(null);

  if (!user) return null;

  async function save(what: 'name' | 'notify', patch: { name?: string; notify?: boolean }, done: string) {
    setMessage(null);
    setBusy(what);
    try {
      await api.updateMe(patch);
      if (patch.notify === true) await registerForPush().catch(() => null);
      await refresh();
      setMessage({ text: done, error: false });
    } catch (e) {
      setMessage({ text: (e as ApiError).display, error: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen
      inTabs
      header={<TabHeader title="حسابي" />}
      footer={
        <>
          <Text size={18} color={colors.muted} center>
            {user.email}
          </Text>
          <Button label="اطلع من الحساب" kind="danger" onPress={signOut} />
          <Text size={fontSize.small} color={colors.muted} center>
            الإصدار {appVersion()}
          </Text>
        </>
      }
    >
      {message && <Notice kind={message.error ? 'error' : 'info'}>{message.text}</Notice>}
      <Field label="الاسم" value={name} onChange={setName} autoComplete="name" />
      <Button label="احفظ الاسم" busy={busy === 'name'} onPress={() => save('name', { name }, 'انحفظ الاسم.')} />
      <NotifySwitch
        on={user.notify}
        onToggle={() => busy === null && save('notify', { notify: !user.notify }, user.notify ? 'وقّفنا الإشعارات.' : 'الإشعارات شغّالة.')}
      />
    </Screen>
  );
}

/** The whole row is the switch, and it says its state in words. */
function NotifySwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel="خبّرني لما تطلع النتيجة" accessibilityState={{ checked: on }} onPress={onToggle} style={st.switchRow}>
      <Icon name={on ? 'bell' : 'bellOff'} size={32} color={colors.cedar} />
      <View style={{ flex: 1 }}>
        <Text weight="semibold">خبّرني لما تطلع النتيجة</Text>
        <Text size={fontSize.small} color={colors.muted}>
          {on ? 'شغّال' : 'موقّف'}
        </Text>
      </View>
      <View style={[st.track, on ? { backgroundColor: colors.cedar, justifyContent: 'flex-end' } : { backgroundColor: colors.muted, justifyContent: 'flex-start' }]}>
        <View style={st.thumb} />
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  switchRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.paper, borderRadius: radius, paddingHorizontal: 16, paddingVertical: 12 },
  track: { width: 68, height: 40, borderRadius: 20, padding: 4, flexDirection: 'row' },
  thumb: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.paper },
});
