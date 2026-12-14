# PocketControl

PocketControl, bilgisayarınızdaki uygulamaları tek bir yerel web panelinden yönetmek için hazırlanmış başlangıç sürümüdür. Panel masaüstünde veya aynı yerel ağdaki telefonda açılabilir.

## Başlatma

Node.js 20 veya üzeri yeterlidir; ek paket yüklemeniz gerekmez.

```powershell
Copy-Item .env.example .env
node server.js
```

Ardından bilgisayarda [http://localhost:4173](http://localhost:4173) adresini açın. Telefonda kullanmak için aynı Wi-Fi ağındayken bilgisayarınızın yerel IP adresini kullanın: `http://BILGISAYAR_IP_ADRESI:4173`. Windows Güvenlik Duvarı Node.js için yerel ağ izni sorarsa özel ağlarda erişime izin verin.

## OBS Studio

OBS’te **Araçlar → WebSocket Sunucu Ayarları** bölümünü açıp WebSocket sunucusunu etkinleştirin. Port varsayılan olarak `4455` kalabilir. İsterseniz parola belirleyin. PocketControl panelinde OBS **Ayarlar** düğmesinden adresi ve parolayı girin. Bilgisayarda varsayılan adres `ws://127.0.0.1:4455`; telefondan bağlanırken OBS adresini bilgisayarın yerel IP’siyle değiştirin (ör. `ws://192.168.1.20:4455`). OBS WebSocket’in ağdan erişilmesine izin vermek için işletim sistemi güvenlik duvarı kuralı gerekebilir.

Panel OBS sahnelerini listeler, etkin sahneyi değiştirir, seçili sahnedeki kaynakların görünürlüğünü açıp kapatır, yayını başlatıp durdurur ve kaydı kontrol eder. Ses mikseri, desteklenen ses girişlerinin mute durumunu ve düzeyini kontrol eder; canlı ses seviyesi göstergeleri OBS WebSocket’in `InputVolumeMeters` olayını kullanır. WebSocket bağlantısı doğrudan tarayıcıdan OBS’e kurulur; OBS parolası yalnızca o tarayıcının yerel depolamasında tutulur.

## Spotify

Spotify bağlantısı Spotify Web API’yi kullanır ve **Spotify Premium** hesabı ile etkin bir Spotify Connect cihazı gerektirir.

1. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) üzerinden uygulama oluşturun.
2. Uygulamanın Redirect URI listesine `http://127.0.0.1:4173/auth/callback` ekleyin.
3. Uygulamanın **Client ID** değerini `.env` dosyasındaki `SPOTIFY_CLIENT_ID` alanına yazın.
4. Sunucuyu yeniden başlatıp PocketControl’da Spotify’a bağlanın. Spotify hesabı onay sayfası açılır.

PocketControl OAuth PKCE kullanır; Spotify Client Secret istemez. Erişim belirteci yerel sunucunun belleğinde tutulur ve sunucu yeniden başlatıldığında Spotify’a yeniden bağlanmak gerekir. Spotify API, etkin bir oynatma cihazı yoksa oynatma işlemlerini reddedebilir. Bu sürümde parça bilgisi, oynat/duraklat, önceki/sonraki parça, karışık çalma ve ses düzeyi kontrolleri bulunur.

## Sınırlar

- Bu sürüm yerel kullanım içindir; `0.0.0.0` adresinde dinlediği için güvenilir ağlarda çalıştırın.
- OBS WebSocket varsayılan ayarları bağlantıyı yalnızca bilgisayardan kabul edebilir. Telefon erişimi için OBS ve Windows güvenlik duvarında yerel ağ bağlantısına izin verin.
- Telefonda Spotify OAuth bağlantısını başlatmak için paneli önce bilgisayardaki `localhost` adresinden açıp Spotify hesabını bağlayın. Spotify’ın loopback OAuth adresi bilgisayarı işaret eder; telefondaki `127.0.0.1` bilgisayar değildir.

## Android uygulaması

`android/` klasörü, PocketControl sunucusuna bağlanan yerel Android WebView uygulamasını içerir. Telefon ve bilgisayar aynı Wi-Fi ağına bağlıyken uygulama PocketControl bilgisayarını otomatik bulur ve adresini kaydeder. IP değişirse sonraki açılışta otomatik olarak yeniden keşfeder. Otomatik keşif çalışmazsa elle adres girişi de kullanılabilir. OBS parola ayarı Android uygulamasının kendi web depolamasında ayrıca kaydedilir. Spotify hesabı daha önce bilgisayarda bağlanmış olmalıdır.

APK oluşturmak için Android Studio’da `android/` klasörünü açın, Gradle eşitlemesinin tamamlanmasını bekleyin ve **Build → Generate Bundle(s) / APK(s) → Generate APK(s)** seçin. APK `android/app/build/outputs/apk/debug/app-debug.apk` altında çıkar. Sürüm numarası `android/app/build.gradle` dosyasındaki `versionCode` ve `versionName` değerleridir; her yeni APK’da artırın.

Android uygulamasındaki **Güncelle** düğmesi, bağlı bilgisayardaki PocketControl sunucusunun sunduğu APK sürümünü kontrol eder, indirir ve Android’in kurulum onayını açar. Kullanıcı ilk kullanımda PocketControl’dan uygulama yükleme izni vermelidir. Sessiz kurulum desteklenmez.

## Windows masaüstü uygulaması

Windows masaüstü uygulaması PocketControl sunucusunu başlatır ve paneli kendi penceresinde açar. Android uygulaması da masaüstü uygulaması çalışırken bilgisayarın yerel IP adresi ve `4173` portu üzerinden sunucuya bağlanabilir.

Kurulum dosyası oluşturmak için önce yeni Android APK’sını Android Studio ile derleyin. Sonra Node.js 20+ olan geliştirme bilgisayarında:

```powershell
npm install
npm run desktop:dist
```

`dist/PocketControl-Setup-0.7.0.exe` kurulum dosyasını paylaşın. Her yeni Android APK için yeni Windows kurulum dosyası da oluşturun ve kurun; PC uygulaması telefonlara sunacağı APK’yı içinde taşır. Spotify Client ID `.env` dosyasından yüklenip paket kaynağına ayrı olarak kopyalanır; Client Secret kullanılmaz. Spotify uygulamanız Personal erişimindeyse diğer Spotify hesaplarını Dashboard’daki **User Management** listesine ekleyin.
