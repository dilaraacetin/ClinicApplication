import { StyleSheet, Text, View } from 'react-native';
import { Badge, Card, Icon, Screen } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import type { Role } from '@/features/auth/session';
import { roleLabels } from '@/lib/labels';
import { colors, spacing, typography } from '@/lib/theme';

/**
 * What each role can reach (docs/04 § 3.1).
 *
 * This screen no longer changes anything. Assigning a role belongs to the
 * person it applies to, so it moved to the employee's own page; what is left
 * here is the reference the manager checks before deciding which role to give
 * someone — and a statement of where the rules actually live.
 */
const ROLES: Role[] = ['admin', 'therapist', 'receptionist'];

const SUMMARY: Record<Role, string> = {
  admin: 'Her şeyi görür; ekip, mesai, raporlar ve klinik tanımları yalnızca bu rolde açılır.',
  therapist: 'Yalnızca kendi programını ve kendi hastalarını görür; seans notu yazar.',
  receptionist: 'Randevu, hasta kaydı ve ödeme işlemleri; mesai ve rapor modülünü görmez.',
};

/** Each line is a capability and the roles that have it. */
const MATRIX: { label: string; roles: Role[] }[] = [
  { label: 'Randevu oluşturma ve iptal', roles: ['admin', 'receptionist', 'therapist'] },
  { label: 'Hasta kaydı açma ve düzenleme', roles: ['admin', 'receptionist', 'therapist'] },
  { label: 'Ödeme alma ve paket satışı', roles: ['admin', 'receptionist'] },
  { label: 'Seans notu yazma', roles: ['admin', 'therapist'] },
  { label: 'Hasta geçmişi ve PDF raporu', roles: ['admin', 'therapist'] },
  { label: 'Mesai ve ekstra mesai onayı', roles: ['admin'] },
  { label: 'Gelir raporları', roles: ['admin'] },
  { label: 'Ekip yönetimi ve klinik ayarları', roles: ['admin'] },
  { label: 'Erişim kayıtları (audit)', roles: ['admin'] },
];

export default function RolesScreen() {
  return (
    <Screen safeAreaBottom={false}>
      <ScreenHeader title="Roller ve erişim" subtitle="Erişim veritabanı seviyesinde zorlanır" />

      {ROLES.map((role) => (
        <Card key={role}>
          <View style={styles.roleHeader}>
            <Badge label={roleLabels[role]} variant="success" />
          </View>
          <Text style={styles.summary}>{SUMMARY[role]}</Text>
        </Card>
      ))}

      <Text style={styles.sectionTitle}>NE, KİME AÇIK</Text>
      <Card>
        {MATRIX.map((row, index) => (
          <View
            key={row.label}
            style={[styles.matrixRow, index < MATRIX.length - 1 && styles.divider]}
          >
            <Text style={styles.capability}>{row.label}</Text>
            <View style={styles.roleTags}>
              {ROLES.filter((role) => row.roles.includes(role)).map((role) => (
                <Text key={role} style={styles.roleTag}>
                  {roleLabels[role]}
                </Text>
              ))}
            </View>
          </View>
        ))}
      </Card>

      <View style={styles.note}>
        <Icon name="lock" size={14} color={colors.textMuted} />
        <Text style={styles.noteText}>
          Bu kurallar uygulamada değil veritabanında uygulanır. Uygulamayı değiştirmek ya da başka
          bir istemci kullanmak erişimi genişletmez. Rol ataması Ayarlar &gt; Ekip yönetimi altında,
          çalışanın kendi sayfasından yapılır.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  roleHeader: { flexDirection: 'row', marginBottom: spacing.sm },
  summary: { ...typography.caption, color: colors.text },

  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 1 },
  matrixRow: { paddingVertical: spacing.sm, gap: spacing.xs },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  capability: { ...typography.body, color: colors.text },
  roleTags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  roleTag: { ...typography.label, color: colors.primary, fontWeight: '600' },

  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  noteText: { ...typography.caption, color: colors.textMuted, flex: 1 },
});
