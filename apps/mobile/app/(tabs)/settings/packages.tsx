import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Badge, Button, Card, EmptyState, ErrorState, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { TextField } from '@/components/text-field';
import { useSession } from '@/features/auth/session';
import { usePackageDefinitions } from '@/features/billing/api';
import { useRetirePackageDefinition, useSavePackageDefinition } from '@/features/settings/api';
import { formatCurrency } from '@/lib/format';
import { colors, spacing, tabBarHeight, typography } from '@/lib/theme';

type Draft = { id?: string; name: string; sessionCount: string; price: string };

const EMPTY_DRAFT: Draft = { name: '', sessionCount: '', price: '' };

export default function PackagesScreen() {
  const { isAdmin, profile } = useSession();
  const definitions = usePackageDefinitions();
  const save = useSavePackageDefinition();
  const retire = useRetirePackageDefinition();

  const [draft, setDraft] = useState<Draft | null>(null);

  if (!isAdmin) {
    return (
      <Screen bottomInset={tabBarHeight}>
        <ScreenHeader title="Paket tanımları" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Paket tanımlarını yalnızca klinik yöneticisi düzenleyebilir."
        />
      </Screen>
    );
  }

  const sessionCount = Number(draft?.sessionCount ?? '');
  const price = Number((draft?.price ?? '').replace(',', '.'));
  const isValid =
    Boolean(draft?.name.trim()) &&
    Number.isInteger(sessionCount) &&
    sessionCount > 0 &&
    Number.isFinite(price) &&
    price >= 0;

  return (
    <Screen bottomInset={tabBarHeight}>
      <ScreenHeader
        title="Paket tanımları"
        subtitle="Satılmış paketler tanım değişse de aynı kalır"
      />

      {definitions.isPending ? (
        <SkeletonList rows={3} rowHeight={90} />
      ) : definitions.isError ? (
        <ErrorState onRetry={() => void definitions.refetch()} />
      ) : definitions.data.length === 0 ? (
        <EmptyState
          title="Tanımlı paket yok"
          description="İlk paketi ekleyerek satışa açın."
          actionLabel="Yeni paket"
          onAction={() => setDraft(EMPTY_DRAFT)}
        />
      ) : (
        definitions.data.map((definition) => (
          <Card key={definition.id}>
            <View style={styles.row}>
              <View style={styles.body}>
                <Text style={styles.name}>{definition.name}</Text>
                <Text style={styles.meta}>
                  {definition.session_count} seans · {formatCurrency(Number(definition.price))}
                </Text>
                <Text style={styles.perSession}>
                  Seans başı {formatCurrency(Number(definition.price) / definition.session_count)}
                </Text>
              </View>
              <Badge label={`${definition.session_count}`} variant="success" />
            </View>

            <View style={styles.actions}>
              <Button
                label="Düzenle"
                variant="secondary"
                onPress={() =>
                  setDraft({
                    id: definition.id,
                    name: definition.name,
                    sessionCount: String(definition.session_count),
                    price: String(definition.price),
                  })
                }
                style={styles.action}
              />
              <Button
                label="Satıştan kaldır"
                variant="danger"
                onPress={() => retire.mutate(definition.id)}
                loading={retire.isPending && retire.variables === definition.id}
                style={styles.action}
              />
            </View>
          </Card>
        ))
      )}

      {draft ? (
        <Card>
          <Text style={styles.formTitle}>{draft.id ? 'Paketi düzenle' : 'Yeni paket'}</Text>
          <View style={styles.form}>
            <TextField
              label="Paket adı"
              value={draft.name}
              onChangeText={(value) => setDraft({ ...draft, name: value })}
              placeholder="10 Seans Reformer"
              autoFocus
            />
            <TextField
              label="Seans sayısı"
              value={draft.sessionCount}
              onChangeText={(value) => setDraft({ ...draft, sessionCount: value })}
              placeholder="10"
              keyboardType="number-pad"
            />
            <TextField
              label="Fiyat"
              value={draft.price}
              onChangeText={(value) => setDraft({ ...draft, price: value })}
              placeholder="12000"
              keyboardType="decimal-pad"
            />

            {save.isError ? (
              <Text style={styles.error}>Paket kaydedilemedi. Tekrar deneyin.</Text>
            ) : null}

            <View style={styles.actions}>
              <Button
                label="Kaydet"
                onPress={() => {
                  if (!profile || !isValid) return;
                  save.mutate(
                    {
                      id: draft.id,
                      clinicId: profile.clinic_id,
                      name: draft.name,
                      sessionCount,
                      price,
                    },
                    { onSuccess: () => setDraft(null) },
                  );
                }}
                disabled={!isValid}
                loading={save.isPending}
                style={styles.action}
              />
              <Button
                label="Vazgeç"
                variant="ghost"
                onPress={() => setDraft(null)}
                style={styles.action}
              />
            </View>
          </View>
        </Card>
      ) : (
        <Button label="Yeni paket" onPress={() => setDraft(EMPTY_DRAFT)} fullWidth />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  body: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  perSession: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  action: { flex: 1, paddingHorizontal: spacing.sm },
  formTitle: { ...typography.h3, color: colors.text },
  form: { gap: spacing.lg, marginTop: spacing.md },
  error: { ...typography.caption, color: colors.danger },
});
