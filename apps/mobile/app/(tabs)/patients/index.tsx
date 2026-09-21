import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Avatar, Badge, EmptyState, ErrorState, Fab, Screen, SkeletonList } from '@/components';
import { TextField } from '@/components/text-field';
import { NewPatientSheet } from '@/features/patients/new-patient-sheet';
import { usePatients, type PatientListItem } from '@/features/patients/api';
import { formatDebt } from '@/lib/format';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';
import { useDebounced } from '@/lib/use-debounced';

type Filter = 'all' | 'ending' | 'debt';

export default function PatientsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string; new?: string }>();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(
    params.filter === 'ending' || params.filter === 'debt' ? params.filter : 'all',
  );
  const [creating, setCreating] = useState(params.new === '1');

  const debouncedSearch = useDebounced(search);
  const patients = usePatients(debouncedSearch);

  const counts = useMemo(() => {
    const list = patients.data ?? [];
    return {
      all: list.length,
      // "Package running out" means one or two sessions left, not zero.
      ending: list.filter((p) => p.remainingSessions > 0 && p.remainingSessions <= 2).length,
      debt: list.filter((p) => p.balanceDue > 0).length,
    };
  }, [patients.data]);

  const visible = useMemo(() => {
    const list = patients.data ?? [];
    if (filter === 'ending') {
      return list.filter((p) => p.remainingSessions > 0 && p.remainingSessions <= 2);
    }
    if (filter === 'debt') return list.filter((p) => p.balanceDue > 0);
    return list;
  }, [patients.data, filter]);

  return (
    <>
      <Screen scroll={false} bottomInset={tabBarHeight} contentStyle={styles.screen}>
        <View>
          <Text style={styles.title}>Hastalar</Text>
          <Text style={styles.subtitle}>{counts.all} aktif hasta</Text>
        </View>

        <TextField
          value={search}
          onChangeText={setSearch}
          placeholder="Ad, telefon veya tanı ile ara"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          accessibilityLabel="Hasta ara"
        />

        <View style={styles.chips}>
          <Chip label="Tümü" active={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip
            label={`Paketi bitiyor (${counts.ending})`}
            active={filter === 'ending'}
            tone="warning"
            onPress={() => setFilter('ending')}
          />
          <Chip
            label={`Borçlu (${counts.debt})`}
            active={filter === 'debt'}
            tone="danger"
            onPress={() => setFilter('debt')}
          />
        </View>

        {patients.isPending ? (
          <SkeletonList rows={6} />
        ) : patients.isError ? (
          <ErrorState onRetry={() => void patients.refetch()} />
        ) : visible.length === 0 ? (
          <PatientsEmptyState searching={search.length > 0} onCreate={() => setCreating(true)} />
        ) : (
          <FlatList
            data={visible}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            renderItem={({ item }) => (
              <PatientRow
                patient={item}
                onPress={() => router.push(`/(tabs)/patients/${item.id}`)}
              />
            )}
          />
        )}
      </Screen>

      <Fab icon="+" label="Yeni hasta" onPress={() => setCreating(true)} style={styles.fab} />

      <NewPatientSheet
        visible={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          router.push(`/(tabs)/patients/${id}`);
        }}
      />
    </>
  );
}

type ChipTone = 'neutral' | 'warning' | 'danger';

type ChipProps = Readonly<{
  label: string;
  active: boolean;
  onPress: () => void;
  tone?: ChipTone;
}>;

function Chip({ label, active, onPress, tone = 'neutral' }: ChipProps) {
  const activeStyle = chipActiveStyles[tone];
  const activeLabel = chipActiveLabelStyles[tone];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && activeStyle]}
    >
      <Text style={[styles.chipLabel, active && activeLabel]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function PatientRow({
  patient,
  onPress,
}: Readonly<{
  patient: PatientListItem;
  onPress: () => void;
}>) {
  const subtitle = [patient.diagnosis, patient.therapistName].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={patient.fullName}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <Avatar name={patient.fullName} />

      <View style={styles.rowBody}>
        <Text style={styles.name} numberOfLines={1}>
          {patient.fullName}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {subtitle || 'Tanı girilmemiş'}
        </Text>
      </View>

      <View style={styles.rowEnd}>
        {patient.totalSessions > 0 ? (
          <Badge
            label={`${patient.totalSessions - patient.remainingSessions}/${patient.totalSessions}`}
            variant={patient.remainingSessions <= 2 ? 'warning' : 'success'}
          />
        ) : null}
        {patient.balanceDue > 0 ? (
          <Badge label={`! ${formatDebt(patient.balanceDue)}`} variant="danger" />
        ) : null}
      </View>
    </Pressable>
  );
}

/** Searching and "no patients yet" are different situations with different advice. */
function PatientsEmptyState({
  searching,
  onCreate,
}: Readonly<{ searching: boolean; onCreate: () => void }>) {
  if (searching) {
    return (
      <EmptyState title="Eşleşen hasta yok" description="Aramayı değiştirip tekrar deneyin." />
    );
  }

  return (
    <EmptyState
      title="Henüz hasta yok"
      description="İlk hastayı ekleyerek başlayın."
      actionLabel="Yeni hasta"
      onAction={onCreate}
    />
  );
}

const styles = StyleSheet.create({
  screen: { gap: spacing.md },
  title: { ...typography.h1, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted },

  chips: { flexDirection: 'row', gap: spacing.xs },
  chip: {
    flexShrink: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  chipActiveNeutral: { backgroundColor: colors.primarySoft },
  chipActiveWarning: { backgroundColor: colors.warningSoft },
  chipActiveDanger: { backgroundColor: colors.dangerSoft },
  chipLabel: { ...typography.label, color: colors.textMuted },
  chipLabelNeutral: { color: colors.primary },
  chipLabelWarning: { color: colors.warningText },
  chipLabelDanger: { color: colors.danger },

  list: { gap: spacing.sm, paddingBottom: spacing.xxxl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  rowPressed: { opacity: 0.85 },
  rowBody: { flex: 1, gap: 2 },
  name: { ...typography.bodyStrong, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  rowEnd: { alignItems: 'flex-end', gap: spacing.xs },

  fab: { bottom: tabBarHeight + spacing.lg },
});

const chipActiveStyles: Record<ChipTone, object> = {
  neutral: styles.chipActiveNeutral,
  warning: styles.chipActiveWarning,
  danger: styles.chipActiveDanger,
};

const chipActiveLabelStyles: Record<ChipTone, object> = {
  neutral: styles.chipLabelNeutral,
  warning: styles.chipLabelWarning,
  danger: styles.chipLabelDanger,
};
