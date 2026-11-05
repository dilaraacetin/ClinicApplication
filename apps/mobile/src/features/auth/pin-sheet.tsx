import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet, Button, Icon } from '@/components';
import { TextField } from '@/components/text-field';
import { useSession } from './session';
import { queryKeys } from '@/lib/query-keys';
import { PIN_LENGTH, clearQuickLogin, hasPin, registerPin } from '@/lib/quick-login';
import { colors, spacing, typography } from '@/lib/theme';

/**
 * Sets or removes this device's quick-login PIN.
 *
 * The PIN is registered while signed in, because that is the only moment a
 * valid refresh token exists to park behind it. Registering here rather than
 * during the first sign-in also keeps the choice deliberate: a shared desk
 * tablet wants one, a personal phone may not.
 */
export function PinSheet({
  visible,
  onClose,
}: Readonly<{ visible: boolean; onClose: () => void }>) {
  const { session } = useSession();
  const queryClient = useQueryClient();

  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const registered = useQuery({ queryKey: queryKeys.hasPin, queryFn: hasPin });

  const save = useMutation({
    mutationFn: async () => {
      const email = session?.user.email;
      const refreshToken = session?.refresh_token;
      if (!email || !refreshToken) throw new Error('Oturum bulunamadı. Tekrar giriş yapın.');
      if (pin.length !== PIN_LENGTH) throw new Error(`PIN ${PIN_LENGTH} haneli olmalı.`);
      if (pin !== confirmation) throw new Error('İki PIN aynı değil.');
      // 000000 or 123456 on a device that sits on a shared desk is not a PIN.
      if (/^(\d)\1+$/.test(pin)) throw new Error('Aynı rakamdan oluşan bir PIN seçmeyin.');

      await registerPin(pin, email, refreshToken);
    },
    onSuccess: invalidate,
  });

  const remove = useMutation({ mutationFn: clearQuickLogin, onSuccess: invalidate });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.hasPin });
    void queryClient.invalidateQueries({ queryKey: queryKeys.quickLogin });
    close();
  }

  function close() {
    setPin('');
    setConfirmation('');
    save.reset();
    remove.reset();
    onClose();
  }

  const error = save.error?.message ?? null;

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="Hızlı giriş PIN'i"
      subtitle={session?.user.email ?? undefined}
      footer={
        <View style={styles.actions}>
          {registered.data ? (
            <Button
              label="PIN'i kaldır"
              variant="danger"
              onPress={() => remove.mutate()}
              loading={remove.isPending}
              style={styles.action}
            />
          ) : null}
          <Button
            label={registered.data ? 'Yenile' : 'Kaydet'}
            onPress={() => save.mutate()}
            disabled={pin.length !== PIN_LENGTH || confirmation.length !== PIN_LENGTH}
            loading={save.isPending}
            style={styles.action}
          />
        </View>
      }
    >
      <View style={styles.note}>
        <Icon name="lock" size={14} color={colors.textMuted} />
        <Text style={styles.noteText}>
          PIN yalnızca bu cihazda geçerlidir ve şifrenizin yerine geçmez. Beş hatalı denemeden sonra
          hızlı giriş silinir, şifrenizle giriş yapmanız gerekir.
        </Text>
      </View>

      <TextField
        label={`Yeni PIN (${PIN_LENGTH} hane)`}
        value={pin}
        onChangeText={setPin}
        leadingIcon="keypad"
        keyboardType="number-pad"
        secureTextEntry
        maxLength={PIN_LENGTH}
        autoFocus
      />
      <TextField
        label="PIN tekrar"
        value={confirmation}
        onChangeText={setConfirmation}
        leadingIcon="keypad"
        keyboardType="number-pad"
        secureTextEntry
        maxLength={PIN_LENGTH}
        error={error}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1 },
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  noteText: { ...typography.caption, color: colors.textMuted, flex: 1 },
});
