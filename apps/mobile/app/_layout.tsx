import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthGate } from '@/features/auth/auth-gate';
import { NotificationRouter } from '@/features/notifications/notification-router';
import { SessionProvider } from '@/features/auth/session';
import { queryClient } from '@/lib/query-client';
import { colors } from '@/lib/theme';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <StatusBar style="dark" />
            <AuthGate>
              {/* Opens whatever a tapped push was about, cold start included. */}
              <NotificationRouter />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.bg },
                }}
              >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="(auth)/login" />
                <Stack.Screen name="(auth)/kvkk" options={{ presentation: 'modal' }} />
                {/* Where an invitation e-mail lands (docs/04 § 3.2). */}
                <Stack.Screen name="(auth)/set-password" />
                <Stack.Screen name="day-summary" />
                <Stack.Screen name="appointment/new" options={{ presentation: 'modal' }} />
                <Stack.Screen name="session-note/[appointmentId]" />
                <Stack.Screen name="reports" />
                <Stack.Screen name="notifications" />
                <Stack.Screen name="notification-preview" options={{ presentation: 'modal' }} />
                <Stack.Screen name="team/index" />
                <Stack.Screen name="team/[therapistId]" />
              </Stack>
            </AuthGate>
          </SessionProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
