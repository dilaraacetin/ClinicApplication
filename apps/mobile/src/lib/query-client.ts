/** TanStack Query client. Keys are defined in query-keys.ts. */
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Clinic data changes often during the day; realtime will invalidate it.
      staleTime: 30_000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
    mutations: {
      /*
       * One retry on a dropped connection. Every write must therefore be refused
       * by a constraint or safe to repeat (hence the payment idempotency key).
       * It also absorbs deadlocks: a 40P01 between two devices booking the same
       * slot is re-run once and then gets the real 23P01 conflict.
       */
      retry: 1,
    },
  },
});
