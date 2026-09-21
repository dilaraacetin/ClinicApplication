import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components';
import { TextField } from '@/components/text-field';
import { useRecordPayment, type PatientPackage, type Payment } from './api';
import { useSession } from '@/features/auth/session';
import { formatCurrency } from '@/lib/format';
import { paymentMethodLabels } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  patientId: string;
  /** The package being paid for; null closes the sheet. */
  target: PatientPackage | null;
  onClose: () => void;
};

const METHODS: Payment['method'][] = ['cash', 'card', 'transfer'];

/** Payments may be partial, so the amount defaults to the outstanding balance. */
export function PaymentSheet({ patientId, target, onClose }: Props) {
  const { profile } = useSession();
  const recordPayment = useRecordPayment(patientId);

  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Payment['method']>('card');

  function close() {
    setAmount('');
    setMethod('card');
    recordPayment.reset();
    onClose();
  }

  if (!target) return null;

  // Comma is the Turkish decimal separator; accept both.
  const parsed = Number(amount.replace(',', '.'));
  const isValid = Number.isFinite(parsed) && parsed > 0;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />

      <View style={styles.sheet}>
        <View style={styles.grabber} />
        <Text style={styles.title}>Ödeme al</Text>
        <Text style={styles.meta}>
          {target.name} · kalan borç {formatCurrency(Math.max(target.balanceDue, 0))}
        </Text>

        <TextField
          label="Tutar"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder={String(Math.max(target.balanceDue, 0))}
          autoFocus
        />

        <View style={styles.field}>
          <Text style={styles.label}>Ödeme yöntemi</Text>
          <View style={styles.options}>
            {METHODS.map((option) => {
              const selected = method === option;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setMethod(option)}
                  style={[styles.option, selected && styles.optionSelected]}
                >
                  <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                    {paymentMethodLabels[option]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {recordPayment.isError ? (
          <Text style={styles.error}>Ödeme kaydedilemedi. Tekrar deneyin.</Text>
        ) : null}

        <Button
          label="Ödemeyi kaydet"
          onPress={() => {
            if (!profile || !isValid) return;
            recordPayment.mutate(
              {
                clinicId: profile.clinic_id,
                patientPackageId: target.id,
                amount: parsed,
                method,
                receivedBy: profile.id,
              },
              { onSuccess: close },
            );
          }}
          disabled={!isValid}
          loading={recordPayment.isPending}
          fullWidth
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(43,43,40,0.35)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
  },
  title: { ...typography.h2, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  field: { gap: spacing.xs },
  label: { ...typography.bodyStrong, color: colors.text },
  options: { flexDirection: 'row', gap: spacing.xs },
  option: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionLabel: { ...typography.caption, color: colors.textMuted },
  optionLabelSelected: { color: colors.primary, fontWeight: '600' },
  error: { ...typography.caption, color: colors.danger },
});
