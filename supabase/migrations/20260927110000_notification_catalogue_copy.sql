-- The catalogue's wording, as the design writes it (docs/05 § 3, pages 26–27).
--
-- The split between title and body changes here, and it is worth spelling out
-- why. A lock screen already prints the app's name in its own header row, so
-- spending the push TITLE on "KlinikApp" wasted the one line a person actually
-- reads. The title now carries the generic sentence and the body is a fixed
-- invitation to open the app:
--
--     KLİNİKAPP                                              şimdi
--     Programınıza yeni randevu eklendi
--     Ayrıntılar için uygulamayı açın.
--
-- Both halves are still columns, still fixed per type, and still the only text
-- that may leave the country. Nothing about the guarantee changes.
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

-- One sentence for every type, because "what to do about it" does not vary and
-- naming the thing is the title's job.
update public.notification_types
set push_body = 'Ayrıntılar için uygulamayı açın.';
