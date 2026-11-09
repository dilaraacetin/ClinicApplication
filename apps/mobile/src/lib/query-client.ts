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
      /*
       * Writes are retried when the connection drops (docs/02-MOBILE.md § 4).
       *
       * This one line is load-bearing in two directions, so think before
       * changing it.
       *
       * It is why payments carry an idempotency key (finding B7a). When the
       * INSERT reaches the database and only the response is lost, the retry
       * sends the identical write again — so every write has to be either
       * refused by a constraint or safe to repeat. Removing the retry would
       * make the key look redundant; it is not, because a receptionist who
       * taps save again after an ambiguous failure does the same thing by
       * hand.
       *
       * It is also what covers deadlocks (finding B12). Two devices booking
       * the same therapist at the same moment can make Postgres pick one
       * transaction to kill with 40P01, which reaches the client as a generic
       * server error rather than "this slot is taken". The retry re-runs the
       * insert once; by then the winner has committed, so the second attempt
       * gets the real 23P01 and the form says the right thing.
       */
      retry: 1,
    },
  },
});
