<h1 align="center">LoreRelay</h1>
<p align="center"><strong>Set out. Meet someone. Decide what comes next in your own words.</strong><br /><sub>Bring your AI. Keep your world.</sub></p>

<p align="center"><a href="README.md">日本語</a> · <a href="README_en.md">English</a> · <a href="README_zh-CN.md">简体中文</a> · <a href="README_zh-TW.md">繁體中文</a></p>

Chase a mystery through a fogbound harbor. Use a map to push deeper into a buried labyrinth. Scavenge a ruined world, then carry what you found back to your settlement. Or take a night off from adventuring and simply talk with a character you like.

**LoreRelay is a role-playing RPG where you decide what to do in your own words and an AI game master carries the story forward.** Start with a conversation, travel with companions, or grow into a campaign with exploration, trade and settlement management. Begin with the world you want to visit and the people you want to meet.

It is an open-source work in progress that runs in VS Code. Choose a supported AI as your GM, while your characters, world data and adventure records stay on your own PC.

[Start your first adventure](#how-to-play) · [Finding your way around](#screenshots) · [What can I do?](#onboarding) · [AI options & pricing](#ai-connections) · [Install](#setup)

<p align="center"><a href="docs/assets/screen-2.0/en/story.png"><img src="docs/assets/screen-2.0/en/story.png" width="840" alt="The story screen: the text in the middle, reply actions, suggestions and the input below, and the Now, People, Map and Memories buttons on the right." /></a></p>

<p align="center"><sub>The story comes first. Pick a suggestion, or write your own words and send them. (Opening of the bundled “Harbor mystery” sample)</sub></p>

**The conversation moves on, and the world state stays with it.** LoreRelay connects the AI GM's story to maps, trade, quests, inventory and saved game state. The AI is free to narrate and suggest, while game facts such as your money and location are managed by LoreRelay.

## A secret stays with the one you told

You have lost the letter Ren gave you. Whisper it to Mina at the counter, then ask Ren whether she told him anything. Mina keeps her word, and Ren knows nothing.

<p align="center"><img src="docs/assets/scenes-2.1/en/whisper.webp" width="760" alt="The player whispers a secret to Mina, then asks Ren, who says he has heard nothing." /></p>

<p align="center"><sub>A real exchange with Grok 4.7, with the waiting time shortened. The wording differs by AI and from run to run.</sub></p>

## Look over the town before you walk in

Arrive in a town on the world map and press “See the town”. Its 3D view is built from its population, its places and the land around it. Turn it, and switch between day and night.

<p align="center"><img src="docs/assets/scenes-2.1/en/town.webp" width="760" alt="Pressing See the town opens a red-roofed town in 3D, which is turned and switched to night." /></p>

<p align="center"><sub>An adventure prepared for this recording. Drawing the town makes no AI calls.</sub></p>

<a id="fights"></a>

## Fight without waiting, then pick the scenes worth telling

When the story turns to a fight, buttons appear below the text. Press one and the move is decided at once, with a short line for what happened. There is no waiting for the AI. Pick the moves you liked from the record and ask for a scene, and the GM writes just that part. You can keep fighting while it writes.

<p align="center"><a href="docs/assets/screen-2.2/en/fight.png"><img src="docs/assets/screen-2.2/en/fight.png" width="760" alt="A fight below the story: how the guard, the thug and you are doing, a record of each move, a button to tell moves 2 to 3 as a scene, and buttons for techniques and actions." /></a></p>

<p align="center"><sub>A fight prepared for this picture. The opening text is ours, and no AI was connected.</sub></p>

- **Make techniques in words.** Under People, write what a technique is like and let the AI draft it, or fill in the form yourself. Keep it for one person only, or teach it to companions.
- **Your own words work too.** The GM writes the moves you send as text. You can also talk your way out, flee, take one move back, or play it to the end in one go. Losing does not kill your hero.
- **“Go on” when it is over.** The GM gets a summary of every move, told or not, and carries the story on. You can add a line of your own.
- **Lift the limits.** Decide freely how much harm each technique does and whether it always works. Off at first.

Fights in the conversation work with ChatGPT, Claude, Gemini, Grok, DeepSeek and the AI in VS Code. The AI in VS Code cannot be asked for a single scene. Only Grok has actually been tried; a scene or the story after a fight took it about 60 to 90 seconds.

<a id="how-to-play"></a>

## Start your first adventure

1. **[Install](#setup) LoreRelay, then open an empty folder for playing in VS Code.**
2. **Run `LoreRelay: Open Game UI` from the command palette (`Ctrl+Shift+P`).** The start screen appears.
3. **Press “Choose the GM” at the bottom of the start screen** to pick the AI that runs the game. Some choices need that AI's official app and a login first. [AI options and pricing](#ai-connections)
4. **Press “Try a sample”.** A small harbor-town mystery begins. Press a suggestion, or write in the box below and press Send.

The opening text comes with the sample, so you can read it before connecting an AI. Continuing the story needs a connected GM. Next time, “Read on” on the start screen takes you back to your adventure.

<p align="center"><a href="docs/assets/screen-2.0/en/start.png"><img src="docs/assets/screen-2.0/en/start.png" width="620" alt="The start screen: Try a sample, Start a new adventure, Talk with a character, more samples, and Choose the GM." /></a></p>

<a id="screenshots"></a>

## Finding your way around

| Where | What it does |
| --- | --- |
| The line at the top | Where you are and what time it is |
| **Now** (right) | Belongings, condition, objective. You can also save your place here |
| **People** (right) | Those you have met, your hero and companions, techniques and stats |
| **Map** (right) | The world map. Trade and powers appear in adventures that use them |
| **Memories** (right) | Shelf, story so far, world lines, going back to a saved place |
| Below the newest reply | **Undo** · **Rewrite** · **Another story from here** · **Keep** · **Picture** |
| The input | Choose who hears you on the left (To everyone / Thought / Whisper). **+** holds the author's note, dice and calculator, and more |
| **Look** and **Settings** (bottom right) | Colours and type, and all settings |

What an adventure does not use is not shown. On screens narrower than 720 px the buttons move to the bottom.

| With “Now” open | The “Book page” look |
| :---: | :---: |
| <a href="docs/assets/screen-2.0/en/now.png"><img src="docs/assets/screen-2.0/en/now.png" width="390" alt="The Now panel on the right, showing place, time, money, condition and objective." /></a> | <a href="docs/assets/screen-2.0/en/book.png"><img src="docs/assets/screen-2.0/en/book.png" width="390" alt="The same story on a light paper colour with a serif face." /></a> |

<p align="center"><sub>Two looks: “Night harbor” (dark) and “Book page” (paper and serif). Switch at any time; your choice is remembered.</sub></p>

<a id="onboarding"></a>

## Your next move, in your own words

“Ask around the harbor.” “Search the ruins.” “Head back to town for the day.” You can pick a suggestion, or simply write what you want to do.

**Read the scene → act → see the GM's narration and the result → decide what to do next.**

Curious about another choice? “Another story from here” starts a second line while keeping the present one, and you can go back at any time.

### What you can do from the start screen

| Press | What is inside |
| --- | --- |
| **Start a new adventure** | Four ways: **Say it in one line**, **Answer questions**, **Make it from a map**, **Start from a card** |
| **Talk with a character** | **Talk one to one** (no rules or map), or **Talk inside a world** (as someone who lives there) |
| **See more samples** | **Harbor mystery** (talk and investigate), **A merchant's day** (buying, selling, travel), **The underground temple** (exploration), **Life among the ruins** (salvage and appraisal) |

On your first visit, the large “Try a sample” button starts “Harbor mystery” right away. “See more samples” also has a test ground for makers. Other bundled scenarios, such as the cyberpunk `neon-rain`, can be loaded with the `LoreRelay: Load Scenario Pack` command. SillyTavern character cards and lorebooks are supported.

“Start a new adventure” also asks **how fights go**. You can change it later under Settings › Game systems, except during a fight.

| How fights go | What it means |
| --- | --- |
| **Fight with techniques** | Choose techniques and actions with buttons and see the result at once. The first choice |
| **Fight with stats** | As above, and your hero's strength, speed, guard and heart count too |
| **Story only** | Fights are told in text and suggestions, and the GM decides who wins |

<p align="center"><a href="docs/assets/screen-2.2/en/new.png"><img src="docs/assets/screen-2.2/en/new.png" width="620" alt="The Start a new adventure screen: three ways for fights to go at the top, four ways to begin below." /></a></p>

### Make a world from a map

Choose a kind of world and how to play, then press “See the map” to look at the result. If you like it, press “Use This World”. Nothing in your adventure changes until you decide.

<p align="center"><a href="docs/assets/screen-2.0/en/genesis.png"><img src="docs/assets/screen-2.0/en/genesis.png" width="620" alt="Preview of a generated world: regions and roads, places in a region, powers and counts." /></a></p>

### Trade

In adventures with trade, “Trade and travel” at the start of the suggestions lets you check price, stock, money and carrying room before you deal. Travel and ending the day are there too. These actions send nothing to the GM (AI).

<p align="center"><a href="docs/assets/screen-2.0/en/trade.png"><img src="docs/assets/screen-2.0/en/trade.png" width="620" alt="The Trade and travel window showing the expected total, money and load before buying wheat." /></a></p>

World pacing can be **Stable life, Changing world or Demanding management**. Trade, settlements and world simulation include experimental features; what is available depends on the scenario and settings. [Feature status](docs/FEATURE_MATRIX.md)

## More to enjoy

### From river to sea: choose a route your boat can take

Newly made surface worlds get water systems. Zoom in to see tributaries, rivers only small boats can use, large rivers open to shallow drafts, and bridges that limit height. The routes and river crossings section lets you compare a safe detour with a risky shortcut, and shows the change in hull HP before you set out. [How to use it, demo and what was verified](docs/WATER_NAVIGATION.md)

### Use your own map as the stage

Import a map made with ChatGPT or another tool, then lay place names, locations and your position over it. Drag pins and names into place. [Illustrated maps](docs/ILLUSTRATED_MAPS.md)

<p align="center"><a href="docs/assets/illustrated-map-v1/map-with-player-marker.png"><img src="docs/assets/illustrated-map-v1/map-with-player-marker.png" width="840" alt="An illustrated map made with ChatGPT, with region names, location pins and a gold hero marker." /></a></p>

<p align="center"><sub>A check image drawn by the map component alone, not the whole game screen.</sub></p>

### Turn a favorite scene into a picture

**Picture**, below a reply, helps you shape what to draw, copy it to ChatGPT, Gemini, Grok or another tool, and bring the image back into LoreRelay. Writing the prompt and importing the image need no extra AI connection or API key; the external service's terms apply. Automatic ComfyUI generation is a separate option, and you can play without images. [Scene illustration guide](docs/VISUAL_COMPOSER_V1.md) · [Bases and vehicles](docs/STRUCTURE_ART.md)

A simple 3D diorama also shows where walls, gates and buildings stand. The image below was drawn from purpose-made samples with the real display data; it is not a record of play. [Scope and limits](docs/THREE_WORLD_DIORAMA_DEMO.md)

![Settlement dioramas of three worlds: walls, entrances, buildings and water](docs/assets/three-world-diorama/overview.png)

<a id="combat"></a>

### Plan how your party moves (experimental)

The combat simulator and Battle View show ally and enemy HP, gambits, movement orders and the combat log. Start it from a command, or turn on “Battle screen” in the settings to have it open when the story turns to a fight. It is separate from [fights in the conversation](#fights) and off at first. [Feature status](docs/FEATURE_MATRIX.md) · [Combat design and limits](docs/COMBAT_SYSTEM_DESIGN.md)

You can also join or watch over your LAN with **Remote Play**. It is not designed for exposing the game to the public internet.

<a id="ai-connections"></a>

## Choose the GM for your adventure, too

LoreRelay can use supported subscription clients, metered APIs or local LLMs as the GM. If an AI you already use is supported, there may be a path that uses that account's existing allowance.

**A subscription allowance does not mean free or unlimited use.** Available models, quotas and billing depend on the provider and your account.

| Service | LoreRelay GM connection | Usage / billing | Real-service verification |
| --- | --- | --- | --- |
| **ChatGPT / Codex** | Official Codex App Server | Codex allowance on your ChatGPT account | Verified |
| **Grok** | Grok Build / ACP | Official client's account allowance | Verified |
| **Gemini / Antigravity** | Antigravity CLI | Official client's account allowance | Verified |
| **Claude** | Claude Code | Supported Claude subscription authentication | Implemented; unverified |
| **DeepSeek** | OpenAI-compatible API | API key; metered billing | Implemented; unverified |

The verification snapshot is **1.85.2 as of 2026-09-08**. The first three providers completed three turns plus a stop case in both Campaign and conversation-only play using an isolated real Host/Webview. For the present version, including the fights of 2.2.0, replies have been checked only on Windows with Grok. This does not guarantee every model or environment. [Tested models, client versions and connection steps](docs/AI_CONNECTIONS.md)

**Pick the GM with “Choose the GM” on the start screen.** The list is ChatGPT, Claude, Gemini, Grok, DeepSeek, the AI in VS Code, Copy and paste, and Something else. You can change it later under Settings > Connecting the GM. Connections that use an official app need you to log in first.

**The AI in VS Code** (VS Code LM) uses only models that VS Code exposes. **Copy and paste** copies the text to send, and you carry it to and from the AI yourself. Ollama, KoboldCPP and OpenRouter are set up through **Something else**. LoreRelay does not turn an ordinary web-chat subscription into an API key. [Legacy bridge configuration](GM_BRIDGE_PRESETS.md)

<details>
<summary>What gets sent to AI, and how game results are committed</summary>

AI Connection V2 does not ask the AI to edit canonical game files directly. The Host validates candidates through the existing Accepted Turn path and saves accepted results. Streaming text is provisional.

```mermaid
flowchart LR
    Human["Your action"] --> Host["LoreRelay"]
    Host --> AI["Your chosen AI GM"]
    AI --> Candidate["Narrative / state-update proposal"]
    Candidate --> Accept["Host validates and commits"]
    Accept --> Local["Local save / game screen"]
    Local --> Human
```

The first connection shows what is about to be sent. GM context may include private world information as well as your input and conversation history. **LoreRelay does not automatically switch you to API billing, change models, or resend a request.** Connection readiness and an actual successful response are reported separately.

NOAI can advance supported world processing plus trade, market travel and end day without an AI call. It is not a replacement for a GM that generates open-ended stories.

Separate from the human-facing GM connection, LoreRelay also has delegated AI Player operations, isolated QA and explicit operation recording. Player currently covers **trade, market travel and end day**. QA's internal information is kept in a separate session from the Player's public information. AI-driven verification is not treated as human play. [Player Lab / QA and recordings](docs/AI_CONNECTION_V2_PLAYER_LAB.md)

</details>

<a id="setup"></a>

## Installation

**This README describes the features on `main`. A published VSIX may not contain the same feature set.** To try newer AI connections or the scene-illustration workflow, run the current source tree. [Releases](https://github.com/GGF1sh/LoreRelay/releases) · [Version source of truth](docs/VERSION_TRUTH.md)

### Install the published file

VS Code **1.93 or later** is all you need; Node.js and Git are not required.

1. Download `lorerelay-(version).vsix` from [Releases](https://github.com/GGF1sh/LoreRelay/releases).
2. In VS Code, open the Extensions view, choose “Install from VSIX...” from the **…** menu at its top right, and pick the file.
3. Go on with [your first adventure](#how-to-play).

**Before you open an adventure from an earlier version, copy its folder.** It loads as it is, and its fights stay as they were set until you choose another way.

### Run from current source

Prepare VS Code **1.93 or later**, Node.js / npm, and Git.

```sh
git clone https://github.com/GGF1sh/LoreRelay.git
cd LoreRelay
npm ci
npm run compile
```

Open the folder in VS Code and press **F5**. In the Extension Development Host that opens, select a play workspace. To package a VSIX, run `npx @vscode/vsce package` and install it through VS Code's “Install from VSIX...”.

AI Connection V2 requires the official client and its dedicated login for the provider you choose, or a DeepSeek API key. Python / `TextAdventureGMSkill` are used by legacy scripted integration and by optional features such as dice and maps. `textAdventure.skillPath` is the absolute path to the skill-side `scripts/comfyui_generate.py`.

For the legacy skill bundle, place `TextAdventureGMSkill` next to LoreRelay and run `.\scripts\setup.ps1` on Windows or `bash scripts/setup.sh` on macOS / Linux. That setup installs dependencies, compiles and runs tests. ComfyUI and VLM are optional.

## Status and deeper guides

LoreRelay is an open-source project in active development. It can take you from a character conversation into a simulated world, but different features are at different levels of maturity. Pick one style of play that sounds interesting and try that first.

| I want to… | Guide |
| --- | --- |
| Bring my own characters or world lore | [SillyTavern compatibility](SILLYTAVERN_COMPAT.md) |
| Play an exploration / salvage campaign | [Campaign Kit](docs/CAMPAIGN_KIT_QUICKSTART.md) |
| Turn scenes into illustrations or backgrounds | [Scene prompt & image import](docs/VISUAL_COMPOSER_V1.md) |
| Add images, maps or voice | [ComfyUI](COMFYUI_WORKFLOWS.md) · [Cartography](docs/CARTOGRAPHY_COMFYUI.md) · [TTS](docs/TTS_QUICKSTART.md) |
| Check GM connections, login and allowances | [AI Connections](docs/AI_CONNECTIONS.md) |
| Configure local / API / manual GM routes | [Bridge configuration](GM_BRIDGE_PRESETS.md) · [Legacy Antigravity guide](ANTIGRAVITY_GUIDE.md) |
| See feature status and changes | [Feature Matrix](docs/FEATURE_MATRIX.md) · [CHANGELOG](CHANGELOG.md) · [Roadmap](AI_ROADMAP.md) |
| Contribute or run development tests | [Development workflow](docs/AI_WORKFLOW.md) · [Test Console](docs/TEST_CONSOLE.md) |

<details>
<summary>Verification scope and the images shown here</summary>

AI-connection verification demonstrates real-service behavior in finite test scenarios. It does not guarantee long-campaign quality or balance in every possible world.

The user has reported completing one real-device round trip for Scene Composer V1: compose the scene prompt → generate an image with an external AI → import it into LoreRelay → adopt it → close and reopen. This is a scoped check of the scene-image workflow, not a claim that long-form Campaign human play has been completed.

The fight and “Start a new adventure” screens were captured on 2026-12-28 from the 2.2.0 candidate, using an adventure prepared for the pictures. The other, 2.0 screens were captured on 2026-12-26 in a VS Code instance isolated from normal settings, using bundled samples and a newly made world. No AI was connected, so the story text is the text that ships with the samples. The images do not verify AI replies or long play. [Image provenance](docs/assets/README.md)

The included `debug-sandbox` scenario is intended for development and verification. `npm run test:console` or `LoreRelay_Test_Console.bat` opens the dashboard that selects related tests from changed files. The project does not rerun the full suite for every small edit.

</details>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT license" /></a>
  <a href="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml"><img src="https://github.com/GGF1sh/LoreRelay/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="docs/VERSION_TRUTH.md"><img src="https://img.shields.io/github/package-json/v/GGF1sh/LoreRelay?label=version&amp;color=blue" alt="Source version" /></a>
</p>

[Report a bug or suggest an idea](https://github.com/GGF1sh/LoreRelay/issues) · [MIT License](LICENSE) · [Support development ☕](https://ko-fi.com/promptpalette)
