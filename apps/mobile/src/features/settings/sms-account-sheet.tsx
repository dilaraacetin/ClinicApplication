import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, Icon } from '@/components';
import { TextField } from '@/components/text-field';
import { useClearSmsAccount, useSaveSmsAccount, useSmsAccount } from './sms-api';
import { colors, radius, spacing, typography } from '@/lib/theme';

const PROVIDERS: { key: 'netgsm' | 'iletimerkezi'; label: string }[] = [
  { key: 'netgsm', label: 'Netgsm' },
  { key: 'iletimerkezi', label: 'İleti Merkezi' },
];

/**
 * The clinic's own SMS account (Model B).
 *
 * The password field starts empty even when an account is already configured,
 * because there is nothing to prefill it with: the stored password is in Vault
 * and no function in the app's reach decrypts it. Saving means typing it
 * again, which is the correct trade for a credential the application should
 * never be able to show anyone.
 */
export function SmsAccountSheet({
  visible,
  onClose,
}: Readonly<{ visible: boolean; onClose: () => void }>) {
  const account = useSmsAccount();
  const save = useSaveSmsAccount();
  const clear = useClearSmsAccount();

  const [provider, setProvider] = useState<'netgsm' | 'iletimerkezi'>('netgsm');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sender, setSender] = useState('');

  function close() {
    setPassword('');
    save.reset();
    clear.reset();
    onClose();
  }

  const configured = account.data?.configured ?? false;
  const canSubmit = username.trim().length > 0 && password.length > 0 && sender.trim().length > 0;

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="Kliniğin SMS hesabı"
      subtitle={configured ? 'Tanımlı — yeniden kaydetmek şifreyi değiştirir' : undefined}
      footer={
        <View style={styles.actions}>
          {configured ? (
            <Button
              label="Kaldır"
              variant="danger"
              onPress={() => clear.mutate(undefined, { onSuccess: close })}
              loading={clear.isPending}
              style={styles.action}
            />
          ) : null}
          <Button
            label="Kaydet"
            onPress={() =>
              save.mutate({ provider, username, password, sender }, { onSuccess: close })
            }
            disabled={!canSubmit}
            loading={save.isPending}
            style={styles.action}
          />
        </View>
      }
    >
      <View style={styles.field}>
        <Text style={styles.label}>Sağlayıcı</Text>
        <View style={styles.options}>
          {PROVIDERS.map((option) => {
            const selected = provider === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setProvider(option.key)}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <TextField
        label="Kullanıcı adı"
        value={username}
        onChangeText={setUsername}
        placeholder={account.data?.username ?? 'API alt kullanıcı adı'}
        autoCapitalize="none"
      />
      <TextField
        label="Şifre"
        value={password}
        onChangeText={setPassword}
        leadingIcon="lock"
        secureTextEntry
        autoCapitalize="none"
        placeholder={configured ? 'Yeniden girin' : 'API şifresi'}
      />
      <TextField
        label="Gönderici başlığı"
        value={sender}
        onChangeText={setSender}
        placeholder={account.data?.sender ?? 'Onaylı başlık'}
        hint="En fazla 11 karakter; sağlayıcıda onaylı olmalı."
        maxLength={11}
        autoCapitalize="characters"
      />

      <View style={styles.note}>
        <Icon name="lock" size={14} color={colors.textMuted} />
        <Text style={styles.noteText}>
          Şifre şifrelenerek saklanır ve hiçbir ekranda geri gösterilmez — bu uygulama onu kimseye
          okutamaz. Hesabı kaldırırsanız gönderim merkezi hesaba döner.
        </Text>
      </View>

      {save.isError ? <Text style={styles.error}>{save.error.message}</Text> : null}
      {clear.isError ? <Text style={styles.error}>{clear.error.message}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.sm },
  label: { ...typography.bodyStrong, color: colors.text },
  options: { flexDirection: 'row', gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  chipSelected: { backgroundColor: colors.primarySoft },
  chipLabel: { ...typography.caption, color: colors.textMuted },
  chipLabelSelected: { color: colors.primary, fontWeight: '600' },
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  noteText: { ...typography.caption, color: colors.textMuted, flex: 1 },
  error: { ...typography.caption, color: colors.danger },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
});
