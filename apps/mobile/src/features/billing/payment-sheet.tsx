import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { BottomSheet, Button } from '@/components';
import { TextField } from '@/components/text-field';
import {
  PaymentExceedsPackageError,
  useRecordPayment,
  type PatientPackage,
  type Payment,
} from './api';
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

  /*
   * One idempotency key per opening of the sheet, i.e. per payment. It must not
   * be created inside the mutation, which a retry re-runs. Keeping it in state
   * also dedupes a manual re-tap of save after an ambiguous error.
   */
  const [idempotencyKey, setIdempotencyKey] = useState(() => Crypto.randomUUID());

  function close() {
    setAmount('');
    setMethod('card');
    setIdempotencyKey(Crypto.randomUUID());
    recordPayment.reset();
    onClose();
  }

  // Comma is the Turkish decimal separator; accept both.
  const parsed = Number(amount.replace(',', '.'));
  const outstanding = target ? Math.max(target.balanceDue, 0) : 0;
  const isValid = Number.isFinite(parsed) && parsed > 0;

  return (
    <BottomSheet
      visible={target !== null}
      onClose={close}
      title="Ödeme al"
      subtitle={
        target
          ? `${target.name} · kalan borç ${formatCurrency(Math.max(target.balanceDue, 0))}`
          : undefined
      }
      footer={
        <Button
          label="Ödemeyi kaydet"
          onPress={() => {
            if (!profile || !isValid || !target) return;
            recordPayment.mutate(
              {
                clinicId: profile.clinic_id,
                patientPackageId: target.id,
                amount: parsed,
                method,
                receivedBy: profile.id,
                idempotencyKey,
              },
              { onSuccess: close },
            );
          }}
          disabled={!isValid}
          loading={recordPayment.isPending}
          fullWidth
        />
      }
    >
      <TextField
        label="Tutar"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        placeholder={String(outstanding)}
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
        <Text style={styles.error}>
          {recordPayment.error instanceof PaymentExceedsPackageError
            ? `Bu paket için en fazla ${formatCurrency(outstanding)} alınabilir.`
            : 'Ödeme kaydedilemedi. Tekrar deneyin.'}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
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
