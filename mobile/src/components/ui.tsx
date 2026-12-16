import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fontSize, radius, tapTarget } from '@/constants/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/**
 * A screen: green behind the status bar, an optional fixed header, then scrolling content.
 * `footer` sits at the bottom of the content (pushed down when there is room).
 */
export function Screen({
  header,
  top,
  children,
  footer,
  inTabs,
}: {
  header?: ReactNode;
  /** Full-width content above the padded part, e.g. the result banner. */
  top?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** The tab bar already keeps clear of the phone's own buttons. */
  inTabs?: boolean;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      {header}
      <KeyboardAvoidingView behavior="padding" style={s.flex}>
        <ScrollView style={s.scroll} contentContainerStyle={s.grow} keyboardShouldPersistTaps="handled">
          {top}
          <View style={[s.content, { paddingBottom: 20 + (inTabs ? 0 : bottom) }]}>
            {children}
            {footer && <View style={s.footer}>{footer}</View>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** The green bar of an inner screen: a back button with its word, and the title. */
export function TopBar({ title }: { title: string }) {
  return (
    <View style={s.topbar}>
      <Pressable accessibilityRole="button" accessibilityLabel="رجوع" onPress={goBack} style={s.back}>
        <Icon name="back" color="#fff" />
        <Text weight="semibold" color="#fff">
          رجوع
        </Text>
      </Pressable>
      <Text weight="bold" color="#fff" style={s.topTitle} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

/** The green title of a tab. */
export function TabHeader({ title }: { title: string }) {
  return (
    <View style={s.tabHeader}>
      <Text size={fontSize.title} weight="bold" color="#fff" accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

export function Title({ children, center }: { children: ReactNode; center?: boolean }) {
  return (
    <Text size={fontSize.title} weight="bold" center={center} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text weight="bold" accessibilityRole="header">
      {children}
    </Text>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'danger' | 'white' | 'onGreen';
const BUTTON: Record<ButtonKind, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.cedar, fg: '#fff', border: colors.cedar },
  secondary: { bg: colors.paper, fg: colors.cedar, border: colors.cedar },
  danger: { bg: colors.paper, fg: colors.danger, border: colors.danger },
  white: { bg: colors.paper, fg: colors.cedar, border: colors.paper },
  onGreen: { bg: 'transparent', fg: '#fff', border: '#fff' },
};

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  busy,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  busy?: boolean;
}) {
  const { bg, fg, border } = BUTTON[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: busy ?? false }}
      onPress={busy ? undefined : onPress}
      style={({ pressed }) => [s.button, { backgroundColor: bg, borderColor: border }, pressed && { opacity: 0.8 }]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={30} color={fg} />}
          <Text size={21} weight="bold" color={fg} center style={{ flexShrink: 1 }}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

/** An underlined text link, still a full-size tap target. */
export function TextLink({ label, onPress, color = colors.cedar }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={s.link}>
      <Text weight="semibold" color={color} center style={{ textDecorationLine: 'underline' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Notice({ children, kind = 'info' }: { children: string; kind?: 'info' | 'error' | 'warn' }) {
  const error = kind === 'error';
  return (
    <View style={[s.notice, kind === 'warn' && { backgroundColor: colors.uncertain }, error && s.noticeError]} accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite">
      <Icon name={kind === 'info' ? 'check' : 'alert'} color={error ? colors.danger : colors.ink} />
      <Text weight="semibold" color={error ? colors.danger : colors.ink} style={s.flex}>
        {children}
      </Text>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** A receipt-style dashed divider. */
export function Dash() {
  return <View style={s.dash} />;
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={{ flexShrink: 1 }}>{label}</Text>
      <Text weight="bold" style={{ flexShrink: 1 }}>
        {value}
      </Text>
    </View>
  );
}

/** An icon in a coloured circle: the status of a ticket or a draw. */
export function IconDot({ icon, color, size = 52 }: { icon: IconName; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={Math.round(size * 0.58)} />
    </View>
  );
}

/** A full-screen message with one clear next step in `footer`. */
export function Message({
  icon,
  color = colors.tint,
  title,
  text,
  footer,
  header,
  inTabs,
}: {
  icon: IconName;
  color?: string;
  title: string;
  text: string;
  footer: ReactNode;
  header?: ReactNode;
  inTabs?: boolean;
}) {
  return (
    <Screen header={header} footer={footer} inTabs={inTabs}>
      <View style={s.message} accessibilityLiveRegion="polite">
        <IconDot icon={icon} color={color} size={104} />
        <Title center>{title}</Title>
        <Text size={22} center>
          {text}
        </Text>
      </View>
    </Screen>
  );
}

export function OfflineMessage({
  onRetry,
  header,
  inTabs,
  text = 'تأكّد من الاتصال وجرّب مرة تانية. أوراقك محفوظة.',
}: {
  onRetry: () => void;
  header?: ReactNode;
  inTabs?: boolean;
  text?: string;
}) {
  return (
    <Message
      icon="noInternet"
      title="ما في إنترنت"
      text={text}
      header={header}
      inTabs={inTabs}
      footer={<Button label="جرّب مرة تانية" icon="retry" onPress={onRetry} />}
    />
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  safe: { flex: 1, backgroundColor: colors.cedar },
  scroll: { flex: 1, backgroundColor: colors.page },
  content: { flexGrow: 1, padding: 20, gap: 16 },
  footer: { marginTop: 'auto', paddingTop: 4, gap: 12 },
  topbar: { minHeight: 72, backgroundColor: colors.cedar, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  back: { minHeight: 56, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  topTitle: { flexShrink: 1, paddingHorizontal: 8 },
  tabHeader: { backgroundColor: colors.cedar, paddingHorizontal: 20, paddingVertical: 14 },
  button: { minHeight: tapTarget, borderRadius: radius, borderWidth: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 8 },
  link: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  notice: { backgroundColor: colors.paper, borderRadius: radius, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  noticeError: { borderWidth: 3, borderColor: colors.danger },
  card: { backgroundColor: colors.paper, borderRadius: radius, padding: 16, gap: 14 },
  dash: { borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.muted },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12 },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingVertical: 24 },
});
