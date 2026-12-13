import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components';
import { hasBeenAsked, registerForPush, rememberAsked } from './push';

/**
 * Asks for notification permission the first time the dashboard opens, not at
 * sign-in. It explains the request first, because an OS refusal is permanent.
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
    // Remembered either way, so it is asked only once.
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
