#!/usr/bin/env node
'use strict';

/**
 * Opens the settlement 3D view in a separate VS Code that shares nothing with your own:
 * the world is copied to a temporary folder, with its own user data and extensions folders.
 *
 *   node scripts/preview_settlement_town.js <world folder>             look around, then close the window
 *   node scripts/preview_settlement_town.js <world folder> --measure   print weights, save pictures, close
 *
 * --view <file.json>   also show this SettlementViewSnapshot (a town that is not in the world)
 * --shots <folder>     where --measure saves its pictures (default: the temporary folder)
 * --kits a,b           which kits --measure draws (default: all)
 * --map                the world map (painted 2D and 3D) instead of the settlement
 * --discovered a,b     with --map: only these regions are discovered
 * VS Code is taken from LORERELAY_QA_VSCODE or the usual Windows install path.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const world = args[0];
const measure = args.includes('--measure');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function knownTownKits() {
    return fs.readdirSync(path.join(ROOT, 'webview', 'modules'))
        .filter((name) => /^86g-town-kit-[a-z0-9-]+\.js$/.test(name))
        .map((name) => name.slice('86g-town-kit-'.length, -3));
}

/** Kit ids for --measure. Checked against the kit files before VS Code is launched. */
function kitsToMeasure() {
    const known = knownTownKits();
    const chosen = (option('--kits') === undefined ? knownTownKits().join(',') : option('--kits'))
        .split(',').map((id) => id.trim()).filter(Boolean);
    const bad = chosen.filter((id) => !known.includes(id));
    if (!chosen.length || bad.length) {
        throw new Error(`Unknown town kit: ${bad.join(', ') || '(empty)'}. Known kits: ${known.join(', ')}.`);
    }
    return chosen;
}

class Cdp {
    static async open(url) {
        const cdp = new Cdp();
        cdp.ws = new WebSocket(url);
        cdp.pending = new Map();
        cdp.contexts = new Map();
        cdp.next = 1;
        await new Promise((resolve, reject) => { cdp.ws.onopen = resolve; cdp.ws.onerror = () => reject(new Error('CDP connection failed')); });
        cdp.ws.onmessage = ({ data }) => {
            const message = JSON.parse(data);
            if (message.id) { cdp.pending.get(message.id)?.(message); cdp.pending.delete(message.id); return; }
            if (message.method === 'Runtime.executionContextCreated') { cdp.contexts.set(message.params.context.id, true); }
            if (message.method === 'Runtime.executionContextDestroyed') { cdp.contexts.delete(message.params.executionContextId); }
        };
        await cdp.send('Runtime.enable');
        return cdp;
    }
    send(method, params = {}) {
        const id = this.next++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }
    async eval(expression, contextId) {
        const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...(contextId ? { contextId } : {}) });
        if (r.exceptionDetails) { throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); }
        return r.result.value;
    }
}

async function waitFor(what, ms, probe) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        const value = await probe().catch(() => undefined);
        if (value) { return value; }
        await sleep(250);
    }
    throw new Error(`Timed out waiting for ${what}`);
}

/** Runs inside the Webview: cost of one view, drawn by the page's own code. */
function measureView(prefs) {
    Object.assign(_townPrefs, prefs);
    const snapshot = getDioramaSnapshot();
    const finish = () => { const gl = _dioramaThree.renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); };
    const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const round = (n) => Math.round(n * 100) / 100;
    if (!_dioramaThree) { renderSettlementDioramaScene(snapshot); }
    stopTownAnimation();
    clearSettlementDioramaScene();
    const info = _dioramaThree.renderer.info;
    info.autoReset = false;
    info.reset();
    let t = performance.now();
    ensureSettlementDioramaScene(snapshot);
    const build = performance.now() - t;
    t = performance.now();
    updateDioramaCameraPosition();
    renderDioramaOnce();
    finish();
    const firstDraw = performance.now() - t;
    const first = { calls: info.render.calls, triangles: info.render.triangles };
    stopTownAnimation();
    stopDioramaWaterAnimation();
    const frames = [];
    let steady;
    for (let i = 0; i < 60; i++) {
        info.reset();
        t = performance.now();
        if (_dioramaThree.town) { _dioramaThree.town.animate(i / 30); }
        renderDioramaOnce();
        finish();
        frames.push(performance.now() - t);
        steady = { calls: info.render.calls, triangles: info.render.triangles };
    }
    info.autoReset = true;
    const canvas = document.getElementById('world-diorama-canvas');
    const result = {
        view: _dioramaThree.town ? _lastDioramaViewKey.split(':')[1] : 'box', time: prefs.time || 'day',
        canvas: `${canvas.width}x${canvas.height}`, buildMs: round(build), firstDrawMs: round(firstDraw),
        frameMs: round(median(frames)), worstFrameMs: round(Math.max(...frames)),
        calls: steady.calls, triangles: steady.triangles, firstDrawTriangles: first.triangles,
        warnings: _dioramaThree.town ? _dioramaThree.town.warnings : [],
    };
    renderSettlementDiorama();
    return result;
}

/** Runs inside the Webview: cost of one look of the world map. */
async function measureWorldMap(style, prefs) {
    Object.assign(_townPrefs, prefs);
    const round = (n) => Math.round(n * 100) / 100;
    setWorldMapStyle('glyph');
    _paintedBase = null;
    await loadThreeJsLazy();
    let t = performance.now();
    setWorldMapStyle(style);
    const result = { style, kit: worldMapKit(_tileOvermapMsg).id, time: prefs.time, buildMs: round(performance.now() - t) };
    if (style === 'relief') {
        stopReliefMotion();
        const gl = _relief.renderer.getContext();
        const frames = [];
        for (let i = 0; i < 40; i++) {
            t = performance.now();
            _relief.model.animate(i / 30);
            renderRelief();
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
            frames.push(performance.now() - t);
        }
        frames.sort((a, b) => a - b);
        Object.assign(result, { frameMs: round(frames[20]), worstMs: round(frames[39]), calls: _relief.renderer.info.render.calls, triangles: _relief.renderer.info.render.triangles, warnings: _relief.model.warnings.length });
        // Pointing at the foot of each known place must find that place.
        const rect = document.getElementById('world-relief-canvas').getBoundingClientRect();
        const known = _relief.model.places.filter((p) => !p.rumored);
        const found = known.filter((p) => {
            const v = new THREE.Vector3(p.x, _relief.model.ground(p.x, p.y), p.y).project(_relief.camera);
            const hit = pickRelief(rect.left + (v.x + 1) / 2 * rect.width, rect.top + (1 - v.y) / 2 * rect.height);
            return hit && describeWorldPoint(_tileOvermapMsg, hit.x, hit.y).placeId === p.id;
        });
        result.found = `${found.length}/${known.length}`;
        startReliefMotion();
    }
    return result;
}

async function main() {
    if (!world || !fs.existsSync(path.join(world, 'game_rules.json'))) {
        throw new Error('Give a LoreRelay world folder (one with game_rules.json).');
    }
    const kits = (measure || args.includes('--kits')) ? kitsToMeasure() : null;
    const code = process.env.LORERELAY_QA_VSCODE || path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe');
    if (!fs.existsSync(code)) { throw new Error(`VS Code not found: ${code}`); }

    const own = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'lorerelay-town-'));
    const workspace = path.join(own, 'world');
    fs.cpSync(world, workspace, { recursive: true, filter: (from) => path.basename(from) !== '.git' });
    const rulesPath = path.join(workspace, 'game_rules.json');
    const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    fs.writeFileSync(rulesPath, JSON.stringify({ ...rules, enableSettlementMode: true, enableSettlementDiorama: true }, null, 2));
    if (option('--discovered')) {
        const statePath = path.join(workspace, 'game_state.json');
        const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        state.world.discoveredRegionIds = option('--discovered').split(',');
        fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
    }
    fs.mkdirSync(path.join(own, 'user', 'User'), { recursive: true });
    fs.writeFileSync(path.join(own, 'user', 'User', 'settings.json'), JSON.stringify({
        'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoUpdate': false,
        'workbench.startupEditor': 'none', 'security.workspace.trust.enabled': false,
        'workbench.secondarySideBar.defaultVisibility': 'hidden', 'chat.disableAIFeatures': true,
    }));
    const port = 9400 + Math.floor(Math.random() * 400);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE' && !k.startsWith('VSCODE_')));
    const host = spawn(code, [
        workspace, `--extensionDevelopmentPath=${ROOT}`, `--user-data-dir=${path.join(own, 'user')}`,
        `--shared-data-dir=${path.join(own, 'shared')}`, `--extensions-dir=${path.join(own, 'extensions')}`,
        '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', `--remote-debugging-port=${port}`,
    ], { stdio: 'ignore', env });
    console.log(`Temporary folder: ${own}`);

    const targets = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = await waitFor('VS Code', 60000, async () => (await targets()).find((t) => t.type === 'page' && t.url.includes('workbench')));
    const workbench = await Cdp.open(page.webSocketDebuggerUrl);
    await waitFor('the workbench', 60000, () => workbench.eval("Boolean(document.querySelector('.monaco-workbench .statusbar-item'))"));
    const press = async (key, vk) => {
        for (const type of ['keyDown', 'keyUp']) { await workbench.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: vk }); }
    };
    const isWebview = (t) => t.url.startsWith('vscode-webview://') && t.webSocketDebuggerUrl;
    const findUi = async () => {
        for (const target of (await targets()).filter(isWebview)) {
            const cdp = await Cdp.open(target.webSocketDebuggerUrl);
            await sleep(200);
            for (const contextId of cdp.contexts.keys()) {
                const ready = await cdp.eval("typeof _townPrefs === 'object' && Boolean(_dioramaWorldMsg && _dioramaWorldMsg.settlementDiorama)", contextId).catch(() => false);
                if (ready) { return { cdp, contextId }; }
            }
            cdp.ws.close();
        }
        return undefined;
    };
    let ui;
    for (let attempt = 0; attempt < 4 && !ui; attempt++) {
        if (!(await targets()).some(isWebview)) {
            await press('Escape', 27);
            await press('F1', 112);
            await sleep(700);
            await workbench.send('Input.insertText', { text: 'LoreRelay: Open Game UI' });
            await sleep(900);
            await press('Enter', 13);
        }
        ui = await waitFor('the game UI', 15000, findUi).catch(() => undefined);
    }
    if (!ui) { throw new Error('The game UI did not open with a settlement.'); }
    const run = (expression) => ui.cdp.eval(expression, ui.contextId);

    const show = async (view) => {
        await run("if (document.body.classList.contains('start-open')) { resumeCurrentSession(); } activateStatusPane('pane-world', true); document.getElementById('world-map-details').open = true;");
        if (view) {
            const { buildSettlementDioramaSnapshot } = require(path.join(ROOT, 'out', 'settlementDioramaCore.js'));
            const diorama = buildSettlementDioramaSnapshot({ view, options: { theme: 'fantasy', includeLabels: true, includeTown: true } });
            // The host keeps sending its own settlement, so replace what the 3D view reads.
            await run(`window.__previewTown = ${JSON.stringify(diorama)}; getDioramaSnapshot = () => window.__previewTown; undefined`);
        }
        const three = await run(`(async () => {
            setWorldMapMode('diorama', { persist: false });
            const t = performance.now(); await loadThreeJsLazy(); const ms = performance.now() - t;
            renderSettlementDiorama(); await new Promise((r) => setTimeout(r, 600));
            document.getElementById('world-diorama').scrollIntoView({ block: 'start' });
            return Math.round(ms);
        })()`);
        return three;
    };
    if (args.includes('--map')) {
        await run("if (document.body.classList.contains('start-open')) { resumeCurrentSession(); } activateStatusPane('pane-world', true); document.getElementById('world-map-details').open = true; setWorldMapMode('tile', { persist: false });");
        await sleep(800);
        await run("setWorldMapStyle('relief'); document.getElementById('world-overmap').scrollIntoView({ block: 'start' })");
        if (!measure) {
            console.log('Ready. Close the VS Code window when you are done.');
            await new Promise((resolve) => { workbench.ws.onclose = resolve; });
            return;
        }
        const shots = option('--shots') || own;
        fs.mkdirSync(shots, { recursive: true });
        const shot = async (name) => {
            await sleep(900);
            const { data } = await workbench.send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
        };
        const rows = [];
        const look = async (style, prefs, name) => {
            await run('setWorldMapExpanded(false)');
            rows.push(await run(`(${measureWorldMap})(${JSON.stringify(style)}, ${JSON.stringify(prefs)})`));
            await run(`setWorldMapExpanded(${style !== 'glyph'})`);
            await run("document.getElementById('world-overmap').scrollIntoView({ block: 'start' })");
            await sleep(300);
            await run(`(() => { const c = document.getElementById(${JSON.stringify(style === 'relief' ? 'world-relief-canvas' : 'world-overmap-canvas')}); const r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + r.width * 0.56, clientY: r.top + r.height * 0.27 })); })()`);
            await shot(name);
        };
        await look('glyph', { kit: 'auto', time: 'day' }, 'map-glyph');
        for (const kit of kits) {
            await look('painted', { kit, time: 'day' }, `map-2d-${kit}`);
            await look('relief', { kit, time: 'day' }, `map-3d-${kit}-day`);
            await look('relief', { kit, time: 'night' }, `map-3d-${kit}-night`);
        }
        await run('setWorldMapExpanded(false)');
        for (const style of ['painted', 'relief']) {
            await run(`setWorldMapStyle('${style}'); document.getElementById('world-overmap').scrollIntoView({ block: 'start' })`);
            await shot(`map-pane-${style}`);
        }
        console.table(rows);
        const fallback = await run("(() => { closeWorldRelief(); _reliefFailed = true; drawTileOvermap(); return document.getElementById('world-relief').classList.contains('hidden') && document.getElementById('world-overmap-canvas').style.display !== 'none' && Boolean(_paintedBase); })()");
        console.log(`Without WebGL the painted map is shown: ${fallback}`);
        await workbench.send('Browser.close').catch(() => {});
        if (host.exitCode === null) { await Promise.race([new Promise((resolve) => host.once('exit', resolve)), sleep(8000)]); }
        return;
    }
    const extra = option('--view') ? JSON.parse(fs.readFileSync(option('--view'), 'utf8')) : undefined;
    const threeMs = await show(extra);

    if (!measure) {
        await run("document.getElementById('world-diorama-view-town').click()");
        console.log('Ready. Close the VS Code window when you are done.');
        await new Promise((resolve) => { workbench.ws.onclose = resolve; });
        return;
    }

    const shots = option('--shots') || own;
    fs.mkdirSync(shots, { recursive: true });
    const gpu = await run(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })()`);
    console.log(`GPU: ${gpu}\nThree.js load and first box view: ${threeMs} ms`);
    const shot = async (name) => {
        await sleep(500);
        const { data } = await workbench.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
    };
    for (const expanded of [false, true]) {
        await run(`setDioramaExpanded(${expanded})`);
        const rows = [];
        const prefsList = [{ view: 'box' }];
        for (const kit of kits) { prefsList.push({ view: 'town', kit, time: 'day' }, { view: 'town', kit, time: 'night' }); }
        for (const prefs of prefsList) {
            const row = await run(`(${measureView})(${JSON.stringify(prefs)})`);
            rows.push(row);
            if (expanded) { await shot(prefs.kit ? `vscode-${prefs.kit}-${prefs.time}` : `vscode-box-${row.time}`); }
        }
        console.log(JSON.stringify({ expanded, settlement: await run('getDioramaSnapshot().settlementId') }));
        console.table(rows);
    }
    await shot('vscode-last');
    await run('setDioramaExpanded(false)');
    await shot('vscode-pane');
    const drawn = await run(`(async () => { const r = _dioramaThree.renderer; const real = r.render; let n = 0; r.render = function (...a) { n++; return real.apply(this, a); }; await new Promise((x) => setTimeout(x, 2000)); r.render = real; return n / 2; })()`);
    console.log(`Animation: ${drawn} pictures per second`);
    await workbench.send('Browser.close').catch(() => {});
    if (host.exitCode === null) { await Promise.race([new Promise((resolve) => host.once('exit', resolve)), sleep(8000)]); }
}

main().then(() => process.exit(0), (error) => { console.error(error.stack || String(error)); process.exit(1); });
