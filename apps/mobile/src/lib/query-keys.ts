/**
 * TanStack Query cache keys in one place, so an invalidation after a mutation
 * cannot miss a screen that reads the same data.
 *
 * Dates are always passed as `yyyy-MM-dd` strings — a Date object would break
 * key equality on every render.
 */
export const queryKeys = {
  rooms: ['rooms'] as const,

  patients: (search?: string) => ['patients', search ?? ''] as const,
  patient: (id: string) => ['patient', id] as const,
  patientBalance: (id: string) => ['patient', id, 'balance'] as const,

  appointments: (date: string) => ['appointments', date] as const,
  appointment: (id: string) => ['appointment', id] as const,

  packages: (patientId: string) => ['packages', patientId] as const,
  packageDefinitions: ['package-definitions'] as const,

  notes: (patientId: string) => ['notes', patientId] as const,

  daySummary: (date: string) => ['day-summary', date] as const,

  pendingOvertime: () => ['overtime', 'pending'] as const,
} as const;
