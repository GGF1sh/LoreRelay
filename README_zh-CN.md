<h1 align="center">LoreRelay</h1>
<p align="center"><strong>踏上旅途。遇见谁。用自己的话，决定接下来怎么走。</strong><br /><sub>Bring your AI. Keep your world.</sub></p>

<p align="center"><a href="README.md">日本語</a> · <a href="README_en.md">English</a> · <a href="README_zh-CN.md">简体中文</a> · <a href="README_zh-TW.md">繁體中文</a></p>

在雾气笼罩的港镇追查谜团。看着地图深入地下迷宫。在荒废的世界里搜集物资，再把它们带回据点。也可以暂时放下冒险，和喜欢的角色好好聊上一晚。

**LoreRelay 是一款让你用自己的话决定行动、由 AI 游戏主持人继续推动故事的角色扮演 RPG。** 可以从和一个角色的对话开始，也可以和伙伴一起旅行，逐渐玩成包含探索、交易与据点经营的长期战役。先从你想去的世界、想认识的人开始就好。

这是一个运行在 VS Code 中、仍在开发的开源作品。你可以选择支持的 AI 来担任 GM，同时把角色、世界设定和冒险记录保存在自己的电脑上。

[开始第一场冒险](#how-to-play) · [画面怎么看](#screenshots) · [能怎么玩？](#onboarding) · [可用 AI 与费用](#ai-connections) · [安装](#setup)

<p align="center"><a href="docs/assets/screen-2.0/zh-CN/story.png"><img src="docs/assets/screen-2.0/zh-CN/story.png" width="840" alt="故事画面：中间是正文，下面是对回复的操作、行动建议和输入框，右侧是“现在”“人物”“地图”“回忆”按钮。" /></a></p>

<p align="center"><sub>打开后，主角就是故事。点一条建议，或写下自己的话发送。（内置样例“港口之谜”的开头）</sub></p>

**对话会继续，世界状态也会留下。** LoreRelay 把 AI GM 的故事与地图、交易、任务、物品和存档连接起来。AI 可以自由描写和提出建议，而资金、当前位置等游戏事实由 LoreRelay 管理。

## 秘密，只属于你告诉的那个人

莲交给你的信不见了。只对柜台里的米娜耳语，再去问莲“米娜跟你说过什么吗？”。米娜守住了约定，莲不知道信已经丢了。

<p align="center"><img src="docs/assets/scenes-2.1/zh-CN/whisper.webp" width="760" alt="玩家对米娜耳语说出秘密，之后问莲，莲回答说没有听到什么。" /></p>

<p align="center"><sub>这是与 Grok 4.7 的真实对话，等待时间已缩短。回复的文字会因所用 AI 和每次游玩而不同。</sub></p>

## 进城之前，先看看这座小镇

到达世界地图上的城镇后，点“看街景”。3D 景色会根据人口、设施和周围地形生成，可以旋转，也可以切换昼夜。

<p align="center"><img src="docs/assets/scenes-2.1/zh-CN/town.webp" width="760" alt="点击按钮后，红屋顶的小镇以 3D 打开，旋转并切换到夜晚。" /></p>

<p align="center"><sub>为拍摄准备的冒险。绘制城镇不会调用 AI。</sub></p>

<a id="fights"></a>

## 战斗不用等，只描写喜欢的场面

故事进入战斗后，正文下方会出现按钮。点一下就立刻推进一手，结果会记成一行短记录，不用等 AI 回复。从记录里选出喜欢的几手，点“描写”，GM 就只把那一段写成场面。它在写的时候，战斗也可以继续。

<p align="center"><a href="docs/assets/screen-2.2/zh-CN/fight.png"><img src="docs/assets/screen-2.2/zh-CN/fight.png" width="760" alt="故事下方的战斗画面：保镖、手下和自己的状态，每一手的记录，描写第2到3手的按钮，以及招式和行动按钮。" /></a></p>

<p align="center"><sub>为拍摄准备的战斗。开头的文字是我们写的，没有连接 AI。</sub></p>

- **用文字创造招式。** 在“人物”里写下想要什么样的招式，让 AI 起草，也可以自己填写。可以设为一个人专用，也可以教给伙伴。
- **也能用自己的话战斗。** 用文字发送的那一手由 GM 来写。还可以靠说话平息、逃走、退回一手，或一直打到结束。输了主角也不会死。
- **打完后点“继续”。** 没有描写的部分也会以摘要告诉 GM，故事接着往下走。可以附上自己的一句话。
- **解除限制。** 每个招式的伤害大小、是否必定成功都能自由决定。最初是关闭的。

对话中的战斗可用于 ChatGPT、Claude、Gemini、Grok、DeepSeek 和 VS Code 的 AI。VS Code 的 AI 不能单独描写场面。实际验证过的只有 Grok，一次描写或后续回复大约需要 1 分钟到 1 分半。

<a id="how-to-play"></a>

## 开始第一场冒险

1. **[安装](#setup)后，在 VS Code 中打开一个用来游玩的空文件夹。**
2. **在命令面板（`Ctrl+Shift+P`）运行 `LoreRelay: Open Game UI`。** 会出现起始画面。
3. **点起始画面下方的“选择 GM”**，决定由哪个 AI 主持游戏。部分选项需要先装好该 AI 的官方应用并登录。[不同连接与费用](#ai-connections)
4. **点“试玩样例”。** 一段港口小镇的小谜团就开始了。点一条建议，或在下方输入框里写好后发送。

开场文字随样例附带，连接 AI 之前也能阅读。要让故事继续，需要先连接 GM。下次打开时，点起始画面的“继续读”即可回到之前的冒险。

<p align="center"><a href="docs/assets/screen-2.0/zh-CN/start.png"><img src="docs/assets/screen-2.0/zh-CN/start.png" width="620" alt="起始画面：试玩样例、开始新的冒险、和角色聊天、查看更多样例，以及选择 GM。" /></a></p>

<a id="screenshots"></a>

## 画面怎么看

| 位置 | 能做什么 |
| --- | --- |
| 最上面一行 | 现在的地点和时间 |
| 右侧**现在** | 物品、身体状况、目标。也可以在这里保存 |
| 右侧**人物** | 见过的人、主角和伙伴、招式与能力值 |
| 右侧**地图** | 世界地图。用到交易或势力的冒险才会显示相应内容 |
| 右侧**回忆** | 陈列架、故事梗概、世界线、回到保存处 |
| 最新回复下方 | **撤回**·**重写**·**从这里开始另一个故事**·**留存**·**画成图** |
| 输入框 | 左边选择说给谁（对大家说／内心／耳语）。**＋**里有作者备注、骰子与计算器等 |
| 右下的**外观**和**设置** | 切换配色与字体，以及各项设置 |

这场冒险用不到的内容不会显示。画面宽度小于 720px 时，右侧按钮会移到下方。

| 打开“现在”时 | 换成“书页”外观时 |
| :---: | :---: |
| <a href="docs/assets/screen-2.0/zh-CN/now.png"><img src="docs/assets/screen-2.0/zh-CN/now.png" width="390" alt="右侧打开“现在”栏，显示地点、时间、资金、状态和目标。" /></a> | <a href="docs/assets/screen-2.0/zh-CN/book.png"><img src="docs/assets/screen-2.0/zh-CN/book.png" width="390" alt="以纸张般的浅色和衬线字体显示同一段故事。" /></a> |

<p align="center"><sub>外观有两种：“夜之港”（深色）和“书页”（纸色与衬线字体）。随时可以切换，下次打开也会记住。</sub></p>

<a id="onboarding"></a>

## 下一步，用你自己的话说出来

“去港口打听消息。”“调查遗迹。”“今天先回城。”你可以选择建议的行动，也可以直接写下自己想做的事。

**阅读场景 → 行动 → 看 GM 的描写与结果 → 决定下一步。**

想看看别的选择？“从这里开始另一个故事”会在保留现在这条故事的同时开启另一条，随时可以回来。

### 起始画面能做什么

| 点这里 | 内容 |
| --- | --- |
| **开始新的冒险** | 四种方式：**用一句话说明**、**回答问题**、**从地图创建**、**从角色卡开始** |
| **和角色聊天** | **一对一聊天**（没有规则和地图）、**在世界中聊天**（作为世界里的居民） |
| **查看更多样例** | **港口之谜**（对话与调查）、**商人的一天**（买卖与旅行）、**地下圣堂**（探索）、**废墟生活**（搜集与鉴定） |

第一次打开时，大的“试玩样例”按钮会直接开始“港口之谜”。“查看更多样例”里还有面向创作者的试验场。赛博朋克的 `neon-rain` 等其他内置场景，可以用命令 `LoreRelay: 加载场景包` 载入。也支持 SillyTavern 角色卡与 Lorebook。

在“开始新的冒险”里还可以选择**战斗方式**。之后可在“设置”的“游戏机制”中更改（战斗进行中除外）。

| 战斗方式 | 内容 |
| --- | --- |
| **用招式战斗** | 用按钮选择招式和行动，结果立刻出现。这是最初的选择 |
| **用能力值战斗** | 在招式之外，主角的力量、速度、防守和心也会影响结果 |
| **只有故事** | 战斗也用文字和选项推进，胜负由 GM 决定 |

<p align="center"><a href="docs/assets/screen-2.2/zh-CN/new.png"><img src="docs/assets/screen-2.2/zh-CN/new.png" width="620" alt="“开始新的冒险”画面：上方是三种战斗方式，下方是四种开始方式。" /></a></p>

### 从地图创建世界

选择世界类型和玩法，点“查看地图”就能看到生成的世界。满意的话点“使用此世界”。在你决定之前，现在的冒险不会改变。

<p align="center"><a href="docs/assets/screen-2.0/zh-CN/genesis.png"><img src="docs/assets/screen-2.0/zh-CN/genesis.png" width="620" alt="生成世界的预览：区域与道路、区域内的地点、势力与数量。" /></a></p>

### 做买卖

可以交易的冒险中，建议行动最前面的“交易与旅行”会让你在成交前确认价格、库存、资金和载重。移动和结束一天也在这里。这些操作不会向 GM（AI）发送内容。

<p align="center"><a href="docs/assets/screen-2.0/zh-CN/trade.png"><img src="docs/assets/screen-2.0/zh-CN/trade.png" width="620" alt="“交易与旅行”画面：购买小麦前显示预计总价、资金和载重。" /></a></p>

世界推进方式可选**安稳的生活、变化的世界、艰难的经营**。交易、据点与世界模拟中包含实验性功能，可用范围随场景与设置而变化。[各功能状态](docs/FEATURE_MATRIX.md)

## 更多乐趣

### 从河到海，选择适合船只的航路

新建的地表世界会生成水系。放大后能看到支流、只有小船能通过的河、吃水浅就能通行的大河，以及限制船高的桥。在航路与渡河部分可以比较安全的绕行和危险的近路，出发前还能确认船体 HP 的变化。[用法、演示与验证范围](docs/WATER_NAVIGATION.md)

### 把自己做的地图当作舞台

导入用 ChatGPT 等制作的地图，叠加地名、地点和当前位置。图钉和地名可以拖动对齐。[插画地图的用法](docs/ILLUSTRATED_MAPS.md)

<p align="center"><a href="docs/assets/illustrated-map-v1/map-with-player-marker.png"><img src="docs/assets/illustrated-map-v1/map-with-player-marker.png" width="840" alt="在 ChatGPT 生成的插画地图上叠加区域名、地点图钉和金色主角标记。" /></a></p>

<p align="center"><sub>仅由地图显示组件绘制的确认图，并非完整游戏画面。</sub></p>

### 把喜欢的场景画成图

点回复下方的**画成图**，整理想画的内容，复制到 ChatGPT、Gemini、Grok 等，再把生成的图片带回 LoreRelay。生成提示词和导入图片不需要额外的 AI 连接或 API Key；外部服务的使用条件以该服务为准。ComfyUI 自动生成是另一项可选功能，不用图片也能玩。[场景图像化指南](docs/VISUAL_COMPOSER_V1.md) · [据点与车辆图片](docs/STRUCTURE_ART.md)

据点的墙、门和设施位置也可以用简易 3D 立体模型查看。下图是用专门的样例和正式显示数据绘制的画面，并非游玩记录。[范围与限制](docs/THREE_WORLD_DIORAMA_DEMO.md)

![三个世界的据点立体模型：墙、入口、设施与水源](docs/assets/three-world-diorama/overview.png)

<a id="combat"></a>

### 安排队伍如何行动（实验中）

战斗模拟器与 Battle View 可以查看我方／敌方 HP、Gambit、移动命令与战斗日志。可以从命令启动；在设置中打开“战斗画面”后，故事进入战斗时也会打开。它与[对话中的战斗](#fights)是不同的功能，最初是关闭的。[功能状态](docs/FEATURE_MATRIX.md) · [战斗设计与限制](docs/COMBAT_SYSTEM_DESIGN.md)

还可以通过局域网 **Remote Play** 加入或旁观。它并不是以直接公开到互联网为前提设计的功能。

<a id="ai-connections"></a>

## 连这场冒险的 GM，也由你来选

LoreRelay 的 GM 可以来自支持的订阅制官方客户端、按量计费 API 或本地 LLM。如果你已经在使用某个支持的 AI，也可能直接利用该账号现有的使用额度。

**订阅额度不代表免费或无限使用。** 可用模型、额度和计费方式取决于连接服务与账号。

| 服务 | LoreRelay 的 GM 连接方式 | 使用额度／计费 | 真实服务验证 |
| --- | --- | --- | --- |
| **ChatGPT / Codex** | 官方 Codex App Server | ChatGPT 账号中的 Codex 使用额度 | 已验证 |
| **Grok** | Grok Build / ACP | 官方客户端账号的使用额度 | 已验证 |
| **Gemini / Antigravity** | Antigravity CLI | 官方客户端账号的使用额度 | 已验证 |
| **Claude** | Claude Code | 支持的 Claude 订阅认证 | 已实现；未验证 |
| **DeepSeek** | OpenAI 兼容 API | API Key；按量计费 | 已实现；未验证 |

验证范围是 **2026-09-08 时的 1.85.2**。前三种连接均在隔离的真实 Host／Webview 中，分别完成了 Campaign 与纯对话模式各 3 回合以及停止用例。包含 2.2.0 战斗在内的当前版本，只在 Windows 与 Grok 的组合上验证过回复。这并不保证所有模型与环境都能得到同样结果。[已测试模型、客户端版本与连接步骤](docs/AI_CONNECTIONS.md)

**在起始画面点“选择 GM”来决定 GM。** 列表中有 ChatGPT、Claude、Gemini、Grok、DeepSeek、VS Code 的 AI、复制粘贴和其他。之后可以在“设置”的“GM连接”中更改。使用官方应用的连接需要先登录。

**VS Code 的 AI**（VS Code LM）只能使用 VS Code 公开的模型。**复制粘贴**会复制要发送的文字，由你自己与 AI 往返传递。Ollama、KoboldCPP、OpenRouter 从**其他**进入设置。LoreRelay 不会把普通 Web 聊天订阅转换成 API Key。[旧版 Bridge 设置](GM_BRIDGE_PRESETS.md)

<details>
<summary>会把什么发送给 AI，以及游戏结果如何确定并保存</summary>

AI Connection V2 不会让 AI 直接编辑游戏的权威数据文件。Host 会通过现有 Accepted Turn 流程验证候选结果，只保存已经确认的内容。流式输出中的文字仍然是未确定状态。

```mermaid
flowchart LR
    Human["你的行动"] --> Host["LoreRelay"]
    Host --> AI["你选择的 AI GM"]
    AI --> Candidate["叙事／状态更新候选"]
    Candidate --> Accept["Host 验证并确定"]
    Accept --> Local["本地保存／游戏画面"]
    Local --> Human
```

首次连接时会显示即将发送的内容。除你的输入和对话记录外，GM 上下文在必要时也可能包含非公开的世界设定。**LoreRelay 不会自动切换到 API 计费、自动更换模型或自动重发请求。** “连接已准备好”和“模型实际成功响应”也会分别报告。

NOAI 可以在不调用 AI 的情况下推进支持的世界处理，以及交易、市场移动和结束一天。它并不能替代能够自由生成剧情的 GM。

除了面向玩家的 GM 连接外，LoreRelay 还提供 AI Player 操作委托、隔离 QA 与明确的操作录制。Player 当前只覆盖**交易、市场移动、结束一天**三种操作。QA 的内部信息与 Player 可见的公开信息使用不同会话。AI 自动验证不会被当作真人试玩。[Player Lab／QA 与记录](docs/AI_CONNECTION_V2_PLAYER_LAB.md)

</details>

<a id="setup"></a>

## 安装

**本 README 描述的是 `main` 上的功能，已发布的 VSIX 不一定包含完全相同的功能。** 要尝试较新的 AI 连接或场景插图流程，请从当前源码启动。[发布文件](https://github.com/GGF1sh/LoreRelay/releases) · [版本事实来源](docs/VERSION_TRUTH.md)

### 安装发布文件

只需要 VS Code **1.93 或更高版本**，不需要 Node.js 或 Git。

1. 从[发布页面](https://github.com/GGF1sh/LoreRelay/releases)下载 `lorerelay-（版本号）.vsix`。
2. 打开 VS Code 的扩展视图，在右上角的 **…** 菜单中选择“从 VSIX 安装...”，然后选择该文件。
3. 按照[开始第一次冒险](#how-to-play)的步骤继续。

**打开旧版本的冒险之前，请先备份冒险文件夹。** 旧冒险可以直接载入，在你自己选择之前，战斗方式保持原来的设置。

### 从当前源码启动

请准备 VS Code **1.93 或更高版本**、Node.js／npm 和 Git。

```sh
git clone https://github.com/GGF1sh/LoreRelay.git
cd LoreRelay
npm ci
npm run compile
```

在 VS Code 中打开该文件夹并按 **F5**。在打开的 Extension Development Host 中选择用于游玩的工作区。需要打包 VSIX 时，运行 `npx @vscode/vsce package`，然后通过 VS Code 的“从 VSIX 安装...”进行安装。

AI Connection V2 需要所选服务的官方客户端和专用登录，或 DeepSeek API Key。Python／`TextAdventureGMSkill` 用于旧版脚本联动，以及骰子、地图等可选功能。`textAdventure.skillPath` 是 Skill 侧 `scripts/comfyui_generate.py` 的绝对路径。

如需一次配置旧版 Skill 联动，请把 `TextAdventureGMSkill` 放在 LoreRelay 旁边，并在 Windows 运行 `.\scripts\setup.ps1`，在 macOS／Linux 运行 `bash scripts/setup.sh`。该脚本会安装依赖、编译并运行测试。ComfyUI 与 VLM 都是可选项。

## 功能状态与详细指南

LoreRelay 是一个仍在持续开发的开源项目。它可以从人物对话一路扩展到世界经营，但不同功能的成熟度并不一致。先挑一个真正让你感兴趣的玩法试起来就好。

| 我想…… | 指南 |
| --- | --- |
| 带入自己的角色或世界设定 | [SillyTavern 兼容](SILLYTAVERN_COMPAT.md) |
| 玩探索／拾荒型战役 | [Campaign Kit](docs/CAMPAIGN_KIT_QUICKSTART.md) |
| 把场景变成插图或背景 | [场景提示词与图片导入](docs/VISUAL_COMPOSER_V1.md) |
| 添加图片、地图或语音 | [ComfyUI](COMFYUI_WORKFLOWS.md) · [Cartography](docs/CARTOGRAPHY_COMFYUI.md) · [TTS](docs/TTS_QUICKSTART.md) |
| 查看 GM 连接、登录和使用额度 | [AI Connections](docs/AI_CONNECTIONS.md) |
| 配置本地／API／手动 GM | [Bridge 设置](GM_BRIDGE_PRESETS.md) · [旧版 Antigravity 指南](ANTIGRAVITY_GUIDE.md) |
| 查看可用功能和变更记录 | [功能列表](docs/FEATURE_MATRIX.md) · [CHANGELOG](CHANGELOG.md) · [Roadmap](AI_ROADMAP.md) |
| 参与开发或运行测试 | [开发流程](docs/AI_WORKFLOW.md) · [Test Console](docs/TEST_CONSOLE.md) |

<details>
<summary>验证范围与本页图片说明</summary>

AI 连接验证只说明在有限的测试场景中真实服务确实工作过，并不保证任意世界下的长期游玩品质或平衡。

用户已报告在真实设备上完成一次 Scene Composer V1 完整往返：生成场景提示词 → 用外部 AI 生成图片 → 导入 LoreRelay → 采用 → 关闭后重新打开。这是场景图片 V1 的范围内确认，并不代表整个 Campaign 的长期真人试玩已经完成。

战斗与“开始新的冒险”画面于 2026-12-28 用 2.2.0 候选版和为拍摄准备的冒险拍下。其余的 2.0 画面于 2026-12-26 在与日常设置隔离的 VS Code 中拍摄，使用内置样例和新生成的世界。没有连接 AI，因此看到的故事是样例自带的文字。这些图片并未验证 AI 回复或长期游玩。[图片来源](docs/assets/README.md)

内置的 `debug-sandbox` 场景用于开发与验证。`npm run test:console` 或 `LoreRelay_Test_Console.bat` 会打开一个根据改动文件选择相关测试的仪表板。项目不会因为每一次小改动都重复运行完整测试套件。

</details>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT license" /></a>
  <a href="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml"><img src="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="docs/VERSION_TRUTH.md"><img src="https://img.shields.io/github/package-json/v/GGF1sh/LoreRelay?label=version&amp;color=blue" alt="Source version" /></a>
</p>

[报告问题或提出建议](https://github.com/GGF1sh/LoreRelay/issues) · [MIT License](LICENSE) · [支持开发 ☕](https://ko-fi.com/promptpalette)
