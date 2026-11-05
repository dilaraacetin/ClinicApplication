import { Tabs } from 'expo-router';
import { StyleSheet, View, type ColorValue } from 'react-native';
import { Icon, type IconName } from '@/components/icon';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';

/** Bottom navigation: Panel · Takvim · Hastalar · Ayarlar (4 fixed tabs). */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: styles.bar,
        tabBarLabelStyle: styles.label,
        tabBarItemStyle: styles.item,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Panel', tabBarIcon: tabIcon('panel') }} />
      <Tabs.Screen name="calendar" options={{ title: 'Takvim', tabBarIcon: tabIcon('calendar') }} />
      <Tabs.Screen
        name="patients"
        options={{ title: 'Hastalar', tabBarIcon: tabIcon('patients') }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Ayarlar', tabBarIcon: tabIcon('settings') }}
      />
    </Tabs>
  );
}

/** Active tab: light teal pill background with a teal icon. */
function tabIcon(name: IconName) {
  return function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return (
      <View style={[styles.iconPill, focused && styles.iconPillActive]}>
        <Icon name={name} size={22} color={typeof color === 'string' ? color : colors.textMuted} />
      </View>
    );
  };
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    height: tabBarHeight,
    paddingTop: spacing.xs,
  },
  item: {
    paddingVertical: spacing.xs,
  },
  label: {
    ...typography.label,
    // The token's 15px line height clips the descender at this size — "Ayarlar"
    // reads as "Avarlar" on device. Let the font's own metrics decide.
    lineHeight: undefined,
    paddingBottom: 2,
  },
  iconPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  iconPillActive: {
    backgroundColor: colors.primarySoft,
  },
});
