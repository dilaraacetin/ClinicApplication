import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, spacing, typography } from '@/lib/theme';

type RoomTagProps = {
  /** Floor index — 2 for "Kat 2" */
  floor: number;
  /** Room index — 3 for "Salon 3" */
  room: number;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
};

/** Floor·room tag: `K2·S3`. The label is derived client-side from floor + room. */
export function RoomTag({ floor, room, size = 'md', style }: RoomTagProps) {
  const label = formatRoomLabel(floor, room);
  return (
    <View style={[styles.tag, size === 'sm' && styles.tagSm, style]}>
      <Text
        style={[styles.text, size === 'sm' && styles.textSm]}
        accessibilityLabel={`Kat ${floor}, Salon ${room}`}
      >
        {label}
      </Text>
    </View>
  );
}

export function formatRoomLabel(floor: number, room: number): string {
  return `K${floor}·S${room}`;
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
  tagSm: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
  },
  text: {
    ...typography.label,
    color: colors.primary,
  },
  textSm: {
    fontSize: 10,
    lineHeight: 14,
  },
});
