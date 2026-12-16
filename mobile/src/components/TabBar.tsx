import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fontSize, radius } from '@/constants/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: 'الرئيسية', icon: 'home' },
  history: { label: 'أوراقي', icon: 'ticket' },
  settings: { label: 'حسابي', icon: 'user' },
};

/** Three big buttons at the bottom, easy to reach with a thumb. */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={[st.bar, { paddingBottom: 8 + bottom }]} accessibilityRole="tablist">
      {state.routes.map((route, i) => {
        const tab = TABS[route.name];
        if (!tab) return null;
        const active = state.index === i;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!active && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: active }}
            onPress={onPress}
            style={[st.tab, active && { backgroundColor: colors.tint }]}
          >
            <Icon name={tab.icon} color={active ? colors.cedar : colors.muted} />
            <Text size={fontSize.small} weight={active ? 'bold' : 'medium'} color={active ? colors.cedar : colors.muted} maxFontSizeMultiplier={1.15}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, backgroundColor: colors.paper, borderTopWidth: 2, borderTopColor: colors.line },
  tab: { flex: 1, minHeight: 68, borderRadius: radius, alignItems: 'center', justifyContent: 'center' },
});
