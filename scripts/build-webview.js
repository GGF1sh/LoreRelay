/**
 * Concatenates webview modules → webview/script.js and webview/style.css
 */
const fs = require('fs');
const path = require('path');

const JS_MODULE_ORDER = [
    '00-core.js',
    '04-ui-presentation.js',
    '05-quickstart.js',
    '06-genesis-guide.js',
    '10-game-state.js',
    '20-input-audio-prep.js',
    '30-bgm-sfx.js',
    '40-dice-calc-tabs.js',
    '50-character-saga.js',
    '52-character-creator.js',
    '55-remote-play.js',
    '60-tts-quickreply-imagegen.js',
    '60a-visual-composer.js',
    '61-tts-npc.js',
    '70-game-rules.js',
    '70b-settings-page.js',
    '80-inspector.js',
    '80a-debug-trace.js',
    '80b-state-orchestrator.js',
    '80c-inspector-lanes.js',
    '80d-mod-manager.js',
    '81-lorebook.js',
    '82-memory.js',
    '82a-narrative-memory.js',
    '82b-keepsakes.js',
    '82c-relation-chart.js',
    '82d-world-lines.js',
    '82e-techniques.js',
    '82f-reply-wait.js',
    '83-director.js',
    '84-party.js',
    '84a-webview-anim.js',
    '84b-responsive-shell.js',
    '84c-story-shell.js',
    '84d-start-screen.js',
    '84e-play-style.js',
    '85-world.js',
    '85-water-navigation.js',
    '85a-cartography-assets.js',
    '85b1-logistics-layout.js',
    '85b2-logistics-route-geometry.js',
    '85b3-logistics-visual-encoding.js',
    '85b4-logistics-navigation.js',
    '85b-economy-logistics.js',
    '86-tile-overmap.js',
    '86a-settlement-render-source.js',
    '86b0-settlement-iso-geometry.js',
    '86b-settlement-isometric.js',
    '86c-settlement-diorama.js',
    '86d-structure-art.js',
    '86f-town-engine.js',
    '87-parlor-settings.js',
    '88-world-observatory.js',
    '89a-vehicle-labels.js',
    '89c-vehicle-intent-preview.js',
    '89-vehicles.js',
    '89b-mobile-base-panel.js',
    '89c1-combat-dev-tools-gate.js',
    '89d-combat-loadout.js',
    '89e-ability-workshop.js',
    '89f-combat-lab.js',
    '89-world-genesis-experience.js',
    '90-bootstrap.js'
];

const CSS_MODULE_ORDER = [
    '00-base.css',
    '10-layout-chat.css',
    '11-genesis-guide.css',
    '15-ux-polish.css',
    '16-responsive-shell.css',
    '20-quickreply-messages.css',
    '30-status-gallery.css',
    '40-bgm-audio.css',
    '50-scrollbar-themes.css',
    '60-dice-calc.css',
    '70-archive-stt-tts.css',
    '80-image-gen.css',
    '81-visual-composer.css',
    '82a-narrative-memory.css',
    '82b-keepsakes.css',
    '82c-relation-chart.css',
    '82d-world-lines.css',
    '82e-techniques.css',
    '82f-reply-wait.css',
    '85-world.css',
    '85a-cartography-assets.css',
    '85b-economy-logistics.css',
    '90-game-rules.css',
    '90-inspector.css',
    '90a-debug-trace.css',
    '90b-state-orchestrator.css',
    '90c-inspector-lanes.css',
    '90d-mod-manager.css',
    '95-character-creator.css',
    '87-parlor-settings.css',
    '88-world-observatory.css',
    '97-visual-refresh.css',
    '98-settlement-isometric.css',
    '99-settlement-diorama.css',
    '99a-world-terrain.css',
    '89-vehicles.css',
    '9a-ink-lantern.css',
    '9c-ux-playable-pass.css',
    '9b-genre-chrome.css',
    '9d-ui-presentation.css',
    '9e-story-shell.css',
    '9f-settings-page.css',
    '9g-start-screen.css'
];

// Town style kits are found by name, so adding a kit means adding one file (see 86f-town-engine.js).
// The fantasy kit comes first: it is the base the others fall back to.
const TOWN_KIT_FILES = fs.readdirSync(path.join(__dirname, '..', 'webview', 'modules'))
    .filter((name) => /^86g-town-kit-[a-z0-9-]+\.js$/.test(name))
    .sort((a, b) => Number(b.includes('fantasy')) - Number(a.includes('fantasy')) || a.localeCompare(b));
JS_MODULE_ORDER.splice(JS_MODULE_ORDER.indexOf('86f-town-engine.js') + 1, 0, ...TOWN_KIT_FILES, '86h-world-terrain.js', '86i-world-relief.js');

const webviewDir = path.join(__dirname, '..', 'webview');
const abilityFixtureSource = path.join(__dirname, '..', 'test', 'fixtures', 'combat-abilities', 'v1-reference-abilities.json');
const abilityFixtureDestination = path.join(__dirname, '..', 'resources', 'combat-abilities', 'v1-reference-abilities.json');
const jsModulesDir = path.join(webviewDir, 'modules');
const cssModulesDir = path.join(webviewDir, 'styles');
const vendorDir = path.join(webviewDir, 'vendor');

function buildBundle(moduleOrder, modulesDir, outPath, headerLines, ext) {
    // Always emit LF-only text so Windows compile does not dirty tracked bundles
    // with CRLF-only diffs against the committed LF blobs (Current Lane allowDirty=false).
    let out = headerLines.join('\n') + '\n';
    for (const file of moduleOrder) {
        const p = path.join(modulesDir, file);
        if (!fs.existsSync(p)) {
            console.error(`Missing ${ext} module:`, p);
            process.exit(1);
        }
        const body = fs.readFileSync(p, 'utf-8').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trimEnd();
        out += `\n/* --- ${file} --- */\n`;
        out += body + '\n';
    }
    out = out.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    fs.writeFileSync(outPath, out, 'utf-8');
    console.log(`Built ${path.basename(outPath)} (${out.split('\n').length} lines) from ${moduleOrder.length} modules`);
}

// Settlement Diorama (M5b): Three.js stays in webview/vendor/three.min.js and is
// lazy-loaded by 86c-settlement-diorama.js when Diorama mode is first used.
// Default-OFF users never pay the parse cost. No CDN.
const threeMinPath = path.join(vendorDir, 'three.min.js');
const jsHeaderLines = [
    '// AUTO-GENERATED from webview/modules/*.js — run: npm run build:webview',
    '// @ts-nocheck',
    '// LoreRelay - Webview Script',
    ''
];
if (!fs.existsSync(threeMinPath)) {
    console.warn(`WARNING: three.min.js not found at ${threeMinPath}. Settlement Diorama (M5b) will show its unavailable-fallback state.`);
}

buildBundle(
    JS_MODULE_ORDER,
    jsModulesDir,
    path.join(webviewDir, 'script.js'),
    jsHeaderLines,
    'js'
);

// The workshop's built-in fixtures are authoring data, not test-only input.
// Copy them into the packaged resources directory as part of the normal build.
if (fs.existsSync(abilityFixtureSource)) {
    fs.mkdirSync(path.dirname(abilityFixtureDestination), { recursive: true });
    fs.copyFileSync(abilityFixtureSource, abilityFixtureDestination);
}

buildBundle(
    CSS_MODULE_ORDER,
    cssModulesDir,
    path.join(webviewDir, 'style.css'),
    [
        '/* AUTO-GENERATED from webview/styles/*.css — run: npm run build:webview */',
        '/* LoreRelay - UI (Glassmorphism Dark Theme) */',
        ''
    ],
    'css'
);

// Copy vendor scripts
if (!fs.existsSync(vendorDir)) {
    fs.mkdirSync(vendorDir);
}

const mermaidSrc = path.join(__dirname, '..', 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
const mermaidDest = path.join(vendorDir, 'mermaid.min.js');
if (fs.existsSync(mermaidSrc)) {
    fs.copyFileSync(mermaidSrc, mermaidDest);
    console.log(`Copied mermaid.min.js to webview/vendor/`);
} else {
    console.warn(`WARNING: mermaid.min.js not found at ${mermaidSrc}. Did you run npm install?`);
}
