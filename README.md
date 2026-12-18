# PocketControl

PocketControl, OBS Studio ve Spotify'ı Windows masaüstü uygulamasından ve aynı yerel ağdaki Android telefondan kontrol eder. Telefon PC ile QR kod üzerinden eşleşir ve PC'de bağlı olan servisleri kullanır.

## İndir

Windows kurulum dosyası ve Android APK, [PocketControl 0.8.6 sürüm sayfasında](https://github.com/MagEren/PocketControl/releases/tag/v0.8.6) bulunur. Depo özel olduğundan sürüm dosyalarını indirmek için davetli olmanız gerekir.

## Windows'ta başlatma

Kurulum dosyasını çalıştırıp PocketControl'ü açın. Uygulama yerel kontrol sunucusunu başlatır ve masaüstü penceresini açar. Windows Güvenlik Duvarı özel ağ erişimi sorarsa PocketControl'e izin verin.

## Android'den bağlanma

1. Windows uygulamasını açın.
2. PC uygulamasında **Telefonu bağla** seçeneğini açın.
3. Android'de PocketControl'ü açıp **QR kodu tara**ya dokunun ve ekrandaki kodu okutun.

Telefon ve bilgisayar aynı Wi-Fi ağına bağlı olmalı. QR kod bilgisayarın adresini otomatik aktarır. Ağ cihazları birbirinden yalıtılmışsa yönlendirici veya Windows Güvenlik Duvarı ayarları bağlantıyı engelleyebilir. Otomatik keşif veya elle adres girişi de kullanılabilir.

## OBS Studio

OBS'te **Araçlar → WebSocket Sunucu Ayarları** bölümünden WebSocket sunucusunu etkinleştirin; varsayılan port `4455` kalabilir. PocketControl PC'de OBS ayarlarını bir kez girip bağlanın. OBS parolası Windows'un şifreli uygulama depolamasında saklanır; mobil kontroller aynı PC bağlantısını kullanır. OBS yeniden başlarsa PocketControl yeniden bağlanmayı dener.

Kontroller sahne değiştirme, kaynak görünürlüğü, yayın ve kayıt, ses kaynaklarını sessize alma ve ses düzeyini içerir. Yayın durumu paneli canlı yayın süresini, bitrate'i, FPS'i ve düşen kareleri gösterir.

## Spotify

Spotify Web API için Spotify Premium hesabı ve etkin bir Spotify Connect cihazı gerekir.

1. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) üzerinden bir uygulama oluşturun.
2. Redirect URI olarak `http://127.0.0.1:4173/auth/callback` ekleyin.
3. Client ID'yi PocketControl PC uygulamasında **Ayarlar → Spotify Client ID** alanına girin. Geliştirme veya kendi derlemenizi hazırlama dışında `.env` dosyasını değiştirmeniz gerekmez.
4. PocketControl PC uygulamasında Spotify'ı bağlayın. Android aynı PC oturumunu kullanır.

OAuth PKCE kullanılır; Spotify Client Secret gerekmez. Yenileme belirteci Windows'un şifreli uygulama depolamasında tutulur. Spotify oturumu yenilenemiyorsa PC'den yeniden bağlanın.

## Android güncellemeleri

PC sürümü güncel Android APK'sını yerel ağdaki telefona sunar. Android uygulamasındaki **Güncellemeleri denetle** seçeneği PC sunucusunu kontrol eder. Yeni APK indirilince Android sisteminin yükleme onayı gerekir; sessiz kurulum desteklenmez. APK sürümü değiştiğinde PC kurulumunu da güncelleyin; masaüstü kurulumu Android APK'sını paketinde taşır.

## Geliştirme

Node.js 20+ ve Android Studio gerekir. Projeyi çalıştırmak için:

```powershell
npm install
Copy-Item .env.example .env
node server.js
```

Yerel web paneli geliştirme sırasında `http://localhost:4173` adresinde açılır. Ana kullanım Windows masaüstü uygulaması ve Android uygulamasıdır.

Android APK'sı Android Studio'dan veya `android/` klasöründe Gradle ile derlenir. Windows kurulum paketi güncel APK ile birlikte `npm run desktop:dist` komutuyla oluşturulur. Android sürümünü `versionCode` ve `versionName`; masaüstü sürümünü `package.json` dosyasında güncelleyin. Windows kurulum dosyası `dist/` klasörüne çıkar.

`.env`, `desktop-resources/`, `dist/`, imzalama anahtarları ve derleme çıktıları depoya eklenmemelidir.
