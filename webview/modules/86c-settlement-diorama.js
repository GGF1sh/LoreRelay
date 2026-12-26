/* global document, window, vscode, THREE */

// ---------------------------------------------------------------------------
// Settlement low-poly diorama (M5b) — read-only Three.js renderer.
// Consumes ONLY msg.settlementDiorama (M5a SettlementDioramaSnapshot). Never
// reads settlement_state.json / settlement_layout.json / raw settlementView.
// Read-only: no turn ledger writes, no GM chat draft insertion in this pass.
// ---------------------------------------------------------------------------

let _dioramaWorldMsg = null;
let _dioramaControlsReady = false;
let _dioramaAvailable = null; // cached THREE/WebGL capability check
let _dioramaThreeLoadPromise = null;
let _dioramaThree = null; // { renderer, scene, camera, group, hitMeshes: [] }
let _dioramaOrbit = { yaw: 45, pitch: 35, distance: 16 };
let _dioramaTarget = { x: 0, y: 0, z: 0 };
let _dioramaDrag = null;
let _dioramaDidDrag = false;
let _lastDioramaSettlementId = null;
let _lastDioramaLayerId = null;
let _lastDioramaRevision = null;
let _dioramaSelected = null;
let _dioramaResizeQueued = false;

// Town view: kit-drawn town from snapshot.town, see 86f-town-engine.js. The box view is the fallback, and
// a choice (kept in this Webview only) for places that have their own settlement files.
const TOWN_VIEW_PREFS_KEY = 'lorerelay.townView';
const TOWN_VIEW_FOV = 30;
const TOWN_FRAME_MS = 33;
let _townPrefs = loadTownViewPrefs();
let _lastDioramaViewKey = null;
let _townFailedKey = null; // view key that threw: shown as boxes until something changes
let _townAnimHandle = null;
let _townLastFrame = 0;

function loadTownViewPrefs() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(TOWN_VIEW_PREFS_KEY) || 'null'); } catch { /* private mode or bad value */ }
    return {
        view: saved?.view === 'box' ? 'box' : 'town',
        kit: typeof saved?.kit === 'string' ? saved.kit : 'auto',
        time: saved?.time === 'night' ? 'night' : 'day',
    };
}

function saveTownViewPrefs(change) {
    Object.assign(_townPrefs, change);
    try { localStorage.setItem(TOWN_VIEW_PREFS_KEY, JSON.stringify(_townPrefs)); } catch { /* ignore */ }
}

/** A town worked out from the world map has nothing the boxes would show better. */
function isMapTown() {
    return _dioramaWorldMsg?.townView?.source === 'map' && getDioramaSnapshot() === _dioramaWorldMsg.settlementDiorama;
}

function wantsTownView() {
    return _townPrefs.view === 'town' || isMapTown();
}

/** Identity of what should be on screen: 'box', or the town plan plus its kit. */
function resolveDioramaViewKey(snapshot) {
    if (!wantsTownView() || !snapshot?.town || typeof buildTownScene !== 'function') { return 'box'; }
    const kit = resolveTownKit(_townPrefs.kit, snapshot.palette?.theme);
    if (!kit) { return 'box'; }
    const key = `town:${kit.id}:${snapshot.settlementId}:${snapshot.town.revision}`;
    return key === _townFailedKey ? 'box' : key;
}

function setTownTime(t) {
    t.town.setTime(_townPrefs.time);
    t.townTime = _townPrefs.time;
    t.renderer.shadowMap.needsUpdate = true;
}

function townCanvasOnScreen(canvas) {
    if (!canvas || !canvas.clientWidth) { return false; }
    // A folded <details> keeps its layout size in Chromium, so the width alone does not tell.
    if (typeof canvas.checkVisibility === 'function' && !canvas.checkVisibility()) { return false; }
    const rect = canvas.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
}

function stopTownAnimation() {
    if (_townAnimHandle !== null) { cancelAnimationFrame(_townAnimHandle); _townAnimHandle = null; }
}

function townAnimTick(now) {
    _townAnimHandle = null;
    const town = _dioramaThree?.town;
    const canvas = document.getElementById('world-diorama-canvas');
    if (!town || !canvas?.clientWidth || (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama')) { return; }
    if (now - _townLastFrame >= TOWN_FRAME_MS && townCanvasOnScreen(canvas)) {
        _townLastFrame = now;
        town.animate(now / 1000);
        renderDioramaOnce();
    }
    _townAnimHandle = requestAnimationFrame(townAnimTick);
}

function startTownAnimation() {
    if (_townAnimHandle === null && _dioramaThree?.town?.hasMotion && !dioramaPrefersReducedMotion()) {
        _townAnimHandle = requestAnimationFrame(townAnimTick);
    }
}

/** Builds the kit-drawn town into the shared renderer. False = use the box view. */
function showTownScene(snapshot) {
    const t = _dioramaThree;
    const kit = resolveTownKit(_townPrefs.kit, snapshot.palette?.theme);
    try {
        const town = buildTownScene(snapshot.town, kit, { time: _townPrefs.time });
        town.camera = new THREE.PerspectiveCamera(TOWN_VIEW_FOV, t.camera.aspect, 1, 400);
        t.town = town;
        t.townTime = _townPrefs.time;
        t.hitMeshes = town.hitMeshes;
        // The town stands still apart from sea and smoke, so its shadows are drawn once.
        t.renderer.shadowMap.autoUpdate = false;
        t.renderer.shadowMap.needsUpdate = true;
        t.renderer.compile(town.scene, town.camera);
        if (town.warnings.length) { console.warn('[LoreRelay Town] shapes replaced:', town.warnings.slice(0, 5)); }
        return true;
    } catch (error) {
        reportDioramaLoaderError('Town view failed; showing the box view.', error);
        t.town = null;
        return false;
    }
}

function syncTownViewControls(snapshot) {
    const wanted = wantsTownView();
    const choice = !isMapTown();
    const failed = Boolean(wanted && snapshot?.town && _townFailedKey);
    for (const [id, on] of [['world-diorama-view-box', !wanted], ['world-diorama-view-town', wanted]]) {
        const btn = document.getElementById(id);
        if (btn) { btn.classList.toggle('hidden', !choice); btn.classList.toggle('is-active', on); btn.setAttribute('aria-pressed', String(on)); }
    }
    document.getElementById('world-diorama-town-controls')?.classList.toggle('hidden', !wanted);
    const select = document.getElementById('world-diorama-kit');
    if (select && typeof TOWN_KITS !== 'undefined') {
        const auto = document.createElement('option');
        auto.value = 'auto';
        auto.textContent = T('webview.world.dioramaKitAuto');
        select.replaceChildren(auto, ...TOWN_KITS.map((kit) => {
            const option = document.createElement('option');
            option.value = kit.id;
            option.textContent = kit.names[currentLocale] || kit.names.en;
            return option;
        }));
        select.value = getTownKit(_townPrefs.kit) ? _townPrefs.kit : 'auto';
    }
    const time = document.getElementById('world-diorama-time');
    if (time) {
        time.textContent = _townPrefs.time === 'night' ? T('webview.world.dioramaTimeNight') : T('webview.world.dioramaTimeDay');
        time.setAttribute('aria-pressed', String(_townPrefs.time === 'night'));
    }
    const note = document.getElementById('world-diorama-town-note');
    if (note) {
        const missing = wanted && snapshot && !snapshot.town;
        note.classList.toggle('hidden', !failed && !missing);
        note.textContent = failed ? T('webview.world.dioramaTownFailed') : missing ? T('webview.world.dioramaTownNotHere') : '';
    }
}

function isDioramaExpanded() {
    return document.getElementById('world-diorama')?.classList.contains('is-expanded') === true;
}

/** Fills the Webview with the diorama panel. The top layer is needed: the pane's blur traps position:fixed. */
function setDioramaExpanded(on) {
    const panel = document.getElementById('world-diorama');
    if (!panel || typeof panel.showPopover !== 'function' || isDioramaExpanded() === on) { return; }
    panel.classList.toggle('is-expanded', on);
    if (on) {
        panel.setAttribute('popover', 'manual');
        panel.showPopover();
    } else {
        panel.hidePopover();
        panel.removeAttribute('popover');
    }
    const btn = document.getElementById('world-diorama-expand');
    if (btn) {
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = on ? T('webview.world.dioramaCollapse') : T('webview.world.dioramaExpand');
    }
    const snapshot = getDioramaSnapshot();
    if (!_dioramaThree || !snapshot) { return; }
    resizeSettlementDiorama({ render: false });
    fitSettlementDioramaToSnapshot(snapshot);
}

function getActiveDioramaCamera(snapshot) {
    const t = _dioramaThree;
    return t?.town ? t.town.frame(t.town.camera.aspect, TOWN_VIEW_FOV) : snapshot?.camera;
}

const DIORAMA_MATERIAL_COLOR = {
    stone: 0x8a8a90,
    wood: 0xa8794a,
    metal: 0x8090a8,
    cloth: 0xd8b060,
    water: 0x3a78b0,
    ruins: 0x707070,
    hazard: 0xc04030,
    light: 0xffe27a,
    neutral: 0x6a7280,
};

// Graphics Upgrade Track 2 — per-material PBR finish (metalness/roughness) so blocks/markers
// read as distinct surfaces under the directional light instead of one flat matte color.
// 'light'/'hazard' get a faint emissive glow so residents/incidents read as light sources
// even before the viewer notices the shadow. Display-only; no schema/payload change.
const DIORAMA_MATERIAL_FINISH = {
    stone: { metalness: 0.05, roughness: 0.9 },
    wood: { metalness: 0.0, roughness: 0.85 },
    metal: { metalness: 0.65, roughness: 0.35 },
    cloth: { metalness: 0.0, roughness: 0.95 },
    water: { metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.88 },
    ruins: { metalness: 0.05, roughness: 0.95 },
    hazard: { metalness: 0.0, roughness: 0.7, emissiveIntensity: 0.3 },
    light: { metalness: 0.0, roughness: 0.4, emissiveIntensity: 0.85 },
    neutral: { metalness: 0.05, roughness: 0.8 },
};

// Genre-linked lighting profile, keyed by the diorama snapshot's own `palette.theme`
// (already resolved server-side from the world genre — see `resolveDioramaThemeFromOvermap()`
// in src/settlementDioramaBridge.ts). No payload change: only client-side lighting tuning.
const DIORAMA_THEME_LIGHTING = {
    default: { dirIntensity: 0.75, ambientIntensity: 0.7, elevation: 55, azimuth: 35 },
    fantasy: { dirIntensity: 0.85, ambientIntensity: 0.7, elevation: 50, azimuth: 40 },
    postapoc: { dirIntensity: 0.7, ambientIntensity: 0.6, elevation: 40, azimuth: 30 },
    industrial: { dirIntensity: 0.6, ambientIntensity: 0.55, elevation: 60, azimuth: -20 },
    eastern: { dirIntensity: 0.9, ambientIntensity: 0.65, elevation: 45, azimuth: 55 },
    chinese: { dirIntensity: 0.95, ambientIntensity: 0.6, elevation: 40, azimuth: 50 },
    cyberpunk: { dirIntensity: 0.6, ambientIntensity: 0.55, elevation: 60, azimuth: -20 },
    gothic: { dirIntensity: 0.85, ambientIntensity: 0.7, elevation: 50, azimuth: 40 },
    zombie: { dirIntensity: 0.35, ambientIntensity: 0.45, elevation: 20, azimuth: 15 },
    horror: { dirIntensity: 0.35, ambientIntensity: 0.45, elevation: 20, azimuth: 15 },
    scifi: { dirIntensity: 0.7, ambientIntensity: 0.6, elevation: 65, azimuth: -35 },
};

const DIORAMA_MARKER_SHAPE = {
    resident: 'cone',
    visitor: 'cone',
    merchant: 'cone',
    player: 'cone',
    incident: 'cylinder',
    stock_low: 'cylinder',
    project: 'box',
    structure_note: 'box',
};

const DIORAMA_BOX_EXPOSURE = 1.2;
const DIORAMA_PITCH_MIN = 8;
const DIORAMA_PITCH_MAX = 82;
const DIORAMA_DRAG_YAW_SENSITIVITY = 0.35;
const DIORAMA_DRAG_PITCH_SENSITIVITY = 0.3;
const DIORAMA_WHEEL_STEP_RATIO = 0.08;
const DIORAMA_HIT_RADIUS_PX = 3; // NDC-space hint only; raycaster does exact hit testing.

function dioramaPrefersReducedMotion() {
    try {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

function detectWebglSupport() {
    try {
        const canvas = document.createElement('canvas');
        const webgl2 = window.WebGL2RenderingContext && canvas.getContext('webgl2');
        const webgl = window.WebGLRenderingContext
            && (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
        return !!(webgl2 || webgl);
    } catch {
        return false;
    }
}

function resolveThreeScriptUri() {
    if (typeof window !== 'undefined' && window.__LR_THREE_SCRIPT_URI__) {
        return window.__LR_THREE_SCRIPT_URI__;
    }
    return null;
}

function resolveWebviewScriptNonce() {
    if (typeof window !== 'undefined' && window.__LR_SCRIPT_NONCE__) {
        return window.__LR_SCRIPT_NONCE__;
    }
    return null;
}

function reportDioramaLoaderError(message, detail) {
    if (typeof console === 'undefined' || typeof console.error !== 'function') { return; }
    if (detail) {
        console.error(`[LoreRelay Diorama] ${message}`, detail);
    } else {
        console.error(`[LoreRelay Diorama] ${message}`);
    }
}

function isThreeAvailable() {
    if (_dioramaAvailable !== null) { return _dioramaAvailable; }
    const hasThree = typeof THREE !== 'undefined' && typeof THREE.Scene === 'function';
    _dioramaAvailable = hasThree && detectWebglSupport();
    return _dioramaAvailable;
}

/** Lazy-load vendor/three.min.js only when Diorama mode is actually used. */
function loadThreeJsLazy() {
    if (isThreeAvailable()) { return Promise.resolve(true); }
    const uri = resolveThreeScriptUri();
    if (!uri) {
        reportDioramaLoaderError('Packaged Three.js Webview URI is missing.');
        return Promise.resolve(false);
    }
    if (_dioramaThreeLoadPromise) { return _dioramaThreeLoadPromise; }
    _dioramaThreeLoadPromise = new Promise((resolve) => {
        const script = document.createElement('script');
        const nonce = resolveWebviewScriptNonce();
        if (nonce) { script.nonce = nonce; }
        script.src = uri;
        script.async = true;
        script.onload = () => {
            _dioramaAvailable = null;
            const ok = isThreeAvailable();
            if (!ok) {
                reportDioramaLoaderError('Packaged Three.js loaded, but THREE/WebGL is unavailable.', {
                    three: typeof THREE !== 'undefined',
                    webgl: detectWebglSupport(),
                });
            }
            resolve(ok);
        };
        script.onerror = (error) => {
            reportDioramaLoaderError('Failed to load packaged Three.js.', error);
            resolve(false);
        };
        try {
            document.head.appendChild(script);
        } catch (error) {
            reportDioramaLoaderError('Failed to append packaged Three.js script.', error);
            resolve(false);
        }
    });
    return _dioramaThreeLoadPromise;
}

function getMobileBaseInteriorDiorama(msg) {
    if (!msg || msg.enableMobileBaseSystem !== true) { return null; }
    const interior = msg.mobileBaseInterior;
    if (!interior || interior.interiorBlocked) { return null; }
    return interior;
}

function getDioramaSnapshot() {
    const msg = _dioramaWorldMsg;
    // SETTLEMENT-VIEW-SOURCE-001: same logical source as 2D settlement view.
    if (typeof getSelectedSettlementDiorama === 'function') {
        return getSelectedSettlementDiorama(msg);
    }
    return msg && msg.settlementDiorama ? msg.settlementDiorama : null;
}

function escapeDioramaHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// --- Coordinate mapping: snapshot uses (x, y=plane, z=height); Three.js scene is Y-up. ---
function toSceneVec(x, y, z) {
    return new THREE.Vector3(x, z, y);
}

function resolveDioramaMaterialColor(material) {
    return DIORAMA_MATERIAL_COLOR[material] !== undefined
        ? DIORAMA_MATERIAL_COLOR[material]
        : DIORAMA_MATERIAL_COLOR.neutral;
}

/** Builds a PBR material for a closed `SettlementDioramaMaterial` key (Track 2 finish differentiation). */
function buildDioramaMaterial(materialKey) {
    const color = resolveDioramaMaterialColor(materialKey);
    const finish = DIORAMA_MATERIAL_FINISH[materialKey] || DIORAMA_MATERIAL_FINISH.neutral;
    const opts = { color, metalness: finish.metalness, roughness: finish.roughness };
    if (finish.transparent) {
        opts.transparent = true;
        opts.opacity = finish.opacity ?? 1;
    }
    if (finish.emissiveIntensity) {
        opts.emissive = color;
        opts.emissiveIntensity = finish.emissiveIntensity;
    }
    return new THREE.MeshStandardMaterial(opts);
}

function buildGroundMaterial(hexColorString) {
    const color = parseInt(String(hexColorString).replace('#', ''), 16) || 0x3d4a3d;
    return new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 1 });
}

/** Unit light direction from elevation/azimuth degrees (Track 2 genre lighting profiles). */
function dioramaLightDirection(elevationDeg, azimuthDeg) {
    const el = (elevationDeg * Math.PI) / 180;
    const az = (azimuthDeg * Math.PI) / 180;
    return {
        x: Math.cos(el) * Math.sin(az),
        y: Math.sin(el),
        z: Math.cos(el) * Math.cos(az),
    };
}

/**
 * Applies shadow-camera framing, genre-tinted directional light, ambient intensity, and
 * scene fog for the current snapshot's bounds/palette. Called on both initial scene build
 * and content rebuild (bounds/theme can differ between settlements/layers).
 */
function configureDioramaLighting(t, snapshot) {
    const { width, depth, height } = snapshot.bounds;
    const maxDim = Math.max(width, depth, height, 4);
    const profile = DIORAMA_THEME_LIGHTING[snapshot.palette.theme] || DIORAMA_THEME_LIGHTING.default;
    const targetX = width / 2;
    const targetZ = depth / 2;

    const dir = dioramaLightDirection(profile.elevation, profile.azimuth);
    t.dirLight.position.set(targetX + dir.x * maxDim, dir.y * maxDim, targetZ + dir.z * maxDim);
    t.dirLight.target.position.set(targetX, 0, targetZ);
    t.dirLight.color = new THREE.Color(snapshot.palette.accent || '#ffffff');
    t.dirLight.intensity = profile.dirIntensity;

    const shadowCam = t.dirLight.shadow.camera;
    shadowCam.left = -maxDim;
    shadowCam.right = maxDim;
    shadowCam.top = maxDim;
    shadowCam.bottom = -maxDim;
    shadowCam.near = 0.5;
    shadowCam.far = maxDim * 4;
    shadowCam.updateProjectionMatrix();

    t.ambientLight.color = new THREE.Color(snapshot.palette.ambient || '#8899aa');
    if (t.ambientLight.groundColor) {
        t.ambientLight.groundColor = new THREE.Color(snapshot.palette.ground || '#3d4a3d');
    }
    t.ambientLight.intensity = profile.ambientIntensity;

    const fogColor = snapshot.palette.background || '#1a1a2e';
    const fogNear = Math.max(4, maxDim * 0.9);
    t.scene.fog = new THREE.Fog(fogColor, fogNear, fogNear + Math.max(4, maxDim * 2.1));
}

function disposeObject3D(obj) {
    if (!obj) { return; }
    obj.traverse((child) => {
        if (child.geometry) { child.geometry.dispose(); }
        if (child.material) {
            if (Array.isArray(child.material)) {
                child.material.forEach((m) => m.dispose());
            } else {
                child.material.dispose();
            }
        }
    });
}

function disposeTownScene() {
    stopTownAnimation();
    const t = _dioramaThree;
    if (!t || !t.town) { return; }
    t.town.dispose();
    t.town = null;
    t.hitMeshes = [];
    t.renderer.shadowMap.autoUpdate = true;
}

function disposeSceneObjects() {
    disposeTownScene();
    const t = _dioramaThree;
    if (!t || !t.group) { return; }
    _dioramaHighlight = null;
    _dioramaLastHitMesh = null;
    t.scene.remove(t.group);
    disposeObject3D(t.group);
    t.group = null;
    t.hitMeshes = [];
    t.waterMeshes = [];
    stopDioramaWaterAnimation();
}

function disposeSettlementDioramaRenderer() {
    const t = _dioramaThree;
    if (!t) { return; }
    disposeSceneObjects();
    stopDioramaWaterAnimation();
    if (t.renderer) {
        t.renderer.dispose();
        if (typeof t.renderer.forceContextLoss === 'function') { t.renderer.forceContextLoss(); }
    }
    _dioramaThree = null;
    _lastDioramaViewKey = null;
    _lastDioramaSettlementId = null;
    _lastDioramaLayerId = null;
    _lastDioramaRevision = null;
}

function disposeSettlementDiorama() {
    disposeSettlementDioramaRenderer();
}

/** Clear location-specific scene content without losing the canvas WebGL
 * context. A data -> no-data -> same-data preview cycle reuses this canvas;
 * forceContextLoss() makes the subsequent renderer permanently blank in the
 * VS Code Webview. Reset the scene identity so the same snapshot rebuilds. */
function clearSettlementDioramaScene() {
    disposeSceneObjects();
    _lastDioramaViewKey = null;
    _lastDioramaSettlementId = null;
    _lastDioramaLayerId = null;
    _lastDioramaRevision = null;
    _dioramaSelected = null;
}

function rebuildDioramaSceneContent(snapshot) {
    const t = _dioramaThree;
    if (!t) { return null; }
    disposeSceneObjects();
    _dioramaHighlight = null;
    const group = new THREE.Group();
    const hitMeshes = [];
    const waterMeshes = [];
    group.add(buildGroundPlane(snapshot));
    const withEdges = snapshot.blocks.length <= DIORAMA_EDGE_LINES_MAX_BLOCKS;
    for (const block of snapshot.blocks) {
        const mesh = buildBlockMesh(block, withEdges);
        group.add(mesh);
        hitMeshes.push(mesh);
        if (mesh.userData.isWater) { waterMeshes.push(mesh); }
    }
    for (const marker of snapshot.markers) {
        const mesh = buildMarkerMesh(marker);
        group.add(mesh);
        hitMeshes.push(mesh);
    }
    t.scene.add(group);
    t.group = group;
    t.hitMeshes = hitMeshes;
    t.waterMeshes = waterMeshes;
    if (snapshot.palette?.background) {
        t.scene.background = new THREE.Color(snapshot.palette.background);
    }
    configureDioramaLighting(t, snapshot);
    updateDioramaWaterAnimationState();
    return t;
}

// Low-poly definition: subtle dark edge lines make each block read as a
// distinct model (the DF-visualizer look) instead of merged color masses.
// Capped by block count so a huge settlement doesn't double its draw calls.
const DIORAMA_EDGE_LINES_MAX_BLOCKS = 350;

function buildBlockMesh(block, withEdges) {
    const geo = new THREE.BoxGeometry(block.w, block.h, block.d);
    const mat = buildDioramaMaterial(block.material);
    const mesh = new THREE.Mesh(geo, mat);
    const center = toSceneVec(block.x, block.y, block.z);
    const baseY = center.y + block.h / 2;
    mesh.position.set(center.x, baseY, center.z);
    mesh.userData = { kind: 'block', label: block.code };
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (withEdges) {
        const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(geo),
            new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 })
        );
        mesh.add(edges);
    }
    // Water blocks get a gentle bob + opacity shimmer (see updateDioramaWaterAnimation).
    // No cast shadow flicker: castShadow stays fixed, only position/opacity animate.
    if (block.material === 'water') {
        mesh.userData.isWater = true;
        mesh.userData.baseY = baseY;
        mesh.userData.baseOpacity = mat.opacity ?? 0.88;
        mesh.userData.animPhase = (block.x * 0.7 + block.y * 1.3) % (Math.PI * 2);
    }
    return mesh;
}

function buildMarkerMesh(marker) {
    const shape = DIORAMA_MARKER_SHAPE[marker.kind] || 'box';
    const isPlayer = marker.kind === 'player';
    let geo;
    if (shape === 'cone') {
        geo = isPlayer
            ? new THREE.ConeGeometry(0.2, 0.55, 8)
            : new THREE.ConeGeometry(0.16, 0.42, 8);
    } else if (shape === 'cylinder') {
        geo = new THREE.CylinderGeometry(0.1, 0.1, 0.4, 8);
    } else {
        geo = new THREE.BoxGeometry(0.22, 0.3, 0.22);
    }
    const mat = buildDioramaMaterial(marker.material);
    if (isPlayer) {
        // "You are here" should glow like a cursor even in dim horror lighting.
        mat.emissive = new THREE.Color(0xffd75f);
        mat.emissiveIntensity = 0.6;
    }
    const mesh = new THREE.Mesh(geo, mat);
    const pos = toSceneVec(marker.x, marker.y, marker.z);
    mesh.position.set(pos.x, pos.y + (isPlayer ? 0.27 : 0.2), pos.z);
    mesh.userData = { kind: 'marker', id: marker.id, label: marker.label };
    // Markers stay shadow receivers only (not casters) — 80 of them casting adds little
    // visible value over the block shadows and would double the shadow-pass draw calls.
    mesh.receiveShadow = true;
    return mesh;
}

function buildGroundPlane(snapshot) {
    const { width, depth } = snapshot.bounds;
    const group = new THREE.Group();

    // Diorama plinth: a slightly oversized base slab so the settlement reads
    // as a tabletop model instead of blocks floating on a paper-thin sheet.
    const geo = new THREE.BoxGeometry(width + 1, 0.3, depth + 1);
    const mat = buildGroundMaterial(snapshot.palette.ground);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((width - 1) / 2, -0.15, (depth - 1) / 2);
    mesh.userData = { kind: 'ground' };
    mesh.receiveShadow = true;
    group.add(mesh);

    // Faint survey grid on top of the plinth (DF-visualizer vibe, read-only decoration)
    const gridSize = Math.max(width, depth) + 1;
    const grid = new THREE.GridHelper(gridSize, gridSize, 0xffffff, 0xffffff);
    grid.material.transparent = true;
    grid.material.opacity = 0.06;
    grid.material.depthWrite = false;
    grid.position.set((width - 1) / 2, 0.005, (depth - 1) / 2);
    grid.userData = { kind: 'ground' };
    group.add(grid);

    group.userData = { kind: 'ground' };
    return group;
}

function applyOrbitFromCamera(camera) {
    _dioramaOrbit = {
        yaw: camera.yaw,
        pitch: Math.max(DIORAMA_PITCH_MIN, Math.min(DIORAMA_PITCH_MAX, camera.pitch)),
        distance: camera.distance,
    };
    _dioramaTarget = { x: camera.target.x, y: camera.target.y, z: camera.target.z };
}

/** Slides the point the camera looks at over the ground, as seen on screen. Stays near the town. */
function panDiorama(right, ahead) {
    const camera = getActiveDioramaCamera(getDioramaSnapshot());
    if (!camera) { return; }
    const yaw = (_dioramaOrbit.yaw * Math.PI) / 180;
    const reach = camera.distance * 0.6;
    const near = (value, middle) => Math.max(middle - reach, Math.min(middle + reach, value));
    _dioramaTarget.x = near(_dioramaTarget.x + right * Math.cos(yaw) - ahead * Math.sin(yaw), camera.target.x);
    _dioramaTarget.y = near(_dioramaTarget.y - right * Math.sin(yaw) - ahead * Math.cos(yaw), camera.target.y);
    updateDioramaCameraPosition();
    renderDioramaOnce();
}

const DIORAMA_PAN_STEPS = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };
function panDioramaStep(direction, share = 0.06) {
    const step = _dioramaOrbit.distance * share;
    const [right, ahead] = DIORAMA_PAN_STEPS[direction];
    panDiorama(right * step, ahead * step);
}

function updateDioramaCameraPosition() {
    const t = _dioramaThree;
    if (!t) { return; }
    const camera = t.town ? t.town.camera : t.camera;
    const yawRad = (_dioramaOrbit.yaw * Math.PI) / 180;
    const pitchRad = (_dioramaOrbit.pitch * Math.PI) / 180;
    const dist = _dioramaOrbit.distance;
    const target = toSceneVec(_dioramaTarget.x, _dioramaTarget.y, _dioramaTarget.z);
    const horiz = dist * Math.cos(pitchRad);
    const x = target.x + horiz * Math.sin(yawRad);
    const y = target.y + dist * Math.sin(pitchRad);
    const z = target.z + horiz * Math.cos(yawRad);
    camera.position.set(x, y, z);
    camera.lookAt(target.x, target.y, target.z);
}

function renderDioramaOnce() {
    const t = _dioramaThree;
    if (!t) { return; }
    if (t.town) {
        t.renderer.toneMappingExposure = t.town.exposure;
        t.renderer.render(t.town.scene, t.town.camera);
        return;
    }
    t.renderer.toneMappingExposure = DIORAMA_BOX_EXPOSURE;
    t.renderer.render(t.scene, t.camera);
}

// P2: water-only animation loop. Bobs each water block on its own sine phase
// (offset by tile position so a pond doesn't pulse in unison) and shimmers
// opacity slightly. Only runs while the diorama tab is visible, there is at
// least one water block, and the OS reduced-motion preference is off — the
// water simply stays static (at its base Y/opacity) in all other cases.
let _dioramaWaterAnimHandle = null;
let _dioramaWaterAnimStart = 0;
const DIORAMA_WATER_BOB_AMPLITUDE = 0.025;
const DIORAMA_WATER_BOB_SPEED = 1.4; // radians/sec
const DIORAMA_WATER_OPACITY_AMPLITUDE = 0.06;

function stopDioramaWaterAnimation() {
    if (_dioramaWaterAnimHandle !== null) {
        cancelAnimationFrame(_dioramaWaterAnimHandle);
        _dioramaWaterAnimHandle = null;
    }
}

function dioramaWaterAnimTick(now) {
    const t = _dioramaThree;
    if (!t || !Array.isArray(t.waterMeshes) || !t.waterMeshes.length) {
        _dioramaWaterAnimHandle = null;
        return;
    }
    if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') {
        _dioramaWaterAnimHandle = null;
        return;
    }
    // No size: another tab is open. The loop starts again with the next draw.
    if (!document.getElementById('world-diorama-canvas')?.clientWidth) {
        _dioramaWaterAnimHandle = null;
        return;
    }
    const elapsed = (now - _dioramaWaterAnimStart) / 1000;
    for (const mesh of t.waterMeshes) {
        const phase = elapsed * DIORAMA_WATER_BOB_SPEED + (mesh.userData.animPhase || 0);
        mesh.position.y = mesh.userData.baseY + Math.sin(phase) * DIORAMA_WATER_BOB_AMPLITUDE;
        if (mesh.material) {
            mesh.material.opacity = mesh.userData.baseOpacity + Math.sin(phase * 0.6) * DIORAMA_WATER_OPACITY_AMPLITUDE;
        }
    }
    // Nothing to draw while the pane is hidden or scrolled away.
    if (townCanvasOnScreen(document.getElementById('world-diorama-canvas'))) { renderDioramaOnce(); }
    _dioramaWaterAnimHandle = requestAnimationFrame(dioramaWaterAnimTick);
}

/** Starts/stops the loop to match current scene contents, tab visibility, and reduced-motion. */
function updateDioramaWaterAnimationState() {
    const t = _dioramaThree;
    const hasWater = Boolean(t && Array.isArray(t.waterMeshes) && t.waterMeshes.length);
    const shouldRun = hasWater
        && !dioramaPrefersReducedMotion()
        && !(typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama');
    if (shouldRun && _dioramaWaterAnimHandle === null) {
        _dioramaWaterAnimStart = performance.now();
        _dioramaWaterAnimHandle = requestAnimationFrame(dioramaWaterAnimTick);
    } else if (!shouldRun) {
        stopDioramaWaterAnimation();
        // Reset to the resting position/opacity so a paused/reduced-motion
        // scene doesn't stay mid-bob.
        if (t && Array.isArray(t.waterMeshes)) {
            for (const mesh of t.waterMeshes) {
                mesh.position.y = mesh.userData.baseY;
                if (mesh.material) { mesh.material.opacity = mesh.userData.baseOpacity; }
            }
            if (t.waterMeshes.length) { renderDioramaOnce(); }
        }
    }
}

function fitSettlementDioramaToSnapshot(snapshot) {
    applyOrbitFromCamera(getActiveDioramaCamera(snapshot));
    updateDioramaCameraPosition();
    renderDioramaOnce();
}

function buildSettlementDioramaScene(canvas, snapshot) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(snapshot.palette.background);

    // Hemisphere light (sky tint from palette.ambient, bounce tint from the
    // ground color) instead of a flat AmbientLight — gives every face a subtle
    // top/bottom gradient so unlit sides still read as 3D.
    const ambientLight = new THREE.HemisphereLight(
        snapshot.palette.ambient || '#8899aa',
        snapshot.palette.ground || '#3d4a3d',
        0.7
    );
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.bias = -0.0015;
    scene.add(dirLight);
    scene.add(dirLight.target);

    const cssWidth = Math.max(1, canvas.clientWidth || 320);
    const cssHeight = Math.max(1, canvas.clientHeight || 260);
    const camera = new THREE.PerspectiveCamera(45, cssWidth / cssHeight, 0.1, 500);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(cssWidth, cssHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Filmic tone mapping + sRGB output: softer highlights and richer mids than
    // the linear default, which rendered the low-poly blocks flat and washed out.
    if (THREE.ACESFilmicToneMapping !== undefined) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = DIORAMA_BOX_EXPOSURE;
    }
    if (THREE.sRGBEncoding !== undefined) {
        renderer.outputEncoding = THREE.sRGBEncoding;
    }

    // Contents (boxes or town) are added by ensureSettlementDioramaScene.
    return { renderer, scene, camera, group: null, town: null, hitMeshes: [], waterMeshes: [], ambientLight, dirLight };
}

function dioramaSceneChanged(snapshot) {
    const revision = snapshot.revision || '';
    return snapshot.settlementId !== _lastDioramaSettlementId
        || snapshot.layerId !== _lastDioramaLayerId
        || revision !== _lastDioramaRevision
        || resolveDioramaViewKey(snapshot) !== _lastDioramaViewKey;
}

function markDioramaSceneState(snapshot) {
    _lastDioramaSettlementId = snapshot.settlementId;
    _lastDioramaLayerId = snapshot.layerId;
    _lastDioramaRevision = snapshot.revision || '';
    _lastDioramaViewKey = resolveDioramaViewKey(snapshot);
}

function ensureSettlementDioramaScene(snapshot) {
    if (_dioramaThree && !dioramaSceneChanged(snapshot)) {
        if (_dioramaThree.town && _dioramaThree.townTime !== _townPrefs.time) { setTownTime(_dioramaThree); } // changed on the world map
        return _dioramaThree;
    }

    const canvas = document.getElementById('world-diorama-canvas');
    if (!canvas) { return null; }

    if (!_dioramaThree) { _dioramaThree = buildSettlementDioramaScene(canvas, snapshot); }
    const viewKey = resolveDioramaViewKey(snapshot);
    // Changing only the kit keeps the angle the player is looking from.
    const keepAngle = Boolean(_dioramaThree.town) && viewKey !== 'box' && snapshot.settlementId === _lastDioramaSettlementId;
    disposeSceneObjects();
    if (viewKey === 'box' || !showTownScene(snapshot)) {
        _townFailedKey = viewKey === 'box' ? _townFailedKey : viewKey;
        rebuildDioramaSceneContent(snapshot);
    } else {
        _townFailedKey = null;
    }
    markDioramaSceneState(snapshot);
    resizeSettlementDiorama({ render: false });
    if (!keepAngle) { applyOrbitFromCamera(getActiveDioramaCamera(snapshot)); }
    _dioramaSelected = null;
    renderSettlementDioramaDetailPanel(null);
    return _dioramaThree;
}

function hideSettlementDioramaTooltip() {
    const el = document.getElementById('world-diorama-tooltip');
    if (el) {
        el.classList.add('hidden');
        el.textContent = '';
    }
}

function showSettlementDioramaTooltip(hit, clientX, clientY) {
    const el = document.getElementById('world-diorama-tooltip');
    const stage = document.getElementById('world-diorama-stage');
    if (!el || !stage || !hit) { return; }
    el.textContent = hit.label || '';
    el.classList.remove('hidden');
    const rect = stage.getBoundingClientRect();
    const left = Math.min(Math.max(clientX - rect.left + 8, 4), rect.width - 4);
    const top = Math.min(Math.max(clientY - rect.top - 28, 4), rect.height - 4);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
}

function renderSettlementDioramaDetailPanel(hit) {
    const panel = document.getElementById('world-diorama-detail');
    if (!panel) { return; }
    if (!hit) {
        panel.classList.add('hidden');
        panel.innerHTML = '';
        return;
    }
    panel.innerHTML = `<h4>${escapeDioramaHtml(hit.label || '')}</h4>`;
    panel.classList.remove('hidden');
}

// Click-to-highlight: remembers the last raycast mesh + its original emissive
// so a selected block/marker glows until deselected or the scene rebuilds.
let _dioramaLastHitMesh = null;
let _dioramaHighlight = null; // { mesh, emissive, intensity }

function clearDioramaSelectionHighlight() {
    const h = _dioramaHighlight;
    if (h && h.mesh && h.mesh.material) {
        h.mesh.material.emissive = h.emissive;
        h.mesh.material.emissiveIntensity = h.intensity;
    }
    _dioramaHighlight = null;
}

function applyDioramaSelectionHighlight(mesh) {
    clearDioramaSelectionHighlight();
    if (!mesh || !mesh.material || !mesh.material.emissive) { return; }
    _dioramaHighlight = {
        mesh,
        emissive: mesh.material.emissive.clone(),
        intensity: mesh.material.emissiveIntensity ?? 0,
    };
    mesh.material.emissive = new THREE.Color(0xffd75f);
    mesh.material.emissiveIntensity = 0.45;
}

function hitTestSettlementDiorama(clientX, clientY) {
    const t = _dioramaThree;
    const canvas = document.getElementById('world-diorama-canvas');
    if (!t || !canvas || !t.hitMeshes.length) { return null; }
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) { return null; }
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), t.town ? t.town.camera : t.camera);
    const intersects = raycaster.intersectObjects(t.hitMeshes, false);
    if (!intersects.length) {
        _dioramaLastHitMesh = null;
        return null;
    }
    _dioramaLastHitMesh = intersects[0].object;
    return intersects[0].object.userData || null;
}

function renderSettlementDioramaMarkerFallback(snapshot) {
    const list = document.getElementById('world-diorama-marker-fallback');
    if (!list) { return; }
    const markers = Array.isArray(snapshot?.markers) ? snapshot.markers : [];
    if (!markers.length) {
        list.innerHTML = '';
        list.classList.add('hidden');
        return;
    }
    const items = markers.slice(0, 80).map((m) => (
        `<li><button type="button" class="world-diorama-marker-item" data-marker-id="${escapeDioramaHtml(m.id)}">${escapeDioramaHtml(m.kind)}: ${escapeDioramaHtml(m.label)}</button></li>`
    )).join('');
    list.innerHTML = `<span class="world-diorama-marker-fallback-title">${typeof T === 'function' ? T('webview.world.dioramaMarkerList') : 'Markers'}</span><ul>${items}</ul>`;
    list.classList.remove('hidden');
    list.querySelectorAll('.world-diorama-marker-item').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-marker-id');
            const marker = markers.find((m) => m.id === id);
            if (marker) {
                _dioramaSelected = { label: `${marker.kind}: ${marker.label}` };
                renderSettlementDioramaDetailPanel(_dioramaSelected);
            }
        });
    });
}

function renderSettlementDioramaScene(snapshot) {
    const stage = document.getElementById('world-diorama-stage');
    const unavailable = document.getElementById('world-diorama-unavailable');
    const canvas = document.getElementById('world-diorama-canvas');
    if (!stage || !canvas || !snapshot) { return; }

    if (!isThreeAvailable()) {
        stage.classList.add('hidden');
        if (unavailable) {
            unavailable.classList.remove('hidden');
            unavailable.textContent = typeof T === 'function' ? T('webview.world.dioramaUnavailable') : 'Three.js / WebGL is unavailable in this Webview.';
        }
        disposeSettlementDiorama();
        renderSettlementDioramaMarkerFallback(snapshot);
        return;
    }

    if (unavailable) { unavailable.classList.add('hidden'); }
    stage.classList.remove('hidden');

    if (!stage.clientWidth) { return; }

    const t = ensureSettlementDioramaScene(snapshot);
    if (!t) { return; }
    resizeSettlementDiorama();
    renderSettlementDioramaMarkerFallback(snapshot);
    syncTownViewControls(snapshot);
    renderDioramaOnce();
    startTownAnimation();
    updateDioramaWaterAnimationState();
}

function renderSettlementDiorama() {
    const stage = document.getElementById('world-diorama-stage');
    const empty = document.getElementById('world-diorama-empty');
    const unavailable = document.getElementById('world-diorama-unavailable');
    const canvas = document.getElementById('world-diorama-canvas');
    if (!stage || !canvas) { return; }

    const msg = _dioramaWorldMsg;
    const snapshot = getDioramaSnapshot();
    const flagOn = Boolean(msg && msg.enableSettlementDiorama === true);
    if (typeof renderSettlementSourceSelector === 'function') {
        renderSettlementSourceSelector(msg);
    }
    if (typeof renderSettlementFocusBanner === 'function') {
        renderSettlementFocusBanner(msg, { prefix: 'diorama' });
    }

    // Nothing to turn or zoom when there is no picture.
    const nothing = !flagOn || !snapshot;
    if (nothing && document.activeElement?.closest?.('#world-diorama-toolbar')) { document.getElementById('world-map-mode-diorama')?.focus(); }
    document.getElementById('world-diorama')?.classList.toggle('is-empty', nothing);
    if (!flagOn || !snapshot) {
        setDioramaExpanded(false);
        stage.classList.add('hidden');
        if (unavailable) { unavailable.classList.add('hidden'); }
        if (empty) {
            empty.classList.remove('hidden');
            const ctx = msg && msg.settlementDisplayContext;
            const location = (ctx && (ctx.displayLocationName || ctx.displayLocationId)) || '';
            const reason = msg?.townView && !location ? 'no_place' : msg?.townView?.reason;
            empty.textContent = T({
                no_place: 'webview.world.townNoPlace', not_town: 'webview.world.townNotTown',
                undiscovered: 'webview.world.townUndiscovered', broken: 'webview.world.townBroken',
            }[reason] || 'webview.world.dioramaNoDataLocation', { location });
        }
        clearSettlementDioramaScene();
        renderSettlementDioramaMarkerFallback(null);
        renderSettlementDioramaDetailPanel(null);
        return;
    }

    if (empty) { empty.classList.add('hidden'); }
    renderSettlementDioramaMarkerFallback(snapshot);
    syncTownViewControls(snapshot);

    loadThreeJsLazy().then((ok) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') { return; }
        const fresh = getDioramaSnapshot();
        if (!fresh) { return; }
        if (!ok) {
            renderSettlementDioramaScene(fresh);
            return;
        }
        renderSettlementDioramaScene(fresh);
    });
}

function resizeSettlementDiorama({ render = true } = {}) {
    const t = _dioramaThree;
    const canvas = document.getElementById('world-diorama-canvas');
    if (!t || !canvas) { return; }
    const cssWidth = Math.max(1, canvas.clientWidth || 1);
    const stage = document.getElementById('world-diorama-stage');
    const cssHeight = isDioramaExpanded()
        ? Math.max(180, window.innerHeight - stage.getBoundingClientRect().top - 12 - (document.querySelector('.world-diorama-controls-hint')?.offsetHeight || 0))
        : Math.max(180, Math.min(t.town ? 560 : 420, cssWidth * 0.7));
    if (stage) { stage.style.minHeight = `${cssHeight}px`; }
    for (const camera of [t.camera, t.town?.camera]) {
        if (!camera) { continue; }
        camera.aspect = cssWidth / cssHeight;
        camera.updateProjectionMatrix();
    }
    t.renderer.setSize(cssWidth, cssHeight, false);
    if (!render) { return; }
    updateDioramaCameraPosition();
    renderDioramaOnce();
}

function queueSettlementDioramaResize() {
    if (_dioramaResizeQueued) { return; }
    _dioramaResizeQueued = true;
    requestAnimationFrame(() => {
        _dioramaResizeQueued = false;
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') { return; }
        resizeSettlementDiorama();
    });
}

/** Motion stops while the pane has no size and has to start again when it gets one. */
let _dioramaStageWasOpen = false;
function noteDioramaStageWidth(width) {
    const open = width > 0;
    const opened = open && !_dioramaStageWasOpen;
    _dioramaStageWasOpen = open;
    if (!opened || !_dioramaWorldMsg || (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama')) { return; }
    renderSettlementDiorama();
}

/** Three.js rebuilds its own GPU state after a lost context; the picture and the once-drawn shadows are ours to redo. */
function redrawDioramaAfterContextRestore() {
    const t = _dioramaThree;
    if (!t) { return; }
    t.renderer.shadowMap.needsUpdate = true;
    renderDioramaOnce();
    startTownAnimation();
    updateDioramaWaterAnimationState();
}

function initSettlementDioramaControls() {
    if (_dioramaControlsReady) { return; }
    _dioramaControlsReady = true;

    const canvas = document.getElementById('world-diorama-canvas');
    const stage = document.getElementById('world-diorama-stage');
    if (!canvas || !stage) { return; }

    // After Three.js has handled the same event.
    canvas.addEventListener('webglcontextrestored', () => setTimeout(redrawDioramaAfterContextRestore, 0));
    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(() => noteDioramaStageWidth(stage.clientWidth)).observe(stage);
    }

    const zoomIn = document.getElementById('world-diorama-zoom-in');
    const zoomOut = document.getElementById('world-diorama-zoom-out');
    const zoomReset = document.getElementById('world-diorama-zoom-reset');
    const zoomFit = document.getElementById('world-diorama-zoom-fit');

    function clampDistance(d) {
        const snapshot = getDioramaSnapshot();
        const camera = getActiveDioramaCamera(snapshot);
        const min = camera?.minDistance ?? 4;
        const max = camera?.maxDistance ?? 64;
        return Math.max(min, Math.min(max, d));
    }

    if (zoomIn) {
        zoomIn.addEventListener('click', () => {
            _dioramaOrbit.distance = clampDistance(_dioramaOrbit.distance * (1 - DIORAMA_WHEEL_STEP_RATIO));
            updateDioramaCameraPosition();
            renderDioramaOnce();
        });
    }
    if (zoomOut) {
        zoomOut.addEventListener('click', () => {
            _dioramaOrbit.distance = clampDistance(_dioramaOrbit.distance * (1 + DIORAMA_WHEEL_STEP_RATIO));
            updateDioramaCameraPosition();
            renderDioramaOnce();
        });
    }
    if (zoomReset || zoomFit) {
        const resetHandler = () => {
            const snapshot = getDioramaSnapshot();
            if (snapshot) { fitSettlementDioramaToSnapshot(snapshot); }
        };
        if (zoomReset) { zoomReset.addEventListener('click', resetHandler); }
        if (zoomFit) { zoomFit.addEventListener('click', resetHandler); }
    }

    const redraw = () => {
        _townFailedKey = null; // an explicit choice is worth another try
        renderSettlementDiorama();
    };
    for (const view of ['box', 'town']) {
        document.getElementById(`world-diorama-view-${view}`)?.addEventListener('click', () => { saveTownViewPrefs({ view }); redraw(); });
    }
    document.getElementById('world-diorama-kit')?.addEventListener('change', (e) => { saveTownViewPrefs({ kit: e.target.value }); redraw(); });
    document.getElementById('world-diorama-time')?.addEventListener('click', () => {
        saveTownViewPrefs({ time: _townPrefs.time === 'night' ? 'day' : 'night' });
        const t = _dioramaThree;
        if (t?.town) {
            setTownTime(t);
        }
        syncTownViewControls(getDioramaSnapshot());
        renderDioramaOnce();
    });

    document.getElementById('world-diorama-expand')?.addEventListener('click', () => setDioramaExpanded(!isDioramaExpanded()));
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isDioramaExpanded()) { e.preventDefault(); setDioramaExpanded(false); }
    });

    canvas.addEventListener('mousedown', (e) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') { return; }
        _dioramaDidDrag = false;
        // Left drag turns; right or middle drag, or Shift with the left button, moves.
        if (e.button) { e.preventDefault(); }
        _dioramaDrag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, yaw: _dioramaOrbit.yaw, pitch: _dioramaOrbit.pitch, pan: Boolean(e.button) || e.shiftKey === true };
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
        if (!_dioramaDrag) { return; }
        // Released outside the view.
        if (e.buttons === 0) { _dioramaDrag = null; return; }
        const dx = e.clientX - _dioramaDrag.x;
        const dy = e.clientY - _dioramaDrag.y;
        if (Math.hypot(e.clientX - _dioramaDrag.startX, e.clientY - _dioramaDrag.startY) > 4) { _dioramaDidDrag = true; }
        if (_dioramaDrag.pan) {
            const fov = _dioramaThree?.town ? TOWN_VIEW_FOV : 45;
            const perPixel = (2 * _dioramaOrbit.distance * Math.tan((fov * Math.PI) / 360)) / Math.max(1, canvas.clientHeight);
            _dioramaDrag.x = e.clientX;
            _dioramaDrag.y = e.clientY;
            panDiorama(-dx * perPixel, (dy * perPixel) / Math.max(0.35, Math.sin((_dioramaOrbit.pitch * Math.PI) / 180)));
            return;
        }
        _dioramaOrbit.yaw = _dioramaDrag.yaw + dx * DIORAMA_DRAG_YAW_SENSITIVITY;
        _dioramaOrbit.pitch = Math.max(
            DIORAMA_PITCH_MIN,
            Math.min(DIORAMA_PITCH_MAX, _dioramaDrag.pitch - dy * DIORAMA_DRAG_PITCH_SENSITIVITY)
        );
        updateDioramaCameraPosition();
        renderDioramaOnce();
    });
    window.addEventListener('mouseup', () => { _dioramaDrag = null; });

    let panTimer = null;
    const stopPan = () => { if (panTimer !== null) { clearInterval(panTimer); panTimer = null; } };
    for (const direction of Object.keys(DIORAMA_PAN_STEPS)) {
        const btn = document.getElementById(`world-diorama-pan-${direction}`);
        btn?.addEventListener('pointerdown', (e) => {
            stopPan();
            if (e.button) { return; }
            btn.setPointerCapture?.(e.pointerId); // so a release outside the view is reported too
            panDioramaStep(direction);
            panTimer = setInterval(() => { if (townCanvasOnScreen(canvas)) { panDioramaStep(direction, 0.018); } else { stopPan(); } }, TOWN_FRAME_MS);
        });
        btn?.addEventListener('lostpointercapture', stopPan);
        // The keyboard sends a click without a pointer.
        btn?.addEventListener('click', (e) => { if (e.detail === 0) { panDioramaStep(direction); } });
    }
    for (const type of ['pointerup', 'pointercancel', 'blur']) { window.addEventListener(type, stopPan); }
    canvas.addEventListener('keydown', (e) => {
        const direction = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
        if (!direction) { return; }
        e.preventDefault();
        panDioramaStep(direction);
    });

    canvas.addEventListener('wheel', (e) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') { return; }
        e.preventDefault();
        const factor = e.deltaY > 0 ? (1 + DIORAMA_WHEEL_STEP_RATIO) : (1 - DIORAMA_WHEEL_STEP_RATIO);
        _dioramaOrbit.distance = clampDistance(_dioramaOrbit.distance * factor);
        updateDioramaCameraPosition();
        renderDioramaOnce();
    }, { passive: false });

    canvas.addEventListener('mousemove', (e) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') {
            hideSettlementDioramaTooltip();
            return;
        }
        if (_dioramaDrag) { return; }
        const hit = hitTestSettlementDiorama(e.clientX, e.clientY);
        if (hit) {
            showSettlementDioramaTooltip(hit, e.clientX, e.clientY);
        } else {
            hideSettlementDioramaTooltip();
        }
    });
    canvas.addEventListener('mouseleave', hideSettlementDioramaTooltip);

    canvas.addEventListener('click', (e) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') { return; }
        if (_dioramaDidDrag) { return; }
        const hit = hitTestSettlementDiorama(e.clientX, e.clientY);
        _dioramaSelected = hit;
        renderSettlementDioramaDetailPanel(hit);
        if (hit && _dioramaLastHitMesh) {
            applyDioramaSelectionHighlight(_dioramaLastHitMesh);
        } else {
            clearDioramaSelectionHighlight();
        }
        renderDioramaOnce();
    });

    window.addEventListener('resize', () => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'diorama') { return; }
        queueSettlementDioramaResize();
    });
}

window.addEventListener('DOMContentLoaded', () => {
    initSettlementDioramaControls();
});
