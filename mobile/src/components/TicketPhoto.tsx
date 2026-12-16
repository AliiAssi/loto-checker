import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius } from '@/constants/theme';
import { Icon } from './Icon';
import { Text } from './Text';
import { Button } from './ui';

/** The middle of the customer's photo (where the numbers are), and the whole photo full screen. */
export function TicketPhoto({ uri }: { uri: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="كبّر صورة الورقة" onPress={() => setOpen(true)} style={st.card}>
        <Image source={{ uri }} style={st.preview} contentFit="cover" />
        <View style={st.zoom}>
          <Icon name="zoomIn" color="#fff" />
          <Text weight="semibold" color="#fff">
            كبّر الصورة
          </Text>
        </View>
      </Pressable>
      {open && <FullPhoto uri={uri} onClose={() => setOpen(false)} />}
    </>
  );
}

function FullPhoto({ uri, onClose }: { uri: string; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const [ratio, setRatio] = useState(16 / 9);
  const [zoomed, setZoomed] = useState(false);
  const [height, setHeight] = useState(0);
  const down = useRef<ScrollViewInstance>(null);
  const across = useRef<ScrollViewInstance>(null);
  const photoWidth = width * (zoomed ? 2 : 1);
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[st.full, { paddingTop: top, paddingBottom: bottom + 12 }]}>
        {/* Zooming keeps the middle of the photo in view: that's where the numbers are. */}
        <ScrollView
          ref={down}
          style={{ flex: 1 }}
          contentContainerStyle={st.center}
          onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
          onContentSizeChange={(_, h) => down.current?.scrollTo({ y: Math.max(0, (h - height) / 2), animated: false })}
        >
          <ScrollView ref={across} horizontal onContentSizeChange={(w) => across.current?.scrollTo({ x: (w - width) / 2, animated: false })}>
            <Image
              source={{ uri }}
              accessibilityLabel="صورة الورقة"
              style={{ width: photoWidth, height: photoWidth * ratio }}
              contentFit="contain"
              onLoad={({ source }) => setRatio(source.height / source.width)}
            />
          </ScrollView>
        </ScrollView>
        <View style={st.actions}>
          <Button kind="onGreen" icon={zoomed ? 'zoomOut' : 'zoomIn'} label={zoomed ? 'صغّر الصورة' : 'كبّر أكتر'} onPress={() => setZoomed((z) => !z)} />
          <Button kind="white" label="رجوع للأرقام" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: '#2B302D', borderRadius: radius, overflow: 'hidden' },
  preview: { width: '100%', height: 190 },
  zoom: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  full: { flex: 1, backgroundColor: '#000' },
  center: { flexGrow: 1, justifyContent: 'center' },
  actions: { gap: 12, paddingHorizontal: 20, paddingTop: 12 },
});
