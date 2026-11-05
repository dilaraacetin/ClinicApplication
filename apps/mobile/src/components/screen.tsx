import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, maxContentWidth, spacing } from '@/lib/theme';

type ScreenProps = {
  children: ReactNode;
  /** Scrollable body; pass false for screens that manage their own scrolling, e.g. the calendar. */
  scroll?: boolean;
  /** Extra padding for content that would sit under the bottom navigation. */
  /** Extra room at the bottom for floating UI, such as a FAB. */
  bottomInset?: number;
  /**
   * Set false inside the tab navigator. There the scene already ends above the
   * tab bar and the bar itself covers the home indicator, so adding the inset
   * again reserves a band of dead space at the bottom of every tab screen.
   */
  safeAreaBottom?: boolean;
  /**
   * Drops the off-white background so whatever the screen paints behind the
   * shell stays visible — the login screen's decoration.
   */
  transparent?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
};

/** Shared screen shell: off-white background, safe area, width-capped on tablets. */
export function Screen({
  children,
  scroll = true,
  bottomInset = 0,
  safeAreaBottom = true,
  transparent = false,
  contentStyle,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const padding = {
    paddingTop: insets.top + spacing.md,
    paddingBottom: (safeAreaBottom ? insets.bottom : 0) + bottomInset + spacing.xl,
  };

  if (!scroll) {
    return (
      <View style={[styles.root, transparent && styles.transparent]}>
        <View style={[styles.content, padding, contentStyle]}>{children}</View>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.root, transparent && styles.transparent]}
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
  transparent: {
    backgroundColor: 'transparent',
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
