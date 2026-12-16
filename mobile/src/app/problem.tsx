import { Redirect } from 'expo-router';
import { Linking } from 'react-native';

import { Button, Message, OfflineMessage, TopBar } from '@/components/ui';
import { colors } from '@/constants/theme';
import { useScan } from '@/lib/scan';

/** A scan that couldn't even start or be sent: no permission, no internet, or a server message. */
export default function ProblemScreen() {
  const { scan, resend, problem } = useScan();
  const header = <TopBar title="فحص الورقة" />;

  if (problem?.kind === 'offline') {
    // This ticket isn't saved yet, so don't say it is; the photo is kept for the retry.
    return <OfflineMessage header={header} onRetry={resend} text="الورقة لسا ما انفحصت. تأكّد من الاتصال وجرّب مرة تانية، ما في داعي ترجع تصوّرها." />;
  }

  if (problem?.kind === 'permission') {
    const camera = problem.source === 'camera';
    return (
      <Message
        header={header}
        icon={camera ? 'camera' : 'image'}
        title={camera ? 'لازم تسمح للكاميرا' : 'لازم تسمح للصور'}
        text={camera ? 'التطبيق بيحتاج الكاميرا ليصوّر ورقة اللوتو.' : 'التطبيق بيحتاج الصور ليختار صورة ورقة اللوتو.'}
        footer={
          <>
            <Button label="افتح إعدادات التلفون" icon="settings" onPress={() => Linking.openSettings()} />
            {camera ? (
              <Button label="اختار صورة من التلفون" icon="image" kind="secondary" onPress={() => scan('gallery')} />
            ) : (
              <Button label="صوّر ورقة اللوتو" icon="camera" kind="secondary" onPress={() => scan('camera')} />
            )}
          </>
        }
      />
    );
  }

  if (problem?.kind === 'error') {
    return (
      <Message
        header={header}
        icon="alert"
        color={colors.uncertain}
        title="ما زبطت هالمرة"
        text={problem.message}
        footer={<Button label="جرّب مرة تانية" icon="retry" onPress={resend} />}
      />
    );
  }
  return <Redirect href="/" />;
}
