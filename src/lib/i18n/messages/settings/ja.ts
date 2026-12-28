export const ja = {
  "search.placeholder": "設定を検索…",
  "search.clear": "検索をクリア",
  "search.empty": "一致する設定はありません",

  "page.title": "設定",

  "group.general": "一般",
  "group.intelligence": "インテリジェンス",
  "group.inputCapture": "入力とキャプチャ",
  "group.app": "アプリ",
  "group.data": "データ",
  "nav.general": "一般",
  "general.title": "一般",
  "general.description": "言語とアプリの基本設定。",
  "general.autoSortConversations.label": "更新されたチャットを上に移動",
  "general.autoSortConversations.description":
    "新しいメッセージが届くとチャットを並べ替えます。オフにすると作成順を維持し、新しいチャットが上に表示されます。",
  "general.autoUpdate.label": "自動アップデート",
  "general.autoUpdate.description":
    "更新をバックグラウンドでダウンロードし、終了時に適用します。離席中で実行中の処理がなければ、静かに再起動して適用します。",
  "general.confirmQuit.label": "終了前に確認",
  "general.confirmQuit.description":
    "Cmd+Q で Cetus を終了する前に確認し、誤操作で実行中のエージェントを中断しないようにします。",
  "general.keepAwake.label": "作業中は Mac をスリープさせない",
  "general.keepAwake.description":
    "エージェントのターンや会議の録音中はシステムのスリープを抑止します。ディスプレイは通常どおり消灯・ロックされ、蓋を閉じるとスリープします。",
  "nav.slash-commands": "スラッシュコマンド",
  "nav.launcher": "ランチャー",
  "nav.screen": "画面コンテキスト",
  "nav.appearance": "外観",
  "nav.notifications": "通知",
  "nav.permissions": "権限",
  "nav.archived": "アーカイブ済みチャット",


  "notifications.title": "通知",
  "notifications.description":
    "バックグラウンドのタスクが完了したり対応が必要になったときにデスクトップ通知を受け取れます。長時間のエージェント実行に便利です。",
  "notifications.enable.label": "通知を有効にする",
  "notifications.enable.description":
    "すべてのデスクトップ通知のマスタースイッチ。",
  "notifications.blocked":
    "システムによって通知がブロックされています。OS の設定で Cetus の通知を許可してください。",
  "notifications.recheck": "再確認",
  "notifications.notifyAbout": "通知するイベント",
  "notifications.behavior": "動作",
  "notifications.mute.label": "Cetus がアクティブな間はミュート",
  "notifications.mute.description":
    "ウィンドウがバックグラウンドのときのみ通知します。",
  "notifications.event.task_finished.label": "タスク完了",
  "notifications.event.task_finished.description":
    "エージェントの実行が完了しました（チャットの返信、ボードのタスク、または定期実行の自動化のいずれか。成功・失敗を問わず）。",
  "notifications.event.awaiting_input.label": "入力が必要です",
  "notifications.event.awaiting_input.description":
    "エージェントがプロンプトへの回答を待っています。",

  "launcher.title": "クイックランチャー",
  "launcher.description":
    "どこからでもフローティングパネルを呼び出してセッションを開始できます。必要に応じて画面のスクリーンショットをコンテキストとして添付できます。",
  "launcher.needAccessibility":
    "ランチャーがシステム全体で ⌘ ジェスチャーを検出するには、アクセシビリティ権限が必要です。",
  "launcher.grantAccess": "権限を付与",
  "launcher.openSettings": "システム設定を開く",
  "launcher.accessibilityGranted": "● アクセシビリティ権限を付与済み",
  "launcher.needScreenRecording":
    "スクリーンショットには画面収録の権限が必要です。権限がないと Cetus は壁紙しかキャプチャできず、画面上のウィンドウは取得できません。",
  "launcher.screenRecordingGranted": "● 画面収録の権限を付与済み",
  "launcher.macOnly":
    "グローバルな ⌘ ジェスチャーは macOS でのみ利用できます。",
  "launcher.enable.label": "クイックランチャーを有効にする",
  "launcher.enable.description":
    "トリガー：{gesture}。Cetus がバックグラウンドにあっても動作します。",
  "launcher.startup.label": "起動時に開始",
  "launcher.startup.description":
    "ログイン時に Cetus をトレイで自動的に起動します。",
  "launcher.gesture.doubleCmd": "⌘ をダブルタップ",
  "launcher.gesture.bothCmd": "両方の ⌘ キーを押し続ける",
  "launcher.gesture.label": "トリガージェスチャー",
  "launcher.gesture.description": "どこからパネルを呼び出すかの方法。",
  "launcher.gesture.opt.both": "両方の ⌘",
  "launcher.gesture.opt.bothOpt": "両方の ⌥",
  "launcher.gesture.opt.double": "⌘ をダブルタップ",
  "launcher.gesture.opt.off": "オフ",
  "launcher.gesture.opt.doubleOpt": "右 ⌥ をダブルタップ",
  "launcher.fn.plain.label": "クイック起動",
  "launcher.fn.plain.description":
    "ランチャーを開きます（スクリーンショットなし）。",
  "launcher.fn.shot.label": "クイック起動 + スクリーンショット",
  "launcher.fn.shot.description":
    "画面の範囲を選択して添付（クリックで全画面）し、ランチャーを開きます。",
  "launcher.summon.label": "Cetus を呼び出す",
  "launcher.summon.description":
    "Cetus を最前面に表示するグローバルショートカット。別のデスクトップにある場合はそちらに切り替えます。",
  "launcher.summon.placeholder": "ショートカットを設定",
  "launcher.summon.recording": "キーを押してください…",
  "launcher.summon.clear": "ショートカットをクリア",
  "launcher.session.label": "デフォルトのセッション",
  "launcher.session.description":
    "新しいチャットを始めるか、直近のチャットを続けます。",
  "launcher.session.opt.new": "新規",
  "launcher.session.opt.last": "直近",
  "launcher.screenshot.label": "デフォルトでスクリーンショット",
  "launcher.screenshot.description":
    "パネルを開くたびに画面をコンテキストとしてキャプチャします。起動ごとに個別に切り替えることもできます。",

  "appearance.title": "外観",
  "appearance.description":
    "Cetus 全体で使用するテーマとフォントを設定します。変更はすぐに反映されます。",
  "appearance.theme.label": "テーマ",
  "appearance.theme.description":
    "システムの外観に従うか、ライトまたはダークに固定します。",
  "appearance.permaLayers.label": "ホバー描画の平滑化",
  "appearance.permaLayers.description":
    "ホバーのフェードを専用の合成レイヤーに保持し、小数ズームでの行の揺れを防ぎます。グラフィックスメモリを余分に使用します。比較のためにオフにできます。",

  "screen.title": "画面コンテキスト",
  "screen.description":
    "画面を定期的にキャプチャし、オンデバイス（Apple Vision OCR）で読み取って、エージェントが作業内容を思い出せるようにします。画像とテキストは Mac 内にとどまり、アップロードされません。",
  "screen.macOnly":
    "画面キャプチャは macOS 向けに調整されています。オンデバイス OCR は Apple Vision を使用します。",
  "screen.browse": "キャプチャしたフレームを閲覧",
  "screen.enable.label": "画面キャプチャを有効にする",
  "screen.enable.description":
    "既定ではオフです。オンにすると、Cetus はバックグラウンドでタイマーに従って画面をキャプチャします。",
  "screen.interval.label": "キャプチャ間隔",
  "screen.interval.description":
    "キャプチャの間隔（秒）。ほぼ同じフレームは自動的にスキップされます。",
  "screen.interval.unit": "秒",
  "screen.retention.label": "履歴の保持期間",
  "screen.retention.description":
    "古いフレームはディスクから削除されます。0 にすると永久に保持します。",
  "screen.retention.unit": "日",
  "screen.ocr.label": "オンデバイスで文字を読み取る（OCR）",
  "screen.ocr.description":
    "Apple Vision で画面上の文字を抽出し、エージェントが検索できるようにします。ローカルで実行されます。",
  "screen.excluded.label": "除外するアプリ",
  "screen.excluded.description":
    "アプリ名またはバンドル ID をカンマ区切りで指定します。これらが最前面にある間はキャプチャがスキップされます（例：1Password、メッセージ）。",
  "screen.frames.one":
    "{count} フレームをキャプチャ済み · 初回キャプチャ時に macOS が画面収録の権限を求めます。",
  "screen.frames.other":
    "{count} フレームをキャプチャ済み · 初回キャプチャ時に macOS が画面収録の権限を求めます。",

  "archived.title": "アーカイブ済みチャット",
  "archived.description":
    "サイドバーからアーカイブした会話です。1 つを復元して戻すか、すべて消去して容量を空けられます。削除は元に戻せません。",
  "archived.loading": "読み込み中…",
  "archived.empty": "アーカイブ済みチャットはありません。",
  "archived.count.one": "{count} 件のアーカイブ済みチャット",
  "archived.count.other": "{count} 件のアーカイブ済みチャット",
  "archived.deleteAllPrompt": "{count} 件すべて削除しますか？",
  "archived.deleting": "削除中…",
  "archived.deleteAll": "すべて削除",
  "archived.untitled": "無題",
  "archived.archivedOn": "{date} にアーカイブ",
  "archived.restore": "復元",
  "archived.deleteAria": "チャットを削除",
  "archived.range": "{count} 件中 {from}–{to} 件",
  "archived.previousPage": "前のページ",
  "archived.nextPage": "次のページ",

};
