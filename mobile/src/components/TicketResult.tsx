import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontSize, radius } from '@/constants/theme';
import type { TicketDetailDto } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { VERDICT_LOOK } from '@/lib/verdict';
import { BallLine, DrawnBalls, ZeedDigits } from './Ball';
import { Icon } from './Icon';
import { Text } from './Text';
import { Button, Card, Dash, Heading, IconDot, Row, Screen, TopBar } from './ui';

type Draw = TicketDetailDto['draws'][number];

/** The answer first, then "keep the ticket", then the details. */
export function TicketResult({ ticket }: { ticket: TicketDetailDto }) {
  const { verdict } = ticket.headline;
  const single = ticket.draws.length === 1 ? ticket.draws[0] : undefined;
  const waiting = verdict === 'waiting';
  const unconfirmed = verdict === 'unconfirmed' || verdict === 'won_unconfirmed';
  // Open the draw that matters: a win, else the first one.
  const main = ticket.draws.find((d) => d.verdict === 'won' || d.verdict === 'won_unconfirmed') ?? ticket.draws[0];
  const footer = ticket.draws[0]?.display.footer;

  return (
    <Screen
      header={<TopBar title={ticket.drawDay && !waiting ? `${ticket.drawTitle} · ${ticket.drawDay}` : ticket.drawTitle} />}
      top={<Banner ticket={ticket} />}
      footer={
        <>
          <Button label="صوّر ورقة تانية" icon="camera" onPress={() => router.dismissTo('/')} />
          {waiting && <Button label="رجوع للرئيسية" icon="home" kind="secondary" onPress={() => router.dismissTo('/')} />}
        </>
      }
    >
      {waiting && <NotifyCard text="منبعتلك خبر على التلفون لما تطلع النتيجة." />}
      {unconfirmed && <NotifyCard text="عم نتأكّد من النتيجة. منبعتلك خبر لما تتأكّد." />}
      {footer && (
        <View style={st.safety}>
          <Icon name="ticket" size={34} />
          <Text weight="bold" style={{ flex: 1 }}>
            {footer}
          </Text>
        </View>
      )}
      {single ? (
        <>
          <Card>
            <Numbers draw={single} zeed={ticket.zeed} />
          </Card>
          {single.display.winningNumbers && (
            <Card>
              <Drawn draw={single} />
            </Card>
          )}
          <Deadline draw={single} />
        </>
      ) : (
        ticket.draws.map((draw) => <DrawSection key={draw.drawNumber} draw={draw} zeed={ticket.zeed} startOpen={draw === main} />)
      )}
    </Screen>
  );
}

function Banner({ ticket }: { ticket: TicketDetailDto }) {
  const { verdict, title, details, amount, amountUsdApprox } = ticket.headline;
  const look = VERDICT_LOOK[verdict];
  return (
    <View style={[st.banner, { backgroundColor: look.banner }, verdict === 'won_unconfirmed' && st.bannerDashed]} accessibilityLiveRegion="polite">
      <IconDot icon={look.icon} color={verdict === 'not_won' ? colors.page : colors.paper} size={76} />
      <Text size={verdict === 'unconfirmed' ? 32 : fontSize.result} weight="bold" center accessibilityRole="header" style={{ lineHeight: 56 }}>
        {title}
      </Text>
      {details.map((line) => (
        <Text key={line} size={22} weight="semibold" center>
          {line}
        </Text>
      ))}
      {amount && (
        <Text size={/\d/.test(amount) ? 32 : 24} weight="bold" center>
          {amount}
        </Text>
      )}
      {amountUsdApprox && (
        <Text weight="medium" center>
          {amountUsdApprox}
        </Text>
      )}
    </View>
  );
}

/** Promise a notification only when they're on; otherwise offer to turn them on. */
function NotifyCard({ text }: { text: string }) {
  const { user } = useAuth();
  const on = user?.notify ?? false;
  return (
    <Card>
      <View style={st.notify}>
        <Icon name={on ? 'bell' : 'bellOff'} size={34} color={colors.cedar} />
        <Text weight="semibold" style={{ flex: 1 }}>
          {on ? text : 'الإشعارات موقّفة. ارجع لهون لتشوف النتيجة، أو شغّلها.'}
        </Text>
      </View>
      {!on && <Button label="شغّل الإشعارات" icon="bell" kind="secondary" onPress={() => router.dismissTo('/settings')} />}
    </Card>
  );
}

/** The ticket's own lines and Zeed, with what matched and what each one won. */
function Numbers({ draw, zeed }: { draw: Draw; zeed: string | null }) {
  const d = draw.display;
  // Only a confirmed draw may say "nothing won".
  const final = draw.verdict === 'won' || draw.verdict === 'not_won';
  const several = d.lines.length > 1;
  return (
    <>
      <Heading>أرقامك</Heading>
      {d.lines.map((line, i) => (
        <View key={i} style={{ gap: 8 }}>
          {several && (
            <Text size={fontSize.small} weight="semibold" color={colors.muted}>
              السطر {i + 1}
            </Text>
          )}
          <BallLine numbers={line.numbers} matched={line.matched} bonus={line.bonusMatched ? d.winningNumbers?.bonus : null} />
          {line.prizes.map((p) => (
            <Row key={p.tier} label={p.count > 1 ? `${p.label} × ${p.count}` : p.label} value={p.amount} />
          ))}
          {several && final && line.prizes.length === 0 && <Text>ما في ربح</Text>}
        </View>
      ))}
      {zeed && (
        <>
          <Dash />
          <Heading>زيد</Heading>
          <ZeedDigits zeed={zeed} won={d.zeedResult?.wonDigits} />
          {d.zeedResult?.prizes.map((p) => (
            <Row key={p.label} label={p.label} value={p.amount} />
          ))}
          {final && d.zeedResult?.prizes.length === 0 && <Text>ما في ربح</Text>}
        </>
      )}
    </>
  );
}

function Drawn({ draw }: { draw: Draw }) {
  const w = draw.display.winningNumbers;
  if (!w) return null;
  return (
    <>
      <Heading>الأرقام اللي طلعت</Heading>
      <DrawnBalls main={w.main} bonus={w.bonus} />
      <Row label="زيد" value={w.zeed} />
    </>
  );
}

function Deadline({ draw }: { draw: Draw }) {
  const text = draw.display.claimDeadline;
  return text ? (
    <Text size={18} center>
      {text}
    </Text>
  ) : null;
}

/** One draw of a ticket that covers several: its answer, and the details when opened. */
function DrawSection({ draw, zeed, startOpen }: { draw: Draw; zeed: string | null; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const look = VERDICT_LOOK[draw.verdict];
  const title = `سحب ${draw.drawNumber}: ${draw.label}`;
  return (
    <Card style={{ paddingVertical: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={st.section}>
        <IconDot icon={look.icon} color={look.dot} size={48} />
        <View style={{ flex: 1 }}>
          <Text weight="bold">{title}</Text>
          {draw.drawDay && (
            <Text size={fontSize.small} color={colors.muted}>
              {draw.drawDay}
            </Text>
          )}
        </View>
        <View style={open && { transform: [{ rotate: '180deg' }] }}>
          <Icon name="down" color={colors.muted} />
        </View>
      </Pressable>
      {open && (
        <View style={{ gap: 14, paddingBottom: 8 }}>
          <Numbers draw={draw} zeed={zeed} />
          {draw.display.winningNumbers && <Dash />}
          <Drawn draw={draw} />
          <Deadline draw={draw} />
        </View>
      )}
    </Card>
  );
}

const st = StyleSheet.create({
  banner: { alignItems: 'center', gap: 4, paddingVertical: 24, paddingHorizontal: 20, borderBottomWidth: 2, borderBottomColor: colors.line },
  bannerDashed: { borderBottomWidth: 3, borderStyle: 'dashed', borderBottomColor: colors.ink },
  safety: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 3, borderStyle: 'dashed', borderColor: colors.ink, borderRadius: radius, backgroundColor: colors.paper, paddingVertical: 14, paddingHorizontal: 16 },
  notify: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  section: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14 },
});
