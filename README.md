# 無人機農場

寫程式控制無人機,幫你種田的遊戲。可以在手機和電腦上玩。

- 可以用 Python、JavaScript、C、C++、Rust 的寫法,也可以用積木拼程式
- 圖鑑說明每個指令怎麼用,寫錯時會告訴你哪裡錯、怎麼修
- 一支程式可以用 `spawn` 派出好幾台無人機同時工作
- 用說的就能寫程式:告訴顧問想做什麼,它會給你試跑過的程式
- 農場顧問會試跑幾種種法,告訴你怎麼種最快
- 離開遊戲後,無人機會繼續工作
- 可以登入帳號,讓手機和電腦的進度自動同步(不登入也能玩)
- 沒有網路也能玩。只有檢查和下載新版、登入後同步進度時才會連線

## 安裝

到 [最新版](https://github.com/cxu4425-beep/drone-farm/releases/latest) 下載:

- **Android 手機:** `drone-farm.apk`(Android 8 以上)
- **Windows 電腦:** `drone-farm.exe`,不用安裝,打開就能玩(Windows 10 以上)
- **其他裝置:** `drone-farm.html`,用瀏覽器打開

手機版和 Windows 版每次打開時會檢查有沒有新版。

Windows 版沒有付費的數位簽章,第一次打開時 Windows 可能會擋下來,按「其他資訊」再按「仍要執行」。存檔放在 `%LOCALAPPDATA%\DroneFarm`。想把手機的進度搬到電腦,用設定裡的「備份與還原」。

## 自己打包

需要 Node.js、JDK 和 Android SDK build-tools。

```
node build.js                # 產生 dist/無人機農場.html
node test/run.js             # 測試(還有 langs.js、blocks.js、cloud.js、ask.js)
node android/build-apk.js    # 產生 APK
node windows/build-exe.js    # 產生 Windows 版
node windows/test.js         # 實際打開 Windows 版測試
node release.js              # 測試、打包並發布新版
```

打包 APK 需要自己的簽章:`android/farm.keystore`,以及寫著 `{ "password": "…" }` 的 `android/signing.local.json`。憑證的 SHA-256 要和 `android/signer.txt` 相同。

打包 Windows 版要先從 NuGet 下載 [Microsoft.Web.WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2),把 `Microsoft.Web.WebView2.Core.dll`、`Microsoft.Web.WebView2.WinForms.dll`(.NET Framework 版)、x64 的 `WebView2Loader.dll` 和 `LICENSE.txt` 放進 `windows/lib`。

## 帳號與同步

帳號用 Firebase Authentication,進度存在 Cloud Firestore。根目錄的 `cloud.json` 寫著 `{ "key": "…", "project": "…" }`,沒有這個檔案時,遊戲就沒有帳號功能。它不會上傳到這裡,要自己留著。這兩個值是公開的識別資料,不是密碼,權限由 [firebase/firestore.rules](firebase/firestore.rules) 控管:每個人只能讀寫自己的存檔。

`node test/cloud.js` 用假的 Firebase 測試同步。

## AI 顧問

常見的要求由 `src/ask.js` 在裝置上聽懂,不用網路。更自由的說法可以交給雲端的 AI:[cloudflare/worker.js](cloudflare/worker.js) 是放在 Cloudflare Workers 的轉接站,只服務有登入的玩家,每人每天有次數限制。它需要三個設定:`AI`(Workers AI)、`LIMIT`(KV 命名空間)、`PROJECT`(Firebase 的 projectId)。把網址寫進 `cloud.json` 的 `ai` 就會啟用,沒有設定時只用裝置上的版本。

## 使用的軟體

Windows 版包含 Microsoft 的 WebView2 SDK,授權內容在 [windows/WebView2-LICENSE.txt](windows/WebView2-LICENSE.txt)。
