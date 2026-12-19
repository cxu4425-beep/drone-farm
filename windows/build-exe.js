// 產生 Windows 版。用 Windows 內建的 .NET Framework 編譯器,不用安裝開發工具。執行:node build.js && node windows/build-exe.js
// windows/lib 要有 WebView2 SDK 的三個 DLL 和 LICENSE.txt,見 README。測試用參數:--test --lib=資料夾 --out=檔案 --page=頁面 --code=版本代碼 --name=版本
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const opt = k => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a && a.slice(k.length + 3); }, test = process.argv.includes('--test');
const root = path.join(__dirname, '..'), lib = opt('lib') || path.join(__dirname, 'lib'), out = opt('out') || path.join(root, 'dist', '無人機農場.exe');
const DLLS = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'], csc = path.join(process.env.WINDIR || 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
for (const f of [csc, ...DLLS.concat('LICENSE.txt').map(d => path.join(lib, d))]) if (!fs.existsSync(f)) throw new Error('找不到 ' + f);
const v = JSON.parse(fs.readFileSync(path.join(root, 'changelog.json'), 'utf8'))[0], name = opt('name') || v.name, four = name.split('.').concat('0', '0', '0').slice(0, 4).join('.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'farm-')), info = path.join(tmp, 'Info.cs'), exe = path.join(tmp, 'DroneFarm.exe'), page = path.join(tmp, 'index.html');
fs.writeFileSync(info, '\ufeffusing System.Reflection;\n' + Object.entries({ Title: '無人機農場', Product: '無人機農場', Description: '寫程式控制無人機種田的遊戲', Version: four, FileVersion: four, InformationalVersion: name }).map(([k, x]) => `[assembly: Assembly${k}("${x}")]`).join('\n'));
let html = fs.readFileSync(opt('page') || path.join(root, 'dist', '無人機農場.html'), 'utf8'); if (opt('code')) html = html.replace(`const CHANGES = [{"code":${v.code},"name":"${v.name}"`, () => `const CHANGES = [{"code":${+opt('code')},"name":"${name}"`); fs.writeFileSync(page, html);
const res = f => `/resource:${f},${path.basename(f)}`;
execFileSync(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warn:4', '/warnaserror+', '/codepage:65001', `/out:${exe}`, `/win32icon:${path.join(__dirname, 'icon.ico')}`, `/win32manifest:${path.join(__dirname, 'app.manifest')}`, ...(test ? ['/define:TEST'] : []), '/r:System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll', ...DLLS.slice(0, 2).map(d => '/r:' + path.join(lib, d)), ...DLLS.map(d => res(path.join(lib, d))), res(page), res(path.join(lib, 'LICENSE.txt')), path.join(__dirname, 'App.cs'), info], { stdio: 'inherit' });
fs.copyFileSync(exe, out); fs.rmSync(tmp, { recursive: true, force: true });
console.log(path.relative(root, out), (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
