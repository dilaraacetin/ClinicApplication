import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { colors, minTouchTarget, radius, shadow, typography } from '@/lib/theme';

type FabProps = {
  /** Short glyph or text, e.g. `+` for a new appointment; prefer text over emoji. */
  icon: string;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
};

/** Coral, pinned bottom-right. Subject to the one-primary-action-per-screen rule. */
export function Fab({ icon, label, onPress, style }: FabProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.fab, shadow.card, pressed && styles.pressed, style]}
    >
      <Text style={styles.icon}>{icon}</Text>
    </Pressable>
  );
}

const SIZE = 56;

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: SIZE,
    height: SIZE,
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.85,
  },
  icon: {
    color: colors.onAccent,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: typography.h1.fontWeight,
  },
});
