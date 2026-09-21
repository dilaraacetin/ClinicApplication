import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Screen } from '@/components';
import { TextField } from '@/components/text-field';
import { useSignIn } from '@/features/auth/use-sign-in';
import { env } from '@/lib/env';
import { colors, spacing, typography } from '@/lib/theme';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signIn = useSignIn();

  const canSubmit = email.trim().length > 0 && password.length > 0;

  function submit() {
    if (!canSubmit) return;
    signIn.mutate({ email, password });
  }

  if (!env.isConfigured) {
    return (
      <Screen>
        <Card tone="danger">
          <Text style={styles.title}>Sunucu ayarları eksik</Text>
          <Text style={styles.hint}>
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
      <Screen contentStyle={styles.center}>
        <View style={styles.header}>
          <Text style={styles.brand}>KlinikApp</Text>
          <Text style={styles.hint}>Klinik ekibi girişi</Text>
        </View>

        <Card>
          <View style={styles.form}>
            <TextField
              label="E-posta"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              placeholder="ad@klinik.com"
              editable={!signIn.isPending}
            />
            <TextField
              label="Şifre"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              editable={!signIn.isPending}
              error={signIn.error ? signIn.error.message : null}
            />
            <Button
              label="Giriş yap"
              onPress={submit}
              disabled={!canSubmit}
              loading={signIn.isPending}
              fullWidth
            />
          </View>
        </Card>

        <Text style={styles.footer}>Hesabınız yoksa klinik yöneticisi sizin için hesap açar.</Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { justifyContent: 'center' },
  header: { alignItems: 'center', gap: spacing.xs },
  brand: { ...typography.h1, color: colors.primary },
  hint: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
  title: { ...typography.h3, color: colors.danger, marginBottom: spacing.xs },
  form: { gap: spacing.lg },
  footer: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
});
