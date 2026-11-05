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
  Icon,
  RoomTag,
  Screen,
  SkeletonList,
} from '@/components';
import type { IconName } from '@/components/icon';
import { TextField } from '@/components/text-field';
import { useSession } from '@/features/auth/session';
import { PinSheet } from '@/features/auth/pin-sheet';
import { useEmployees } from '@/features/team/employees';
import {
  groupByFloor,
  useCreateFloor,
  useCreateRoom,
  useRenameFloor,
  useRooms,
  useUpdateRoom,
  type Floor,
  type Room,
} from '@/features/clinic/api';
import { usePendingOvertimeCount } from '@/features/team/api';
import { env } from '@/lib/env';
import { roleLabels, roomTypeLabels } from '@/lib/labels';
import { colors, radius, spacing, typography } from '@/lib/theme';

export default function SettingsScreen() {
  const router = useRouter();
  const { profile, role, isAdmin, signOut } = useSession();
  const rooms = useRooms();
  // Same source as the panel tile, so both badges show the same number. The
  // previous count was "therapists with pending overtime", which disagreed with
  // the panel's count of pending records.
  const pendingApprovals = usePendingOvertimeCount();
  const [settingPin, setSettingPin] = useState(false);
  // Badged on the menu row so an invitation nobody accepted is visible without
  // opening the screen.
  const employees = useEmployees();
  const pendingInvites = (employees.data ?? []).filter(
    (person) => person.status === 'invited',
  ).length;

  return (
    <Screen safeAreaBottom={false}>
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

      <Text style={styles.sectionTitle}>GÜVENLİK VE GİZLİLİK</Text>
      <Card>
        <MenuRow
          icon="bell"
          label="Bildirimler"
          detail="Hangi olaylarda haber verilsin"
          onPress={() => router.push('/(tabs)/settings/notifications')}
        />
        <MenuRow
          icon="keypad"
          label="Hızlı giriş PIN'i"
          detail="Bu cihazda şifre yerine PIN ile giriş"
          onPress={() => setSettingPin(true)}
        />
        <MenuRow
          icon="lock"
          label="KVKK aydınlatma metni"
          onPress={() => router.push('/kvkk')}
          last
        />
      </Card>

      {/* Admin menu */}
      <AdminOnly>
        <Text style={styles.sectionTitle}>YÖNETİCİ MENÜSÜ</Text>
        <Card>
          <MenuRow
            icon="team"
            label="Ekip ve mesai"
            badge={pendingApprovals.data ? `${pendingApprovals.data} ekstra` : undefined}
            onPress={() => router.push('/team')}
          />
          <MenuRow
            icon="clock"
            label="Çalışma planları"
            onPress={() => router.push('/(tabs)/settings/schedules')}
          />
          <MenuRow
            icon="userPlus"
            label="Ekip yönetimi"
            detail="Çalışan ekle, rol ve çalışma planı düzenle"
            badge={pendingInvites > 0 ? `${pendingInvites} davetli` : undefined}
            onPress={() => router.push('/(tabs)/settings/employees')}
          />
          <MenuRow
            icon="lock"
            label="Roller ve erişim"
            detail="Terapist: yalnızca kendi programı ve hastaları"
            onPress={() => router.push('/(tabs)/settings/roles')}
          />
          <MenuRow
            icon="bell"
            label="SMS"
            detail="Kontör, hesap ve gönderim kaydı"
            onPress={() => router.push('/(tabs)/settings/sms')}
          />
          <MenuRow
            icon="package"
            label="Paket ve fiyat tanımları"
            onPress={() => router.push('/(tabs)/settings/packages')}
            last
          />
        </Card>
      </AdminOnly>

      <Button label="Çıkış yap" variant="secondary" onPress={() => void signOut()} fullWidth />

      <Text style={styles.version}>Sürüm {env.appVersion}</Text>

      <PinSheet visible={settingPin} onClose={() => setSettingPin(false)} />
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
  const renameFloor = useRenameFloor();
  const [addingRoom, setAddingRoom] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [renamingFloor, setRenamingFloor] = useState(false);
  const [floorName, setFloorName] = useState(floor.name);

  const nextRoomNo =
    floor.rooms.length > 0 ? Math.max(...floor.rooms.map((room) => room.roomNo)) + 1 : 1;

  return (
    <Card>
      <View style={styles.floorHeader}>
        {renamingFloor ? (
          <View style={styles.inlineForm}>
            <TextField
              label="Kat adı"
              value={floorName}
              onChangeText={setFloorName}
              autoFocus
              containerStyle={styles.inlineField}
            />
            <View style={styles.formActions}>
              <Button
                label="Kaydet"
                onPress={() =>
                  renameFloor.mutate(
                    { id: floor.id, name: floorName },
                    { onSuccess: () => setRenamingFloor(false) },
                  )
                }
                disabled={floorName.trim().length === 0}
                loading={renameFloor.isPending}
                style={styles.formButton}
              />
              <Button
                label="Vazgeç"
                variant="ghost"
                onPress={() => setRenamingFloor(false)}
                style={styles.formButton}
              />
            </View>
          </View>
        ) : (
          <View style={styles.floorTitleRow}>
            <Text style={styles.floorName}>
              {floor.name} <Text style={styles.floorCount}>{floor.rooms.length} salon</Text>
            </Text>
            {canEdit ? (
              <EditButton
                label={`${floor.name} adını düzenle`}
                onPress={() => {
                  setFloorName(floor.name);
                  setRenamingFloor(true);
                }}
              />
            ) : null}
          </View>
        )}
      </View>

      {floor.rooms.map((room) => (
        <RoomRow key={room.id} room={room} canEdit={canEdit} />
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

/** A room shows its label, name and type; an admin can rename it or change its capacity. */
function RoomRow({ room, canEdit }: Readonly<{ room: Room; canEdit: boolean }>) {
  const updateRoom = useUpdateRoom();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.roomName);
  const [capacity, setCapacity] = useState(String(room.capacity));

  const parsedCapacity = Number(capacity);
  const isValid = name.trim().length > 0 && Number.isInteger(parsedCapacity) && parsedCapacity > 0;

  if (editing) {
    return (
      <View style={styles.roomForm}>
        <TextField label="Salon adı" value={name} onChangeText={setName} autoFocus />
        <TextField
          label="Kapasite (hasta / seans)"
          value={capacity}
          onChangeText={setCapacity}
          keyboardType="number-pad"
        />
        <View style={styles.typeRow}>
          {(['reformer', 'fizyoterapi'] as const).map((type) => {
            const selected = room.roomType === type;
            return (
              <Pressable
                key={type}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => updateRoom.mutate({ id: room.id, roomType: type })}
                style={[styles.typeChip, selected && styles.typeChipSelected]}
              >
                <Text style={[styles.typeLabel, selected && styles.typeLabelSelected]}>
                  {roomTypeLabels[type]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {updateRoom.isError ? <Text style={styles.error}>{updateRoom.error.message}</Text> : null}

        <View style={styles.formActions}>
          <Button
            label="Kaydet"
            onPress={() =>
              updateRoom.mutate(
                { id: room.id, name, capacity: parsedCapacity },
                { onSuccess: () => setEditing(false) },
              )
            }
            disabled={!isValid}
            loading={updateRoom.isPending}
            style={styles.formButton}
          />
          <Button
            label="Vazgeç"
            variant="ghost"
            onPress={() => setEditing(false)}
            style={styles.formButton}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.roomRow}>
      <RoomTag label={room.label} size="sm" />
      <View style={styles.roomBody}>
        <Text style={styles.roomName}>{room.roomName}</Text>
        <Text style={styles.miniLabel}>
          {roomTypeLabels[room.roomType] ?? room.roomType} · {room.capacity} hasta / seans
        </Text>
      </View>
      {canEdit ? (
        <EditButton label={`${room.roomName} düzenle`} onPress={() => setEditing(true)} />
      ) : null}
    </View>
  );
}

function EditButton({ label, onPress }: Readonly<{ label: string; onPress: () => void }>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={styles.editButton}
    >
      <Icon name="pencil" size={16} color={colors.primary} />
    </Pressable>
  );
}

function MenuRow({
  icon,
  label,
  detail,
  onPress,
  badge,
  last = false,
}: Readonly<{
  icon: IconName;
  label: string;
  /** Second line spelling out what the row governs. */
  detail?: string;
  onPress: () => void;
  badge?: string;
  last?: boolean;
}>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.menuRow, !last && styles.menuRowDivider]}
    >
      <View style={styles.menuIcon}>
        <Icon name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.menuText}>
        <Text style={styles.menuLabel}>{label}</Text>
        {detail ? (
          <Text style={styles.menuDetail} numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
      </View>
      {badge ? <Badge label={badge} variant="warning" /> : null}
      <Icon name="chevron" size={18} color={colors.textMuted} />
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

  editButton: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floorTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  floorCount: { ...typography.caption, color: colors.textMuted, fontWeight: '400' },
  inlineForm: { gap: spacing.md },
  // Stretch, not flex: this sits in a column, where `flex: 1` collapses to
  // zero height.
  inlineField: { alignSelf: 'stretch' },
  typeRow: { flexDirection: 'row', gap: spacing.xs },
  typeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralSoft,
  },
  typeChipSelected: { backgroundColor: colors.primarySoft },
  typeLabel: { ...typography.caption, color: colors.textMuted },
  typeLabelSelected: { color: colors.primary, fontWeight: '600' },
  error: { ...typography.caption, color: colors.danger },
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
  menuIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuText: { flex: 1, gap: 2 },
  menuLabel: { ...typography.body, color: colors.text },
  menuDetail: { ...typography.label, color: colors.textMuted, fontWeight: '400' },
  chevron: { fontSize: 22, lineHeight: 26, color: colors.textMuted },

  version: { ...typography.label, color: colors.textMuted, textAlign: 'center', fontWeight: '400' },
});
