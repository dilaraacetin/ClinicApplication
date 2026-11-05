import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Icon, Screen } from '@/components';
import { TextField } from '@/components/text-field';
import {
  PinError,
  usePinSignIn,
  useQuickLogin,
  useRememberedEmail,
  useResetPassword,
  useSignIn,
} from '@/features/auth/use-sign-in';
import { PIN_LENGTH } from '@/lib/quick-login';
import { env } from '@/lib/env';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Mode = 'password' | 'pin';

export default function LoginScreen() {
  const router = useRouter();
  // null means "untouched", which is what lets the remembered address appear
  // as soon as it loads without an effect overwriting what is being typed.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [remember, setRemember] = useState(false);
  const [mode, setMode] = useState<Mode>('password');
  const [pin, setPin] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const signIn = useSignIn();
  const pinSignIn = usePinSignIn();
  const quickLogin = useQuickLogin();
  const resetPassword = useResetPassword();
  const remembered = useRememberedEmail();

  const email = typedEmail ?? remembered.data ?? '';
  const canSubmit = email.trim().length > 0 && password.length > 0;
  const quick = quickLogin.data ?? null;

  function submit() {
    if (!canSubmit || signIn.isPending) return;
    setResetSent(false);
    signIn.mutate({ email, password, remember });
  }

  function submitPin(value: string) {
    setPin(value);
    if (value.length === PIN_LENGTH) {
      pinSignIn.mutate(value, {
        onError: () => setPin(''),
        onSuccess: () => setPin(''),
      });
    }
  }

  function forgotPassword() {
    if (email.trim().length === 0) return;
    resetPassword.mutate(email, { onSuccess: () => setResetSent(true) });
  }

  if (!env.isConfigured) {
    return (
      <Screen>
        <Card tone="danger">
          <Text style={styles.configTitle}>Sunucu ayarları eksik</Text>
          <Text style={styles.muted}>
            apps/mobile/.env dosyasını .env.example&apos;dan oluşturup Supabase adresini ve
            anahtarını girin.
          </Text>
        </Card>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      {/* Decoration only — behind everything, and never in the way of a tap. */}
      <View style={styles.blob} pointerEvents="none" />

      <Screen transparent contentStyle={styles.center}>
        <View style={styles.brand}>
          <View style={styles.logo}>
            <Icon name="leaf" size={26} color={colors.onAccent} />
          </View>
          <Text style={styles.brandName}>KLİNİKAPP</Text>
        </View>

        <View style={styles.intro}>
          <Text style={styles.heading}>{mode === 'pin' ? 'PIN ile giriş' : 'Ekip girişi'}</Text>
          <Text style={styles.muted}>
            {mode === 'pin'
              ? `${quick?.email ?? ''} hesabı bu cihazda kayıtlı. ${PIN_LENGTH} haneli PIN'inizi girin.`
              : 'Hasta takip paneline klinik hesabınızla girin. Yetkileriniz rolünüze göre belirlenir.'}
          </Text>
        </View>

        {mode === 'pin' ? (
          <View style={styles.form}>
            <TextField
              label="PIN"
              value={pin}
              onChangeText={submitPin}
              leadingIcon="keypad"
              keyboardType="number-pad"
              secureTextEntry
              maxLength={PIN_LENGTH}
              autoFocus
              editable={!pinSignIn.isPending}
              error={pinSignIn.error instanceof PinError ? pinSignIn.error.message : null}
            />
            <Button
              label="Şifreyle giriş yap"
              variant="secondary"
              onPress={() => {
                setPin('');
                pinSignIn.reset();
                setMode('password');
              }}
              fullWidth
            />
          </View>
        ) : (
          <View style={styles.form}>
            <TextField
              label="E-posta"
              value={email}
              onChangeText={setTypedEmail}
              leadingIcon="mail"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              placeholder="ad.soyad@klinik.com"
              editable={!signIn.isPending}
            />
            <TextField
              label="Şifre"
              value={password}
              onChangeText={setPassword}
              leadingIcon="lock"
              placeholder="Şifreniz"
              secureTextEntry={!revealed}
              autoCapitalize="none"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              editable={!signIn.isPending}
              error={signIn.error ? signIn.error.message : null}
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

            <View style={styles.optionsRow}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: remember }}
                onPress={() => setRemember((value) => !value)}
                style={styles.remember}
                hitSlop={8}
              >
                <View style={[styles.checkbox, remember && styles.checkboxOn]}>
                  {remember ? <Icon name="check" size={13} color={colors.onAccent} /> : null}
                </View>
                <Text style={styles.rememberLabel}>Bu cihazı hatırla</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={forgotPassword}
                disabled={email.trim().length === 0 || resetPassword.isPending}
                hitSlop={8}
              >
                <Text style={[styles.link, email.trim().length === 0 && styles.linkDisabled]}>
                  Şifremi unuttum
                </Text>
              </Pressable>
            </View>

            {resetSent ? (
              <Text style={styles.notice}>
                Adres kayıtlıysa şifre sıfırlama bağlantısı gönderildi. Gelen kutunuzu kontrol edin.
              </Text>
            ) : null}

            <Button
              label="Giriş yap"
              icon="arrowRight"
              iconPosition="trailing"
              onPress={submit}
              disabled={!canSubmit}
              loading={signIn.isPending}
              fullWidth
            />

            {quick ? (
              <>
                <View style={styles.divider}>
                  <View style={styles.rule} />
                  <Text style={styles.dividerLabel}>veya</Text>
                  <View style={styles.rule} />
                </View>
                <Button
                  label="PIN ile hızlı giriş"
                  icon="keypad"
                  variant="secondary"
                  onPress={() => {
                    signIn.reset();
                    setMode('pin');
                  }}
                  fullWidth
                />
              </>
            ) : null}
          </View>
        )}

        <View style={styles.footer}>
          <View style={styles.noticeRow}>
            <Icon name="lock" size={14} color={colors.textMuted} />
            <Text style={styles.noticeText}>
              Yalnızca klinik personeli kullanır; tüm girişler kayıt altına alınır.
            </Text>
          </View>
          <Pressable accessibilityRole="link" onPress={() => router.push('/kvkk')} hitSlop={8}>
            <Text style={styles.link}>KVKK aydınlatma metni</Text>
          </Pressable>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // The decorative circle hangs off the top-right corner; without a clip it
  // widens the layout instead of being cropped by it.
  flex: { flex: 1, overflow: 'hidden', backgroundColor: colors.bg },
  center: { justifyContent: 'center', gap: spacing.xl },

  blob: {
    position: 'absolute',
    top: -96,
    right: -76,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: colors.primarySoft,
  },

  brand: { alignItems: 'center', gap: spacing.sm },
  logo: {
    width: 56,
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    ...typography.label,
    color: colors.textMuted,
    letterSpacing: 2,
  },

  intro: { gap: spacing.xs },
  heading: { ...typography.h1, color: colors.text },
  muted: { ...typography.caption, color: colors.textMuted },

  form: { gap: spacing.md },

  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  remember: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  rememberLabel: { ...typography.caption, color: colors.text },
  link: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  linkDisabled: { color: colors.textMuted },
  notice: { ...typography.caption, color: colors.primary },

  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  dividerLabel: { ...typography.caption, color: colors.textMuted },

  footer: { gap: spacing.sm, alignItems: 'center' },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  noticeText: { ...typography.label, color: colors.textMuted, fontWeight: '400', flexShrink: 1 },

  configTitle: { ...typography.h3, color: colors.danger, marginBottom: spacing.xs },
});
