# 無人機農場

寫程式控制無人機,幫你種田的遊戲。可以在手機和電腦上玩。

- 可以用 Python、JavaScript、C、C++、Rust 的寫法,也可以用積木拼程式
- 圖鑑說明每個指令怎麼用,寫錯時會告訴你哪裡錯、怎麼修
- 一支程式可以用 `spawn` 派出好幾台無人機同時工作
- 農場顧問會試跑幾種種法,告訴你怎麼種最快
- 離開遊戲後,無人機會繼續工作
- 沒有網路也能玩。App 只有在檢查和下載新版時才會連線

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
node test/run.js             # 測試(還有 langs.js、blocks.js)
node android/build-apk.js    # 產生 APK
node windows/build-exe.js    # 產生 Windows 版
node windows/test.js         # 實際打開 Windows 版測試
node release.js              # 測試、打包並發布新版
```

打包 APK 需要自己的簽章:`android/farm.keystore`,以及寫著 `{ "password": "…" }` 的 `android/signing.local.json`。憑證的 SHA-256 要和 `android/signer.txt` 相同。

打包 Windows 版要先從 NuGet 下載 [Microsoft.Web.WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2),把 `Microsoft.Web.WebView2.Core.dll`、`Microsoft.Web.WebView2.WinForms.dll`(.NET Framework 版)、x64 的 `WebView2Loader.dll` 和 `LICENSE.txt` 放進 `windows/lib`。

## 使用的軟體

Windows 版包含 Microsoft 的 WebView2 SDK,授權內容在 [windows/WebView2-LICENSE.txt](windows/WebView2-LICENSE.txt)。
