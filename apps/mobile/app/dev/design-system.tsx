/**
 * Design-system showcase screen (development only). Tokens and core components
 * are shown side by side here — the visually verifiable output of phase 0.
 * Route: /dev/design-system
 */
import { StyleSheet, Text, View } from 'react-native';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Fab,
  RoomTag,
  Screen,
  SkeletonList,
  StatCard,
  EmptyState,
} from '@/components';
import { formatCurrency, formatDate, formatDebt, formatDuration } from '@/lib/format';
import { colors, spacing, typography } from '@/lib/theme';

export default function DesignSystemScreen() {
  return (
    <>
      <Screen bottomInset={80}>
        <Text style={styles.h1}>Tasarım sistemi</Text>

        <Section title="Renkler">
          <View style={styles.swatches}>
            {(
              [
                ['primary', colors.primary],
                ['primarySoft', colors.primarySoft],
                ['accent', colors.accent],
                ['warning', colors.warning],
                ['danger', colors.danger],
                ['bg', colors.bg],
                ['surface', colors.surface],
                ['text', colors.text],
              ] as const
            ).map(([name, value]) => (
              <View key={name} style={styles.swatch}>
                <View style={[styles.chip, { backgroundColor: value }]} />
                <Text style={styles.caption}>{name}</Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title="Rozetler">
          <View style={styles.row}>
            <Badge label="4/10" variant="success" />
            <Badge label="2/10" variant="warning" />
            <Badge label={formatCurrency(1200)} variant="danger" />
            <Badge label="Planlı" variant="neutral" />
          </View>
        </Section>

        <Section title="Kat · salon etiketi">
          <View style={styles.row}>
            <RoomTag floor={1} room={2} />
            <RoomTag floor={2} room={3} />
            <RoomTag floor={2} room={1} size="sm" />
          </View>
        </Section>

        <Section title="Avatar">
          <View style={styles.row}>
            <Avatar name="Ayşe Yılmaz" />
            <Avatar name="Emre Kaya" />
            <Avatar name="Zeynep Arslan" />
            <Avatar name="Deniz Öztürk" size={32} />
          </View>
        </Section>

        <Section title="Özet kartları">
          <View style={styles.row}>
            <StatCard
              value="18"
              label="Bugünkü seans"
              hint="2 tamamlandı · 1 iptal"
              style={styles.flex}
            />
            <StatCard
              value="3"
              label="Paketi bitmek üzere"
              hint="≤ 2 seans kaldı"
              tone="warning"
              style={styles.flex}
            />
          </View>
        </Section>

        <Section title="Butonlar">
          <Button label="Yeni randevu" onPress={() => {}} fullWidth />
          <Button label="Taslak" variant="secondary" onPress={() => {}} fullWidth />
          <Button label="Kaydediliyor" onPress={() => {}} loading fullWidth />
        </Section>

        <Section title="Kartlar">
          <Card>
            <Text style={styles.body}>Yüzey kartı — 16px köşe, çok hafif gölge.</Text>
          </Card>
          <Card tone="primary">
            <Text style={styles.body}>ŞU AN · 14:30 · 3 seans devam ediyor</Text>
          </Card>
          <Card dashed>
            <Text style={styles.caption}>+ Boş</Text>
          </Card>
        </Section>

        <Section title="Biçimlendirme">
          <Text style={styles.body}>{formatCurrency(12450)}</Text>
          <Text style={[styles.body, { color: colors.danger }]}>{formatDebt(1200)}</Text>
          <Text style={styles.body}>{formatDate(new Date())}</Text>
          <Text style={styles.body}>{formatDuration(90)}</Text>
        </Section>

        <Section title="Durumlar">
          <SkeletonList rows={2} />
          <EmptyState
            title="Bugün randevu yok"
            description="Yeni bir randevu oluşturarak başlayın."
            actionLabel="Yeni randevu"
            onAction={() => {}}
          />
        </Section>
      </Screen>
      <Fab icon="+" label="Yeni randevu" onPress={() => {}} />
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.h2}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  h1: { ...typography.h1, color: colors.text },
  h2: { ...typography.h2, color: colors.text },
  body: { ...typography.body, color: colors.text },
  caption: { ...typography.caption, color: colors.textMuted },
  section: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  flex: { flex: 1, minWidth: 140 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  swatch: { alignItems: 'center', gap: spacing.xs, width: 72 },
  chip: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
