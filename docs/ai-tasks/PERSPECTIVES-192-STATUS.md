# PERSPECTIVES-192

Task ID: PERSPECTIVES-192
Status: CANDIDATE
Base: origin/main `c025eb9`。親は設計コミット `040eefd`。このブランチは 1.89–1.91 の未統合分を含む累積。既存 PR は閉じない。
Branch / worktree: `feat/perspectives-1.92` / `C:\AI\Testbox\LoreRelay\active\perspectives-1.92`
Risk tier: High
Owner now: 登録済みNPCの耳打ち先を `npc:<id>` にするこのコミット。Draft PR #156 は push 後に本文の HEAD を更新する。このファイルは PR の SHA を証明しない。マージ、タグ、Release、VSIX、通常起動先の切替はしない。
Version decision: none（1.92.0 のまま。未公開候補の宛先 ID を、人物画面と同じ `npc:<id>` に直す。1.91.0 → 1.92.0 の minor は前のコミット `9787ea6` のまま。タグ・Release・VSIXは公開しない）

## 読むもの

1. `docs/AI_WORKFLOW.md`
2. `docs/DEVELOPMENT_VERIFICATION_POLICY.md`
3. `docs/PERSPECTIVES_1_92_DESIGN.md`
4. このファイル

設計の正本は 3。このファイルは 2026-12-20 時点の実装状況だけを上書きする。チャットの長い経緯は読まない。

## いま入っているもの

プレイ候補は、登録済みNPCの耳打ち先を `npc:<id>` にするこのコミット。版は 1.92.0 のまま。正確な SHA はコミット後の HEAD で、Draft PR #156 の本文に書く。このファイルへ SHA を追記する二度目のコミットは置かない。

| 順 | 状態 | 中身 |
| --- | --- | --- |
| A | 実装済み。焦点テスト合格 | `dispatchGm` は生の行動を仲間へ渡し、その後で作者メモを付ける |
| B | 実装済み。差し戻し #4 #5 を修正。再レビューの NPC 名前空間も修正。`node scripts/test_utterance_scope.js` 合格。画面の人手確認は未了 | 発言範囲 `public` / `thought` / `whisper` / `covert` / `direction`。耳打ち宛先は仲間のキャラクターIDか表示名、または登録済みNPCの `npc:<id>` と表示名へ解決する。未知と曖昧は送らず、通常会話にしない。分岐世代は既存の `timelineEpochId`。ファイルが無いときは空文字。非公開は仲間呼び出しを省くか宛先の仲間だけ。再送しても公開へ下げない |
| C | ホストの保存規則まで。差し戻し #1 #2 を修正。実セーブの全経路は未了 | `narrativeKnowledge` は省略可能。非公開の封筒は `utterances` にホストから入る。引用は直前のプレイヤー原文。根拠の編集と `excludedFromPrompt` は pending で、旧秘密は再投影しない。候補は最大8件、500字。古いセーブは空読みで書き戻さない |
| D | 実装済み。焦点テストを再実行して合格 | `selectNarrativeContext` を確認画面と実送信で共用。通常の人物画面は主人公の可視範囲。作者表示は権限と明示切替のあとだけ |
| E | 実装済み。差し戻し #3 を修正。焦点テスト合格 | 3プリセットと個別設定。未指定の旧冒険は従来動作。新規の開始JSONは standard。`narrativeGuidance` は確認画面と実送信の同じチャンクで、予算と receipt に入る。空の案内はチャンクを足さない。矛盾警告は状態を書き換えない |
| F | `9787ea6` で 1.92.0。このコミットで NPC 宛先を更新 | 通常起動先は切替えていない。Draft PR #156 は開いたまま |

合格したコマンド:

- `node scripts/test_authors_note_companion_boundary.js`
- `node scripts/test_utterance_scope.js`
- `node scripts/test_narrative_knowledge.js`
- `node scripts/test_perspectives_selection_and_screen.js`
- `npm run compile`
- `node scripts/generate_browser_start_kit.js`
- `node scripts/test_protagonist_control.js`
- `node scripts/check_i18n_keys.js`（4言語とも missing 0）
- `node scripts/test_browser_setup.js`
- `npm run generate:symbol-registry` のあと `--check`（6032件）
- `npm test`（`node scripts/run_all_tests.js`）: Passed 410/410。Combat 16 groups、736 tests、0 failed。Duration 307.1s。終了コード 0

全体試験は版番号編集の直前の実行ツリーで 1 回合格した。版番号とこの状態ファイルはゲームの挙動を変えないため、全体試験は再実行していない。

VS Code 上での入力操作確認はしていない。`webview/script.js` と `webview/style.css` はモジュールから再生成済み。`webview/vendor/mermaid.min.js` は内容差分が空なので、このコミットに入れない。

## プレイ候補

- version: 1.92.0
- HEAD: このコミット。SHA は Draft PR 本文
- 起動元: 切替なし。`C:\AI\LoreRelayTest\OPEN_CURRENT_UI.bat` と `C:\AI\LoreRelayTest\current-lane.json` は task `NARRATIVE-MEMORY-1.91`、worktree `C:\AI\Testbox\LoreRelay\active\narrative-memory-1.91`、branch `candidate/narrative-memory-1.91` のまま
- ソースの作業ツリー: `C:\AI\Testbox\LoreRelay\active\perspectives-1.92`。通常ランチャーはここを開かない
- 機能の未コミット差分: このコミット後は無し。mermaid の改行警告だけが作業ツリーに残ることがある

## 確認

Gemini 4 Neon Medium の独立レビューが P0 を3件、P1 を2件返した。#1 から #5 を修正し、焦点テスト、compile、全体試験が合格した。#6 の警告ボタンは案内のまま。VS Code 上のクリックと実GMは未実施。

## 残る失敗

- C のチェックポイント実ファイル、分岐、完全復元は未確認。
- B の入力UI、D の人物画面、E のルール画面と警告ボタンは、インストール済み拡張でのクリック確認が未了。
- レビュー #6。矛盾警告の「訂正」「知識を明示登録」は案内文だけで、登録導線にはつながっていない。
- E の台詞補完警告は、日本語の「あなたは「…」」に一致し、その台詞が入力に無いときだけ出る。
- 冒険開始前で accepted-turn scope が無い耳打ちは、分岐世代が空文字になる。後から scope ができると、その後の発言だけ UUID になる。
- 耳打ち宛先の未知・曖昧で、送信前に出した楽観バブルがチャットに残る。拒否メッセージが宛先未入力の文面に固定される。再レビューの P2。今回は直していない。
- 実GMの「青い風鈴と亡国の王子」は未実施。
- このコミットの前に `npm run compile` と `npm test` は Passed 410/410、Combat 736/736、Duration 270.7s、終了コード 0。版番号は変えていない。

## 次

ユーザーの別依頼を待つ。この候補だけでは実GM、通常起動先の切替、VSIX、レビュー #6 を始めない。

再レビューを置くなら Gemini 4 の Carbon、Effort High。今回の Neon Medium は P0 を見つけたので、同じ危険度の合格判定には使わない。
