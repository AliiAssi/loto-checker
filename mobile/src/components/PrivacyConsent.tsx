import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '@/constants/theme';
import { Icon } from './Icon';
import { Text } from './Text';
import { Card, Heading } from './ui';

const PRIVACY =
  'منحفظ اسمك وإيميلك وأرقام أوراقك لنفحصها. صور الأوراق بتضل على تلفونك. الصورة بتنقرا ببرامج ذكاء اصطناعي، والمسؤول عن التطبيق بيقدر يشوف الفحوصات.';

export const PRIVACY_REQUIRED = 'لازم توافق على شرح الخصوصية.';

/** What happens to the customer's data, and the box to accept it. Needed once, for a new account. */
export function PrivacyConsent({ accepted, onChange }: { accepted: boolean; onChange: (accepted: boolean) => void }) {
  return (
    <Card style={{ gap: 8 }}>
      <Heading>شو منعمل بمعلوماتك</Heading>
      <Text size={18}>{PRIVACY}</Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="موافق"
        accessibilityState={{ checked: accepted }}
        onPress={() => onChange(!accepted)}
        style={st.check}
      >
        <View style={[st.box, accepted && { backgroundColor: colors.cedar }]}>{accepted && <Icon name="check" color="#fff" />}</View>
        <Text weight="bold">موافق</Text>
      </Pressable>
    </Card>
  );
}

const st = StyleSheet.create({
  check: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14 },
  box: { width: 36, height: 36, borderRadius: 6, borderWidth: 3, borderColor: colors.cedar, alignItems: 'center', justifyContent: 'center' },
});
