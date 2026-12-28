<h1 align="center">LoreRelay</h1>
<p align="center"><strong>旅に出る。誰かと出会う。自分の言葉で、その先へ。</strong><br /><sub>Bring your AI. Keep your world.</sub></p>

<p align="center"><a href="README.md">日本語</a> · <a href="README_en.md">English</a> · <a href="README_zh-CN.md">简体中文</a> · <a href="README_zh-TW.md">繁體中文</a></p>

霧の港町で謎を追う。地図を頼りに地下迷宮を探る。荒廃した世界で資源を集め、拠点へ持ち帰る。冒険を休んで、気に入ったキャラクターとの会話を楽しむ夜があってもいい。

**LoreRelayは、あなたの言葉で行動を決め、AIのゲームマスターと物語を進めるロールプレイRPGです。** 一人の人物との会話から、仲間との旅、交易や拠点運営を含むキャンペーンまで。遊びたい世界と、関わりたい人物から始められます。

VS Codeで動く、開発中のオープンソース作品です。対応するAIをGMに選び、キャラクター・世界設定・冒険の記録を自分のPCに保存して遊びます。

**ブラウザのAIから手軽に始める（Windows）:** `LoreRelay_Start.bat`で「AIに貼る説明」をコピーし、遊びたい内容を伝えてください。返ってきたJSONを貼り付けるかファイルとして渡すと、新しい冒険を保存してVS Codeで開きます。[使い方と設定集](docs/BROWSER_AI_START.md)。VS CodeとLoreRelay 1.90.0以降の導入が必要です。

[最初の冒険を始める](#how-to-play) · [画面の見かた](#screenshots) · [どんな遊びができる？](#onboarding) · [使えるAI・料金](#ai-connections) · [インストール](#setup)

<p align="center"><a href="docs/assets/screen-2.0/ja/story.png"><img src="docs/assets/screen-2.0/ja/story.png" width="840" alt="物語の画面。中央に本文、下に返事への操作と行動の候補と入力欄、右に「いま」「人物」「地図」「思い出」のボタン。" /></a></p>

<p align="center"><sub>開くと、主役は物語です。候補を押すか、自分の言葉を書いて送ります。（同梱の見本「港町の謎」の出だし）</sub></p>

**会話だけでなく、世界の状態が残る。** LoreRelayでは、AI GMとの物語を地図・交易・依頼・所持品・保存データにつなげます。AIは描写や提案を自由に行えますが、所持金や現在地などのゲーム上の事実はLoreRelay側で管理します。

## 秘密は、打ち明けた相手だけのもの

レンから預かった手紙をなくした。カウンターのミナにだけ耳打ちして、それからレンに「ミナから何か聞いてる？」と尋ねてみます。ミナは約束を守り、レンは何も知りません。

<p align="center"><img src="docs/assets/scenes-2.1/ja/whisper.webp" width="760" alt="ミナに耳打ちで秘密を打ち明け、その後レンに尋ねると、レンは何も聞いていないと答える場面。" /></p>

<p align="center"><sub>実際のGrok 4.7とのやり取りです。返事を待つ時間は縮めています。返事の文は、つなぐAIと回によって変わります。</sub></p>

## 着いた町を、歩く前に眺める

世界地図の町に着いたら「街を見る」。人口、施設、まわりの地形から、その町の3Dの景色ができます。回して、昼と夜を切り替えられます。

<p align="center"><img src="docs/assets/scenes-2.1/ja/town.webp" width="760" alt="「街を見る」を押すと赤い屋根の町が3Dで開き、回転させて夜に切り替える場面。" /></p>

<p align="center"><sub>撮影用に用意した冒険です。街の景色にAIの呼び出しは使いません。</sub></p>

<a id="fights"></a>

## 戦いは待たずに進めて、好きな場面だけ描写

物語が戦いになると、本文の下にボタンが並びます。押すとすぐ1手進み、結果が短い記録になります。AIの返事は待ちません。記録から気に入った手を選んで「描写して」と頼むと、GMがそこだけを場面として書きます。書いている間も戦いは続けられます。

<p align="center"><a href="docs/assets/screen-2.2/ja/fight.png"><img src="docs/assets/screen-2.2/ja/fight.png" width="760" alt="本文の下に、用心棒と手下と自分の様子、1手ごとの記録、「2〜3手目を描写して」、技と行動のボタンが並ぶ戦いの画面。" /></a></p>

<p align="center"><sub>撮影用に用意した戦いです。出だしの文章は用意したもので、AIはつないでいません。</sub></p>

- **言葉で技を作る。** 「人物」で、どんな技かを書くとAIが下書きします。自分で欄を埋めても作れます。自分だけの専用技にも、仲間に教える技にもできます。
- **自分の言葉でも戦える。** 文を送った手はGMが書きます。話して収める、逃げる、1手戻す、最後まで一気に進める、もできます。負けても主人公は死にません。
- **終わったら「続きへ」。** 描写しなかった手も要約がGMに伝わり、物語が続きます。ひとこと添えて送ることもできます。
- **制限解除。** 傷の大きさや必ず成功するかを、技ごとに自由に決められます。最初は切れています。

会話の中の戦いは、ChatGPT、Claude、Gemini、Grok、DeepSeek、VS CodeのAIで使えます。場面だけの描写は、VS CodeのAIでは頼めません。実際に確かめたのはGrokだけで、描写や続きの返事には1回に1分から1分半ほどかかりました。

<a id="how-to-play"></a>

## 最初の冒険を始める

1. **[インストール](#setup)して、遊ぶ用の空のフォルダーをVS Codeで開きます。**
2. **コマンドパレット（`Ctrl+Shift+P`）で `LoreRelay: Open Game UI` を実行します。** はじめの画面が出ます。
3. **はじめの画面の下にある「GMを選ぶ」で、ゲームマスター役のAIを決めます。** 先に、使うAIの公式アプリの用意やログインが必要な場合があります。[接続先と料金の違い](#ai-connections)
4. **「見本で遊んでみる」を押します。** 港町の小さな謎が始まります。候補を一つ押すか、下の欄に書いて「送信」します。

出だしの文章は同梱されているので、AIをつなぐ前でも読めます。物語を先へ進めるには、GMの接続が必要です。2回目からは、はじめの画面の「つづきを読む」で前の冒険に戻れます。

<p align="center"><a href="docs/assets/screen-2.0/ja/start.png"><img src="docs/assets/screen-2.0/ja/start.png" width="620" alt="はじめの画面。「見本で遊んでみる」「新しい冒険を始める」「キャラと話す」「ほかの見本を見る」と「GMを選ぶ」。" /></a></p>

<a id="screenshots"></a>

## 画面の見かた

| どこ | できること |
| --- | --- |
| 上の1行 | 今いる場所と時刻 |
| 右の**いま** | 持ち物、体の具合、目的。「ここまでを保存する」もここ |
| 右の**人物** | 会った人、主人公と仲間、技と能力値 |
| 右の**地図** | 世界の地図。交易や勢力は、使う冒険で出ます |
| 右の**思い出** | 飾り棚、あらすじ、世界線、保存した場所へ戻る |
| 新しい返事の下 | **戻す**・**書き直す**・**ここから別の話**・**残す**・**絵にする** |
| 入力欄 | 左で相手（みんなに／心の中／耳打ち）を選ぶ。**＋**に作者メモ、ダイスと電卓など |
| 右下の**見た目**と**設定** | 色と字の切り替え、各種の設定 |

冒険で使わないものは表示されません。720px未満の狭い画面では、右のボタンは下に移ります。

| 「いま」を開いたところ | 見た目を「本のページ」にしたところ |
| :---: | :---: |
| <a href="docs/assets/screen-2.0/ja/now.png"><img src="docs/assets/screen-2.0/ja/now.png" width="390" alt="右側に「いま」の欄を開き、現在地、日時、資金、状態、目的を表示。" /></a> | <a href="docs/assets/screen-2.0/ja/book.png"><img src="docs/assets/screen-2.0/ja/book.png" width="390" alt="紙のような明るい色と明朝体で同じ物語を表示。" /></a> |

<p align="center"><sub>見た目は「夜の港」（暗い色）と「本のページ」（紙の色と明朝体）の2つ。いつでも切り替えられ、次に開いたときも覚えています。</sub></p>

<a id="onboarding"></a>

## 次の一手は、あなたの言葉で

「港で話を聞く」「遺跡を調べる」「今日は街に戻る」。用意された候補を選ぶだけでなく、自分がしたい行動を文章で伝えられます。

**場面を読む → 行動する → GMの描写と結果を確かめる → 次の一手を考える。**

別の選択も見てみたくなったら「ここから別の話」。今の話は残したまま、もう一つの展開を始めて、いつでも戻れます。

### はじめの画面からできること

| 押すもの | 中身 |
| --- | --- |
| **新しい冒険を始める** | **ひとことで伝える**、**質問に答える**、**地図から作る**、**カードから始める** の4通り |
| **キャラと話す** | **1対1で話す**（ルールや地図なし）、**世界の中で話す**（作った世界の住人として） |
| **ほかの見本を見る** | **港町の謎**（会話と調査）、**商人の一日**（売り買いと旅）、**地下の聖堂**（探索）、**廃墟で暮らす**（回収と鑑定） |

初めて開いたときは、大きな「見本で遊んでみる」がそのまま「港町の謎」を始めます。「ほかの見本を見る」には、つくる人向けの「ためし場」もあります。サイバーパンクの `neon-rain` などの同梱シナリオは、コマンド `LoreRelay: シナリオパックをロード` から読み込めます。SillyTavernのキャラカード・ロアブックにも対応しています。

「新しい冒険を始める」では、**戦いの進め方**も選べます。あとから「設定」の「遊びの仕組み」で変えられます（戦いの最中を除く）。

| 進め方 | 中身 |
| --- | --- |
| **技で戦う** | ボタンで技や行動を選び、結果がすぐ出る。最初はこれ |
| **能力値で戦う** | 技に加えて、主人公の力・速さ・守り・心が結果に効く |
| **物語だけ** | 戦いも文章と選択肢で進み、勝敗はGMが決める |

<p align="center"><a href="docs/assets/screen-2.2/ja/new.png"><img src="docs/assets/screen-2.2/ja/new.png" width="620" alt="「新しい冒険を始める」の画面。上に戦いの進め方3つ、下に4通りの始め方。" /></a></p>

### 地図から世界を作る

世界の種類と遊び方を選んで「地図を見る」を押すと、できた世界が表示されます。気に入ったら「この世界を使う」。決めるまで、今の冒険は変わりません。

<p align="center"><a href="docs/assets/screen-2.0/ja/genesis.png"><img src="docs/assets/screen-2.0/ja/genesis.png" width="620" alt="できた世界のプレビュー。地域と道の図、地域の中の場所、勢力と数の一覧。" /></a></p>

### 商いをする

売り買いができる冒険では、候補の先頭の「取引と旅」から、値段・在庫・所持金・積める量を確かめて取引します。移動や「一日を終える」もここです。この操作はGM（AI）への送信を使いません。

<p align="center"><a href="docs/assets/screen-2.0/ja/trade.png"><img src="docs/assets/screen-2.0/ja/trade.png" width="620" alt="「取引と旅」の画面。小麦を1つ買う前に、合計、所持金、積載量の見込みを表示。" /></a></p>

世界の進み方は**安定した暮らし・変化のある世界・手強い経営**から選べます。交易・拠点・世界シミュレーションには試験的な機能が含まれ、使える範囲はシナリオと設定で変わります。[機能ごとの対応状況](docs/FEATURE_MATRIX.md)

## もっと楽しむ

### 川から海へ、船に合う航路を選ぶ

新しく作る地上の世界には水系を生成します。拡大すると支流まで見え、小舟なら通れる川、大きくても浅喫水なら通れる大河、船高が制限される橋を表現します。「航路・渡河」では安全な迂回と危険な近道を比較し、損傷する場合は出発前に船体HPの変化を確認できます。[使い方・家族向けデモと確認範囲](docs/WATER_NAVIGATION.md)

### 自分で作った地図を、冒険の舞台に

ChatGPTなどで作った地図を取り込み、地名・地点・現在地を重ねて使えます。ピンと地名はドラッグで位置合わせ。[イラスト地図の使い方](docs/ILLUSTRATED_MAPS.md)

<p align="center"><a href="docs/assets/illustrated-map-v1/map-with-player-marker.png"><img src="docs/assets/illustrated-map-v1/map-with-player-marker.png" width="840" alt="ChatGPTで作成したイラスト地図に、地域名・地点ピン・金色の主人公マーカーを重ねた表示。" /></a></p>

<p align="center"><sub>地図の表示部品だけを描いた確認画像です。ゲーム画面全体ではありません。</sub></p>

### 気に入った場面を絵にする

返事の下の**絵にする**から、描きたい内容を整えてChatGPT・Gemini・Grokなどへコピーし、できた画像をLoreRelayへ戻せます。プロンプト作成と画像取込に、追加のAI接続やAPIキーは不要です。外部サービスの利用条件はサービス側に従います。ComfyUIによる自動生成は別の任意機能で、画像なしでも遊べます。[場面の画像化ガイド](docs/VISUAL_COMPOSER_V1.md) · [拠点・車両の画像作成ガイド](docs/STRUCTURE_ART.md)

拠点の壁・門・施設の位置は、簡易3Dジオラマでも確認できます。以下は専用の見本を本番の表示データで描いた画面で、実プレイの記録ではありません。[確認範囲と制約](docs/THREE_WORLD_DIORAMA_DEMO.md)

![3世界の拠点ジオラマ：壁・入口・施設・水場の実描画](docs/assets/three-world-diorama/overview.png)

<a id="combat"></a>

### 部隊の動きを組み立てる（実験中）

戦闘シミュレーターとBattle Viewでは、味方・敵のHP、ガンビット、移動命令、戦闘ログを確認できます。コマンドから始めるほか、設定の「戦いの画面」を入れると、物語が戦いになったときに開きます。[会話の中の戦い](#fights)とは別の機能で、最初は切れています。[機能の対応状況](docs/FEATURE_MATRIX.md) · [戦闘の設計と制約](docs/COMBAT_SYSTEM_DESIGN.md)

LANの**Remote Play**で、参加・観戦する遊び方もあります。インターネット公開を前提とした機能ではありません。

<a id="ai-connections"></a>

## 冒険を任せるGMも、自分で選ぶ

LoreRelayのGMには、対応する月額サービスの公式クライアント、従量課金API、ローカルLLMを選べます。すでに使っているAIが対応していれば、その利用枠を使う道もあります。

**サブスク利用枠は、無料・無制限を意味しません。** 利用できるモデルや枠、課金方式は接続先とアカウントに依存します。

| サービス | LoreRelayのGM接続経路 | 利用枠・課金 | 実サービス確認 |
| --- | --- | --- | --- |
| **ChatGPT / Codex** | 公式Codex App Server | ChatGPTアカウントのCodex利用枠 | 確認済み |
| **Grok** | Grok Build / ACP | 公式クライアントのアカウント利用枠 | 確認済み |
| **Gemini / Antigravity** | Antigravity CLI | 公式クライアントのアカウント利用枠 | 確認済み |
| **Claude** | Claude Code | 対応するClaudeサブスク認証 | 機能実装済み・未確認 |
| **DeepSeek** | OpenAI互換API | APIキー・従量課金 | 機能実装済み・未確認 |

確認範囲は**2026-09-08時点の1.85.2**。上の3社は、隔離した実Host／WebviewでCampaign・会話専用それぞれ3ターンと停止を確認しています。2.2.0の戦いを含む今の版で返事を確かめたのは、WindowsとGrokの組み合わせだけです。すべてのモデル・環境を保証するものではありません。[モデル・クライアント版と接続手順](docs/AI_CONNECTIONS.md)

**GMは、はじめの画面の「GMを選ぶ」で決めます。** 一覧は ChatGPT、Claude、Gemini、Grok、DeepSeek、VS CodeのAI、コピーして貼る、そのほか です。あとから「設定」の「GMとの接続」で変えられます。公式アプリを使う接続は、先にログインが必要です。

**VS CodeのAI**（VS Code LM）はVS Codeが公開するモデルだけを使います。**コピーして貼る**は、送る文をコピーしてAIとのやり取りを自分で行います。Ollama、KoboldCPP、OpenRouterは**そのほか**から設定します。通常のWebチャット契約をAPIキーへ転用する機能ではありません。[従来のBridge設定](GM_BRIDGE_PRESETS.md)

<details>
<summary>AIに送る情報と、ゲームの結果を保存する仕組み</summary>

AI Connection V2では、AIにゲームの正本ファイルを直接編集させません。Hostが既存のAccepted Turn経路で候補を検証し、確定した内容を保存します。応答途中の文章は未確定です。

```mermaid
flowchart LR
    Human["あなたの行動"] --> Host["LoreRelay"]
    Host --> AI["選んだAI GM"]
    AI --> Candidate["描写・状態更新の候補"]
    Candidate --> Accept["Hostが検証して確定"]
    Accept --> Local["ローカル保存・ゲーム画面"]
    Local --> Human
```

初回接続時に送信対象を確認します。GMには入力・会話履歴に加え、必要な非公開世界設定が送られる場合があります。**API課金への自動切替、モデルの自動変更、自動再送は行いません。** 接続準備完了と実際の応答成功も区別します。

NOAIでは、対応する世界処理や取引・市場移動・日送りをAI呼出しなしで進められます。自由な物語を生成するGMの代替ではありません。

人間向けGM接続とは別に、AI Playerへの操作委譲、隔離したQA、明示的な操作録画もあります。Playerの対象は**取引・市場移動・日送り**の3操作。QAの内部情報とPlayerの公開情報を別セッションに分けます。AIによる検査を人間のプレイ確認とは扱いません。[Player Lab／QAと記録](docs/AI_CONNECTION_V2_PLAYER_LAB.md)

</details>

<a id="setup"></a>

## インストール

**このREADMEはmainの機能を説明しています。配布VSIXに同じ機能が含まれるとは限りません。** 新しい接続や場面画像機能を試す場合は、現行ソースから起動してください。[配布ファイル](https://github.com/GGF1sh/LoreRelay/releases) · [バージョンの正本](docs/VERSION_TRUTH.md)

### 配布ファイルから入れる

VS Code **1.93以上**だけで入れられます。Node.jsやGitは要りません。

1. [配布ページ](https://github.com/GGF1sh/LoreRelay/releases)から `lorerelay-（版の番号）.vsix` をダウンロードします。
2. VS Codeの拡張機能の欄を開き、右上の **…** から「VSIXからのインストール」を選んで、そのファイルを指定します。
3. [最初の冒険を始める](#how-to-play)の手順へ進みます。

**前の版の冒険を開く前に、冒険フォルダーの控えを取ってください。** 前の冒険はそのまま読み込めますが、戦いの進め方は自分で選ぶまで前の設定のままです。

### 現行ソースから起動

VS Code **1.93以上**、Node.js／npm、Gitを用意します。

```sh
git clone https://github.com/GGF1sh/LoreRelay.git
cd LoreRelay
npm ci
npm run compile
```

VS Codeでこのフォルダを開いて **F5**。起動したExtension Development Hostでプレイ用フォルダを開きます。VSIXにする場合は `npx @vscode/vsce package` を実行し、VS Codeの「VSIXからのインストール」を使います。

AI Connection V2には選んだ公式クライアントの導入と専用ログイン、またはDeepSeek APIキーが必要です。Python／`TextAdventureGMSkill`は従来のスクリプト連携、ダイス・地図など利用する機能に応じて準備します。`textAdventure.skillPath`はスキル側の `scripts/comfyui_generate.py` の絶対パスです。

従来のスキル連携をまとめて設定する場合は、隣に `TextAdventureGMSkill` を置き、Windowsでは `.\scripts\setup.ps1`、macOS／Linuxでは `bash scripts/setup.sh`。依存導入・コンパイル・テストを行うセットアップです。ComfyUIやVLMは任意です。

## 対応状況・詳しいガイド

LoreRelayは開発中のOSSです。会話から世界運営までの入口がありますが、機能ごとに完成度は異なります。まずは気になった遊び方を一つ選んで試してください。

| もっと知りたいこと | ガイド |
| --- | --- |
| キャラクターや世界設定を持ち込みたい | [SillyTavern互換](SILLYTAVERN_COMPAT.md) |
| 探索・回収のキャンペーンを遊びたい | [Campaign Kit](docs/CAMPAIGN_KIT_QUICKSTART.md) |
| 場面を絵にして、挿絵や背景にしたい | [場面プロンプト・画像取込](docs/VISUAL_COMPOSER_V1.md) |
| 画像・地図・音声を追加したい | [ComfyUI](COMFYUI_WORKFLOWS.md) · [Cartography](docs/CARTOGRAPHY_COMFYUI.md) · [TTS](docs/TTS_QUICKSTART.md) |
| GM接続・ログイン・利用枠を確認したい | [AI Connections](docs/AI_CONNECTIONS.md) |
| ローカル／API／手動GMを設定したい | [Bridge設定](GM_BRIDGE_PRESETS.md) · [従来のAntigravity連携](ANTIGRAVITY_GUIDE.md) |
| 使える機能と変更履歴を確認したい | [機能一覧](docs/FEATURE_MATRIX.md) · [CHANGELOG](CHANGELOG.md) · [Roadmap](AI_ROADMAP.md) |
| 開発やテストに参加したい | [開発手順](docs/AI_WORKFLOW.md) · [Test Console](docs/TEST_CONSOLE.md) |

<details>
<summary>動作確認の範囲・掲載画像について</summary>

AI接続の確認は、有限のテスト用シナリオでの実サービス動作を示すものです。任意の世界での長期プレイ品質やバランスを保証するものではありません。

場面プロンプト作成 → 外部AIで画像生成 → LoreRelayへ取込 → 採用 → 閉じて再表示、の一往復については、ユーザーから実機での実施報告があります。これは場面画像V1の確認であり、キャンペーン全体の長期Human Play完了を意味しません。

戦いと「新しい冒険を始める」の画面は、2026-12-28に2.2.0の候補で、撮影用の冒険を使って撮りました。ほかの2.0の画面は、2026-12-26に、ふだんの設定と切り離したVS Codeで、同梱の見本と新しく作った世界を使って撮りました。AIはつないでいないので、見えている物語は見本に入っている文章です。AIの返事や長く遊んだ状態を確かめた画像ではありません。[画像の出典](docs/assets/README.md)

開発・検証用の同梱シナリオには `debug-sandbox` もあります。`npm run test:console` または `LoreRelay_Test_Console.bat` で、変更ファイルから関連テストを選ぶダッシュボードを開けます。すべての修正に全体テストを繰り返す運用ではありません。

</details>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT license" /></a>
  <a href="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml"><img src="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="docs/VERSION_TRUTH.md"><img src="https://img.shields.io/github/package-json/v/GGF1sh/LoreRelay?label=version&amp;color=blue" alt="Source version" /></a>
</p>

[不具合報告・提案](https://github.com/GGF1sh/LoreRelay/issues) · [MIT License](LICENSE) · [開発を応援する ☕](https://ko-fi.com/promptpalette)
