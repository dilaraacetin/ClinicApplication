import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Badge, Card, EmptyState, ErrorState, Screen, SkeletonList } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import { SmsAccountSheet } from '@/features/settings/sms-account-sheet';
import {
  useSmsAccount,
  useSmsLogs,
  useSmsUsage,
  type SmsLogEntry,
} from '@/features/settings/sms-api';
import { formatDateTime } from '@/lib/format';
import { colors, spacing, typography } from '@/lib/theme';

/**
 * Settings > SMS (docs/01-BACKEND.md § 6).
 *
 * Three things an admin needs and had nowhere to see: how much of the month's
 * allowance is gone, whose account is paying, and what actually went out.
 * The failure notification points here.
 */
export default function SmsScreen() {
  const { isAdmin } = useSession();
  const usage = useSmsUsage();
  const account = useSmsAccount();
  const logs = useSmsLogs();
  const [editingAccount, setEditingAccount] = useState(false);

  if (!isAdmin) {
    return (
      <Screen safeAreaBottom={false}>
        <ScreenHeader title="SMS" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="SMS kayıtlarını yalnızca klinik yöneticisi görüntüleyebilir."
        />
      </Screen>
    );
  }

  const entries = logs.data ?? [];

  return (
    <Screen safeAreaBottom={false}>
      <ScreenHeader title="SMS" subtitle="Kontör, hesap ve gönderim kaydı" subtitleBelow />

      {/* Allowance */}
      <Text style={styles.sectionTitle}>KONTÖR</Text>
      <Card>
        {usage.isPending ? (
          <SkeletonList rows={1} rowHeight={60} />
        ) : usage.data ? (
          <View style={styles.usageRow}>
            <Quota label="Bugün" used={usage.data.usedToday} limit={usage.data.dailyLimit} />
            <Quota label="Bu ay" used={usage.data.usedMonth} limit={usage.data.monthlyLimit} />
          </View>
        ) : (
          <Text style={styles.muted}>Kontör bilgisi okunamadı.</Text>
        )}
        <Text style={styles.note}>
          Bu sınır bütçe değil, emniyet supabı: bir döngü hatasının yüzlerce SMS göndermesini
          durdurur. Dolduğunda hatırlatmalar ertelenmez, gönderilmez.
        </Text>
      </Card>

      {/* Which account pays */}
      <Text style={styles.sectionTitle}>SMS HESABI</Text>
      <Card>
        {account.isPending ? (
          <SkeletonList rows={1} rowHeight={48} />
        ) : account.data?.configured ? (
          <>
            <View style={styles.accountRow}>
              <View style={styles.accountText}>
                <Text style={styles.accountTitle}>Kliniğin kendi hesabı</Text>
                <Text style={styles.muted}>
                  {[account.data.provider, account.data.username, account.data.sender]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <Badge label="Etkin" variant="success" />
            </View>
            <Text style={styles.note}>
              Gönderimler bu hesaptan yapılır ve faturası kliniğe gelir. Şifre şifreli saklanır ve
              hiçbir ekranda geri gösterilmez.
            </Text>
          </>
        ) : (
          <>
            <View style={styles.accountRow}>
              <View style={styles.accountText}>
                <Text style={styles.accountTitle}>Merkezi hesap</Text>
                <Text style={styles.muted}>Gönderim maliyeti aboneliğe dâhil.</Text>
              </View>
            </View>
            <Text style={styles.note}>
              Kliniğin kendi SMS hesabını kullanmak isterseniz buradan tanımlayabilirsiniz.
            </Text>
          </>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => setEditingAccount(true)}
          style={styles.inlineAction}
          hitSlop={8}
        >
          <Text style={styles.link}>
            {account.data?.configured ? 'Hesabı düzenle' : 'Kendi hesabımızı tanımla'}
          </Text>
        </Pressable>
      </Card>

      {/* What went out */}
      <Text style={styles.sectionTitle}>SON GÖNDERİMLER</Text>
      {logs.isPending ? (
        <SkeletonList rows={4} rowHeight={72} />
      ) : logs.isError ? (
        <ErrorState onRetry={() => void logs.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          title="Henüz SMS gönderilmedi"
          description="Randevu hatırlatmaları her akşam 18:00'de gönderilir."
        />
      ) : (
        <Card style={styles.list}>
          {entries.map((entry, index) => (
            <LogRow key={entry.id} entry={entry} last={index === entries.length - 1} />
          ))}
        </Card>
      )}

      <SmsAccountSheet visible={editingAccount} onClose={() => setEditingAccount(false)} />
    </Screen>
  );
}

function Quota({ label, used, limit }: Readonly<{ label: string; used: number; limit: number }>) {
  const ratio = limit > 0 ? Math.min(1, used / limit) : 0;
  // Amber past three quarters: something to notice, not something broken.
  const tight = ratio >= 0.75;

  return (
    <View style={styles.quota}>
      <Text style={styles.quotaLabel}>{label}</Text>
      <Text style={[styles.quotaValue, tight && styles.quotaValueTight]}>
        {used}
        <Text style={styles.quotaLimit}> / {limit}</Text>
      </Text>
      <View style={styles.track}>
        <View style={[styles.fill, tight && styles.fillTight, { width: `${ratio * 100}%` }]} />
      </View>
    </View>
  );
}

function LogRow({ entry, last }: Readonly<{ entry: SmsLogEntry; last: boolean }>) {
  // `status` is what we did; `delivery_status` is what the network said. A
  // message the provider accepted but never delivered is the case this screen
  // exists to make visible, so the delivery answer wins the badge when there
  // is one.
  const badge =
    entry.status === 'failed'
      ? { label: 'Gönderilemedi', variant: 'danger' as const }
      : entry.status === 'skipped'
        ? { label: 'Atlandı', variant: 'neutral' as const }
        : // A row the sender has taken but not yet resolved. It must not read as
          // 'Gönderildi': whether the message left is exactly what is unknown.
          entry.status === 'pending'
          ? { label: 'Gönderiliyor', variant: 'warning' as const }
          : entry.deliveryStatus === 'undelivered'
            ? { label: 'Ulaşmadı', variant: 'danger' as const }
            : entry.deliveryStatus === 'delivered'
              ? { label: 'İletildi', variant: 'success' as const }
              : { label: 'Gönderildi', variant: 'neutral' as const };

  const detail = entry.error ?? entry.deliveryDetail;

  return (
    <View style={[styles.row, !last && styles.divider]}>
      <View style={styles.rowText}>
        <Text style={styles.rowTop}>
          {entry.phoneMasked}
          <Text style={styles.muted}>
            {' · '}
            {entry.kind === 'cancellation' ? 'iptal' : 'hatırlatma'}
          </Text>
        </Text>
        <Text style={styles.message} numberOfLines={2}>
          {entry.message}
        </Text>
        <Text style={styles.rowMeta}>
          {formatDateTime(entry.sentAt)}
          {detail ? ` · ${detail}` : ''}
        </Text>
      </View>
      <Badge label={badge.label} variant={badge.variant} />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 1 },
  muted: { ...typography.caption, color: colors.textMuted },
  note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.md },
  link: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  inlineAction: { marginTop: spacing.md },

  usageRow: { flexDirection: 'row', gap: spacing.md },
  quota: { flex: 1, gap: 4 },
  quotaLabel: { ...typography.label, color: colors.textMuted },
  quotaValue: { ...typography.h3, color: colors.text },
  quotaValueTight: { color: colors.warningText },
  quotaLimit: { ...typography.caption, color: colors.textMuted },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.neutralSoft, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.primary },
  fillTight: { backgroundColor: colors.warning },

  accountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  accountText: { flex: 1, gap: 2 },
  accountTitle: { ...typography.bodyStrong, color: colors.text },

  list: { paddingVertical: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowText: { flex: 1, gap: 2 },
  rowTop: { ...typography.bodyStrong, color: colors.text },
  message: { ...typography.caption, color: colors.textMuted },
  rowMeta: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
});
