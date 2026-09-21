/** Turkish display labels for values stored as English enums in the database. */
import type { Role } from '@/features/auth/session';

export const roleLabels: Record<Role, string> = {
  admin: 'Yönetici',
  therapist: 'Terapist',
  receptionist: 'Resepsiyon',
};

export const appointmentStatusLabels: Record<string, string> = {
  planned: 'Planlı',
  in_progress: 'Seansta',
  completed: 'Tamamlandı',
  cancelled: 'İptal',
  no_show: 'Gelmedi',
};

export const paymentMethodLabels: Record<string, string> = {
  cash: 'Nakit',
  card: 'Kart',
  transfer: 'Havale',
};

export const roomTypeLabels: Record<string, string> = {
  reformer: 'Reformer',
  fizyoterapi: 'Fizyoterapi',
};
