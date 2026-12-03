<!-- BOOTH の商品説明用の下書き。そのままコピーして使う -->

# Kaguya — Live2D デスクトップマスコット

Live2D モデルをデスクトップに透過表示する、Windows 向けの無料アプリです。
ゲーム画面の上にモデルを重ねて、Discord の画面共有や配信でそのまま使えます。

## できること
- Live2D モデル（Cubism 3 以降、*.model3.json）を透過・最前面で表示
- フェイストラッキング：Webカメラ、またはスマホ（VTube Studio アプリ / MeowFace / iFacialMocap）
- マイクのリップシンク
- 表情の切り替え・待機モーションの差し替え・メッシュの色変更
- VTube Studio の設定（*.vtube.json）から、色・表情・待機モーション・ホットキーを読み込み

## 【必須】Cubism Core について
Live2D モデルの表示には、株式会社 Live2D の「Cubism Core」が必要です。
Cubism Core は Live2D 社のソフトウェアのため、本アプリには同梱していません。
**各自で Live2D 公式サイトから「Cubism SDK for Web」を入手してください。**

- ダウンロードページ：https://www.live2d.com/sdk/download/web/
  （Live2D 社の利用許諾契約への同意が必要です。Cubism 5 SDK for Web R5 以降が必要です）
- 配置方法：SDK の zip を展開し、Kaguya の設定画面「Cubism Core」→「ファイルを選択…」で
  `Core\live2dcubismcore.min.js` を選んでください（%APPDATA%\kaguya\vendor\ にコピーされます）

## 動作環境
- Windows 10 / 11（64bit）
- Live2D モデルは各自でご用意ください（本アプリにモデルは含まれません）

## ご注意
- 署名のない exe のため、初回起動時に「Windows によって PC が保護されました」と表示される場合があります。「詳細情報」→「実行」で起動できます。
- スマホでトラッキングする場合、PC とスマホを同じネットワークに接続し、Windows ファイアウォールで通信を許可してください。

## ライセンス
- Kaguya 本体：MIT License
- 同梱しているサードパーティー部品（Live2D Cubism Web Framework、MediaPipe、Electron 等）はそれぞれのライセンスに従います。
- ソースコード：（GitHub の URL）
