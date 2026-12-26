# SillyTavern 互換ガイド

LoreRelay は SillyTavern（ST）の **キャラクターカード** と **World Info / Lorebook** を取り込んで、構造化テキストアドベンチャーとして遊べます。

---

## 始め方

1. LoreRelay を入れた VS Code で、空のフォルダを開きます。はじめの画面が出ます。
2. 「GMを選ぶ」で、つなぐ AI を選びます。
3. カードの使い方を選びます。
   - **そのキャラと話す:** 「キャラと話す」→「1対1で話す」。カードを選ぶと、最初の台詞から始まります。台詞が何通りかあるカードでは、選ぶ画面が出ます。
   - **そのキャラになって冒険する:** 「新しい冒険を始める」→「カードから始める」。カードの人物が主人公になります。

カードの中で自分の名前を呼ぶところ（`{{user}}`）があると、最初に一度だけ呼び名を聞きます。

---

## 取り込めるもの

| SillyTavern のもの | LoreRelay での扱い |
|:---|:---|
| キャラカード（PNG / JSON、V1・V2・V3） | `characters/<id>.json`。カードの項目は全部残します |
| カードの中の世界設定（`character_book`） | そのキャラと話すとき、またはそのキャラが冒険の仲間・主人公のときに使います |
| 世界設定（World Info の JSON） | ロアブック（`lorebook.json`）に足します |
| カードの絵 | 顔の絵として使います |

### カードの項目の使われ方

| 項目 | 一対一で話す | 冒険の仲間 | 冒険の主人公 |
|:---|:---|:---|:---|
| 説明・性格・シナリオ・台詞の例 | 使う | 使う | 使う |
| 最初の台詞 | 会話の始まりに出る | 話し方の参考 | 使わない |
| `system_prompt` | 演じ方の希望として渡す | 使う | 使わない |
| `post_history_instructions` | 演じ方の希望として渡す | 使わない | 使わない |

- `{{char}}` `{{user}}` `<BOT>` `<USER>` は名前に置き換えます。`{{random:…}}` `{{pick:…}}` はいつも最初の候補になります。それ以外のマクロは、書かれたまま残ります。
- 世界設定は、書かれた言葉が最近の会話に出ると使います。「常に使う（constant）」の項目は、言葉を待たずに使います。一度に渡す件数には上限があります。

## 今後取り込むと強い ST 由来の機能候補

SillyTavern の設定量をそのまま移植するより、LoreRelay では「ローカル GM 環境で遊びやすくする薄いレイヤー」として取り込む方針が合います。

| ST 機能 | LoreRelay での落とし込み | 優先度 | 状態 |
|:---|:---|:---|:---|
| Connection Profile | Ollama / KoboldCPP / OpenRouter / Grok Build などの接続先を名前付きプリセット化 | 高 | 一部（settings.json） |
| Text Completion Preset | temperature / top_p / repetition penalty / max tokens などをモデル別プリセットとして保存 | 高 | 計画中 |
| Prompt / Instruct Template | ChatML などのテンプレートを GM ブリッジ単位で切り替え | 中 | 計画中 |
| Quick Reply | 入力欄上の横スクロールバー（Undo/Retry/Checkpoint/Summary/Gen Image/Load Pack/Archive） | — | **実装済み v0.3.0** |
| World Info / Lorebook | import 拡張、優先度・有効/無効・キーワード一致ログを UI で確認 | 高 | **実装済み（Phase 2B+）** |
| Background Gallery | `backgrounds/` の画像ギャラリー、チャット用/グローバル用の背景切り替え | 中 | 計画中 |
| Persona / Character Override | プレイヤー人格、GM 口調、シナリオ補足をプロファイルとして保存 | 中 | 計画中 |
| ComfyUI Live Settings | Webview 🎨 パネル + ワークスペース `image_gen_config.json` | — | **実装済み v0.3.1** |
| Image Prompt Template | キャラ/シーン/背景/直近発言別の画像プロンプトテンプレート | 高 | 一部 |
| Message Action Bar | Copy / Speak / Gen Image / Checkpoint / Exclude / Branch / Edit | — | **実装済み v0.3.0** |
| Summarize | 章要約・現在概要、直近ログ要約を分けて管理 | 高 | 一部 |
| Vector Storage | Lorebook と履歴の検索補助。ローカル埋め込みが使える場合だけ任意機能化 | 低 | Memory Bank あり |
| TTS / STT Preset | 音声、速度、読み上げ対象をプリセット化 | 中 | Web Speech API あり |

公開リポジトリでは、個人向けデータや個別嗜好の中身は含めず、保存先・インポート形式・ローカル分割の仕組みだけを提供します。

## 世界設定（World Info）の取り込み

設定の「つくる人向け」にある「ロアブック（覚え書き）」を開き、「SillyTavernから足す…」で World Info の JSON を選びます。今あるロアブックの項目は変わりません。同じ項目は二度入りません。`Ctrl+Shift+P` の **LoreRelay: SillyTavern 補足設定(Lorebook)をインポート** でも同じです。

GM ブリッジはプレイヤー行動・直近ナラティブに含まれる **キーワード** でエントリを自動マッチし、プロンプトに `[Lorebook — matched entries]` として付加します。

手動確認:

```bash
python TextAdventureGMSkill/scripts/resolve_lorebook.py --cwd . --text "酒場で戦闘"
```

## VN 演出（game_state.json）

GM が毎ターン指定可能:

```json
{
  "background": "C:\\path\\to\\tavern.png",
  "sprite": {
    "name": "Alice",
    "image": "C:\\path\\to\\alice_happy.png",
    "expression": "happy",
    "position": "center"
  }
}
```

- `background` — 全画面背景（テーマグラデーションの上に表示）
- `sprite` — 立ち絵レイヤー（Character Profile の portrait パスも可）

Active Character の portrait を `sprite.image` 省略時のフォールバックに使う場合、GM が `sprite.name` のみ指定しても可（将来拡張）。

## シナリオパックとの併用

```
my-scenario/
  scenario.json
  lorebook.json      # このシナリオ専用 World Info
  characters/        # 主要 NPC カードを import 済み
```

`Load Scenario Pack` 後に `lorebook.json` をパックに含めておくと、GM がキーワードで世界観を引けます。

## R-18 コンテンツ

公開リポジトリには載せず、**別 ZIP / 別フォルダ**（`scenarios-r18/` 等）で配布してください。協業 AI 向けドキュメントからは除外します。

## 対応フォーマット

- キャラカード V1 / V2 / V3（PNG の `chara` / `ccv3`、または JSON）。両方あれば V3 を使います
- Pygmalion などの古い形式の JSON
- World Info（`entries` がオブジェクトでも配列でも可）
- 当プロジェクト形式 `text-adventure-lorebook/1.0`

書き出し: キャラ作成画面から、V2 または V3 のカード（PNG）として書き出せます。

未対応: `.charx`、WebP のカード、拡張機能のスクリプト、V3 の装飾（`@@` で始まる指定）、世界設定の挿入位置・深さ・確率・再帰、Swipe 分岐。
