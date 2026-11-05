import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { Button, Icon, Screen } from '@/components';
import { TextField } from '@/components/text-field';
import { supabase } from '@/lib/supabase';
import { colors, radius, spacing, typography } from '@/lib/theme';

const MIN_LENGTH = 8;

/**
 * Where an invitation lands (docs/04 § 3.2).
 *
 * The e-mail's link opens `klinikapp://set-password#access_token=…`. The
 * client is configured with `detectSessionInUrl: false` — correct on mobile,
 * where there is no browser to hand the app a URL — so the tokens are read
 * here and exchanged for a session deliberately.
 *
 * That session is a one-time grant from the invitation: it is only good for
 * setting a password, which is what this screen does before sending the new
 * colleague to the app proper.
 */
export default function SetPasswordScreen() {
  const router = useRouter();
  const url = Linking.useURL();

  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;

    void (async () => {
      // Supabase returns the tokens in the fragment, which is not part of the
      // query string; expo-linking leaves it in `url`, so it is parsed here.
      const fragment = url.split('#')[1] ?? '';
      const params = new URLSearchParams(fragment);
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');

      if (!accessToken || !refreshToken) {
        if (!cancelled) {
          setFailure(
            params.get('error_description') ??
              'Davet bağlantısı geçersiz veya süresi dolmuş. Yöneticinizden yeni bir davet isteyin.',
          );
        }
        return;
      }

      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (cancelled) return;
      if (error) {
        setFailure('Davet bağlantısının süresi dolmuş. Yöneticinizden yeni bir davet isteyin.');
        return;
      }
      setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [url]);

  const tooShort = password.length > 0 && password.length < MIN_LENGTH;
  const mismatch = confirmation.length > 0 && password !== confirmation;
  const canSubmit = password.length >= MIN_LENGTH && password === confirmation && !saving;

  async function submit() {
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);

    if (error) {
      setFailure('Şifre kaydedilemedi. Tekrar deneyin.');
      return;
    }

    // The session is already live, so the route guard takes it from here.
    router.replace('/(tabs)');
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen contentStyle={styles.center}>
        <View style={styles.brand}>
          <View style={styles.logo}>
            <Icon name="leaf" size={26} color={colors.onAccent} />
          </View>
        </View>

        <View style={styles.intro}>
          <Text style={styles.heading}>Şifrenizi belirleyin</Text>
          <Text style={styles.muted}>
            Klinik hesabınız açıldı. Kendi şifrenizi belirleyin; bu şifreyi yöneticiniz de dâhil
            kimse göremez.
          </Text>
        </View>

        {failure ? (
          <Text style={styles.error}>{failure}</Text>
        ) : !ready ? (
          <Text style={styles.muted}>Davet doğrulanıyor…</Text>
        ) : (
          <View style={styles.form}>
            <TextField
              label="Yeni şifre"
              value={password}
              onChangeText={setPassword}
              leadingIcon="lock"
              secureTextEntry={!revealed}
              autoCapitalize="none"
              textContentType="newPassword"
              autoFocus
              error={tooShort ? `En az ${MIN_LENGTH} karakter olmalı.` : null}
              trailing={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={revealed ? 'Şifreyi gizle' : 'Şifreyi göster'}
                  hitSlop={10}
                  onPress={() => setRevealed((value) => !value)}
                >
                  <Icon name={revealed ? 'eyeOff' : 'eye'} size={18} color={colors.textMuted} />
                </Pressable>
              }
            />
            <TextField
              label="Şifre tekrar"
              value={confirmation}
              onChangeText={setConfirmation}
              leadingIcon="lock"
              secureTextEntry={!revealed}
              autoCapitalize="none"
              textContentType="newPassword"
              error={mismatch ? 'İki şifre aynı değil.' : null}
            />
            <Button
              label="Şifreyi kaydet"
              icon="arrowRight"
              iconPosition="trailing"
              onPress={() => void submit()}
              disabled={!canSubmit}
              loading={saving}
              fullWidth
            />
          </View>
        )}

        <View style={styles.noticeRow}>
          <Icon name="lock" size={14} color={colors.textMuted} />
          <Text style={styles.noticeText}>
            Yalnızca klinik personeli kullanır; tüm girişler kayıt altına alınır.
          </Text>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { justifyContent: 'center', gap: spacing.xl },
  brand: { alignItems: 'center' },
  logo: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intro: { gap: spacing.xs },
  heading: { ...typography.h1, color: colors.text },
  muted: { ...typography.caption, color: colors.textMuted },
  form: { gap: spacing.md },
  error: { ...typography.caption, color: colors.danger },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'center' },
  noticeText: { ...typography.label, color: colors.textMuted, fontWeight: '400', flexShrink: 1 },
});
