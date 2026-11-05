import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BottomSheet, RoomTag } from '@/components';
import type { Appointment } from '@/features/appointments/api';
import { formatTime } from '@/lib/format';
import { colors, radius, spacing, typography } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The sessions running right now — more than one, or this sheet is pointless. */
  sessions: Appointment[];
};

/**
 * Which session is the note for?
 *
 * The panel's "Seans notu" button used to jump straight to `current[0]`. With
 * several rooms running at once that is an arbitrary pick — and since the query
 * only ordered by start time, two taps could even land on different patients.
 * An admin sees the whole clinic, so this is the normal case for them, not an
 * edge case.
 */
export function SessionPickerSheet({ visible, onClose, sessions }: Props) {
  const router = useRouter();

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Hangi seans?"
      subtitle={`${sessions.length} seans aynı anda devam ediyor`}
    >
      {sessions.map((session) => (
        <Pressable
          key={session.id}
          accessibilityRole="button"
          accessibilityLabel={`${session.patientName}, ${session.roomLabel}`}
          onPress={() => {
            onClose();
            router.push(`/session-note/${session.id}`);
          }}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <View style={styles.text}>
            <Text style={styles.name}>{session.patientName}</Text>
            <Text style={styles.meta} numberOfLines={1}>
              {formatTime(session.startsAt)}–{formatTime(session.endsAt)} · {session.therapistName}
            </Text>
          </View>
          <RoomTag label={session.roomLabel} />
        </Pressable>
      ))}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  rowPressed: { backgroundColor: colors.neutralSoft },
  text: { flex: 1, gap: 2 },
  name: { ...typography.bodyStrong, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },
});
