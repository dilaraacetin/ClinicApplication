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

  // The login screen itself, not the whole (auth) group: the KVKK notice lives
  // beside it and has to stay reachable from Settings too.
  const onLoginScreen = segments[0] === '(auth)' && segments[1] === 'login';

  useEffect(() => {
    if (isLoading) return;

    if (!session && segments[0] !== '(auth)') {
      router.replace('/(auth)/login');
    } else if (session && onLoginScreen) {
      router.replace('/(tabs)');
    }
  }, [session, isLoading, onLoginScreen, segments, router]);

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
