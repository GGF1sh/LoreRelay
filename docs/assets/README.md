# README image provenance

The four language READMEs show the same set of screens, each in its own language (see the 2.0 section at the end). Captions distinguish provenance. No generated mockup is presented as a functioning game screen.

## Gameplay coherence candidate — 1.89.3

The featured `gameplay-v1.89.3/` images show the same trade-routes adventure and Haruka, operated by AI in the real Extension Host. Buying, moving, selling, returning, day progression, quest acceptance and image reload were exercised. Grok needed re-login, so the visible opening text is bundled data, not a fresh GM response. [Asset provenance](gameplay-v1.89.3/README.md) · [Playcheck and limits](../GAMEPLAY_PLAYCHECK.md).

## Local ComfyUI connection check — 1.89.2

`connection-playcheck-v1.89.2/{scene,character,map,location}.png` are direct captures of the real VS Code 1.136.1 Extension Development Host/Webview on 2026-09-19. The same isolated navigation fixture and Haruka are used throughout. Its opening narration is fixed test text, not a live GM reply or human-play recording. Only real UI navigation, presentation mode and scrolling were used for framing; no screenshot content was replaced.

Scene, portrait, map and location artwork were generated on the local ComfyUI server. The map demonstrates generation/adoption/display; its river/coast depiction is insufficient as accurate geography. See [settings, timings, artifacts and limits](../COMFYUI_LOCAL_PLAYCHECK.md). Earlier launch media remains separately labeled.

## Public launch refresh — 1.85.3

See [public launch media](../PUBLIC_LAUNCH_MEDIA.md) for the 75-second real-Host recording, capture conditions, editing disclosure and remaining UI discrepancy.

| Asset under `public-launch-v1.85.3/` | Source |
| --- | --- |
| `management-map.png` | Direct real Webview capture after a real Antigravity GM reply and the first confirmed purchase; conversation, world diagram and caravan together. |
| `trade-committed.jpg` | Direct recording frame after the first purchase: 11 credits, 1 wheat, stock 49. |
| `social-preview.png` | 1280 × 640 typography/CSS composition containing the unretouched management screenshot. No image generation. |
| `lorerelay-demo-75s.webm` | Edited real screen frames, 75 seconds, VP8, silent, 2 fps. Shortened waits and held frames are disclosed in the video. |
| `demo-poster.jpg` | A captioned frame from the video. |

Captured on 2026-09-08 at source `8e479d922ddf7990b0ab4a0334c59ed27fd87835`, LoreRelay 1.85.3 / VS Code 1.136.1. All game content is from the dedicated synthetic fixture. The capture harness and raw traces remain local; normal user data and authentication screens are excluded.

## Retained assets

| Asset | Source | What it demonstrates |
| --- | --- | --- |
| `hero-ui.jpg` | Existing repository illustration | A lantern-lit tavern with an AI GM. Atmosphere artwork, not an application screenshot. |
| `readme-light-v1.85.2.png` | Captured 2026-09-08, source 1.85.2 / `3da512c51fec4d433f6fb1891761161406f5c817`, real VS Code 1.136.1 Extension Development Host | Story display with the dedicated Host's Default Light Modern theme and the same saved synthetic market conversation as the dark capture. No new model request. Some dark GM cards retain weak text contrast; the screenshot is unretouched and does not establish an accessibility pass. |
| `readme-story-v1.85.2.png` | Captured 2026-09-08, source 1.85.2 / `2d7242ebbf9934f647b7fbe4f08e0a0ed31c7376`, real VS Code 1.136.1 Extension Development Host | Story display, saved narration, choices and input. The synthetic market fixture's saved Antigravity conversation was loaded into a fresh isolated workspace for presentation. This capture did not request a new model response. |
| `readme-commerce-v1.85.2.png` | Same isolated Host and date, before loading the saved conversation | Actual Action Hub opened through the Actions button. Wheat purchase estimate: price 9, credits 20 → 11, stock 48 → 47, cargo 0 → 1. These are projected values; Review/Confirm was not executed. |
| `screenshot-world-map.png` | Existing repository feature showcase, retained from before this refresh | World Map overlay on generated map artwork. Its capture date and source version were not re-established; it is not evidence of the current top-level UI layout. See [map fixture](worldmap-showcase-fixture/). |
| `worldmap-showcase-fixture/world_map.png` | Existing generated map fixture | Map artwork generated from a regional layout, shown separately from the interactive overlay. Not a screenshot or a new generation in this task. |
| `screenshot-world-map-detail.png` | Existing feature screenshot | Selected ruin with danger, region and travel/investigation entries. |
| `screenshot-logistics.png` | Existing feature screenshot | Markets, settlements and facilities linked by trade routes. A preview, not evidence of an executed world turn. |
| `screenshot-comfyui.png` | Existing feature screenshot | Generated dungeon scene displayed inside the adventure log. |
| `screenshot-party-director.png` | Existing feature screenshot | Companion speech controls and relationship choices. |
| `screenshot-lorebook.png` | Existing feature screenshot | Enabled, disabled and pinned lorebook entries. |
| `screenshot-battle-view.png` | Existing feature screenshot | Experimental combat with unit HP, gambits, movement orders and a combat log. |

The three `readme-*-v1.85.2.png` images are direct screenshots of the real Webview element via the existing local CDP/Playwright fixture tooling. Only UI navigation, the isolated Host's theme setting and scrolling were used for framing; no DOM content was replaced to fabricate controls or results. These captures use English UI text in all four READMEs, with localized alt text and captions. No personal account screens, ordinary campaigns or secrets are included. Earlier screenshots have not been re-certified against the current source; captions identify them as feature showcases.

These earlier files are kept in the repository. Existing assets are retained without binary duplication. No new image-generation request was needed.

## 2.0 screen — `screen-2.0/`

`screen-2.0/{ja,en,zh-CN,zh-TW}/{start,story,now,book,trade,genesis}.png` are the screens featured in the four READMEs, each in its own language. Captured on 2026-12-26 from source `b7645fc` in an isolated VS Code (temporary user data, extensions and workspace), through the Webview over local CDP. Only the game's buttons were pressed, and the window was sized to 1180 × 860; no content was replaced. No AI was connected: story text is what the bundled samples (`harbor-mist`, `trade-routes`) ship with, and the world preview was generated on the spot. The trade screen shows expected values before a purchase; nothing was confirmed.

## Fights and ways to play — `screen-2.2/`

`screen-2.2/{ja,en,zh-CN,zh-TW}/{fight,new}.png` were captured on 2026-12-28 from the 2.2.0 candidate (screens as at `af31b37`) in an isolated VS Code (temporary user data and workspace), at the size of the 2.0 screens. No content was replaced on the page.

- `fight.png`: a small adventure prepared for the picture. The opening text, the two foes and the techniques are ours; the moves were made with the real buttons and decided by the program. No AI was connected.
- `new.png`: "Start a new adventure" as it opens.

The 2.0 screens were compared with the 2.2.0 candidate on the same day and still show the present layout.

## Moving scenes — `scenes-2.1/`

`scenes-2.1/{ja,en,zh-CN,zh-TW}/{whisper,town}.webp` are silent, looping recordings of the real game screen, made on 2026-12-26 from source `c5c6890` (2.1.0) in an isolated VS Code (temporary user data and workspace). Frames are cropped to the game's page and scaled down; nothing in them was drawn over or replaced.

- `whisper.webp`: a small adventure prepared for the recording (its opening text is ours). Both replies are from real Grok 4.7. The player's lines were entered by a script, and the wait for each reply is shortened to about a second. The Simplified Chinese scene is the second take; in both takes Ren did not learn that the letter was lost.
- `town.webp`: a generated world whose town was renamed and given an opening text for the recording. No AI was connected to a turn. The view was turned with the mouse and switched to night with its button.

The notes above describe earlier images; the READMEs no longer show the pre-2.0 screens.
