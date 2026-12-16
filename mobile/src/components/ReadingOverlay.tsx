import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { colors } from '@/constants/theme';
import { Text } from './Text';

const SLOW_AFTER_MS = 25_000;
const PHOTO = { width: 220, height: 300 };

/** "Reading the ticket…" over the whole screen, with the customer's own photo. */
export function ReadingOverlay({ photo }: { photo: string | null }) {
  return (
    <Modal visible={photo !== null} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => undefined}>
      {photo && <Reading photo={photo} />}
    </Modal>
  );
}

function Reading({ photo }: { photo: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={st.screen} accessibilityLiveRegion="polite">
      <View style={st.photo}>
        <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />
        <ScanLine />
      </View>
      <Text size={34} weight="bold" color="#fff" center>
        عم نقرا الورقة…
      </Text>
      <Text size={22} color="#fff" center>
        {slow ? 'عم ياخد وقت أكتر من العادة. خليك ناطر شوي.' : 'بتاخد كم ثانية.'}
      </Text>
    </View>
  );
}

function ScanLine() {
  const still = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (!still) y.set(withRepeat(withTiming(PHOTO.height - 8, { duration: 1800, easing: Easing.inOut(Easing.ease) }), -1, true));
  }, [still, y]);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return <Animated.View style={[st.line, moving]} />;
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cedar, alignItems: 'center', justifyContent: 'center', gap: 24, padding: 24 },
  photo: { ...PHOTO, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.cedarDark },
  line: { position: 'absolute', start: 0, end: 0, top: 0, height: 8, backgroundColor: colors.win },
});
