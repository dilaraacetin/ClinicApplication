import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { BottomSheet, Button, Icon } from '@/components';
import { useSession } from '@/features/auth/session';
import {
  measurementLabels,
  measurementUnitSuffix,
  usePatientMeasurements,
  useAddMeasurement,
  type MeasurementKind,
} from './api';
import { formatDate } from '@/lib/format';
import { colors, minTouchTarget, radius, spacing, typography } from '@/lib/theme';

const KINDS: MeasurementKind[] = ['weight', 'height', 'pain_score', 'lumbar_flexion'];

const PLACEHOLDERS: Record<MeasurementKind, string> = {
  weight: '72,5',
  height: '164',
  pain_score: '4',
  lumbar_flexion: '55',
};

const LIMITS: Record<MeasurementKind, [number, number]> = {
  weight: [1, 400],
  height: [30, 260],
  pain_score: [0, 10],
  lumbar_flexion: [0, 120],
};

type Props = {
  patientId: string;
  patientName: string;
  visible: boolean;
  onClose: () => void;
};

export function MeasurementSheet({ patientId, patientName, visible, onClose }: Props) {
  const { profile } = useSession();
  const addMeasurement = useAddMeasurement(patientId);
  const measurements = usePatientMeasurements(patientId);

  const [kind, setKind] = useState<MeasurementKind>('weight');
  const [value, setValue] = useState('');
  const [daysAgo, setDaysAgo] = useState(0);

  /** The previous reading of the same kind, so the value has something to sit against. */
  const previous = useMemo(
    () => (measurements.data ?? []).filter((m) => m.kind === kind).at(-1) ?? null,
    [measurements.data, kind],
  );

  function close() {
    setValue('');
    setDaysAgo(0);
    addMeasurement.reset();
    onClose();
  }

  // Comma is the Turkish decimal separator; accept both.
  const parsed = Number(value.replace(',', '.'));
  const [min, max] = LIMITS[kind];
  const isValid = Number.isFinite(parsed) && parsed >= min && parsed <= max && value.length > 0;

  const measuredAt = new Date();
  measuredAt.setDate(measuredAt.getDate() - daysAgo);

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="Yeni ölçüm"
      subtitle={`${patientName} · zaman çizelgesine eklenecek`}
      footer={
        <Button
          label="✓  Kaydet"
          onPress={() => {
            if (!profile || !isValid) return;
            addMeasurement.mutate(
              {
                clinicId: profile.clinic_id,
                recordedBy: profile.id,
                kind,
                value: parsed,
                measuredAt,
              },
              { onSuccess: close },
            );
          }}
          disabled={!isValid}
          loading={addMeasurement.isPending}
          fullWidth
        />
      }
    >
      {/* Kind picker — a segmented control on a track, as in the design */}
      <View style={styles.segmented}>
        {KINDS.map((option) => {
          const selected = kind === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                setKind(option);
                setValue('');
              }}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <Text
                style={[styles.segmentLabel, selected && styles.segmentLabelSelected]}
                numberOfLines={1}
              >
                {measurementLabels[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* The value is the point of this sheet, so it is the biggest thing on it */}
      <View style={styles.field}>
        <Text style={styles.label}>{measurementLabels[kind]}</Text>
        <View style={styles.valueBox}>
          <TextInput
            value={value}
            onChangeText={setValue}
            keyboardType="decimal-pad"
            placeholder={PLACEHOLDERS[kind]}
            placeholderTextColor={colors.border}
            style={styles.valueInput}
            accessibilityLabel={`${measurementLabels[kind]} değeri`}
          />
          <Text style={styles.valueUnit}>{measurementUnitSuffix[kind]}</Text>
        </View>

        {previous ? (
          <Text style={styles.hint}>
            Son ölçüm: {formatValue(previous.value)} {measurementUnitSuffix[kind]} ·{' '}
            {formatDate(previous.measuredAt)}
          </Text>
        ) : (
          <Text style={styles.hint}>Bu türde ilk ölçüm.</Text>
        )}

        {value.length > 0 && !isValid ? (
          <Text style={styles.error}>
            Değer {min} ile {max} arasında olmalı.
          </Text>
        ) : null}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Tarih</Text>
        <View style={styles.dateBox}>
          <Text style={styles.dateValue}>{formatDate(measuredAt)}</Text>
          <Icon name="calendar" size={18} color={colors.textMuted} />
        </View>
        <View style={styles.dayRow}>
          {[0, 1, 2, 7].map((days) => {
            const selected = daysAgo === days;
            return (
              <Pressable
                key={days}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setDaysAgo(days)}
                style={[styles.dayChip, selected && styles.dayChipSelected]}
              >
                <Text style={[styles.dayLabel, selected && styles.dayLabelSelected]}>
                  {days === 0 ? 'Bugün' : days === 1 ? 'Dün' : `${days} gün önce`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {addMeasurement.isError ? (
        <Text style={styles.error}>Ölçüm kaydedilemedi. Tekrar deneyin.</Text>
      ) : null}
    </BottomSheet>
  );
}

function formatValue(value: number): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(value);
}

const styles = StyleSheet.create({
  segmented: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.neutralSoft,
    borderRadius: radius.md,
    padding: spacing.xs,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
  },
  segmentSelected: { backgroundColor: colors.surface },
  segmentLabel: { ...typography.label, color: colors.textMuted },
  segmentLabelSelected: { color: colors.text },

  field: { gap: spacing.xs },
  label: { ...typography.bodyStrong, color: colors.text },
  valueBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    minHeight: 72,
  },
  valueInput: { flex: 1, fontSize: 34, lineHeight: 40, fontWeight: '600', color: colors.text },
  valueUnit: { ...typography.h3, color: colors.textMuted },
  hint: { ...typography.caption, color: colors.textMuted },

  dateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  dateValue: { ...typography.body, color: colors.text },
  dayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  dayChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  dayChipSelected: { backgroundColor: colors.primarySoft },
  dayLabel: { ...typography.label, color: colors.textMuted },
  dayLabelSelected: { color: colors.primary },

  error: { ...typography.caption, color: colors.danger },
});
