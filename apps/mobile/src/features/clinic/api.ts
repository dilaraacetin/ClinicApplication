/** The clinic itself, plus its floors and rooms — the calendar columns, the
 *  room picker and the printed report's letterhead all read from here. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

export type Clinic = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
};

/**
 * The signed-in user's own clinic. Only the printed report needs it today — it
 * prints the name, address and phone as a letterhead — but the name used to be
 * hard-coded in the report builder, which quietly made the app single-clinic.
 */
export function useClinic() {
  const { profile } = useSession();
  const clinicId = profile?.clinic_id;

  return useQuery({
    queryKey: queryKeys.clinic,
    enabled: Boolean(clinicId),
    // RLS already limits this to the caller's own clinic, and it changes about
    // as often as the signage on the door.
    staleTime: Infinity,
    queryFn: async (): Promise<Clinic> => {
      const { data, error } = await supabase
        .from('clinics')
        .select('id, name, address, phone')
        .eq('id', clinicId!)
        .single();

      if (error) throw error;
      return data;
    },
  });
}

export type Room = {
  id: string;
  floorId: string;
  floorNo: number;
  floorName: string;
  roomNo: number;
  roomName: string;
  /** `K2·S3` */
  label: string;
  roomType: 'reformer' | 'fizyoterapi';
  capacity: number;
};

export type Floor = {
  id: string;
  no: number;
  name: string;
  rooms: Room[];
};

async function fetchRooms(): Promise<Room[]> {
  const { data, error } = await supabase
    .from('room_labels')
    .select(
      'room_id, floor_id, floor_no, floor_name, room_no, room_name, label, room_type, capacity',
    )
    .eq('is_active', true)
    .order('floor_no')
    .order('room_no');

  if (error) throw error;

  return (data ?? []).map((row) => ({
    id: row.room_id!,
    floorId: row.floor_id!,
    floorNo: row.floor_no ?? 0,
    floorName: row.floor_name ?? '',
    roomNo: row.room_no ?? 0,
    roomName: row.room_name ?? '',
    label: row.label ?? '',
    roomType: (row.room_type as Room['roomType']) ?? 'reformer',
    capacity: row.capacity ?? 1,
  }));
}

export function useRooms() {
  return useQuery({
    queryKey: queryKeys.rooms,
    queryFn: fetchRooms,
    // The floor/room layout changes rarely; no need to refetch on every screen.
    staleTime: 10 * 60 * 1000,
  });
}

/** Groups the flat room list by floor, preserving order. */
export function groupByFloor(rooms: Room[]): Floor[] {
  const floors = new Map<string, Floor>();
  for (const room of rooms) {
    const existing = floors.get(room.floorId);
    if (existing) {
      existing.rooms.push(room);
    } else {
      floors.set(room.floorId, {
        id: room.floorId,
        no: room.floorNo,
        name: room.floorName,
        rooms: [room],
      });
    }
  }
  return [...floors.values()];
}

/**
 * Floor and room management (docs/02-MOBILE.md § 3.11). Only an admin may
 * write; RLS rejects everyone else, so the UI lock is a courtesy, not the
 * control.
 */
export function useCreateFloor() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { clinicId: string; name: string; sortOrder: number }) => {
      const { error } = await supabase.from('floors').insert({
        clinic_id: input.clinicId,
        name: input.name.trim(),
        sort_order: input.sortOrder,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
    },
  });
}

export function useCreateRoom() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      clinicId: string;
      floorId: string;
      name: string;
      sortOrder: number;
      roomType: Room['roomType'];
      capacity: number;
    }) => {
      const { error } = await supabase.from('rooms').insert({
        clinic_id: input.clinicId,
        floor_id: input.floorId,
        name: input.name.trim(),
        sort_order: input.sortOrder,
        room_type: input.roomType,
        capacity: input.capacity,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
    },
  });
}

export function useUpdateRoom() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      id: string;
      name?: string;
      roomType?: Room['roomType'];
      capacity?: number;
      isActive?: boolean;
    }) => {
      const { data, error } = await supabase
        .from('rooms')
        .update({
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.roomType !== undefined ? { room_type: input.roomType } : {}),
          ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
          ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
        })
        .eq('id', input.id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('Salon güncellenemedi: bu işlem için yetkiniz yok.');
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
    },
  });
}

export function useRenameFloor() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: { id: string; name: string }) => {
      const { data, error } = await supabase
        .from('floors')
        .update({ name: input.name.trim() })
        .eq('id', input.id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('Kat güncellenemedi: bu işlem için yetkiniz yok.');
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
    },
  });
}
