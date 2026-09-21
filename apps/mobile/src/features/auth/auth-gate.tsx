import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View, type ViewStyle } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { useSession } from './session';
import { colors } from '@/lib/theme';

/**
 * Route guard: signed-out users only ever see the login screen, signed-in users
 * never do. This is navigation convenience, not security — the data itself is
 * protected by RLS (docs/00-PROJE-GENEL.md § 3).
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useSession();
  const segments = useSegments();
  const router = useRouter();

  const inAuthGroup = segments[0] === '(auth)';

  useEffect(() => {
    if (isLoading) return;

    if (!session && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (session && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [session, isLoading, inAuthGroup, router]);

  if (isLoading) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  } satisfies ViewStyle,
});
