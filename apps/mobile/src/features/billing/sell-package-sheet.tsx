import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Badge, BottomSheet, Button } from '@/components';
import { useSession } from '@/features/auth/session';
import { usePackageDefinitions, useSellPackage } from './api';
import { formatCurrency } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  patientId: string;
  patientName: string;
  visible: boolean;
  onClose: () => void;
};

/**
 * Sells a package to a patient (docs/02-MOBILE.md § 3.7).
 *
 * The definition's session count and price are copied onto the sale, so
 * changing a price later never rewrites what a patient already bought — the
 * schema stores both on `patient_packages` for exactly that reason.
 */
export function SellPackageSheet({ patientId, patientName, visible, onClose }: Props) {
  const { profile } = useSession();
  const definitions = usePackageDefinitions();
  const sellPackage = useSellPackage(patientId);

  const [selected, setSelected] = useState<string | null>(null);

  function close() {
    setSelected(null);
    sellPackage.reset();
    onClose();
  }

  const chosen = (definitions.data ?? []).find((item) => item.id === selected) ?? null;

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="Paket sat"
      subtitle={patientName}
      footer={
        <Button
          label={chosen ? `${formatCurrency(Number(chosen.price))} — paketi sat` : 'Paketi sat'}
          onPress={() => {
            if (!profile || !chosen) return;
            sellPackage.mutate(
              {
                clinicId: profile.clinic_id,
                packageDefinitionId: chosen.id,
                totalSessions: chosen.session_count,
                price: Number(chosen.price),
              },
              { onSuccess: close },
            );
          }}
          disabled={!chosen}
          loading={sellPackage.isPending}
          fullWidth
        />
      }
    >
      <View style={styles.list}>
        {(definitions.data ?? []).length === 0 ? (
          <Text style={styles.meta}>
            Tanımlı paket yok. Ayarlar &gt; Paket ve fiyat tanımları bölümünden ekleyin.
          </Text>
        ) : (
          (definitions.data ?? []).map((definition) => {
            const isSelected = selected === definition.id;
            const price = Number(definition.price);
            return (
              <Pressable
                key={definition.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                onPress={() => setSelected(definition.id)}
                style={[styles.option, isSelected && styles.optionSelected]}
              >
                <View style={styles.optionBody}>
                  <Text style={styles.optionName}>{definition.name}</Text>
                  <Text style={styles.optionMeta}>
                    {definition.session_count} seans · seans başı{' '}
                    {formatCurrency(price / definition.session_count)}
                  </Text>
                </View>
                <Badge label={formatCurrency(price)} variant={isSelected ? 'success' : 'neutral'} />
              </Pressable>
            );
          })
        )}
      </View>

      {sellPackage.isError ? (
        <Text style={styles.error}>Paket satılamadı. Bu işlem için yetkiniz olmayabilir.</Text>
      ) : null}

      <Text style={styles.note}>
        Satıştan sonra ödeme, paket kartındaki &quot;Ödeme al&quot; ile kısmi olarak da alınabilir.
      </Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  meta: { ...typography.caption, color: colors.textMuted },

  list: { gap: spacing.sm },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionBody: { flex: 1, gap: 2 },
  optionName: { ...typography.bodyStrong, color: colors.text },
  optionMeta: { ...typography.caption, color: colors.textMuted },

  note: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  error: { ...typography.caption, color: colors.danger },
});
