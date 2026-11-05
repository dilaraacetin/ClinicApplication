import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { initials } from '@/lib/format';
import { pastelFor } from '@/lib/palette';
import { colors, radius, typography } from '@/lib/theme';

type AvatarProps = {
  name: string;
  size?: number;
  /** Drops the colour for someone who has left; the list reads as past tense. */
  muted?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** The background is derived from the name, so one person keeps one colour. */
export function Avatar({ name, size = 40, muted = false, style }: AvatarProps) {
  const tone = muted ? { bg: colors.neutralSoft, fg: colors.textMuted } : pastelFor(name);
  return (
    <View
      accessible
      accessibilityLabel={name}
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: tone.bg },
        style,
      ]}
    >
      <Text style={[styles.text, { color: tone.fg, fontSize: Math.round(size * 0.36) }]}>
        {initials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  text: {
    fontWeight: typography.h3.fontWeight,
  },
});
