import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { subMonths } from 'date-fns';
import { Badge, BottomSheet, Button, Icon } from '@/components';
import { ExportBlockedError, useExportReport } from './use-export-report';
import type { ReportData, ReportOptions } from './report-template';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Scope = 'all' | 'months3' | 'months12';

const SCOPES: { key: Scope; label: string }[] = [
  { key: 'all', label: 'Tüm geçmiş' },
  { key: 'months3', label: 'Son 3 ay' },
  { key: 'months12', label: 'Son 12 ay' },
];

type Props = {
  patientId: string;
  /** Shown under the title so it is obvious whose history is leaving. */
  patientSubtitle: string;
  /** Counts beside each row, so the choice is made with the volume in view. */
  counts: { notes: number; measurements: number };
  visible: boolean;
  onClose: () => void;
  /** Called with the chosen scope so the screen can assemble the report data. */
  buildData: (from: Date | null, to: Date | null) => ReportData;
};

export function ReportSheet({
  patientId,
  patientSubtitle,
  counts,
  visible,
  onClose,
  buildData,
}: Props) {
  const exportReport = useExportReport(patientId);

  const [scope, setScope] = useState<Scope>('all');
  const [includeSessionNotes, setIncludeSessionNotes] = useState(true);
  const [includeMeasurements, setIncludeMeasurements] = useState(true);
  const [includeAssessment, setIncludeAssessment] = useState(true);
  // Off by default: a report going to a doctor should not carry the patient's
  // debt (docs/03-TIMELINE-PDF.md § 4).
  const [includeFinancials, setIncludeFinancials] = useState(false);

  function close() {
    exportReport.reset();
    onClose();
  }

  function range(): { from: Date | null; to: Date | null } {
    if (scope === 'all') return { from: null, to: null };
    const to = new Date();
    return { from: subMonths(to, scope === 'months3' ? 3 : 12), to };
  }

  const blocked = exportReport.error instanceof ExportBlockedError;

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="PDF raporu oluştur"
      subtitle={patientSubtitle}
      footer={
        <Button
          label="Raporu oluştur"
          onPress={() => {
            const { from, to } = range();
            const options: ReportOptions = {
              includeSessionNotes,
              includeMeasurements,
              includeAssessment,
              includeFinancials,
              from,
              to,
            };
            exportReport.mutate({ data: buildData(from, to), options }, { onSuccess: close });
          }}
          loading={exportReport.isPending}
          fullWidth
        />
      }
    >
      <View style={styles.field}>
        <Text style={styles.label}>Kapsam</Text>
        <View style={styles.options}>
          {SCOPES.map((option) => {
            const selected = scope === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setScope(option.key)}
                style={[styles.option, selected && styles.optionSelected]}
              >
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Rapora dahil et</Text>
        <View style={styles.toggleCard}>
          <Toggle
            label="Seans notları"
            count={`${counts.notes} not`}
            checked={includeSessionNotes}
            onToggle={() => setIncludeSessionNotes((v) => !v)}
          />
          <Toggle
            label="Ölçümler"
            count={`${counts.measurements} kayıt`}
            checked={includeMeasurements}
            onToggle={() => setIncludeMeasurements((v) => !v)}
          />
          <Toggle
            label="İlk değerlendirme"
            checked={includeAssessment}
            onToggle={() => setIncludeAssessment((v) => !v)}
          />
          <Toggle
            label="Mali bilgiler"
            detail="Doktora gidecek raporlarda kapalı tutun."
            checked={includeFinancials}
            tone="danger"
            onToggle={() => setIncludeFinancials((v) => !v)}
            last
          />
        </View>
      </View>

      <View style={styles.note}>
        <Icon name="lock" size={14} color={colors.textMuted} />
        <Text style={styles.noteText}>
          Rapor cihazınızda oluşturulur; her rapor kayıt altına alınır.
        </Text>
      </View>

      {includeFinancials ? (
        <View style={styles.warning}>
          <Badge label="Dikkat" variant="danger" />
          <Text style={styles.warningText}>
            Rapor tutar ve bakiye bilgisi içerecek. Yalnızca hastanın kendisine veya klinik içi
            kullanıma verin.
          </Text>
        </View>
      ) : null}

      {exportReport.isError ? (
        <Text style={styles.error}>
          {blocked ? exportReport.error.message : 'Rapor oluşturulamadı. Tekrar deneyin.'}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

function Toggle({
  label,
  detail,
  count,
  checked,
  onToggle,
  tone = 'neutral',
  last = false,
}: Readonly<{
  label: string;
  detail?: string;
  count?: string;
  checked: boolean;
  onToggle: () => void;
  tone?: 'neutral' | 'danger';
  last?: boolean;
}>) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={count ? `${label}, ${count}` : label}
      onPress={onToggle}
      style={[styles.toggle, !last && styles.toggleDivider]}
    >
      <View
        style={[
          styles.checkbox,
          checked && (tone === 'danger' ? styles.checkboxDanger : styles.checkboxOn),
        ]}
      >
        {checked ? <Icon name="check" size={14} color={colors.onAccent} /> : null}
      </View>
      <View style={styles.toggleText}>
        <Text style={styles.toggleLabel}>{label}</Text>
        {detail ? <Text style={styles.toggleDetail}>{detail}</Text> : null}
      </View>
      {count ? <Text style={styles.toggleCount}>{count}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  meta: { ...typography.caption, color: colors.textMuted },
  field: { gap: spacing.sm },
  label: { ...typography.bodyStrong, color: colors.text },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  option: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionLabel: { ...typography.caption, color: colors.textMuted },
  optionLabelSelected: { color: colors.primary, fontWeight: '600' },

  toggleCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  toggleDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  toggleCount: { ...typography.caption, color: colors.textMuted },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteText: { ...typography.label, color: colors.textMuted, fontWeight: '400', flex: 1 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkboxDanger: { backgroundColor: colors.danger, borderColor: colors.danger },
  toggleText: { flex: 1, gap: 2 },
  toggleLabel: { ...typography.body, color: colors.text },
  toggleDetail: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  warning: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  warningText: { ...typography.caption, color: colors.danger, flex: 1 },
  error: { ...typography.caption, color: colors.danger },
});
