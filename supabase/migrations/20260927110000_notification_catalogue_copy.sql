-- Final catalogue wording.
--
-- The lock screen already shows the app name, so the push title carries the
-- generic sentence and the body is a fixed invitation to open the app. Both
-- remain fixed per type and are still the only text sent in a push.
update public.notification_types set
  push_title = v.push_title,
  label = v.label,
  description = v.description
from (values
  ('appointment_assigned',
   'Programınıza yeni randevu eklendi',
   'Yeni randevu', 'Size randevu atandığında'),
  ('appointment_changed',
   'Programınızda değişiklik var',
   'Randevu değişikliği', 'Taşıma ve iptallerde'),
  ('daily_agenda',
   'Bugünkü programınız hazır',
   'Sabah özeti', 'Her sabah 07:30''da günün programı'),
  ('note_missing',
   'Yazılmayı bekleyen seans notu var',
   'Not hatırlatması', 'Seans sonrası not yazılmadıysa'),
  ('overtime_approved',
   'Mesai kaydınız sonuçlandı',
   'Mesai sonucu', 'Ekstra mesai kaydınız sonuçlandığında'),
  ('overtime_pending',
   'Onay bekleyen mesai var',
   'Mesai onayı bekleyenler', 'Ekstra mesai kaydı onay beklediğinde'),
  ('appointment_cancelled',
   'Bir randevu iptal edildi',
   'İptal ve gelmeyen hastalar', 'Aynı gün iptal ve no-show durumlarında'),
  ('daily_summary',
   'Günün özeti hazır',
   'Akşam gün özeti', 'Her akşam 20:00')
) as v(type, push_title, label, description)
where public.notification_types.type = v.type;

-- The same body for every type; the title names the event.
update public.notification_types
set push_body = 'Ayrıntılar için uygulamayı açın.';
