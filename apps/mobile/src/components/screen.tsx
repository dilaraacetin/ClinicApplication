import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, maxContentWidth, spacing } from '@/lib/theme';

type ScreenProps = {
  children: ReactNode;
  /** Scrollable body; pass false for screens that manage their own scrolling, e.g. the calendar. */
  scroll?: boolean;
  /** Extra padding for content that would sit under the bottom navigation. */
  bottomInset?: number;
  contentStyle?: StyleProp<ViewStyle>;
};

/** Shared screen shell: off-white background, safe area, width-capped on tablets. */
export function Screen({ children, scroll = true, bottomInset = 0, contentStyle }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const padding = {
    paddingTop: insets.top + spacing.md,
    paddingBottom: insets.bottom + bottomInset + spacing.xl,
  };

  if (!scroll) {
    return (
      <View style={styles.root}>
        <View style={[styles.content, padding, contentStyle]}>{children}</View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, padding, contentStyle]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
});
