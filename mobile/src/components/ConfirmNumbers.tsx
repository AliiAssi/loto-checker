import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontSize, radius, tapTarget } from '@/constants/theme';
import { type ApiError, type TicketDetailDto, api } from '@/lib/api';
import { photoUri } from '@/lib/photo';
import { useScan } from '@/lib/scan';
import { two } from './Ball';
import { NumberPad } from './NumberPad';
import { Text } from './Text';
import { TicketPhoto } from './TicketPhoto';
import { Button, Notice, Screen, Title, TopBar } from './ui';

type Editing = { field: 'draw' } | { field: 'zeed' } | { field: 'number'; line: number; index: number };

/**
 * Compare the numbers with the ticket. The ones the app isn't sure of are yellow; tap any to fix it.
 * Lines are kept sorted like the server's (so "lines[0][3]" means the same number on both sides),
 * but shown highest first, as they're printed on the ticket.
 */
export function ConfirmNumbers({ ticket, onConfirmed }: { ticket: TicketDetailDto; onConfirmed: (t: TicketDetailDto) => void }) {
  const { scan } = useScan();
  const photo = photoUri(ticket.id);
  const checkAll = ticket.uncertainFields.includes('ticket_type');

  const [lines, setLines] = useState(() => ticket.lines.map((l) => [...l].sort((a, b) => a - b)));
  const [zeed, setZeed] = useState(ticket.zeed ?? '');
  const [drawNumber, setDrawNumber] = useState(String(ticket.drawFrom ?? ''));
  // Which NUMBERS are in doubt, not their places: a line re-sorts after a fix.
  const [doubtful, setDoubtful] = useState(() =>
    ticket.lines.map((line, i) =>
      line.filter((_, j) => [`lines[${i}][${j}]`, `lines[${i}]`, 'lines', 'ticket_type'].some((f) => ticket.uncertainFields.includes(f))),
    ),
  );
  const [doubtDraw, setDoubtDraw] = useState(checkAll || ticket.uncertainFields.includes('draw_number'));
  const [doubtZeed, setDoubtZeed] = useState(checkAll || ticket.uncertainFields.includes('zeed'));
  const [invalid, setInvalid] = useState<string[]>([]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const anyDoubt = doubtDraw || doubtZeed || doubtful.some((d) => d.length > 0);

  function save(value: string) {
    if (!editing) return;
    if (editing.field === 'draw') {
      setDrawNumber(value);
      setDoubtDraw(false);
    } else if (editing.field === 'zeed') {
      setZeed(value);
      setDoubtZeed(false);
    } else {
      const { line, index } = editing;
      const old = lines[line]?.[index];
      setLines((ls) => ls.map((l, i) => (i === line ? l.map((n, j) => (j === index ? Number(value) : n)).sort((a, b) => a - b) : l)));
      setDoubtful((ds) => ds.map((d, i) => (i === line ? d.filter((n) => n !== old) : d)));
    }
    setInvalid([]);
    setError(null);
    setEditing(null);
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      onConfirmed((await api.confirm(ticket.id, { drawNumber: Number(drawNumber), lines, zeed: zeed === '' ? null : zeed })).ticket);
    } catch (e) {
      const { display, details } = e as ApiError;
      setError(display);
      setInvalid(Array.isArray(details) ? details.map((d: { field?: string }) => d.field ?? '') : []);
      setBusy(false);
    }
  }

  return (
    <Screen
      header={<TopBar title={ticket.drawTitle} />}
      footer={
        <>
          {error && <Notice kind="error">{error}</Notice>}
          <Button label="الأرقام صح" icon="check" onPress={confirm} busy={busy} />
          <Button label="صوّر مرة تانية" icon="camera" kind="secondary" onPress={() => scan('camera')} />
        </>
      }
    >
      <View style={{ gap: 4 }}>
        <Title>{ticket.headline.title}</Title>
        <Text>
          {checkAll
            ? 'هيدا نوع ورقة لسا عم نتعلّمه. قارن كل الأرقام مع الورقة.'
            : anyDoubt
              ? 'الأصفر مش أكيدين منه. قارنه مع الورقة، وكبس عليه إذا غلط.'
              : 'قارن الأرقام مع الورقة. كبس على أي رقم لتصحّحه.'}
        </Text>
      </View>

      {photo && <TicketPhoto uri={photo} />}

      {lines.map((line, i) => (
        <View key={i} style={{ gap: 8 }}>
          {lines.length > 1 && (
            <Text weight="semibold" size={fontSize.small} color={colors.muted}>
              السطر {i + 1}
            </Text>
          )}
          <View style={st.chips}>
            {line
              .map((n, j) => ({ n, j }))
              .reverse()
              .map(({ n, j }) => (
                <Chip
                  key={`${j}-${n}`}
                  label={two(n)}
                  doubt={doubtful[i]?.includes(n) ?? false}
                  invalid={invalid.includes(`lines[${i}][${j}]`) || invalid.includes(`lines[${i}]`)}
                  onPress={() => setEditing({ field: 'number', line: i, index: j })}
                />
              ))}
          </View>
        </View>
      ))}

      <View style={{ gap: 8 }}>
        <FieldRow label="رقم السحب" value={drawNumber} doubt={doubtDraw} invalid={invalid.includes('draw_number')} onPress={() => setEditing({ field: 'draw' })} />
        <FieldRow label="زيد" value={zeed || 'ما في'} doubt={doubtZeed} invalid={invalid.includes('zeed')} onPress={() => setEditing({ field: 'zeed' })} />
      </View>

      {editing && (
        <NumberPad
          title={editing.field === 'draw' ? 'شو الرقم تحت «رقم السحب»؟' : editing.field === 'zeed' ? 'شو رقم زيد على الورقة؟' : 'شو الرقم المكتوب على الورقة؟'}
          current={editing.field === 'draw' ? drawNumber : editing.field === 'zeed' ? zeed : two(lines[editing.line]?.[editing.index] ?? 0)}
          maxLength={editing.field === 'number' ? 2 : 5}
          emptyLabel={editing.field === 'zeed' ? 'ما في زيد على الورقة' : undefined}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </Screen>
  );
}

function Chip({ label, doubt, invalid, onPress }: { label: string; doubt: boolean; invalid: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}${invalid ? '، غلط' : doubt ? '، مش أكيد' : ''}، كبس لتصحّح`}
      onPress={onPress}
      style={[st.chip, doubt && st.doubt, invalid && st.invalid]}
    >
      <Text size={26} weight="bold" maxFontSizeMultiplier={1.1}>
        {label}
      </Text>
    </Pressable>
  );
}

function FieldRow({ label, value, doubt, invalid, onPress }: { label: string; value: string; doubt: boolean; invalid: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}${invalid ? '، غلط' : doubt ? '، مش أكيد' : ''}، كبس لتصحّح`}
      onPress={onPress}
      style={[st.field, doubt && st.doubt, invalid && st.invalid]}
    >
      <Text>{label}</Text>
      <Text size={fontSize.large} weight="bold">
        {value}
      </Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  chips: { direction: 'ltr', flexDirection: 'row', flexWrap: 'wrap', columnGap: '2%', rowGap: 8 },
  chip: { width: '32%', minHeight: tapTarget, borderRadius: 32, borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  field: { minHeight: tapTarget, borderRadius: radius, borderWidth: 2, borderColor: colors.muted, backgroundColor: colors.paper, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  doubt: { backgroundColor: colors.uncertain },
  invalid: { backgroundColor: colors.uncertain, borderColor: colors.danger, borderWidth: 5 },
});
