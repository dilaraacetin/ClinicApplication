import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { initials } from '@/lib/format';
import { radius, typography } from '@/lib/theme';

type AvatarProps = {
  name: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
};

/** Deterministic pastel background derived from the name, so one person keeps one colour. */
const pastels: { bg: string; fg: string }[] = [
  { bg: '#E6F2F0', fg: '#1F756B' },
  { bg: '#FCF3E3', fg: '#9A6A20' },
  { bg: '#EDEBF7', fg: '#5B4B9B' },
  { bg: '#E9F1E4', fg: '#4A7A3A' },
  { bg: '#FBEBE6', fg: '#B0532F' },
  { bg: '#E4EEF6', fg: '#2F5F85' },
];

function paletteFor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return pastels[hash % pastels.length]!;
}

export function Avatar({ name, size = 40, style }: AvatarProps) {
  const tone = paletteFor(name);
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
