import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { startOfMonth, startOfYear, subDays } from 'date-fns';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  Screen,
  SkeletonList,
  StatCard,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import { useMonthlyRevenue, useRevenueSummary } from '@/features/reports/api';
import { RevenueChart } from '@/features/reports/revenue-chart';
import { formatCurrency, formatDate } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Period = 'month' | 'days30' | 'year';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'month', label: 'Bu ay' },
  { key: 'days30', label: 'Son 30 gün' },
  { key: 'year', label: 'Bu yıl' },
];

export default function ReportsScreen() {
  const router = useRouter();
  const { isAdmin } = useSession();
  const [period, setPeriod] = useState<Period>('month');

  const { from, to } = useMemo(() => {
    const today = new Date();
    if (period === 'days30') return { from: subDays(today, 29), to: today };
    if (period === 'year') return { from: startOfYear(today), to: today };
    return { from: startOfMonth(today), to: today };
  }, [period]);

  const summary = useRevenueSummary(from, to, { enabled: isAdmin });
  const monthly = useMonthlyRevenue(6, { enabled: isAdmin });

  // Reports are an admin module (docs/00-PROJE-GENEL.md § 3); RLS would also
  // starve the figures for other roles, but the screen should say why.
  if (!isAdmin) {
    return (
      <Screen>
        <ScreenHeader title="Raporlar" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Raporları yalnızca klinik yöneticisi görüntüleyebilir."
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader
        title="Raporlar"
        subtitle={`${formatDate(from)} – ${formatDate(to)}`}
        right={<Badge label="Yönetici" variant="neutral" />}
      />

      <View style={styles.periods}>
        {PERIODS.map((option) => {
          const active = period === option.key;
          return (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setPeriod(option.key)}
              style={[styles.period, active && styles.periodActive]}
            >
              <Text style={[styles.periodLabel, active && styles.periodLabelActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {summary.isPending ? (
        <SkeletonList rows={2} rowHeight={130} />
      ) : summary.isError ? (
        <ErrorState onRetry={() => void summary.refetch()} />
      ) : (
        <>
          <View style={styles.statRow}>
            <StatCard
              icon="payment"
              value={formatCurrency(summary.data.collected)}
              label="Tahsil edilen"
              hint={`${summary.data.paymentCount} ödeme`}
              style={styles.stat}
            />
            <StatCard
              icon="hourglass"
              value={formatCurrency(summary.data.outstanding)}
              label="Bekleyen borç"
              hint={`${summary.data.outstandingPatients} hasta`}
              tone={summary.data.outstanding > 0 ? 'danger' : 'surface'}
              onPress={() => router.push('/(tabs)/patients?filter=debt')}
              style={styles.stat}
            />
          </View>

          <View style={styles.statRow}>
            <StatCard
              icon="package"
              value={String(summary.data.packagesSold)}
              label="Satılan paket"
              hint={formatCurrency(summary.data.packagesValue)}
              style={styles.stat}
            />
            <StatCard
              icon="calendarCheck"
              value={String(summary.data.sessionsDelivered)}
              label="Verilen seans"
              hint={`${summary.data.newPatients} yeni hasta`}
              style={styles.stat}
            />
          </View>

          {/* Collection rate is the figure an owner reaches for next: of
              everything billed, how much has actually come in. */}
          <Card>
            <Text style={styles.cardTitle}>Tahsilat oranı</Text>
            <CollectionRate
              collected={summary.data.collected}
              outstanding={summary.data.outstanding}
            />
          </Card>
        </>
      )}

      <Card>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Aylık tahsilat</Text>
          <Text style={styles.meta}>Son 6 ay</Text>
        </View>

        {monthly.isPending ? (
          <SkeletonList rows={1} rowHeight={140} />
        ) : monthly.isError ? (
          <ErrorState onRetry={() => void monthly.refetch()} />
        ) : (
          <View style={styles.chart}>
            <RevenueChart months={monthly.data} />
          </View>
        )}
      </Card>

      <Card tone="primary">
        <View style={styles.noteRow}>
          <Icon name="reports" size={18} color={colors.primary} />
          <Text style={styles.note}>
            Rakamlar ödeme ve randevu kayıtlarından türetilir. Bekleyen borç döneme değil, bugüne
            göre hesaplanır.
          </Text>
        </View>
      </Card>
    </Screen>
  );
}

function CollectionRate({
  collected,
  outstanding,
}: Readonly<{ collected: number; outstanding: number }>) {
  const billed = collected + outstanding;
  const rate = billed > 0 ? collected / billed : 0;

  return (
    <View style={styles.rate}>
      <View style={styles.rateHeader}>
        <Text style={styles.rateValue}>
          %{new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(rate * 100)}
        </Text>
        <Text style={styles.meta}>
          {formatCurrency(collected)} / {formatCurrency(billed)}
        </Text>
      </View>
      <View style={styles.rateTrack}>
        <View style={[styles.rateFill, { width: `${Math.round(rate * 100)}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  periods: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.neutralSoft,
    borderRadius: radius.md,
    padding: spacing.xs,
  },
  period: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  periodActive: { backgroundColor: colors.surface },
  periodLabel: { ...typography.caption, color: colors.textMuted },
  periodLabelActive: { color: colors.text, fontWeight: '600' },

  statRow: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1 },

  cardTitle: { ...typography.h3, color: colors.text },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  meta: { ...typography.caption, color: colors.textMuted },
  chart: { marginTop: spacing.lg },

  rate: { marginTop: spacing.md, gap: spacing.sm },
  rateHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  rateValue: { ...typography.stat, color: colors.primary },
  rateTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  rateFill: { height: 8, backgroundColor: colors.primary, borderRadius: radius.pill },

  noteRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  note: { ...typography.caption, color: colors.text, flex: 1 },
});
