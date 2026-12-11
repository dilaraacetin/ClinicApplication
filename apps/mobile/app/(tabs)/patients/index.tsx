import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Fab,
  Icon,
  Screen,
  SkeletonList,
} from '@/components';
import { TextField } from '@/components/text-field';
import { NewPatientSheet } from '@/features/patients/new-patient-sheet';
import { usePatients, type PatientListItem } from '@/features/patients/api';
import { formatDebt } from '@/lib/format';
import { colors, minTouchTarget, radius, spacing, typography } from '@/lib/theme';
import { useDebounced } from '@/lib/use-debounced';

type Filter = 'all' | 'ending' | 'debt';
type SortBy = 'name' | 'remaining' | 'debt';

export default function PatientsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string; new?: string }>();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(
    params.filter === 'ending' || params.filter === 'debt' ? params.filter : 'all',
  );
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [creating, setCreating] = useState(params.new === '1');

  const debouncedSearch = useDebounced(search);
  const patients = usePatients(debouncedSearch);

  const counts = useMemo(() => {
    const list = patients.data?.patients ?? [];
    return {
      all: list.length,
      // "Package running out" means one or two sessions left, not zero.
      ending: list.filter((p) => p.remainingSessions > 0 && p.remainingSessions <= 2).length,
      debt: list.filter((p) => p.balanceDue > 0).length,
    };
  }, [patients.data]);

  const visible = useMemo(() => {
    const list = [...(patients.data?.patients ?? [])];

    const filtered =
      filter === 'ending'
        ? list.filter((p) => p.remainingSessions > 0 && p.remainingSessions <= 2)
        : filter === 'debt'
          ? list.filter((p) => p.balanceDue > 0)
          : list;

    if (sortBy === 'remaining') {
      return filtered.sort((a, b) => a.remainingSessions - b.remainingSessions);
    }
    if (sortBy === 'debt') {
      return filtered.sort((a, b) => b.balanceDue - a.balanceDue);
    }
    return filtered.sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));
  }, [patients.data, filter, sortBy]);

  /** Cycles name → fewest sessions left → largest debt. */
  function cycleSort() {
    setSortBy((current) =>
      current === 'name' ? 'remaining' : current === 'remaining' ? 'debt' : 'name',
    );
  }

  return (
    <>
      <Screen scroll={false} safeAreaBottom={false} contentStyle={styles.screen}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Hastalar</Text>
            <Text style={styles.subtitle}>
              {counts.all} aktif hasta{sortBy !== 'name' ? ` · ${sortLabels[sortBy]}` : ''}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Sıralama: ${sortLabels[sortBy]}`}
            onPress={cycleSort}
            hitSlop={8}
            style={styles.circleButton}
          >
            <Icon name="sort" size={18} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.searchRow}>
          <View style={styles.searchIcon}>
            <Icon name="search" size={18} color={colors.textMuted} />
          </View>
          <TextField
            value={search}
            onChangeText={setSearch}
            placeholder="Ad, telefon veya tanı ile ara"
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            accessibilityLabel="Hasta ara"
            containerStyle={styles.searchField}
            style={styles.searchInput}
          />
        </View>

        <View style={styles.chips}>
          <Chip label="Tümü" active={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip
            label="Paketi bitiyor"
            count={counts.ending}
            active={filter === 'ending'}
            tone="warning"
            onPress={() => setFilter('ending')}
          />
          <Chip
            label="Borçlu"
            count={counts.debt}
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
          <Card style={styles.list}>
            {/*
              The chips, their counts and the sort describe only the patients
              that were loaded. Saying so is the difference between a short
              list and a misleading one — "Borçlu" is a worklist.
            */}
            {patients.data?.truncated ? (
              <Text style={styles.truncated}>
                Hasta sayısı çok yüksek: liste ilk {visible.length} hastayı gösteriyor, filtre ve
                sıralama da bu kadarını kapsıyor. Aradığınız hastayı arama kutusuyla bulabilirsiniz.
              </Text>
            ) : null}

            <View style={styles.listHeader}>
              <Text style={styles.listHeaderLabel}>HASTA</Text>
              <Text style={styles.listHeaderLabel}>KALAN SEANS</Text>
            </View>

            <FlatList
              data={visible}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              style={styles.listScroll}
              contentContainerStyle={styles.listBody}
              renderItem={({ item }) => (
                <PatientRow
                  patient={item}
                  onPress={() => router.push(`/(tabs)/patients/${item.id}`)}
                />
              )}
            />
          </Card>
        )}
      </Screen>

      <Fab icon="+" label="Yeni hasta" onPress={() => setCreating(true)} />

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

const sortLabels: Record<SortBy, string> = {
  name: 'ada göre',
  remaining: 'kalan seansa göre',
  debt: 'borca göre',
};

type ChipTone = 'neutral' | 'warning' | 'danger';

function Chip({
  label,
  count,
  active,
  onPress,
  tone = 'neutral',
}: Readonly<{
  label: string;
  count?: number;
  active: boolean;
  onPress: () => void;
  tone?: ChipTone;
}>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && chipActiveStyles[tone]]}
    >
      <Text style={[styles.chipLabel, active && chipActiveLabels[tone]]} numberOfLines={1}>
        {label}
      </Text>
      {count !== undefined && count > 0 ? (
        <View style={[styles.chipCount, chipCountStyles[tone]]}>
          <Text style={[styles.chipCountLabel, chipCountLabels[tone]]}>{count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function PatientRow({
  patient,
  onPress,
}: Readonly<{ patient: PatientListItem; onPress: () => void }>) {
  const subtitle = [patient.diagnosis, patient.therapistName].filter(Boolean).join(' · ');
  const used = patient.totalSessions - patient.remainingSessions;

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
            label={`${used}/${patient.totalSessions}`}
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
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headerText: { flex: 1, gap: 2 },
  title: { ...typography.h1, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted },
  circleButton: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },

  searchRow: { justifyContent: 'center' },
  // The icon floats over the input's left padding; the input keeps its own
  // intrinsic height rather than trying to flex inside a column.
  searchIcon: { position: 'absolute', left: spacing.md, zIndex: 1 },
  searchField: { alignSelf: 'stretch' },
  searchInput: { paddingLeft: 42 },

  chips: { flexDirection: 'row', gap: spacing.xs },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipLabel: { ...typography.caption, color: colors.textMuted },
  chipCount: {
    minWidth: 20,
    paddingHorizontal: spacing.xs,
    paddingVertical: 1,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  chipCountLabel: { ...typography.label },

  list: { flex: 1, padding: 0, overflow: 'hidden' },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  listHeaderLabel: { ...typography.label, color: colors.textMuted, letterSpacing: 0.5 },
  truncated: {
    ...typography.caption,
    color: colors.warning,
    backgroundColor: colors.warningSoft,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  listScroll: { flex: 1 },
  // Clears the floating action button, which sits above the tab bar.
  listBody: { paddingBottom: 96 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: { opacity: 0.85 },
  rowBody: { flex: 1, gap: 2 },
  name: { ...typography.bodyStrong, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  rowEnd: { alignItems: 'flex-end', gap: spacing.xs },
});

const chipActiveStyles: Record<ChipTone, object> = {
  neutral: { backgroundColor: colors.primary, borderColor: colors.primary },
  warning: { backgroundColor: colors.warningSoft, borderColor: colors.warningSoft },
  danger: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerSoft },
};

const chipActiveLabels: Record<ChipTone, object> = {
  neutral: { color: colors.onAccent, fontWeight: '600' },
  warning: { color: colors.warningText, fontWeight: '600' },
  danger: { color: colors.danger, fontWeight: '600' },
};

const chipCountStyles: Record<ChipTone, object> = {
  neutral: { backgroundColor: colors.neutralSoft },
  warning: { backgroundColor: colors.warningSoft },
  danger: { backgroundColor: colors.dangerSoft },
};

const chipCountLabels: Record<ChipTone, object> = {
  neutral: { color: colors.textMuted },
  warning: { color: colors.warningText },
  danger: { color: colors.danger },
};
