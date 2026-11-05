import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  RoomTag,
  Screen,
  SkeletonList,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import { usePatientPackages, type PatientPackage } from '@/features/billing/api';
import { PaymentSheet } from '@/features/billing/payment-sheet';
import { SellPackageSheet } from '@/features/billing/sell-package-sheet';
import { usePatientNotes, type SessionNote } from '@/features/notes/api';
import { usePatient, useLogPatientAccess, useSetSmsOptOut } from '@/features/patients/api';
import { TimelineTab } from '@/features/timeline/timeline-tab';
import { AssessmentSheet } from '@/features/patients/assessment-sheet';
import { AmendmentSheet } from '@/features/notes/amendment-sheet';
import { usePatientAppointments } from '@/features/appointments/api';
import { formatCurrency, formatDate, formatDebt, formatTime } from '@/lib/format';
import { assessmentLabels, paymentMethodLabels } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Tab = 'notes' | 'packages' | 'assessment' | 'timeline';

const TABS: { key: Tab; label: string }[] = [
  { key: 'notes', label: 'Seans Notları' },
  { key: 'packages', label: 'Paket & Ödemeler' },
  { key: 'assessment', label: 'Değerlendirme' },
  { key: 'timeline', label: 'Zaman Çizelgesi' },
];

export default function PatientDetailScreen() {
  const { role } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const patientId = id ?? '';
  const [tab, setTab] = useState<Tab>('notes');
  const [exportingReport, setExportingReport] = useState(false);
  // Captured once per mount: age must not be recomputed on every render.
  const [mountedAt] = useState(() => Date.now());

  const patient = usePatient(patientId);
  // Opening the record is itself an event worth auditing (KVKK).
  useLogPatientAccess(patientId);

  if (patient.isPending) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Hasta" />
        <SkeletonList rows={4} rowHeight={80} />
      </Screen>
    );
  }

  if (patient.isError) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="Hasta" />
        <ErrorState onRetry={() => void patient.refetch()} />
      </Screen>
    );
  }

  const data = patient.data;
  const age = data.birthDate
    ? Math.floor((mountedAt - new Date(data.birthDate).getTime()) / 31_557_600_000)
    : null;
  // Reception does not export patient histories; the server refuses it too.
  const canExport = role === 'admin' || role === 'therapist';
  const progress = data.totalSessions > 0 ? Math.min(data.usedSessions / data.totalSessions, 1) : 0;

  return (
    <Screen safeAreaBottom={false}>
      {/* On the timeline the screen header carries the patient's identity and
          the export action, and the big summary card gives way to the
          timeline's own strip (design, p. 10). */}
      <ScreenHeader
        title={data.fullName}
        subtitle={
          tab === 'timeline'
            ? [age ? `${age} yaş` : null, data.diagnosis].filter(Boolean).join(' · ')
            : undefined
        }
        right={
          tab === 'timeline' && canExport ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="PDF raporu al"
              onPress={() => setExportingReport(true)}
              style={styles.exportButton}
            >
              <Icon name="note" size={16} color={colors.primary} />
              <Text style={styles.exportLabel}>PDF raporu al</Text>
            </Pressable>
          ) : undefined
        }
      />

      {/* Summary card */}
      {tab === 'timeline' ? null : (
        <Card>
          <View style={styles.summaryHeader}>
            <Avatar name={data.fullName} size={48} />
            <View style={styles.summaryText}>
              <Text style={styles.name}>{data.fullName}</Text>
              <Text style={styles.meta} numberOfLines={1}>
                {[age ? `${age} yaş` : null, data.therapistName].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>

          <View style={styles.diagnosisBox}>
            <Text style={styles.diagnosisLabel}>TANI</Text>
            <Text style={styles.diagnosis}>{data.diagnosis ?? 'Girilmemiş'}</Text>
          </View>

          <View style={styles.miniCards}>
            <View style={styles.miniCard}>
              <Text style={styles.miniLabel}>Kalan seans</Text>
              {/* The label promises what is LEFT, so the figure has to be the
                remaining count; the bar shows how much of the package is used. */}
              <Text style={styles.miniValue}>
                {data.remainingSessions}/{data.totalSessions}
              </Text>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
              </View>
            </View>

            <View style={[styles.miniCard, data.balanceDue > 0 && styles.miniCardDue]}>
              <Text style={styles.miniLabel}>Bakiye</Text>
              <Text style={[styles.miniValue, data.balanceDue > 0 && styles.miniValueDue]}>
                {data.balanceDue > 0 ? formatDebt(data.balanceDue) : formatCurrency(0)}
              </Text>
              <Text style={styles.miniHint}>
                {data.balanceDue > 0 ? 'Ödenmemiş borç' : 'Borç yok'}
              </Text>
            </View>
          </View>

          <SmsPreferenceRow patientId={data.id} optOut={data.smsOptOut} />
        </Card>
      )}

      {/* Tabs — four of them no longer fit a phone width, so the strip scrolls
          rather than truncating "Zaman Çizelgesi" to nothing. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabStrip}
        contentContainerStyle={styles.tabs}
      >
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(item.key)}
              style={[styles.tab, active && styles.tabActive]}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {tab === 'notes' ? <NotesTab patientId={patientId} /> : null}
      {tab === 'packages' ? (
        <PackagesTab patientId={patientId} patientName={data.fullName} />
      ) : null}
      {tab === 'timeline' ? (
        <TimelineTab
          patient={data}
          exporting={exportingReport}
          onExportClose={() => setExportingReport(false)}
        />
      ) : null}
      {tab === 'assessment' ? (
        <AssessmentTab patientId={patientId} assessment={data.initialAssessment} />
      ) : null}
    </Screen>
  );
}

function NotesTab({ patientId }: Readonly<{ patientId: string }>) {
  const router = useRouter();
  const notes = usePatientNotes(patientId);
  const appointments = usePatientAppointments(patientId);

  /** The note button targets the most recent appointment without a final note. */
  const openAppointment = (appointments.data ?? []).find(
    (appointment) =>
      appointment.status !== 'cancelled' &&
      !notes.data?.some((note) => note.appointmentId === appointment.id && note.status === 'final'),
  );

  const [amending, setAmending] = useState<SessionNote | null>(null);

  if (notes.isPending) return <SkeletonList rows={3} rowHeight={120} />;
  if (notes.isError) return <ErrorState onRetry={() => void notes.refetch()} />;

  return (
    <View style={styles.tabBody}>
      {openAppointment ? (
        <Button
          label="+ Yeni seans notu"
          onPress={() => router.push(`/session-note/${openAppointment.id}`)}
          fullWidth
        />
      ) : null}

      {notes.data.length === 0 ? (
        <EmptyState
          title="Henüz seans notu yok"
          description="Seans tamamlandığında SOAP notu buraya düşer."
        />
      ) : (
        notes.data.map((note, index) => (
          <NoteCard
            key={note.id}
            note={note}
            sessionNumber={notes.data.length - index}
            onAmend={() => setAmending(note)}
          />
        ))
      )}

      <AmendmentSheet patientId={patientId} target={amending} onClose={() => setAmending(null)} />
    </View>
  );
}

function NoteCard({
  note,
  sessionNumber,
  onAmend,
}: Readonly<{ note: SessionNote; sessionNumber: number; onAmend: () => void }>) {
  const [expanded, setExpanded] = useState(false);
  const stamp = note.finalizedAt ?? note.createdAt;

  return (
    <Card
      onPress={() => setExpanded((value) => !value)}
      accessibilityLabel={`Seans ${sessionNumber}`}
    >
      <View style={styles.noteHeader}>
        <Text style={styles.noteTitle}>
          Seans {sessionNumber} · {formatDate(stamp)}
        </Text>
        <View style={styles.noteHeaderEnd}>
          {note.status === 'draft' ? <Badge label="Taslak" variant="warning" /> : null}
          {note.roomLabel ? <RoomTag label={note.roomLabel} size="sm" /> : null}
        </View>
      </View>

      <NoteField letter="S" value={note.subjective} expanded={expanded} />
      {expanded ? <NoteField letter="O" value={note.objective} expanded /> : null}
      {expanded ? <NoteField letter="A" value={note.assessment} expanded /> : null}
      <NoteField letter="P" value={note.plan} expanded={expanded} />

      {expanded && note.amendments.length > 0 ? (
        <View style={styles.amendments}>
          <Text style={styles.amendmentTitle}>Düzeltme ekleri</Text>
          {note.amendments.map((amendment) => (
            <Text key={amendment.id} style={styles.amendmentBody}>
              {amendment.content}
              {'\n'}
              <Text style={styles.signature}>
                {signedBy(amendment.authorName, amendment.authorIsActive)} ·{' '}
                {formatDate(amendment.createdAt)}
              </Text>
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.noteFooter}>
        <Text style={styles.signature}>
          yazan: {signedBy(note.authorName, note.authorIsActive)} · {formatTime(stamp)}
        </Text>
        {note.isSubstitute ? <Text style={styles.substitute}>yerine bakan terapist</Text> : null}
      </View>

      {/* A saved note cannot be edited, so this is the only route to correcting
          it (docs/02-MOBILE.md § 3.8). */}
      {note.status === 'final' ? (
        <Button
          label="Düzeltme ekle"
          variant="secondary"
          onPress={onAmend}
          style={styles.amendButton}
        />
      ) : null}
    </Card>
  );
}

function NoteField({
  letter,
  value,
  expanded,
}: Readonly<{ letter: string; value: string | null; expanded: boolean }>) {
  if (!value) return null;
  return (
    <View style={styles.noteField}>
      <View style={styles.noteLetter}>
        <Text style={styles.noteLetterText}>{letter}</Text>
      </View>
      <Text style={styles.noteValue} numberOfLines={expanded ? undefined : 2}>
        {value}
      </Text>
    </View>
  );
}

function PackagesTab({
  patientId,
  patientName,
}: Readonly<{ patientId: string; patientName: string }>) {
  const { role } = useSession();
  const packages = usePatientPackages(patientId);
  const [payingFor, setPayingFor] = useState<PatientPackage | null>(null);
  const [selling, setSelling] = useState(false);

  // Selling is a commercial act: admin and reception, the same roles RLS lets
  // write to patient_packages.
  const canSell = role === 'admin' || role === 'receptionist';

  if (packages.isPending) return <SkeletonList rows={2} rowHeight={140} />;
  if (packages.isError) return <ErrorState onRetry={() => void packages.refetch()} />;

  const active = packages.data.filter((item) => item.status === 'active');
  const past = packages.data.filter((item) => item.status !== 'active');

  return (
    <View style={styles.tabBody}>
      {canSell ? (
        <Button label="+ Yeni paket sat" onPress={() => setSelling(true)} fullWidth />
      ) : null}

      {packages.data.length === 0 ? (
        <EmptyState
          title="Paket yok"
          description={
            canSell
              ? 'Bu hastaya henüz paket satılmamış.'
              : 'Bu hastaya henüz paket satılmamış. Paket satışını resepsiyon yapar.'
          }
        />
      ) : null}

      {active.map((item) => (
        <PackageCard key={item.id} item={item} onPay={() => setPayingFor(item)} />
      ))}

      {past.length > 0 ? <Text style={styles.sectionTitle}>Geçmiş paketler</Text> : null}
      {past.map((item) => (
        <PackageCard key={item.id} item={item} />
      ))}

      <PaymentSheet patientId={patientId} target={payingFor} onClose={() => setPayingFor(null)} />
      <SellPackageSheet
        patientId={patientId}
        patientName={patientName}
        visible={selling}
        onClose={() => setSelling(false)}
      />
    </View>
  );
}

function PackageCard({ item, onPay }: Readonly<{ item: PatientPackage; onPay?: () => void }>) {
  const remaining = item.totalSessions - item.usedSessions;

  return (
    <Card>
      <View style={styles.packageHeader}>
        <Text style={styles.packageName}>{item.name}</Text>
        <Badge
          label={`${item.usedSessions}/${item.totalSessions}`}
          variant={remaining <= 2 ? 'warning' : 'success'}
        />
      </View>

      <Text style={styles.meta}>
        {formatCurrency(item.price)} · {formatDate(item.purchasedAt)}
      </Text>

      {item.balanceDue > 0 ? (
        <Text style={styles.packageDue}>Kalan borç {formatDebt(item.balanceDue)}</Text>
      ) : (
        <Text style={styles.meta}>Ödemesi tamamlandı</Text>
      )}

      {item.payments.length > 0 ? (
        <View style={styles.payments}>
          {item.payments.map((payment) => (
            <View key={payment.id} style={styles.paymentRow}>
              <Text style={styles.meta}>
                {formatDate(payment.paidAt)} · {paymentMethodLabels[payment.method]}
              </Text>
              <Text style={styles.paymentAmount}>{formatCurrency(payment.amount)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {onPay && item.balanceDue > 0 ? (
        <Button label="Ödeme al" variant="secondary" onPress={onPay} style={styles.payButton} />
      ) : null}
    </Card>
  );
}

function AssessmentTab({
  patientId,
  assessment,
}: Readonly<{ patientId: string; assessment: Record<string, unknown> | null }>) {
  const [editing, setEditing] = useState(false);
  const isEmpty = !assessment || Object.keys(assessment).length === 0;

  return (
    <View style={styles.tabBody}>
      {isEmpty ? (
        <EmptyState
          title="İlk değerlendirme yok"
          description="Hastanın ilk değerlendirme formu henüz doldurulmamış."
          actionLabel="Formu doldur"
          onAction={() => setEditing(true)}
        />
      ) : (
        <>
          <Card>
            {Object.entries(assessment).map(([key, value]) => (
              <View key={key} style={styles.assessmentRow}>
                <Text style={styles.assessmentKey}>{assessmentLabels[key] ?? key}</Text>
                <Text style={styles.assessmentValue}>{String(value)}</Text>
              </View>
            ))}
          </Card>
          <Button label="Düzenle" variant="secondary" onPress={() => setEditing(true)} />
        </>
      )}

      {/* Keyed so the form reloads the stored values every time it opens. */}
      <AssessmentSheet
        key={editing ? 'open' : 'closed'}
        patientId={patientId}
        open={editing}
        assessment={assessment}
        onClose={() => setEditing(false)}
      />
    </View>
  );
}

/** Keys come from a free-form jsonb column; unknown ones fall back to the raw key. */
/**
 * "Bu hastaya SMS gönderilsin mi?"
 *
 * An appointment reminder is a service message and needs no prior consent, but
 * a patient who objects has to be able to say so and have it stick. The switch
 * lives on the summary card rather than behind a menu because the request
 * arrives mid-conversation, not during a settings review.
 */
function SmsPreferenceRow({ patientId, optOut }: Readonly<{ patientId: string; optOut: boolean }>) {
  const setOptOut = useSetSmsOptOut(patientId);

  return (
    <View style={styles.smsRow}>
      <View style={styles.smsText}>
        <Text style={styles.smsLabel}>SMS hatırlatması</Text>
        <Text style={styles.smsHint}>
          {optOut
            ? 'Hasta istemiyor; randevu hatırlatması gönderilmez.'
            : 'Randevudan bir gün önce hatırlatma gönderilir.'}
        </Text>
        {setOptOut.isError ? <Text style={styles.smsError}>{setOptOut.error.message}</Text> : null}
      </View>
      <Switch
        accessibilityLabel="SMS hatırlatması"
        value={!optOut}
        disabled={setOptOut.isPending}
        onValueChange={(wanted) => setOptOut.mutate(!wanted)}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.surface}
      />
    </View>
  );
}

/**
 * A note stays signed by whoever wrote it, including after they leave — the
 * record is of work that was done. Saying so avoids the reader looking for a
 * colleague who is no longer here (docs/04 § 3.4).
 */
function signedBy(name: string, isActive: boolean): string {
  return isActive ? name : `${name} (ayrıldı)`;
}

const styles = StyleSheet.create({
  smsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  smsText: { flex: 1, gap: 2 },
  smsLabel: { ...typography.bodyStrong, color: colors.text },
  smsHint: { ...typography.caption, color: colors.textMuted },
  smsError: { ...typography.caption, color: colors.danger },

  exportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  exportLabel: { ...typography.label, color: colors.primary },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  summaryText: { flex: 1, gap: 2 },
  name: { ...typography.h2, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  diagnosisBox: {
    marginTop: spacing.lg,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  diagnosisLabel: { ...typography.label, color: colors.textMuted, letterSpacing: 0.5 },
  diagnosis: { ...typography.body, color: colors.text },

  miniCards: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  miniCard: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  miniLabel: { ...typography.caption, color: colors.textMuted },
  miniValue: { ...typography.h3, color: colors.text },
  miniCardDue: { backgroundColor: colors.dangerSoft },
  miniValueDue: { color: colors.danger },
  miniHint: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  progressTrack: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: { height: 6, backgroundColor: colors.primary, borderRadius: radius.pill },

  // Without flexGrow: 0 the strip takes the height left over on the screen and
  // the pills stretch into ovals.
  tabStrip: { flexGrow: 0 },
  tabs: { flexDirection: 'row', gap: spacing.xs, paddingRight: spacing.lg },
  tab: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    backgroundColor: colors.neutralSoft,
  },
  tabActive: { backgroundColor: colors.primarySoft },
  tabLabel: { ...typography.label, color: colors.textMuted },
  tabLabelActive: { color: colors.primary },
  tabBody: { gap: spacing.md },

  noteHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  noteHeaderEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteTitle: { ...typography.bodyStrong, color: colors.text, flexShrink: 1 },
  noteField: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  noteLetter: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteLetterText: { ...typography.label, color: colors.primary },
  noteValue: { ...typography.caption, color: colors.text, flex: 1 },
  noteFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  signature: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  substitute: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  amendButton: { marginTop: spacing.md },
  amendments: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: spacing.sm,
  },
  amendmentTitle: { ...typography.label, color: colors.textMuted },
  amendmentBody: { ...typography.caption, color: colors.text },

  sectionTitle: { ...typography.h3, color: colors.text, marginTop: spacing.sm },
  packageHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  packageName: { ...typography.h3, color: colors.text, flexShrink: 1 },
  packageDue: { ...typography.caption, color: colors.danger, marginTop: spacing.xs },
  payments: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: spacing.xs,
  },
  paymentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  paymentAmount: { ...typography.caption, color: colors.text, fontWeight: '600' },
  payButton: { marginTop: spacing.lg },

  assessmentRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 2,
  },
  assessmentKey: { ...typography.label, color: colors.textMuted },
  assessmentValue: { ...typography.body, color: colors.text },
});
