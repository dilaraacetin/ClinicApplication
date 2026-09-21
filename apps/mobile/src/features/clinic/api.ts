/** Floors and rooms — the calendar columns and the room picker read from here. */
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import { supabase } from '@/lib/supabase';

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
