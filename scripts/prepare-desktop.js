import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const envPath = new URL('../.env', import.meta.url);
const outputDir = new URL('../desktop-resources/', import.meta.url);
const outputPath = new URL('../desktop-resources/spotify-client-id.txt', import.meta.url);
const androidBuildPath = new URL('../android/app/build/outputs/apk/debug/app-debug.apk', import.meta.url);
const packagedApkPath = new URL('../desktop-resources/PocketControl-mobile.apk', import.meta.url);
const updateManifestPath = new URL('../desktop-resources/mobile-update.json', import.meta.url);
const androidBuildGradlePath = new URL('../android/app/build.gradle', import.meta.url);

let env;
try { env = await readFile(envPath, 'utf8'); }
catch (error) {
  if (error.code === 'ENOENT') throw new Error('Masaüstü kurulum dosyası için proje kökünde .env ve SPOTIFY_CLIENT_ID gerekli.');
  throw error;
}
const clientId = env.split(/\r?\n/).map(line => line.trim()).find(line => line.startsWith('SPOTIFY_CLIENT_ID='))?.slice('SPOTIFY_CLIENT_ID='.length).trim().replace(/^(['"])(.*)\1$/, '$2');
if (!clientId || clientId.includes('Spotify Developer Dashboard')) throw new Error('.env dosyasına gerçek SPOTIFY_CLIENT_ID değerini ekleyin.');
await mkdir(outputDir, { recursive: true });
await writeFile(outputPath, `${clientId}\n`, 'utf8');
const gradle = await readFile(androidBuildGradlePath, 'utf8');
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1]);
const versionName = gradle.match(/versionName\s+'([^']+)'/)?.[1];
if (!versionCode || !versionName) throw new Error('Android versionCode/versionName android/app/build.gradle içinde bulunamadı.');
let apk;
try { apk = await readFile(androidBuildPath); }
catch (error) {
  if (error.code === 'ENOENT') throw new Error('Önce Android Studio’da güncel Android APK’sını oluşturun.');
  throw error;
}
await copyFile(androidBuildPath, packagedApkPath);
const sha256 = createHash('sha256').update(apk).digest('hex');
await writeFile(updateManifestPath, `${JSON.stringify({ versionCode, versionName, sha256 }, null, 2)}\n`, 'utf8');
console.log(`Spotify ayarı ve Android ${versionName} güncelleme paketi masaüstü kaynaklarına eklendi.`);
