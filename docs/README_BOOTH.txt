Kaguya {{VERSION}}
==================

Live2D モデルをデスクトップに透過表示する Windows 向けアプリです。
Webカメラ／スマホ（VTube Studio アプリ・MeowFace・iFacialMocap）のフェイストラッキングと、
マイクのリップシンクでモデルを動かします。Discord の画面共有や配信での利用を想定しています。

■ 動作環境
  Windows 10 / 11（64bit）
  Live2D モデル（Cubism 3 以降、*.model3.json）は各自でご用意ください。

■ 同梱ファイル
  Kaguya-{{VERSION}}-portable.exe  … インストール不要版（そのまま起動）
  Kaguya-Setup-{{VERSION}}.exe     … インストーラー版
  README.txt / LICENSE.txt / THIRD_PARTY_NOTICES.md

■ 起動時の警告について
  署名のない exe のため、初回起動時に「Windows によって PC が保護されました」と表示されることがあります。
  「詳細情報」→「実行」で起動できます。


■ 【必須】Cubism Core の入手と配置
  Live2D モデルの表示には、株式会社 Live2D の「Cubism Core」が必要です。
  Cubism Core は Live2D 社のソフトウェアのため、Kaguya には同梱していません。
  各自で Live2D 公式サイトから「Cubism SDK for Web」を入手してください。

  ・ダウンロードページ（Cubism SDK for Web）
    https://www.live2d.com/sdk/download/web/
    ※ ダウンロードには Live2D 社の利用許諾契約への同意が必要です。
    ※ Cubism 5 SDK for Web R5 以降（Cubism Core v6 以降）が必要です。

  ・配置方法
    1. 上のページから Cubism SDK for Web（zip）をダウンロードして展開する
    2. Kaguya を起動すると設定画面が開くので、「Cubism Core」の「ファイルを選択…」を押し、
       展開したフォルダ内の Core\live2dcubismcore.min.js を選ぶ
    3. 選んだファイルは %APPDATA%\kaguya\vendor\ にコピーされ、次回以降は自動で読み込まれます
       （このフォルダに live2dcubismcore.min.js を手動で置いても構いません）


■ 使い方
  1. 設定画面の「モデルを選択…」で *.model3.json を選ぶ
  2. 正面を向いて「正面をキャリブレーション」を押す
  3. モデルの上でドラッグ＝移動、ホイール＝拡大縮小、右クリック＝メニュー、ダブルクリック＝設定
     Shift＋ドラッグでウィンドウ内のモデル位置を調整できます

  VTube Studio で使っていたモデルは、同じフォルダの *.vtube.json から
  メッシュの色・表情・待機モーション・ホットキーを読み込みます。

  スマホでトラッキングする場合は、設定の「フェイストラッキング」で入力を「スマホ」にし、
  アプリの種類とスマホの IP アドレスを入力してください（PC とスマホは同じネットワークに接続）。
  初回は Windows ファイアウォールの許可（プライベート ネットワーク）が必要です。

■ 設定・ログの場所
  %APPDATA%\kaguya\settings.json / kaguya.log

■ ライセンス
  Kaguya 本体：MIT License（LICENSE.txt）
  同梱しているサードパーティー部品（Live2D Cubism Web Framework、MediaPipe、Electron 等）は
  それぞれのライセンスに従います（THIRD_PARTY_NOTICES.md）。
  Live2D Cubism Core は同梱していません。Cubism SDK・Cubism Core の利用条件は Live2D 社の各ライセンスに従ってください。

■ ソースコード
  {{REPO_URL}}
