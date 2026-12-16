import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';

import { api } from './api';

// Result notifications. The backend sends to the "results" channel. Push needs a development
// or release build: Expo Go on Android can't receive remote notifications (SDK 53+).

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function registerForPush(): Promise<string | null> {
  if (Constants.executionEnvironment === 'storeClient') return null; // Expo Go
  await Notifications.setNotificationChannelAsync('results', {
    name: 'نتائج اللوتو',
    importance: AndroidImportance.HIGH,
  });
  let { granted } = await Notifications.getPermissionsAsync();
  if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.setPushToken(token);
  return token;
}
