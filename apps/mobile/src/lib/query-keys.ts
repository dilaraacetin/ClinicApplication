/**
 * TanStack Query cache keys in one place, so an invalidation after a mutation
 * cannot miss a screen that reads the same data.
 *
 * Dates are always passed as `yyyy-MM-dd` strings — a Date object would break
 * key equality on every render.
 */
export const queryKeys = {
  rooms: ['rooms'] as const,
  clinic: ['clinic'] as const,

  patients: (search?: string) => ['patients', search ?? ''] as const,
  patient: (id: string) => ['patient', id] as const,
  patientBalance: (id: string) => ['patient', id, 'balance'] as const,

  appointments: (date: string) => ['appointments', date] as const,
  appointment: (id: string) => ['appointment', id] as const,

  packages: (patientId: string) => ['packages', patientId] as const,
  packageDefinitions: ['package-definitions'] as const,

  notes: (patientId: string) => ['notes', patientId] as const,

  timeline: (patientId: string) => ['timeline', patientId] as const,
  measurements: (patientId: string) => ['measurements', patientId] as const,

  daySummary: (date: string) => ['day-summary', date] as const,

  pendingOvertime: () => ['overtime', 'pending'] as const,

  notifications: ['notifications'] as const,
  unreadNotifications: ['notifications', 'unread'] as const,
  notificationTypes: ['notification-types'] as const,
  notificationPreferences: ['notification-preferences'] as const,

  smsLogs: ['sms', 'logs'] as const,
  smsUsage: ['sms', 'usage'] as const,
  smsAccount: ['sms', 'account'] as const,

  employees: ['employees'] as const,
  employeeEmails: ['employees', 'emails'] as const,
  employeeRecords: (profileId: string) => ['employees', 'records', profileId] as const,
  futureAppointments: (therapistId: string) => ['appointments', 'future', therapistId] as const,

  // Device-local auth state, read on the login screen and in Settings.
  rememberedEmail: ['remembered-email'] as const,
  quickLogin: ['quick-login'] as const,
  hasPin: ['has-pin'] as const,
} as const;
