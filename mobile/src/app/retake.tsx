import { Redirect } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Button, Card, Screen, Title, TopBar } from '@/components/ui';
import { colors } from '@/constants/theme';
import { useScan } from '@/lib/scan';

// Same order as RETAKE_TIPS_AR in the backend; an extra tip gets a check mark.
const TIP_ICONS: IconName[] = ['light', 'flat', 'fill', 'still'];

/** The photo wasn't a ticket or couldn't be read: say why, and how to take a better one. */
export default function RetakeScreen() {
  const { scan, problem } = useScan();
  if (problem?.kind !== 'retake') return <Redirect href="/" />;
  return (
    <Screen
      header={<TopBar title="صوّر مرة تانية" />}
      footer={
        <>
          <Button label="صوّر مرة تانية" icon="camera" onPress={() => scan('camera')} />
          <Button label="اختار صورة من التلفون" icon="image" kind="secondary" onPress={() => scan('gallery')} />
        </>
      }
    >
      <Title>{problem.message}</Title>
      <Card style={{ gap: 20, paddingVertical: 20 }}>
        {problem.tips.map((tip, i) => (
          <View key={tip} style={st.tip}>
            <Icon name={TIP_ICONS[i] ?? 'check'} size={34} color={colors.cedar} />
            <Text style={{ flex: 1 }}>{tip}</Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({ tip: { flexDirection: 'row', alignItems: 'center', gap: 14 } });
