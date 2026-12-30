<h1 align="center">LoreRelay</h1>
<p align="center"><strong>踏上旅途。遇見誰。用自己的話，決定接下來怎麼走。</strong><br /><sub>Bring your AI. Keep your world.</sub></p>

<p align="center"><a href="README.md">日本語</a> · <a href="README_en.md">English</a> · <a href="README_zh-CN.md">简体中文</a> · <a href="README_zh-TW.md">繁體中文</a></p>

在霧氣籠罩的港鎮追查謎團。看著地圖深入地下迷宮。在荒廢的世界裡搜集物資，再把它們帶回據點。也可以暫時放下冒險，和喜歡的角色好好聊上一晚。

**LoreRelay 是一款讓你用自己的話決定行動、由 AI 遊戲主持人繼續推動故事的角色扮演 RPG。** 可以從和一個角色的對話開始，也可以和夥伴一起旅行，逐漸玩成包含探索、交易與據點經營的長期 Campaign。先從你想去的世界、想認識的人開始就好。

這是一個在 VS Code 上執行、仍在開發中的開源作品。你可以選擇支援的 AI 擔任 GM，同時把角色、世界設定和冒險紀錄保存在自己的電腦上。

[開始第一場冒險](#how-to-play) · [畫面怎麼看](#screenshots) · [可以怎麼玩？](#onboarding) · [可用 AI 與費用](#ai-connections) · [安裝](#setup)

<p align="center"><a href="docs/assets/screen-2.0/zh-TW/story.png"><img src="docs/assets/screen-2.0/zh-TW/story.png" width="840" alt="故事畫面：中間是內文，下方是對回覆的操作、行動建議和輸入框，右側是「現在」「人物」「地圖」「回憶」按鈕。" /></a></p>

<p align="center"><sub>打開後，主角就是故事。點一條建議，或寫下自己的話送出。（內建範例「港口之謎」的開頭）</sub></p>

**對話會繼續，世界狀態也會留下。** LoreRelay 把 AI GM 的故事與地圖、交易、任務、物品和存檔連接起來。AI 可以自由描寫和提出建議，而資金、目前位置等遊戲事實由 LoreRelay 管理。

## 秘密，只屬於你告訴的那個人

蓮交給你的信不見了。只對櫃檯裡的米娜耳語，再去問蓮「米娜跟你說過什麼嗎？」。米娜守住了約定，蓮什麼都不知道。

<p align="center"><img src="docs/assets/scenes-2.1/zh-TW/whisper.webp" width="760" alt="玩家對米娜耳語說出秘密，之後問蓮，蓮回答說沒有聽到什麼。" /></p>

<p align="center"><sub>這是與 Grok 4.7 的真實對話，等待時間已縮短。回覆的文字會因所用 AI 和每次遊玩而不同。</sub></p>

## 進城之前，先看看這座小鎮

抵達世界地圖上的城鎮後，點「看街景」。3D 景色會依人口、設施和周圍地形產生，可以旋轉，也可以切換晝夜。

<p align="center"><img src="docs/assets/scenes-2.1/zh-TW/town.webp" width="760" alt="點擊按鈕後，紅屋頂的小鎮以 3D 開啟，旋轉並切換到夜晚。" /></p>

<p align="center"><sub>為拍攝準備的冒險。繪製城鎮不會呼叫 AI。</sub></p>

<a id="fights"></a>

## 戰鬥不用等，只描寫喜歡的場面

故事進入戰鬥後，內文下方會出現按鈕。點一下就立刻推進一手，結果會記成一行短紀錄，不用等 AI 回覆。從紀錄裡選出喜歡的幾手，點「描寫」，GM 就只把那一段寫成場面。它在寫的時候，戰鬥也可以繼續。

<p align="center"><a href="docs/assets/screen-2.2/zh-TW/fight.png"><img src="docs/assets/screen-2.2/zh-TW/fight.png" width="760" alt="故事下方的戰鬥畫面：保鑣、手下和自己的狀態，每一手的紀錄，描寫第2到3手的按鈕，以及招式和行動按鈕。" /></a></p>

<p align="center"><sub>為拍攝準備的戰鬥。開頭的文字是我們寫的，沒有連接 AI。</sub></p>

- **用文字創造招式。** 在「人物」裡寫下想要什麼樣的招式，讓 AI 起草，也可以自己填寫。可以設為一個人專用，也可以教給夥伴。
- **也能用自己的話戰鬥。** 用文字送出的那一手由 GM 來寫。還可以靠說話平息、逃走、退回一手，或一直打到結束。輸了主角也不會死。
- **打完後點「繼續」。** 沒有描寫的部分也會以摘要告訴 GM，故事接著往下走。可以附上自己的一句話。
- **解除限制。** 每個招式的傷害大小、是否必定成功都能自由決定。最初是關閉的。

對話中的戰鬥可用於 ChatGPT、Claude、Gemini、Grok、DeepSeek 和 VS Code 的 AI。VS Code 的 AI 不能單獨描寫場面。實際驗證過的只有 Grok，一次描寫或後續回覆大約需要 1 分鐘到 1 分半。

<a id="how-to-play"></a>

## 開始第一場冒險

1. **[安裝](#setup)後，在 VS Code 中開啟一個用來遊玩的空資料夾。**
2. **在命令面板（`Ctrl+Shift+P`）執行 `LoreRelay: Open Game UI`。** 會出現起始畫面。
3. **點起始畫面下方的「選擇 GM」**，決定由哪個 AI 主持遊戲。部分選項需要先裝好該 AI 的官方應用程式並登入。[不同連線與費用](#ai-connections)
4. **點「試玩範例」。** 一段港口小鎮的小謎團就開始了。點一條建議，或在下方輸入框寫好後送出。

開場文字隨範例附帶，連接 AI 之前也能閱讀。要讓故事繼續，需要先連接 GM。下次打開時，點起始畫面的「繼續讀」即可回到之前的冒險。

<p align="center"><a href="docs/assets/screen-2.0/zh-TW/start.png"><img src="docs/assets/screen-2.0/zh-TW/start.png" width="620" alt="起始畫面：試玩範例、開始新的冒險、和角色聊天、查看更多範例，以及選擇 GM。" /></a></p>

<a id="screenshots"></a>

## 畫面怎麼看

| 位置 | 能做什麼 |
| --- | --- |
| 最上面一行 | 現在的地點和時間 |
| 右側**現在** | 物品、身體狀況、目標。也可以在這裡保存 |
| 右側**人物** | 見過的人、主角和夥伴、招式與能力值 |
| 右側**地圖** | 世界地圖。用到交易或勢力的冒險才會顯示相應內容 |
| 右側**回憶** | 陳列架、故事梗概、世界線、回到保存處 |
| 最新回覆下方 | **復原**·**重寫**·**從這裡開始另一個故事**·**留存**·**畫成圖** |
| 輸入框 | 左邊選擇說給誰（對大家說／內心／耳語）。**＋**裡有作者備註、骰子與計算機等 |
| 右下的**外觀**和**設定** | 切換配色與字型，以及各項設定 |

這場冒險用不到的內容不會顯示。畫面寬度小於 720px 時，右側按鈕會移到下方。

| 打開「現在」時 | 換成「書頁」外觀時 |
| :---: | :---: |
| <a href="docs/assets/screen-2.0/zh-TW/now.png"><img src="docs/assets/screen-2.0/zh-TW/now.png" width="390" alt="右側打開「現在」欄，顯示地點、時間、資金、狀態和目標。" /></a> | <a href="docs/assets/screen-2.0/zh-TW/book.png"><img src="docs/assets/screen-2.0/zh-TW/book.png" width="390" alt="以紙張般的淺色和襯線字型顯示同一段故事。" /></a> |

<p align="center"><sub>外觀有兩種：「夜之港」（深色）和「書頁」（紙色與襯線字型）。隨時可以切換，下次打開也會記住。</sub></p>

<a id="onboarding"></a>

## 下一步，用你自己的話說出來

「去港口打聽消息。」「調查遺跡。」「今天先回城。」你可以選擇建議的行動，也可以直接寫下自己想做的事。

**閱讀場景 → 行動 → 看 GM 的描寫與結果 → 決定下一步。**

想看看別的選擇？「從這裡開始另一個故事」會在保留現在這條故事的同時開啟另一條，隨時可以回來。

### 起始畫面能做什麼

| 點這裡 | 內容 |
| --- | --- |
| **開始新的冒險** | 四種方式：**用一句話說明**、**回答問題**、**從地圖建立**、**從角色卡開始** |
| **和角色聊天** | **一對一聊天**（沒有規則和地圖）、**在世界中聊天**（作為世界裡的居民） |
| **查看更多範例** | **港口之謎**（對話與調查）、**商人的一天**（買賣與旅行）、**地下聖堂**（探索）、**廢墟生活**（搜集與鑑定） |

第一次打開時，大的「試玩範例」按鈕會直接開始「港口之謎」。「查看更多範例」裡還有給創作者的試驗場。賽博龐克的 `neon-rain` 等其他內建場景，可以用命令 `LoreRelay: 載入場景包` 載入。也支援 SillyTavern 角色卡與 Lorebook。

在「開始新的冒險」裡還可以選擇**戰鬥方式**。之後可在「設定」的「遊戲機制」中更改（戰鬥進行中除外）。

| 戰鬥方式 | 內容 |
| --- | --- |
| **用招式戰鬥** | 用按鈕選擇招式和行動，結果立刻出現。這是最初的選擇 |
| **用能力值戰鬥** | 在招式之外，主角的力量、速度、防守和心也會影響結果 |
| **只有故事** | 戰鬥也用文字和選項推進，勝負由 GM 決定 |

<p align="center"><a href="docs/assets/screen-2.2/zh-TW/new.png"><img src="docs/assets/screen-2.2/zh-TW/new.png" width="620" alt="「開始新的冒險」畫面：上方是三種戰鬥方式，下方是四種開始方式。" /></a></p>

### 從地圖建立世界

選擇世界類型和玩法，點「查看地圖」就能看到生成的世界。滿意的話點「使用此世界」。在你決定之前，現在的冒險不會改變。

<p align="center"><a href="docs/assets/screen-2.0/zh-TW/genesis.png"><img src="docs/assets/screen-2.0/zh-TW/genesis.png" width="620" alt="生成世界的預覽：區域與道路、區域內的地點、勢力與數量。" /></a></p>

### 做買賣

可以交易的冒險中，建議行動最前面的「交易與旅行」會讓你在成交前確認價格、庫存、資金和載重。移動和結束一天也在這裡。這些操作不會向 GM（AI）傳送內容。

<p align="center"><a href="docs/assets/screen-2.0/zh-TW/trade.png"><img src="docs/assets/screen-2.0/zh-TW/trade.png" width="620" alt="「交易與旅行」畫面：購買小麥前顯示預計總價、資金和載重。" /></a></p>

世界推進方式可選**安穩的生活、變化的世界、艱難的經營**。交易、據點與世界模擬中包含實驗性功能，可用範圍隨場景與設定而變化。[各功能狀態](docs/FEATURE_MATRIX.md)

## 更多樂趣

### 從河到海，選擇適合船隻的航路

新建的地表世界會生成水系。放大後能看到支流、只有小船能通過的河、吃水淺就能通行的大河，以及限制船高的橋。在航路與渡河部分可以比較安全的繞行和危險的近路，出發前還能確認船體 HP 的變化。[用法、演示與驗證範圍](docs/WATER_NAVIGATION.md)

### 把自己做的地圖當作舞台

匯入用 ChatGPT 等製作的地圖，疊加地名、地點和目前位置。圖釘和地名可以拖曳對齊。[插畫地圖的用法](docs/ILLUSTRATED_MAPS.md)

<p align="center"><a href="docs/assets/illustrated-map-v1/map-with-player-marker.png"><img src="docs/assets/illustrated-map-v1/map-with-player-marker.png" width="840" alt="在 ChatGPT 生成的插畫地圖上疊加區域名、地點圖釘和金色主角標記。" /></a></p>

<p align="center"><sub>僅由地圖顯示元件繪製的確認圖，並非完整遊戲畫面。</sub></p>

### 把喜歡的場景畫成圖

點回覆下方的**畫成圖**，整理想畫的內容，複製到 ChatGPT、Gemini、Grok 等，再把生成的圖片帶回 LoreRelay。建立提示詞和匯入圖片不需要額外的 AI 連線或 API Key；外部服務的使用條件以該服務為準。ComfyUI 自動生成是另一項可選功能，不用圖片也能玩。[場景圖像化指南](docs/VISUAL_COMPOSER_V1.md) · [據點與車輛圖片](docs/STRUCTURE_ART.md)

據點的牆、門和設施位置也可以用簡易 3D 立體模型查看。下圖是用專門的範例和正式顯示資料繪製的畫面，並非遊玩紀錄。[範圍與限制](docs/THREE_WORLD_DIORAMA_DEMO.md)

![三個世界的據點立體模型：牆、入口、設施與水源](docs/assets/three-world-diorama/overview.png)

<a id="combat"></a>

### 安排隊伍如何行動（實驗中）

戰鬥模擬器與 Battle View 可以查看我方／敵方 HP、Gambit、移動命令與戰鬥日誌。可以從命令啟動；在設定中打開「戰鬥畫面」後，故事進入戰鬥時也會開啟。它與[對話中的戰鬥](#fights)是不同的功能，最初是關閉的。[功能狀態](docs/FEATURE_MATRIX.md) · [戰鬥設計與限制](docs/COMBAT_SYSTEM_DESIGN.md)

還可以透過區域網路 **Remote Play** 加入或旁觀。它並不是以直接公開到網際網路為前提設計的功能。

<a id="ai-connections"></a>

## 連這場冒險的 GM，也由你來選

LoreRelay 的 GM 可以來自支援的訂閱制官方客戶端、按量計費 API 或本地 LLM。如果你已經在使用某個支援的 AI，也可能直接利用該帳號既有的使用額度。

**訂閱額度不代表免費或無限使用。** 可用模型、額度與計費方式取決於連線服務與帳號。

| 服務 | LoreRelay 的 GM 連線方式 | 使用額度／計費 | 真實服務驗證 |
| --- | --- | --- | --- |
| **ChatGPT / Codex** | 官方 Codex App Server | ChatGPT 帳號中的 Codex 使用額度 | 已驗證 |
| **Grok** | Grok Build / ACP | 官方客戶端帳號的使用額度 | 已驗證 |
| **Gemini / Antigravity** | Antigravity CLI | 官方客戶端帳號的使用額度 | 已驗證 |
| **Claude** | Claude Code | 支援的 Claude 訂閱認證 | 已實作；未驗證 |
| **DeepSeek** | OpenAI 相容 API | API Key；按量計費 | 已實作；未驗證 |

驗證範圍是 **2026-09-08 時的 1.85.2**。前三種連線均在隔離的真實 Host／Webview 中，分別完成 Campaign 與純對話模式各 3 回合以及停止案例。包含 2.2.0 戰鬥在內的目前版本，只在 Windows 與 Grok 的組合上驗證過回覆。這不保證所有模型與環境都能得到相同結果。[已測試模型、客戶端版本與連線步驟](docs/AI_CONNECTIONS.md)

**在起始畫面點「選擇 GM」來決定 GM。** 清單中有 ChatGPT、Claude、Gemini、Grok、DeepSeek、VS Code 的 AI、複製貼上和其他。之後可以在「設定」的「GM連線」中變更。使用官方應用程式的連線需要先登入。

**VS Code 的 AI**（VS Code LM）只能使用 VS Code 公開的模型。**複製貼上**會複製要傳送的文字，由你自己與 AI 往返傳遞。Ollama、KoboldCPP、OpenRouter 從**其他**進入設定。LoreRelay 不會把一般 Web 聊天訂閱轉換成 API Key。[舊版 Bridge 設定](GM_BRIDGE_PRESETS.md)

<details>
<summary>會把什麼傳送給 AI，以及遊戲結果如何確定並儲存</summary>

AI Connection V2 不會讓 AI 直接編輯遊戲的權威資料檔案。Host 會透過既有 Accepted Turn 流程驗證候選結果，只儲存已經確認的內容。串流輸出中的文字仍是未確定狀態。

```mermaid
flowchart LR
    Human["你的行動"] --> Host["LoreRelay"]
    Host --> AI["你選擇的 AI GM"]
    AI --> Candidate["敘事／狀態更新候選"]
    Candidate --> Accept["Host 驗證並確定"]
    Accept --> Local["本機儲存／遊戲畫面"]
    Local --> Human
```

首次連線時會顯示即將傳送的內容。除了你的輸入與對話紀錄外，GM 上下文在必要時也可能包含非公開的世界設定。**LoreRelay 不會自動切換到 API 計費、自動更換模型或自動重送請求。** 「連線已準備好」和「模型實際成功回應」也會分別回報。

NOAI 可以在不呼叫 AI 的情況下推進支援的世界處理，以及交易、市場移動與結束一天。它無法取代能自由生成劇情的 GM。

除了面向玩家的 GM 連線外，LoreRelay 也提供 AI Player 操作委派、隔離 QA 與明確的操作錄製。Player 目前只涵蓋**交易、市場移動、結束一天**三種操作。QA 的內部資訊與 Player 可見的公開資訊使用不同工作階段。AI 自動驗證不會被視為真人遊玩。[Player Lab／QA 與紀錄](docs/AI_CONNECTION_V2_PLAYER_LAB.md)

</details>

<a id="setup"></a>

## 安裝

**本 README 描述的是 `main` 上的功能，已發布的 VSIX 不一定包含完全相同的功能。** 要嘗試較新的 AI 連線或場景插圖流程，請從目前原始碼啟動。[發布檔案](https://github.com/GGF1sh/LoreRelay/releases) · [版本事實來源](docs/VERSION_TRUTH.md)

### 安裝發布檔案

只需要 VS Code **1.93 或更新版本**，不需要 Node.js 或 Git。

1. 從[發布頁面](https://github.com/GGF1sh/LoreRelay/releases)下載 `lorerelay-（版本號）.vsix`。
2. 開啟 VS Code 的延伸模組檢視，在右上角的 **…** 選單中選擇「從 VSIX 安裝...」，然後選擇該檔案。
3. 依照[開始第一次冒險](#how-to-play)的步驟繼續。

**開啟舊版本的冒險之前，請先備份冒險資料夾。** 舊冒險可以直接載入，在你自己選擇之前，戰鬥方式保持原來的設定。

### 從目前原始碼啟動

請準備 VS Code **1.93 或更新版本**、Node.js／npm 和 Git。

```sh
git clone https://github.com/GGF1sh/LoreRelay.git
cd LoreRelay
npm ci
npm run compile
```

在 VS Code 中開啟此資料夾並按 **F5**。在開啟的 Extension Development Host 中選擇用來遊玩的工作區。需要打包 VSIX 時，執行 `npx @vscode/vsce package`，再透過 VS Code 的「Install from VSIX...」安裝。

AI Connection V2 需要所選服務的官方客戶端與專用登入，或 DeepSeek API Key。Python／`TextAdventureGMSkill` 用於舊版腳本連動，以及骰子、地圖等可選功能。`textAdventure.skillPath` 是 Skill 端 `scripts/comfyui_generate.py` 的絕對路徑。

如需一次設定舊版 Skill 連動，請把 `TextAdventureGMSkill` 放在 LoreRelay 旁邊，並在 Windows 執行 `.\scripts\setup.ps1`，在 macOS／Linux 執行 `bash scripts/setup.sh`。該腳本會安裝相依套件、編譯並執行測試。ComfyUI 與 VLM 都是可選項。

## 功能狀態與詳細指南

LoreRelay 是一個持續開發中的開源專案。它可以從人物對話一路擴展到世界經營，但不同功能的成熟度並不一致。先挑一種真正讓你感興趣的玩法試起來就好。

| 我想…… | 指南 |
| --- | --- |
| 帶入自己的角色或世界設定 | [SillyTavern 相容](SILLYTAVERN_COMPAT.md) |
| 玩探索／拾荒型 Campaign | [Campaign Kit](docs/CAMPAIGN_KIT_QUICKSTART.md) |
| 把場景變成插圖或背景 | [場景提示詞與圖片匯入](docs/VISUAL_COMPOSER_V1.md) |
| 加入圖片、地圖或語音 | [ComfyUI](COMFYUI_WORKFLOWS.md) · [Cartography](docs/CARTOGRAPHY_COMFYUI.md) · [TTS](docs/TTS_QUICKSTART.md) |
| 查看 GM 連線、登入與使用額度 | [AI Connections](docs/AI_CONNECTIONS.md) |
| 設定本地／API／手動 GM | [Bridge 設定](GM_BRIDGE_PRESETS.md) · [舊版 Antigravity 指南](ANTIGRAVITY_GUIDE.md) |
| 查看可用功能與變更紀錄 | [功能列表](docs/FEATURE_MATRIX.md) · [CHANGELOG](CHANGELOG.md) · [Roadmap](AI_ROADMAP.md) |
| 參與開發或執行測試 | [開發流程](docs/AI_WORKFLOW.md) · [Test Console](docs/TEST_CONSOLE.md) |

<details>
<summary>驗證範圍與本頁圖片說明</summary>

AI 連線驗證只表示在有限的測試場景中，真實服務確實曾成功運作；它不保證任意世界下的長期遊玩品質或平衡。

使用者已回報在實機上完成一次 Scene Composer V1 的完整往返：產生場景提示詞 → 用外部 AI 生成圖片 → 匯入 LoreRelay → 採用 → 關閉後重新開啟。這是場景圖片 V1 的範圍內確認，並不代表整個 Campaign 的長期真人遊玩已經完成。

戰鬥與「開始新的冒險」畫面於 2026-12-28 用 2.2.0 候選版和為拍攝準備的冒險拍下。其餘的 2.0 畫面於 2026-12-26 在與日常設定隔離的 VS Code 中拍攝，使用內建範例和新生成的世界。沒有連接 AI，因此看到的故事是範例自帶的文字。這些圖片並未驗證 AI 回覆或長期遊玩。[圖片來源](docs/assets/README.md)

內建的 `debug-sandbox` 場景用於開發與驗證。`npm run test:console` 或 `LoreRelay_Test_Console.bat` 會開啟一個依照改動檔案選擇相關測試的儀表板。專案不會因為每一次小改動都重複執行完整測試套件。

</details>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT license" /></a>
  <a href="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml"><img src="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="docs/VERSION_TRUTH.md"><img src="https://img.shields.io/github/package-json/v/GGF1sh/LoreRelay?label=version&amp;color=blue" alt="Source version" /></a>
</p>

[回報問題或提出建議](https://github.com/GGF1sh/LoreRelay/issues) · [MIT License](LICENSE) · [支持開發 ☕](https://ko-fi.com/promptpalette)
