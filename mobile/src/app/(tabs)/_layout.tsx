import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/TabBar';
import { Button, Message } from '@/components/ui';
import { colors } from '@/constants/theme';
import { useAuth } from '@/lib/auth';

export default function TabsLayout() {
  const { user, refresh, signOut } = useAuth();

  if (user?.status === 'pending') {
    return (
      <Message
        icon="clock"
        color={colors.uncertain}
        title="حسابك ناطر الموافقة"
        text="بس يوافق المسؤول، فيك تبلّش تفحص أوراقك."
        footer={
          <>
            <Button label="شوف إذا صار جاهز" icon="retry" onPress={refresh} />
            <Button label="اطلع من الحساب" kind="danger" onPress={signOut} />
          </>
        }
      />
    );
  }
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
