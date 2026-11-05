import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, EmptyState, ErrorState, Icon, SkeletonList } from '@/components';
import { useSession } from '@/features/auth/session';
import { usePatientPackages } from '@/features/billing/api';
import { useClinic } from '@/features/clinic/api';
import { usePatientNotes } from '@/features/notes/api';
import type { PatientDetail } from '@/features/patients/api';
import {
  measurementLabels,
  usePatientMeasurements,
  usePatientTimeline,
  useLogTimelineView,
  type TimelineEvent,
} from './api';
import { MeasurementSheet } from './measurement-sheet';
import { ReportSheet } from './report-sheet';
import { WeightChart } from './weight-chart';
import type { ReportData } from './report-template';
import { formatCurrency, formatDate } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Filter = 'all' | 'sessions' | 'measurements' | 'packages';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'sessions', label: 'Seanslar' },
  { key: 'measurements', label: 'Ölçümler' },
  { key: 'packages', label: 'Paketler' },
];

type TimelineTabProps = Readonly<{
  patient: PatientDetail;
  /** Driven by the screen header's "PDF raporu al" button. */
  exporting: boolean;
  onExportClose: () => void;
}>;

export function TimelineTab({ patient, exporting, onExportClose }: TimelineTabProps) {
  const { profile } = useSession();
  const [filter, setFilter] = useState<Filter>('all');
  const [addingMeasurement, setAddingMeasurement] = useState(false);

  const clinic = useClinic();
  const timeline = usePatientTimeline(patient.id);
  const measurements = usePatientMeasurements(patient.id);
  const packages = usePatientPackages(patient.id);
  // The timeline carries an 80-character excerpt, which is right for a card and
  // wrong for a report: § 4 asks for the full SOAP text, so the notes are
  // fetched separately and merged in by appointment.
  const notes = usePatientNotes(patient.id);
  // Seeing the whole history at once is its own audited event.
  useLogTimelineView(patient.id);

  const weights = useMemo(
    () =>
      (measurements.data ?? [])
        .filter((m) => m.kind === 'weight')
        .map((m) => ({ measuredAt: m.measuredAt, value: m.value })),
    [measurements.data],
  );

  /**
   * The room the patient is seen in most often — printed on the report as
   * "Seans salonu". A patient who has moved rooms once should still show where
   * they are actually treated, so this is the mode rather than the latest.
   */
  const usualRoom = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of timeline.data ?? []) {
      if (event.type !== 'session_completed' || !event.roomLabel) continue;
      counts.set(event.roomLabel, (counts.get(event.roomLabel) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [timeline.data]);

  const latestWeight = weights.at(-1) ?? null;
  const sessionCount = (timeline.data ?? []).filter(
    (event) => event.type === 'session_completed',
  ).length;

  const visible = useMemo(() => {
    const events = timeline.data ?? [];
    if (filter === 'sessions') return events.filter((e) => e.type === 'session_completed');
    if (filter === 'measurements') return events.filter((e) => e.type === 'measurement');
    if (filter === 'packages') return events.filter((e) => e.type === 'package_purchased');
    return events;
  }, [timeline.data, filter]);

  /** Assembles what the PDF prints, narrowed to the chosen period. */
  function buildReportData(from: Date | null, to: Date | null): ReportData {
    const inRange = (iso: string) => {
      if (!from || !to) return true;
      const at = new Date(iso).getTime();
      return at >= from.getTime() && at <= to.getTime();
    };

    const notesByAppointment = new Map(
      (notes.data ?? []).map((note) => [note.appointmentId, note]),
    );

    const sessions = (timeline.data ?? [])
      .filter((event) => event.type === 'session_completed' && inRange(event.occurredAt))
      .map((event) => {
        const session = event as Extract<TimelineEvent, { type: 'session_completed' }>;
        const note = notesByAppointment.get(session.appointmentId);
        return {
          date: session.occurredAt,
          sessionNumber: session.sessionNumber,
          therapistName: session.therapistName,
          roomLabel: session.roomLabel,
          isSubstitute: session.isSubstitute,
          // Full text when the note is loaded; the excerpt is the fallback so a
          // slow notes query degrades the report rather than emptying it.
          subjective: note?.subjective ?? session.subjective,
          objective: note?.objective ?? null,
          assessment: note?.assessment ?? null,
          plan: note?.plan ?? session.plan,
        };
      })
      // Oldest first: a treatment record reads forwards.
      .reverse();

    return {
      clinic: {
        name: clinic.data?.name ?? '',
        address: clinic.data?.address ?? null,
        phone: clinic.data?.phone ?? null,
      },
      // Filled in by the export itself, which is what assigns the number.
      reportNo: null,
      patient: {
        fullName: patient.fullName,
        birthDate: patient.birthDate,
        gender: patient.gender,
        patientNo: patient.patientNo,
        registeredAt: patient.registeredAt,
        diagnosis: patient.diagnosis,
        therapistName: patient.therapistName,
        roomLabel: usualRoom,
      },
      assessment: patient.initialAssessment,
      measurements: (measurements.data ?? []).filter((m) => inRange(m.measuredAt)),
      sessions,
      packages: (packages.data ?? [])
        .filter((item) => inRange(item.purchasedAt))
        .map((item) => ({
          name: item.name,
          purchasedAt: item.purchasedAt,
          totalSessions: item.totalSessions,
          usedSessions: item.usedSessions,
          price: item.price,
          balanceDue: item.balanceDue,
          status: item.status,
        })),
      sessionsUsed: patient.usedSessions,
      sessionsTotal: patient.totalSessions,
      generatedBy: profile?.full_name ?? '—',
      generatedAt: new Date(),
    };
  }

  if (timeline.isPending) return <SkeletonList rows={4} rowHeight={90} />;
  if (timeline.isError) return <ErrorState onRetry={() => void timeline.refetch()} />;

  return (
    <View style={styles.container}>
      {/* Summary strip */}
      <Card style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <Figure
            value={latestWeight ? `${latestWeight.value.toFixed(1)} kg` : '—'}
            label="Son kilo"
          />
          <View style={styles.divider} />
          <Figure value={`${sessionCount} seans`} label="Toplam" />
          <View style={styles.divider} />
          <Figure
            value={
              patient.totalSessions > 0
                ? `${patient.usedSessions}/${patient.totalSessions}`
                : 'Paket yok'
            }
            label="Aktif paket"
          />
        </View>
      </Card>

      {weights.length >= 3 ? (
        <Card>
          <WeightChart points={weights} />
        </Card>
      ) : null}

      {/* Filters */}
      <View style={styles.filters}>
        {FILTERS.map((option) => {
          const active = filter === option.key;
          return (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(option.key)}
              style={[styles.filter, active && styles.filterActive]}
            >
              <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {visible.length === 0 ? (
        <EmptyState
          title="Kayıt yok"
          description={
            filter === 'all'
              ? 'Bu hastaya ait klinik geçmiş henüz oluşmadı.'
              : 'Seçilen türde kayıt bulunamadı.'
          }
        />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => item.id}
          scrollEnabled={false}
          contentContainerStyle={styles.list}
          renderItem={({ item, index }) => (
            <TimelineRow event={item} last={index === visible.length - 1} />
          )}
        />
      )}

      <Button
        label="+  Ölçüm"
        variant="secondary"
        onPress={() => setAddingMeasurement(true)}
        style={styles.measureButton}
      />

      <MeasurementSheet
        patientId={patient.id}
        patientName={patient.fullName}
        visible={addingMeasurement}
        onClose={() => setAddingMeasurement(false)}
      />
      <ReportSheet
        patientId={patient.id}
        patientSubtitle={[patient.fullName, patient.diagnosis].filter(Boolean).join(' · ')}
        counts={{
          notes: (notes.data ?? []).filter((note) => note.status === 'final').length,
          measurements: (measurements.data ?? []).length,
        }}
        visible={exporting}
        onClose={onExportClose}
        buildData={buildReportData}
      />
    </View>
  );
}

function Figure({ value, label }: Readonly<{ value: string; label: string }>) {
  return (
    <View style={styles.figure}>
      <Text style={styles.figureValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/** `24` */
function formatDayNumber(value: string): string {
  return String(new Date(value).getDate());
}

/** `Eyl` */
function formatMonthShort(value: string): string {
  return new Intl.DateTimeFormat('tr-TR', { month: 'short' }).format(new Date(value));
}

/** A dated dot on the rail, with the event's own card beside it. */
function TimelineRow({ event, last }: Readonly<{ event: TimelineEvent; last: boolean }>) {
  const router = useRouter();
  const tone = eventTones[event.type];

  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <Text style={styles.railDay}>{formatDayNumber(event.occurredAt)}</Text>
        <Text style={styles.railMonth}>{formatMonthShort(event.occurredAt)}</Text>
        <View style={[styles.dot, { backgroundColor: tone.dot }]} />
        {!last ? <View style={styles.railLine} /> : null}
      </View>

      <Pressable
        accessibilityRole={event.type === 'session_completed' ? 'button' : 'none'}
        disabled={event.type !== 'session_completed'}
        onPress={() => {
          if (event.type === 'session_completed') {
            router.push(`/session-note/${event.appointmentId}`);
          }
        }}
        style={[styles.card, { backgroundColor: tone.background }]}
      >
        <EventBody event={event} />
      </Pressable>
    </View>
  );
}

function EventBody({ event }: Readonly<{ event: TimelineEvent }>) {
  switch (event.type) {
    case 'session_completed':
      return (
        <>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>
              Seans {event.sessionNumber}
              {event.roomLabel ? ` · ${event.roomLabel}` : ''} · {event.therapistName}
            </Text>
            <Icon name="chevron" size={14} color={colors.textMuted} />
          </View>
          {event.subjective ? (
            <Text style={styles.cardLine} numberOfLines={2}>
              <Text style={styles.soapLetter}>S </Text>
              {event.subjective}
            </Text>
          ) : null}
          {event.plan ? (
            <Text style={styles.cardLine} numberOfLines={2}>
              <Text style={styles.soapLetter}>P </Text>
              {event.plan}
            </Text>
          ) : null}
          {event.isSubstitute ? <Text style={styles.substitute}>yerine bakan terapist</Text> : null}
        </>
      );

    case 'measurement':
      return (
        <>
          <Text style={styles.cardTitle}>Ölçüm</Text>
          <View style={styles.measurementRow}>
            {event.items.map((item) => (
              <Badge
                key={item.kind}
                label={`${measurementLabels[item.kind]} ${item.value} ${item.unit === '0-10' ? '' : item.unit}`.trim()}
                variant="neutral"
              />
            ))}
          </View>
        </>
      );

    case 'package_purchased':
      return (
        <>
          <Text style={styles.cardTitle}>{event.name}</Text>
          <Text style={styles.cardLine}>
            {event.totalSessions} seans · {formatCurrency(event.price)}
          </Text>
        </>
      );

    case 'assessment':
      return (
        <>
          <Text style={styles.cardTitle}>İlk değerlendirme</Text>
          <Text style={styles.cardLine}>{event.fieldCount} alan dolduruldu</Text>
        </>
      );

    case 'cancelled':
    case 'no_show':
      return (
        <>
          <Text style={styles.cardTitle}>
            {event.type === 'no_show' ? 'Hasta gelmedi' : 'Randevu iptal edildi'}
          </Text>
          <Text style={styles.cardLine}>
            {event.therapistName}
            {event.roomLabel ? ` · ${event.roomLabel}` : ''}
          </Text>
          {event.reason ? (
            <Text style={styles.cardLine} numberOfLines={2}>
              {event.reason}
            </Text>
          ) : null}
        </>
      );

    default:
      return (
        <>
          <Text style={styles.cardTitle}>Hasta kaydı açıldı</Text>
          <Text style={styles.cardLine}>{formatDate(event.occurredAt)}</Text>
        </>
      );
  }
}

/**
 * The rail dot always carries the event's colour; the card stays white unless
 * the event itself is an exception worth spotting from across the list — a
 * cancellation or a new package.
 */
const eventTones: Record<TimelineEvent['type'], { dot: string; background: string }> = {
  session_completed: { dot: colors.primary, background: colors.surface },
  package_purchased: { dot: colors.accent, background: '#FBEBE6' },
  measurement: { dot: '#5F7A8A', background: colors.surface },
  assessment: { dot: colors.warning, background: colors.surface },
  cancelled: { dot: colors.danger, background: colors.dangerSoft },
  no_show: { dot: colors.danger, background: colors.dangerSoft },
  registered: { dot: colors.textMuted, background: colors.surface },
};

const styles = StyleSheet.create({
  container: { gap: spacing.md },

  summaryCard: { paddingVertical: spacing.lg },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  divider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    backgroundColor: colors.border,
  },
  figure: { flex: 1, alignItems: 'center', gap: 2 },
  figureValue: { ...typography.h3, color: colors.text },
  figureLabel: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  measureButton: { alignSelf: 'flex-start', marginTop: spacing.sm },

  filters: { flexDirection: 'row', gap: spacing.xs },
  filter: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterLabel: { ...typography.label, color: colors.textMuted },
  filterLabelActive: { color: colors.onAccent },

  list: { gap: 0 },
  row: { flexDirection: 'row', gap: spacing.md },
  rail: { width: 34, alignItems: 'center' },
  railDay: { ...typography.bodyStrong, color: colors.text },
  railMonth: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  dot: { width: 10, height: 10, borderRadius: 3, marginTop: spacing.sm },
  railLine: { flex: 1, width: 2, backgroundColor: colors.border, marginTop: spacing.xs },
  card: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: 2,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { ...typography.bodyStrong, color: colors.text, flex: 1 },
  cardLine: { ...typography.caption, color: colors.text },
  soapLetter: { color: colors.primary, fontWeight: '700' },
  substitute: { ...typography.label, color: colors.textMuted, fontWeight: '400', marginTop: 2 },
  measurementRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
});
