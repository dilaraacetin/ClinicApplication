/** TanStack Query setup. Cache keys: ['patients'], ['appointments', date] … */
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
      // Writes are retried when the connection drops (docs/02-MOBILE.md § 4).
      retry: 1,
    },
  },
});
