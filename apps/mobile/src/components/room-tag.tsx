import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius, spacing, typography } from '@/lib/theme';

/**
 * Floor·room tag: `K2·S3`.
 *
 * Two ways in, because the label arrives two ways: screens that hold a floor
 * and room index build it here, while everything reading the `room_labels`
 * view already has the finished string. Without the `label` form the component
 * did not fit the data any screen actually had, so screens re-implemented the
 * tag as plain text and lost the light teal pill (docs/00-PROJE-GENEL.md § 4).
 */
type RoomTagProps = {
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
} & (
  | {
      /** Floor index — 2 for "Kat 2" */
      floor: number;
      /** Room index — 3 for "Salon 3" */
      room: number;
      label?: never;
    }
  | {
      /** Ready-made label from the server, e.g. `K2·S3`. */
      label: string;
      floor?: never;
      room?: never;
    }
);

export function RoomTag({ size = 'md', style, ...source }: RoomTagProps) {
  const label = source.label ?? formatRoomLabel(source.floor as number, source.room as number);
  const accessibilityLabel =
    source.label === undefined ? `Kat ${source.floor}, Salon ${source.room}` : label;

  return (
    <View style={[styles.tag, size === 'sm' && styles.tagSm, style]}>
      <Text
        style={[styles.text, size === 'sm' && styles.textSm]}
        accessibilityLabel={accessibilityLabel}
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
