import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View, type ViewStyle } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { useSession } from './session';
import { colors } from '@/lib/theme';

/**
 * Route guard: signed-out users only see the login screen, signed-in users never
 * do. Navigation only; RLS protects the data.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useSession();
  const segments = useSegments();
  const router = useRouter();

  // Only the login screen, not the whole (auth) group: the KVKK notice there
  // must stay reachable from Settings.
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
