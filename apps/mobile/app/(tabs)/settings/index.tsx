import { StyleSheet, Text, View } from 'react-native';
import { AdminOnly, Avatar, Badge, Button, Card, Screen } from '@/components';
import { useSession } from '@/features/auth/session';
import { env } from '@/lib/env';
import { roleLabels } from '@/lib/labels';
import { colors, spacing, tabBarHeight, typography } from '@/lib/theme';

export default function SettingsScreen() {
  const { profile, role, signOut } = useSession();

  return (
    <Screen bottomInset={tabBarHeight}>
      <Text style={styles.title}>Ayarlar</Text>

      <Card>
        <View style={styles.profileRow}>
          <Avatar name={profile?.full_name ?? '—'} size={48} />
          <View style={styles.profileText}>
            <Text style={styles.name}>{profile?.full_name ?? '—'}</Text>
            <Text style={styles.meta}>{profile?.title ?? '—'}</Text>
          </View>
          {role ? <Badge label={roleLabels[role]} variant="success" /> : null}
        </View>
      </Card>

      {/* Floor and room management, work schedules and role settings land in phase 3. */}
      <Text style={styles.sectionTitle}>KATLAR VE SALONLAR</Text>
      <Card>
        <Text style={styles.meta}>
          Kat ve salon düzenlemesi Faz 3&apos;te eklenecek. Şu an yapı seed verisinden gelir.
        </Text>
      </Card>

      <AdminOnly>
        <Text style={styles.sectionTitle}>YÖNETİCİ MENÜSÜ</Text>
        <Card>
          <Text style={styles.meta}>
            Ekip ve mesai, çalışma planları, roller ve paket tanımları Faz 3&apos;te eklenecek.
          </Text>
        </Card>
      </AdminOnly>

      <Button label="Çıkış yap" variant="secondary" onPress={() => void signOut()} fullWidth />

      <Text style={styles.version}>Sürüm {env.appVersion}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.h1, color: colors.text },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  profileText: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 0.5 },
  version: { ...typography.label, color: colors.textMuted, textAlign: 'center', fontWeight: '400' },
});
