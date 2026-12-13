import { StyleSheet, Text, View } from 'react-native';
import { Card, Screen } from '@/components';
import { ScreenHeader } from '@/components/screen-header';
import { colors, spacing, typography } from '@/lib/theme';

/**
 * What the app itself does with personal data.
 *
 * This is not the clinic's aydınlatma metni — that is a legal document each
 * clinic issues under its own name, with its own data controller details and
 * retention periods. What this screen states is only what the software does,
 * which is the part the app can answer for.
 */
const sections: { title: string; body: string }[] = [
  {
    title: 'Hangi veriler işleniyor?',
    body: 'Hasta ad-soyadı, iletişim bilgisi, doğum tarihi, tanı, seans notları, ölçümler ve ödeme kayıtları. Sağlık verisi, KVKK md. 6 kapsamında özel nitelikli kişisel veridir.',
  },
  {
    title: 'Veriler nerede tutuluyor?',
    body: 'Tüm veriler Türkiye’de barındırılan klinik sunucusunda saklanır. Yurt dışına aktarım yapılmaz; SMS gönderimi de yalnızca Türkiye’de yerleşik operatörler üzerinden yapılır.',
  },
  {
    title: 'Kim neye erişebilir?',
    body: 'Terapistler yalnızca kendi hastalarını görür. Resepsiyon randevu ve ödeme ekranlarını kullanır, seans notlarına ve hasta raporlarına erişemez. Yetkiler sunucu tarafında uygulanır; uygulamayı değiştirmek erişimi genişletmez.',
  },
  {
    title: 'Erişim kaydı',
    body: 'Hasta kaydı görüntüleme, geçmişin tamamının açılması ve PDF raporu alınması dâhil olmak üzere her erişim, kimin ne zaman eriştiği bilgisiyle kayıt altına alınır. Bu kayıtları klinik yöneticisi görüntüleyebilir.',
  },
  {
    title: 'SMS hatırlatmaları',
    body: 'Hatırlatma mesajları yalnızca hastanın adını, randevu saatini ve klinik adını içerir. Tanı, seans notu veya terapist bilgisi SMS ile gönderilmez.',
  },
  {
    title: 'PDF raporları',
    body: 'Rapor cihazınızda oluşturulur ve hiçbir sunucuya yüklenmez. Mali bilgiler varsayılan olarak kapalıdır; rapora eklenmesi ayrıca seçilir.',
  },
  {
    title: 'Cihazdaki veriler',
    body: 'Oturum bilgileri cihazın güvenli anahtarlığında (Keychain/Keystore) saklanır. Hızlı giriş PIN’i cihazdan çıkmaz; saklanan şey PIN’in kendisi değil, geri döndürülemeyen özetidir.',
  },
];

export default function KvkkScreen() {
  return (
    <Screen>
      <ScreenHeader title="KVKK aydınlatma metni" variant="close" />

      <Text style={styles.lead}>
        Bu ekran, KlinikApp’in kişisel verileri nasıl işlediğini özetler. Kliniğinizin veri
        sorumlusu sıfatıyla yayımladığı aydınlatma metni ayrıca klinik yönetimi tarafından sağlanır.
      </Text>

      {sections.map((section) => (
        <Card key={section.title}>
          <View style={styles.section}>
            <Text style={styles.title}>{section.title}</Text>
            <Text style={styles.body}>{section.body}</Text>
          </View>
        </Card>
      ))}

      <Text style={styles.footer}>
        Verilerinize ilişkin taleplerinizi klinik yönetimine iletebilirsiniz.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: { ...typography.body, color: colors.textMuted },
  section: { gap: spacing.xs },
  title: { ...typography.bodyStrong, color: colors.text },
  body: { ...typography.caption, color: colors.textMuted, lineHeight: 20 },
  footer: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
});
