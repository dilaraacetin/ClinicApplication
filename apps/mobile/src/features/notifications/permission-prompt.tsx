import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components';
import { hasBeenAsked, registerForPush, rememberAsked } from './push';

/**
 * Asks for notification permission the first time the panel opens (docs/05 § 3).
 *
 * Deliberately not part of signing in: a permission dialog on top of a login
 * form is asked before the person has any idea what the app does with it. This
 * explains itself first, in Turkish, and only then hands over to the OS — where
 * a refusal is permanent and cannot be asked for again.
 */
export function NotificationPermissionPrompt() {
  const [visible, setVisible] = useState(false);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    void hasBeenAsked().then((asked) => {
      if (active && !asked) setVisible(true);
    });
    return () => {
      active = false;
    };
  }, []);

  async function allow() {
    setWorking(true);
    await registerForPush();
    setWorking(false);
    setVisible(false);
  }

  async function decline() {
    // Remembered either way, so the question is asked once and not on every
    // launch. The notification centre keeps working regardless.
    await rememberAsked();
    setVisible(false);
  }

  return (
    <ConfirmDialog
      visible={visible}
      onClose={() => void decline()}
      icon="bell"
      layout="centered"
      title="Bildirimleri açalım mı?"
      description="Randevu değişikliklerini ve onay bekleyen işleri kaçırmamanız için bildirim izni gerekiyor. Hasta bilgileri bildirimlerde yer almaz."
      confirmLabel="İzin ver"
      cancelLabel="Şimdi değil"
      loading={working}
      onConfirm={() => void allow()}
    />
  );
}
