// 產生可安裝的 APK(需要 JDK 與 Android SDK build-tools)。執行:node build.js && node android/build-apk.js
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), sdk = process.env.ANDROID_HOME || path.join(os.homedir(), 'AppData/Local/Android/Sdk');
const newest = d => path.join(sdk, d, fs.readdirSync(path.join(sdk, d)).sort((a, b) => parseInt(a.replace(/\D*/, '')) - parseInt(b.replace(/\D*/, ''))).pop());
const bt = newest('build-tools'), jar = path.join(newest('platforms'), 'android.jar');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'farm-')), at = f => path.join(tmp, f);
const run = (cmd, ...a) => execFileSync(cmd, a, { stdio: ['ignore', 'inherit', 'inherit'] });
const java = (j, main, ...a) => run('java', '-cp', path.join(bt, 'lib', j), main, ...a);
const ver = JSON.parse(fs.readFileSync(path.join(root, 'changelog.json'), 'utf8'))[0];
for (const d of ['assets', 'cls', 'dex']) fs.mkdirSync(at(d));
fs.copyFileSync(path.join(root, 'dist', '無人機農場.html'), at('assets/index.html'));
run(path.join(bt, 'aapt2'), 'compile', '--dir', path.join(__dirname, 'res'), '-o', at('res.zip'));
run(path.join(bt, 'aapt2'), 'link', '-o', at('a.apk'), '-I', jar, '--manifest', path.join(__dirname, 'AndroidManifest.xml'), '-A', at('assets'), '--min-sdk-version', '26', '--target-sdk-version', '34', '--version-code', String(ver.code), '--version-name', ver.name, at('res.zip'));
const src = path.join(__dirname, 'src/tw/dronefarm/offline');
run('javac', '-nowarn', '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options', '-cp', jar, '-d', at('cls'), ...fs.readdirSync(src).map(f => path.join(src, f)));
const cls = fs.readdirSync(at('cls/tw/dronefarm/offline')).map(f => at('cls/tw/dronefarm/offline/' + f));
java('d8.jar', 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', jar, '--output', at('dex'), ...cls);
run('jar', 'uf', at('a.apk'), '-C', at('dex'), 'classes.dex');
run(path.join(bt, 'zipalign'), '-f', '4', at('a.apk'), at('b.apk'));
const ks = path.join(__dirname, 'farm.keystore'), sf = path.join(__dirname, 'signing.local.json'); // 這兩個檔案只留在自己的電腦,不會上傳
if (!fs.existsSync(ks) || !fs.existsSync(sf)) throw new Error('找不到 android/farm.keystore 或 android/signing.local.json。沒有原本的金鑰,做出來的 APK 無法更新已安裝的版本。');
const pw = JSON.parse(fs.readFileSync(sf, 'utf8')).password;
java('apksigner.jar', 'com.android.apksigner.ApkSignerTool', 'sign', '--ks', ks, '--ks-pass', 'pass:' + pw, '--out', at('c.apk'), at('b.apk'));
const cert = execFileSync('java', ['-cp', path.join(bt, 'lib', 'apksigner.jar'), 'com.android.apksigner.ApkSignerTool', 'verify', '--print-certs', '--min-sdk-version', '26', at('c.apk')], { encoding: 'utf8' });
if (!cert.toLowerCase().includes(fs.readFileSync(path.join(__dirname, 'signer.txt'), 'utf8').trim())) throw new Error('簽章和之前的版本不同,手機會拒絕更新');
run(path.join(bt, 'aapt2'), 'dump', 'badging', at('c.apk'));
fs.copyFileSync(at('c.apk'), path.join(root, 'dist', '無人機農場.apk'));
fs.rmSync(tmp, { recursive: true, force: true });
console.log('dist/無人機農場.apk', (fs.statSync(path.join(root, 'dist', '無人機農場.apk')).size / 1024).toFixed(0) + ' KB');
