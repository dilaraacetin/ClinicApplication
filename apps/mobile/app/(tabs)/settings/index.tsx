import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  AdminOnly,
  Avatar,
  Badge,
  Button,
  Card,
  ErrorState,
  Screen,
  SkeletonList,
} from '@/components';
import { TextField } from '@/components/text-field';
import { useSession } from '@/features/auth/session';
import {
  groupByFloor,
  useCreateFloor,
  useCreateRoom,
  useRooms,
  type Floor,
} from '@/features/clinic/api';
import { useTeamOverview } from '@/features/team/api';
import { env } from '@/lib/env';
import { roleLabels, roomTypeLabels } from '@/lib/labels';
import { colors, radius, spacing, tabBarHeight, typography } from '@/lib/theme';

export default function SettingsScreen() {
  const router = useRouter();
  const { profile, role, isAdmin, signOut } = useSession();
  const rooms = useRooms();
  const team = useTeamOverview(new Date());

  const pendingApprovals = (team.data ?? []).reduce(
    (sum, member) => sum + (member.pendingOvertimeMinutes > 0 ? 1 : 0),
    0,
  );

  return (
    <Screen bottomInset={tabBarHeight}>
      <Text style={styles.title}>Ayarlar</Text>

      <Card>
        <View style={styles.profileRow}>
          <Avatar name={profile?.full_name ?? '—'} size={48} />
          <View style={styles.profileText}>
            <Text style={styles.name}>{profile?.full_name ?? '—'}</Text>
            <Text style={styles.meta}>{profile?.title ?? '—'}</Text>
          </View>
          {role ? <Badge label={roleLabels[role]} variant="success" /> : null}
        </View>
      </Card>

      {/* Floors and rooms */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>KATLAR VE SALONLAR</Text>
        {!isAdmin ? <Text style={styles.lockNote}>Yalnızca yönetici düzenler</Text> : null}
      </View>

      {rooms.isPending ? (
        <SkeletonList rows={2} rowHeight={120} />
      ) : rooms.isError ? (
        <ErrorState onRetry={() => void rooms.refetch()} />
      ) : (
        <FloorList floors={groupByFloor(rooms.data)} canEdit={isAdmin} />
      )}

      {/* Admin menu */}
      <AdminOnly>
        <Text style={styles.sectionTitle}>YÖNETİCİ MENÜSÜ</Text>
        <Card>
          <MenuRow
            label="Ekip ve mesai"
            badge={pendingApprovals > 0 ? String(pendingApprovals) : undefined}
            onPress={() => router.push('/team')}
          />
          <MenuRow
            label="Çalışma planları"
            onPress={() => router.push('/(tabs)/settings/schedules')}
          />
          <MenuRow label="Roller ve erişim" onPress={() => router.push('/(tabs)/settings/roles')} />
          <MenuRow
            label="Paket tanımları"
            onPress={() => router.push('/(tabs)/settings/packages')}
            last
          />
        </Card>
      </AdminOnly>

      <Button label="Çıkış yap" variant="secondary" onPress={() => void signOut()} fullWidth />

      <Text style={styles.version}>Sürüm {env.appVersion}</Text>
    </Screen>
  );
}

function FloorList({ floors, canEdit }: Readonly<{ floors: Floor[]; canEdit: boolean }>) {
  const { profile } = useSession();
  const createFloor = useCreateFloor();
  const [newFloorName, setNewFloorName] = useState('');
  const [addingFloor, setAddingFloor] = useState(false);

  const nextFloorNo = floors.length > 0 ? Math.max(...floors.map((f) => f.no)) + 1 : 1;

  return (
    <>
      {floors.map((floor) => (
        <FloorCard key={floor.id} floor={floor} canEdit={canEdit} />
      ))}

      {canEdit ? (
        addingFloor ? (
          <Card>
            <TextField
              label={`Yeni kat (Kat ${nextFloorNo})`}
              value={newFloorName}
              onChangeText={setNewFloorName}
              placeholder={`Kat ${nextFloorNo}`}
              autoFocus
            />
            <View style={styles.formActions}>
              <Button
                label="Ekle"
                onPress={() => {
                  if (!profile) return;
                  createFloor.mutate(
                    {
                      clinicId: profile.clinic_id,
                      name: newFloorName.trim() || `Kat ${nextFloorNo}`,
                      sortOrder: nextFloorNo,
                    },
                    {
                      onSuccess: () => {
                        setNewFloorName('');
                        setAddingFloor(false);
                      },
                    },
                  );
                }}
                loading={createFloor.isPending}
                style={styles.formButton}
              />
              <Button
                label="Vazgeç"
                variant="ghost"
                onPress={() => setAddingFloor(false)}
                style={styles.formButton}
              />
            </View>
          </Card>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setAddingFloor(true)}
            style={styles.addFloor}
          >
            <Text style={styles.addFloorLabel}>+ Yeni kat ekle</Text>
          </Pressable>
        )
      ) : null}
    </>
  );
}

function FloorCard({ floor, canEdit }: Readonly<{ floor: Floor; canEdit: boolean }>) {
  const { profile } = useSession();
  const createRoom = useCreateRoom();
  const [addingRoom, setAddingRoom] = useState(false);
  const [roomName, setRoomName] = useState('');

  const nextRoomNo =
    floor.rooms.length > 0 ? Math.max(...floor.rooms.map((room) => room.roomNo)) + 1 : 1;

  return (
    <Card>
      <View style={styles.floorHeader}>
        <Text style={styles.floorName}>
          {floor.name} · {floor.rooms.length} salon
        </Text>
      </View>

      {floor.rooms.map((room) => (
        <View key={room.id} style={styles.roomRow}>
          <Text style={styles.roomLabel}>{room.label}</Text>
          <View style={styles.roomBody}>
            <Text style={styles.roomName}>{room.roomName}</Text>
            <Text style={styles.miniLabel}>
              {roomTypeLabels[room.roomType] ?? room.roomType} · {room.capacity} hasta / seans
            </Text>
          </View>
        </View>
      ))}

      {canEdit ? (
        addingRoom ? (
          <View style={styles.roomForm}>
            <TextField
              label={`Yeni salon (Salon ${nextRoomNo})`}
              value={roomName}
              onChangeText={setRoomName}
              placeholder={`Salon ${nextRoomNo}`}
              autoFocus
            />
            <View style={styles.formActions}>
              <Button
                label="Ekle"
                onPress={() => {
                  if (!profile) return;
                  createRoom.mutate(
                    {
                      clinicId: profile.clinic_id,
                      floorId: floor.id,
                      name: roomName.trim() || `Salon ${nextRoomNo}`,
                      sortOrder: nextRoomNo,
                      roomType: 'reformer',
                      capacity: 1,
                    },
                    {
                      onSuccess: () => {
                        setRoomName('');
                        setAddingRoom(false);
                      },
                    },
                  );
                }}
                loading={createRoom.isPending}
                style={styles.formButton}
              />
              <Button
                label="Vazgeç"
                variant="ghost"
                onPress={() => setAddingRoom(false)}
                style={styles.formButton}
              />
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setAddingRoom(true)}
            style={styles.addRoom}
          >
            <Text style={styles.addRoomLabel}>+ {floor.name}&apos;e salon ekle</Text>
          </Pressable>
        )
      ) : null}
    </Card>
  );
}

function MenuRow({
  label,
  onPress,
  badge,
  last = false,
}: Readonly<{ label: string; onPress: () => void; badge?: string; last?: boolean }>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.menuRow, !last && styles.menuRowDivider]}
    >
      <Text style={styles.menuLabel}>{label}</Text>
      {badge ? <Badge label={badge} variant="warning" /> : null}
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.h1, color: colors.text },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  profileText: { flex: 1, gap: 2 },
  name: { ...typography.h3, color: colors.text },
  meta: { ...typography.caption, color: colors.textMuted },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: { ...typography.label, color: colors.textMuted, letterSpacing: 0.5 },
  lockNote: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  floorHeader: { marginBottom: spacing.sm },
  floorName: { ...typography.h3, color: colors.text },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  roomLabel: { ...typography.label, color: colors.primary, width: 48 },
  roomBody: { flex: 1, gap: 2 },
  roomName: { ...typography.bodyStrong, color: colors.text },
  miniLabel: { ...typography.label, color: colors.textMuted, fontWeight: '400' },

  roomForm: { marginTop: spacing.md, gap: spacing.md },
  addRoom: {
    marginTop: spacing.sm,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  addRoomLabel: { ...typography.caption, color: colors.textMuted },
  addFloor: {
    paddingVertical: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    alignItems: 'center',
  },
  addFloorLabel: { ...typography.bodyStrong, color: colors.primary },

  formActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  formButton: { flex: 1 },

  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  menuRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  menuLabel: { ...typography.body, color: colors.text, flex: 1 },
  chevron: { fontSize: 22, lineHeight: 26, color: colors.textMuted },

  version: { ...typography.label, color: colors.textMuted, textAlign: 'center', fontWeight: '400' },
});
