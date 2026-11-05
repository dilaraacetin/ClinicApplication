import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { addDays } from 'date-fns';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  RoomTag,
  Screen,
  SkeletonList,
  StatCard,
} from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { useSession } from '@/features/auth/session';
import { useTeamOverview, type TeamMember } from '@/features/team/api';
import { weekStart } from '@/lib/dates';
import { formatDateShort, formatDuration, formatTime } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

export default function TeamScreen() {
  const router = useRouter();
  const { isAdmin } = useSession();
  const today = useMemo(() => new Date(), []);
  const team = useTeamOverview(today);

  const start = weekStart(today);
  const weekLabel = `${formatDateShort(start)} – ${formatDateShort(addDays(start, 6))}`;

  // The route is admin-only; RLS also returns nothing useful to other roles,
  // but the screen should say so rather than render an empty shell.
  if (!isAdmin) {
    return (
      <Screen>
        <ScreenHeader title="Ekip ve mesai" />
        <EmptyState
          title="Bu bölüm yöneticiye açık"
          description="Ekip ve mesai bilgilerini yalnızca klinik yöneticisi görüntüleyebilir."
        />
      </Screen>
    );
  }

  if (team.isPending) {
    return (
      <Screen>
        <ScreenHeader title="Ekip ve mesai" subtitle={weekLabel} subtitleBelow />
        <SkeletonList rows={4} rowHeight={120} />
      </Screen>
    );
  }

  if (team.isError) {
    return (
      <Screen>
        <ScreenHeader title="Ekip ve mesai" subtitle={weekLabel} subtitleBelow />
        <ErrorState onRetry={() => void team.refetch()} />
      </Screen>
    );
  }

  const members = team.data;
  const totalWeeklyMinutes = members.reduce((sum, member) => sum + member.workedMinutes, 0);
  const pendingOvertime = members.reduce((sum, member) => sum + member.pendingOvertimeMinutes, 0);
  const todaySessions = members.reduce((sum, member) => sum + member.todaySessions, 0);

  return (
    <Screen>
      <ScreenHeader
        title="Ekip ve mesai"
        subtitle={weekLabel}
        subtitleBelow
        right={<Badge label="Yönetici" variant="neutral" />}
      />

      <View style={styles.statRow}>
        <StatCard value={String(members.length)} label="Terapist" style={styles.stat} />
        <StatCard
          value={formatDuration(totalWeeklyMinutes)}
          label="Haftalık toplam"
          style={styles.stat}
        />
        <StatCard
          value={`+${formatDuration(pendingOvertime)}`}
          label="Ekstra mesai"
          hint={pendingOvertime > 0 ? 'Onay bekliyor' : undefined}
          tone="warning"
          style={styles.stat}
        />
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Terapistler</Text>
        <Text style={styles.sectionMeta}>Bugün toplam {todaySessions} seans</Text>
      </View>

      {members.length === 0 ? (
        <EmptyState
          title="Kayıtlı terapist yok"
          description="Ekip üyeleri eklendiğinde burada listelenir."
        />
      ) : (
        members.map((member) => (
          <TherapistCard
            key={member.therapistId}
            member={member}
            onPress={() => router.push(`/team/${member.therapistId}`)}
          />
        ))
      )}
    </Screen>
  );
}

function TherapistCard({ member, onPress }: Readonly<{ member: TeamMember; onPress: () => void }>) {
  return (
    <Card onPress={onPress} accessibilityLabel={member.fullName}>
      <View style={styles.cardHeader}>
        <Avatar name={member.fullName} />
        <View style={styles.cardTitles}>
          <Text style={styles.name}>{member.fullName}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {[member.title, member.employmentType === 'part_time' ? 'Yarı zamanlı' : 'Tam zamanlı']
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        {member.pendingOvertimeMinutes > 0 ? (
          <Badge label={`+${formatDuration(member.pendingOvertimeMinutes)}`} variant="warning" />
        ) : (
          <Text style={styles.chevron}>›</Text>
        )}
      </View>

      <LiveStatus member={member} />

      <View style={styles.miniStats}>
        <View style={styles.miniStat}>
          <Text style={styles.miniValue}>{member.todaySessions} seans</Text>
          <Text style={styles.miniLabel}>
            Bugün
            {member.todayCancelled > 0 ? ` · ${member.todayCancelled} iptal` : ''}
          </Text>
        </View>
        <View style={styles.miniStat}>
          <Text style={styles.miniValue}>
            {formatDuration(member.workedMinutes)} / {formatDuration(member.plannedMinutes)} plan
          </Text>
          <Text style={styles.miniLabel}>Haftalık çalışma</Text>
        </View>
      </View>
    </Card>
  );
}

/**
 * Four states, in the order the design shows them: in session, between
 * sessions, shift not started yet, and nothing left today.
 */
function LiveStatus({ member }: Readonly<{ member: TeamMember }>) {
  if (member.currentPatientName) {
    return (
      <StatusRow
        tone="active"
        label={`Şu an seansta · ${member.currentPatientName}`}
        room={member.currentRoomLabel}
      />
    );
  }

  if (member.nextStartsAt) {
    return (
      <StatusRow
        tone="idle"
        label={`Arada · sonraki ${formatTime(member.nextStartsAt)}`}
        room={member.nextRoomLabel}
      />
    );
  }

  // A part-timer whose shift has not begun is not the same as one who is done
  // for the day, and the card should not say the wrong one.
  if (member.shiftStartsAt && isBeforeShift(member.shiftStartsAt)) {
    return <StatusRow tone="pending" label={`Mesai ${member.shiftStartsAt}'da başlıyor`} />;
  }

  return <StatusRow tone="idle" label="Bugün planlı seans kalmadı" />;
}

function StatusRow({
  tone,
  label,
  room,
}: Readonly<{ tone: 'active' | 'idle' | 'pending'; label: string; room?: string | null }>) {
  return (
    <View style={styles.statusRow}>
      <View style={styles.statusLeft}>
        <View style={[styles.statusDot, statusDots[tone]]} />
        <Text style={[styles.statusText, statusTextStyles[tone]]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {room ? <RoomTag label={room} size="sm" /> : null}
    </View>
  );
}

function isBeforeShift(shiftStartsAt: string): boolean {
  const [hours, minutes] = shiftStartsAt.split(':').map(Number);
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes() < (hours ?? 0) * 60 + (minutes ?? 0);
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, padding: spacing.md },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: { ...typography.h2, color: colors.text },
  sectionMeta: { ...typography.caption, color: colors.textMuted },

  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardTitles: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
  chevron: { fontSize: 24, lineHeight: 28, color: colors.textMuted },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  statusDot: { width: 7, height: 7, borderRadius: radius.pill },
  statusText: { ...typography.caption, flexShrink: 1 },

  miniStats: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  miniStat: { flex: 1, gap: 2 },
  miniValue: { ...typography.bodyStrong, color: colors.text },
  miniLabel: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  roomTagSpacer: { borderRadius: radius.sm },
});

const statusDots: Record<'active' | 'idle' | 'pending', object> = {
  active: { backgroundColor: colors.primary },
  idle: { backgroundColor: colors.border },
  pending: { backgroundColor: colors.textMuted },
};

const statusTextStyles: Record<'active' | 'idle' | 'pending', object> = {
  active: { color: colors.primary },
  idle: { color: colors.textMuted },
  pending: { color: colors.textMuted },
};
