# 無人機農場

寫程式控制無人機,幫你種田的手機遊戲。

- 可以用 Python、JavaScript、C、C++、Rust 的寫法,也可以用積木拼程式
- 圖鑑說明每個指令怎麼用,寫錯時會告訴你哪裡錯、怎麼修
- 一支程式可以用 `spawn` 派出好幾台無人機同時工作
- 農場顧問會試跑幾種種法,告訴你怎麼種最快
- 離開遊戲後,無人機會繼續工作
- 沒有網路也能玩。App 只有在檢查和下載新版時才會連線

## 安裝

到 [最新版](https://github.com/cxu4425-beep/drone-farm/releases/latest) 下載:

- **Android 手機:** `drone-farm.apk`(Android 8 以上)
- **電腦或其他裝置:** `drone-farm.html`,用瀏覽器打開

App 每次打開時會檢查有沒有新版。

## 自己打包

需要 Node.js、JDK 和 Android SDK build-tools。

```
node build.js                # 產生 dist/無人機農場.html
node test/run.js             # 測試(還有 langs.js、blocks.js)
node android/build-apk.js    # 產生 APK
node release.js              # 測試、打包並發布新版
```

打包 APK 需要自己的簽章:`android/farm.keystore`,以及寫著 `{ "password": "…" }` 的 `android/signing.local.json`。憑證的 SHA-256 要和 `android/signer.txt` 相同。
