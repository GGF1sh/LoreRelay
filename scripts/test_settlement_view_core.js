#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const corePath = path.join(root, 'out', 'settlementViewCore.js');
const settlementCorePath = path.join(root, 'out', 'settlementCore.js');

let failed = 0;
function fail(msg) { console.error(`FAIL: ${msg}`); failed++; }
function ok(msg) { console.log(`OK: ${msg}`); }

for (const p of [corePath, settlementCorePath]) {
    if (!fs.existsSync(p)) {
        fail(`${p} missing - run npm run compile first`);
        process.exit(1);
    }
}

const {
    buildSettlementViewSnapshot,
    resolveSelectedLayerId,
    layerIdToZ,
    pickSettlementViewTileKeys,
    pickSettlementViewMarkerKeys,
    pickSettlementViewSnapshotKeys,
    buildSettlementExpansionPreviews,
    pickSettlementExpansionPreviewKeys,
    SETTLEMENT_VIEW_TILE_KEYS,
    SETTLEMENT_VIEW_MARKER_KEYS,
    SETTLEMENT_VIEW_SNAPSHOT_KEYS,
    SETTLEMENT_EXPANSION_PREVIEW_KEYS,
    MAX_VIEW_TILES,
    MAX_VIEW_MARKERS,
    MAX_VIEW_LABEL,
    MAX_VIEW_DETAIL,
    MAX_EXPANSION_PREVIEWS,
} = require(corePath);
const { parseSettlementState, parseSettlementLayout } = require(settlementCorePath);

const baseState = parseSettlementState({
    version: 1,
    settlementId: 'scrapbound_hub',
    name: 'Scrapbound Enclave',
    morale: 55,
    safety: 40,
    stocks: [
        { id: 'food', amount: 0 },
        { id: 'parts', amount: 2 },
        { id: 'water', amount: 10 },
    ],
    structures: [
        { id: 'market_hall', name: 'Market Hall', status: 'intact', layerId: 'z0' },
        { id: 'workshop_a', name: 'Workshop', status: 'damaged', layerId: 'z0', note: 'Needs repair' },
        { id: 'cellar_store', name: 'Cellar Store', status: 'intact', layerId: 'z-1' },
    ],
    residents: [{ npcId: 'resident_1', role: 'guard' }],
    visitors: [{ npcId: 'visitor_1', untilWorldTurn: 20, purpose: 'trade' }],
    merchants: [{ npcId: 'trader_1', untilWorldTurn: 25, wares: ['parts', 'food'] }],
    incidents: [{
        id: 'inc_pump',
        worldTurn: 5,
        kind: 'shortage',
        severity: 'warning',
        resolved: false,
        text: 'SECRET: hidden pump room flooded with classified details',
    }],
});

if (!baseState) {
    fail('fixture state should parse');
    process.exit(1);
}

{
    const snap = buildSettlementViewSnapshot({});
    if (snap !== undefined) {
        fail('no state should return undefined');
    } else {
        ok('no state returns undefined');
    }
}

{
    const snap = buildSettlementViewSnapshot({ state: baseState });
    if (!snap) {
        fail('state should produce snapshot');
    } else if (!Array.isArray(snap.warnings) || !snap.warnings.includes('layout_fallback')) {
        fail(`fallback layout should warn layout_fallback: ${JSON.stringify(snap?.warnings)}`);
    } else if (snap.tiles.length < 4) {
        fail(`fallback should emit tiles: ${snap.tiles.length}`);
    } else if (!snap.markers.some((m) => m.kind === 'incident')) {
        fail('fallback should include incident marker');
    } else if (snap.markers.some((m) => m.label.includes('SECRET') || m.detail?.includes('SECRET'))) {
        fail('incident marker must not leak full secret text');
    } else if (!snap.markers.some((m) => m.kind === 'stock_low')) {
        fail('low/depleted stocks should become stock_low markers');
    } else if (snap.markers.some((m) => /\b\d+\b/.test(m.label) && m.kind === 'stock_low')) {
        fail('stock_low markers must not expose raw quantities');
    } else {
        ok('fallback layout is deterministic and sanitized');
    }
}

{
    const snapA = buildSettlementViewSnapshot({ state: baseState, selectedLayerId: 'z0' });
    const snapB = buildSettlementViewSnapshot({ state: baseState, selectedLayerId: 'z0' });
    if (!snapA || !snapB || JSON.stringify(snapA) !== JSON.stringify(snapB)) {
        fail('same inputs must produce identical snapshots');
    } else {
        ok('deterministic snapshot for same inputs');
    }
}

{
    const z0 = buildSettlementViewSnapshot({ state: baseState, selectedLayerId: 'z0' });
    const zNeg1 = buildSettlementViewSnapshot({ state: baseState, selectedLayerId: 'z-1' });
    if (!z0 || !zNeg1) {
        fail('layer snapshots should build');
    } else if (z0.tiles.some((t) => t.label === 'Cellar Store')) {
        fail('z0 snapshot should not include z-1 structure tiles');
    } else if (!zNeg1.tiles.some((t) => t.label === 'Cellar Store')) {
        fail('z-1 snapshot should include cellar structure tile');
    } else if (z0.layerId !== 'z0' || zNeg1.layerId !== 'z-1') {
        fail('snapshot layerId should match selection');
    } else {
        ok('selected layer filters tiles');
    }
}

{
    const snap = buildSettlementViewSnapshot({ state: baseState, selectedLayerId: 'invalid' });
    if (!snap || snap.layerId !== 'z0') {
        fail(`invalid layer should fall back to z0: ${snap?.layerId}`);
    } else if (resolveSelectedLayerId('bogus') !== 'z0') {
        fail('resolveSelectedLayerId should fall back');
    } else if (layerIdToZ('z1') !== 1 || layerIdToZ('z-2') !== -2) {
        fail('layerIdToZ mapping incorrect');
    } else {
        ok('invalid layer falls back safely');
    }
}

{
    const layout = parseSettlementLayout({
        version: 1,
        settlementId: 'scrapbound_hub',
        layers: ['z0', 'z-1'],
        zones: [
            { id: 'zone_market', layerId: 'z0', label: 'Central Market', x: 8, y: 8 },
            { id: 'zone_cellar', layerId: 'z-1', label: 'Water Channel', x: 4, y: 4 },
        ],
        markers: [
            { id: 'pin_trader', layerId: 'z0', label: 'Merchant post', x: 9, y: 8 },
        ],
    });
    const snap = buildSettlementViewSnapshot({ state: baseState, layout, selectedLayerId: 'z0' });
    if (!snap) {
        fail('layout snapshot should build');
    } else if (snap.warnings?.includes('layout_fallback')) {
        fail('explicit layout should not use fallback warning');
    } else if (!snap.tiles.some((t) => t.code === 'market')) {
        fail('layout zone should expand to market tiles');
    } else if (!snap.markers.some((m) => m.id === 'layout_pin_trader')) {
        fail('layout marker should appear in snapshot');
    } else {
        ok('layout zones and markers are projected');
    }
}

{
    const layout = parseSettlementLayout({
        version: 1,
        settlementId: 'other_site',
        layers: ['z0'],
        zones: [{ id: 'zone_a', layerId: 'z0', label: 'Plaza', x: 2, y: 2 }],
        markers: [],
    });
    const snap = buildSettlementViewSnapshot({ state: baseState, layout });
    if (!snap?.warnings?.includes('layout_mismatch')) {
        fail('mismatched layout id should warn and use fallback');
    } else if (!snap.warnings.includes('layout_fallback')) {
        fail('mismatched layout should still fallback');
    } else {
        ok('layout settlementId mismatch handled safely');
    }
}

{
    const dirtyLabel = 'Hello\x00world\nsecret';
    const dirtyDetail = 'Detail\x7fwith\x01control';
    const state = {
        ...baseState,
        structures: [{
            id: 'note_struct',
            name: dirtyLabel,
            status: 'intact',
            layerId: 'z0',
            note: dirtyDetail,
        }],
        incidents: [],
        residents: [],
        visitors: [],
        merchants: [],
        stocks: [],
    };
    const snap = buildSettlementViewSnapshot({ state });
    const noteMarker = snap?.markers.find((m) => m.id === 'note_note_struct');
    if (!noteMarker) {
        fail('structure note marker expected');
    } else if (noteMarker.label.includes('\x00') || noteMarker.detail?.includes('\x01')) {
        fail('control characters should be stripped from labels/details');
    } else if (noteMarker.label.length > MAX_VIEW_LABEL) {
        fail('label should be clamped');
    } else {
        ok('labels and details are clamped and control characters removed');
    }
}

{
    const manyStructures = Array.from({ length: 40 }, (_, i) => ({
        id: `struct_${i}`,
        name: `Building ${i}`,
        status: 'intact',
        layerId: 'z0',
    }));
    const state = {
        ...baseState,
        structures: manyStructures,
        residents: Array.from({ length: 50 }, (_, i) => ({ npcId: `npc_${i}` })),
        visitors: [],
        merchants: [],
        incidents: [],
        stocks: [],
    };
    const snap = buildSettlementViewSnapshot({
        state,
        options: { maxTiles: 20, maxMarkers: 10 },
    });
    if (!snap) {
        fail('capped snapshot should build');
    } else if (snap.tiles.length > 20) {
        fail(`tile cap failed: ${snap.tiles.length}`);
    } else if (snap.markers.length > 10) {
        fail(`marker cap failed: ${snap.markers.length}`);
    } else if (!snap.warnings?.includes('tile_cap_reached') || !snap.warnings?.includes('marker_cap_reached')) {
        fail(`cap warnings expected: ${JSON.stringify(snap.warnings)}`);
    } else {
        ok('caps are enforced with warnings');
    }
}

{
    const snap = buildSettlementViewSnapshot({ state: baseState });
    if (!snap) {
        fail('snapshot required for allow-list test');
    } else {
        for (const tile of snap.tiles) {
            const keys = Object.keys(tile);
            const allowed = new Set(SETTLEMENT_VIEW_TILE_KEYS);
            if (keys.some((k) => !allowed.has(k))) {
                fail(`extra tile keys: ${keys.join(',')}`);
            }
            const picked = pickSettlementViewTileKeys(tile);
            if (Object.keys(picked).some((k) => !allowed.has(k))) {
                fail('pickSettlementViewTileKeys leaked keys');
            }
        }
        for (const marker of snap.markers) {
            const keys = Object.keys(marker);
            const allowed = new Set(SETTLEMENT_VIEW_MARKER_KEYS);
            if (keys.some((k) => !allowed.has(k))) {
                fail(`extra marker keys: ${keys.join(',')}`);
            }
            if (marker.detail && marker.detail.length > MAX_VIEW_DETAIL) {
                fail('detail exceeds cap');
            }
            const picked = pickSettlementViewMarkerKeys(marker);
            if (Object.keys(picked).some((k) => !allowed.has(k))) {
                fail('pickSettlementViewMarkerKeys leaked keys');
            }
        }
        const topKeys = Object.keys(snap);
        const allowedTop = new Set(SETTLEMENT_VIEW_SNAPSHOT_KEYS);
        if (topKeys.some((k) => !allowedTop.has(k))) {
            fail(`extra snapshot keys: ${topKeys.join(',')}`);
        }
        const pickedTop = pickSettlementViewSnapshotKeys(snap);
        if (Object.keys(pickedTop).some((k) => !allowedTop.has(k))) {
            fail('pickSettlementViewSnapshotKeys leaked keys');
        }
        ok('tile/marker/snapshot key allow-lists enforced');
    }
}

{
    const stateClone = JSON.parse(JSON.stringify(baseState));
    const layoutClone = JSON.parse(JSON.stringify(parseSettlementLayout({
        version: 1,
        settlementId: 'scrapbound_hub',
        layers: ['z0'],
        zones: [{ id: 'zone_a', layerId: 'z0', label: 'Market', x: 3, y: 3 }],
        markers: [],
    })));
    buildSettlementViewSnapshot({ state: stateClone, layout: layoutClone, selectedLayerId: 'z0' });
    if (JSON.stringify(stateClone) !== JSON.stringify(baseState)) {
        fail('input state was mutated');
    } else if (JSON.stringify(layoutClone) !== JSON.stringify(parseSettlementLayout({
        version: 1,
        settlementId: 'scrapbound_hub',
        layers: ['z0'],
        zones: [{ id: 'zone_a', layerId: 'z0', label: 'Market', x: 3, y: 3 }],
        markers: [],
    }))) {
        fail('input layout was mutated');
    } else {
        ok('input state and layout are not mutated');
    }
}

// --- M4c: buildSettlementExpansionPreviews (ghost preview, no persistence) ---

{
    const previews = buildSettlementExpansionPreviews(undefined, undefined);
    if (!Array.isArray(previews) || previews.length !== 0) {
        fail('no state should yield no previews');
    } else {
        ok('no state yields no previews');
    }
}

{
    // No layout at all: only z0 is treated as existing, so z1/z-1/z-2 are missing.
    const previews = buildSettlementExpansionPreviews(baseState, undefined);
    const layerIds = new Set(previews.map((p) => p.layerId));
    if (layerIds.has('z0')) {
        fail('z0 should not get a preview when no layout exists');
    } else if (!layerIds.has('z1') || !layerIds.has('z-1') || !layerIds.has('z-2')) {
        fail('missing layers without a layout should all get previews');
    } else {
        ok('missing-layer detection treats absent layout as z0-only');
    }
    if (previews.length > MAX_EXPANSION_PREVIEWS) {
        fail('expansion preview count exceeds cap');
    } else {
        ok('expansion preview count respects cap');
    }
}

{
    const fullLayout = parseSettlementLayout({
        version: 1,
        settlementId: 'scrapbound_hub',
        layers: ['z1', 'z0', 'z-1', 'z-2'],
        zones: [],
        markers: [],
    });
    const previews = buildSettlementExpansionPreviews(baseState, fullLayout);
    if (previews.length !== 0) {
        fail('layout with all layers should yield zero previews (no ghost CTA on existing layers)');
    } else {
        ok('layout with all layers present yields zero previews');
    }
}

{
    const partialLayout = parseSettlementLayout({
        version: 1,
        settlementId: 'scrapbound_hub',
        layers: ['z0'],
        zones: [{ id: 'zone_a', layerId: 'z0', label: 'Market', x: 3, y: 3 }],
        markers: [],
    });
    const previews = buildSettlementExpansionPreviews(baseState, partialLayout);
    const z1Previews = previews.filter((p) => p.layerId === 'z1');
    const zNeg1Previews = previews.filter((p) => p.layerId === 'z-1');
    const zNeg2Previews = previews.filter((p) => p.layerId === 'z-2');
    if (!z1Previews.some((p) => p.profile === 'roof') || !z1Previews.some((p) => p.profile === 'watchtower')) {
        fail('z1 should offer roof and watchtower profiles');
    } else if (!zNeg1Previews.some((p) => p.profile === 'cellar')) {
        fail('z-1 should offer the cellar profile');
    } else if (!zNeg2Previews.some((p) => p.profile === 'ruins')) {
        fail('z-2 should offer the ruins profile');
    } else {
        ok('each missing layer offers its bounded profile set');
    }

    for (const preview of previews) {
        const keys = Object.keys(preview);
        const allowedKeys = new Set(SETTLEMENT_EXPANSION_PREVIEW_KEYS);
        if (keys.some((k) => !allowedKeys.has(k))) {
            fail(`extra expansion preview keys: ${keys.join(',')}`);
        }
        const picked = pickSettlementExpansionPreviewKeys(preview);
        if (Object.keys(picked).some((k) => !allowedKeys.has(k))) {
            fail('pickSettlementExpansionPreviewKeys leaked keys');
        }
        if (!Array.isArray(preview.tiles) || !preview.tiles.length) {
            fail(`preview for ${preview.layerId}/${preview.profile} produced no ghost tiles`);
        }
    }
    ok('expansion preview key allow-list enforced and ghost tiles present');

    const stateClone = JSON.parse(JSON.stringify(baseState));
    const layoutClone = JSON.parse(JSON.stringify(partialLayout));
    buildSettlementExpansionPreviews(stateClone, layoutClone);
    if (JSON.stringify(stateClone) !== JSON.stringify(baseState)) {
        fail('buildSettlementExpansionPreviews mutated input state');
    } else if (JSON.stringify(layoutClone) !== JSON.stringify(partialLayout)) {
        fail('buildSettlementExpansionPreviews mutated input layout');
    } else {
        ok('buildSettlementExpansionPreviews does not mutate inputs');
    }

    const again = buildSettlementExpansionPreviews(baseState, partialLayout);
    if (JSON.stringify(again) !== JSON.stringify(previews)) {
        fail('buildSettlementExpansionPreviews is not deterministic for identical inputs');
    } else {
        ok('buildSettlementExpansionPreviews is deterministic');
    }
}

{
    const labels = [['南の水門','gate'],['外壁','wall'],['運河','water'],['修繕工房','workshop'],['客室','quarters'],['物資倉庫','stockpile'],['診療室','clinic'],['中央通路','floor'],['water','water'],['workshop','workshop']];
    const layout = parseSettlementLayout({ version: 1, settlementId: baseState.settlementId, layers: ['z0'],
        zones: labels.map(([label], i) => ({id: 'ja_'+i, layerId:'z0', label, x:2+(i%4)*4, y:2+Math.floor(i/4)*4})), markers: [] });
    const snap = buildSettlementViewSnapshot({state:baseState, layout});
    for (let i=0;i<labels.length;i++) {
        const tile=snap.tiles.find(t=>t.x===2+(i%4)*4 && t.y===2+Math.floor(i/4)*4);
        if(tile?.code!==labels[i][1]) fail(`localized layout ${labels[i][0]}: ${tile?.code}`);
    }
}

{
    // Buildings must not vanish under a neighbour's paving or a second place on the same cell.
    const view = (zones) => buildSettlementViewSnapshot({ state: baseState, layout: parseSettlementLayout({
        version: 1, settlementId: baseState.settlementId, layers: ['z0'], markers: [],
        zones: zones.map(([label, x, y], i) => ({ id: `crowd_${i}`, layerId: 'z0', label, x, y })),
    }) });
    const at = (snap, label, code) => snap.tiles.filter((t) => t.label === label && t.code === code);
    const crowd = [['Dock Clinic', 5, 5], ['Tide Shrine', 6, 6], ['Tar Depot', 6, 6], ['Guard Barracks', 7, 5],
        ['Clerk Quarters', 5, 6], ['Main Market', 6, 5], ['Cooper Workshop', 7, 6], ['South Gate', 9, 9],
        ['Inn Quarters', 9, 9], ['Open Yard', 11, 11], ['Corner Shrine', 11, 11]];
    const codes = ['clinic', 'shrine', 'stockpile', 'barracks', 'quarters', 'market', 'workshop', 'gate', 'quarters', null, 'shrine'];
    for (const zones of [crowd, [...crowd].reverse()]) {
        const snap = view(zones);
        crowd.forEach(([label], i) => {
            if (codes[i] && at(snap, label, codes[i]).length !== 1) { fail(`crowded town shows ${label} ${at(snap, label, codes[i]).length} times`); }
        });
        const gate = at(snap, 'South Gate', 'gate')[0];
        if (!gate || gate.x !== 9 || gate.y !== 9) { fail('a gate keeps its cell'); }
        const clinic = at(snap, 'Dock Clinic', 'clinic')[0];
        if (!clinic || clinic.x !== 5 || clinic.y !== 5) { fail('a building alone on its cell does not move'); }
        if (new Set(snap.tiles.map((t) => `${t.x},${t.y}`)).size !== snap.tiles.length) { fail('one tile per cell'); }
        if (JSON.stringify(snap) !== JSON.stringify(view(zones))) { fail('crowded town is deterministic'); }
    }
    ok('crowded places all stay on the map');

    // Inns and towers are filed under floor, and two places may share a name.
    for (const [a, b] of [['Main Market', 'The Gilded Inn'], ['The Gilded Inn', 'Watchtower'], ['雑貨店', '宿屋']]) {
        for (const pair of [[a, b], [b, a]]) {
            const labels = view(pair.map((label) => [label, 6, 5])).tiles.map((t) => t.label);
            if (!labels.includes(a) || !labels.includes(b)) { fail(`${pair.join(' + ')} on one cell lost a place`); }
        }
    }
    if (at(view([['Quarters', 3, 3], ['Quarters', 3, 3]]), 'Quarters', 'quarters').length !== 2) { fail('two places with one name are two places'); }
    ok('unclassified and same-named places survive a shared cell');

    // A marker goes with the place it names, and stays put otherwise.
    const marked = buildSettlementViewSnapshot({ state: baseState, layout: parseSettlementLayout({
        version: 1, settlementId: baseState.settlementId, layers: ['z0'],
        zones: [['South Gate', 9, 9], ['Inn Quarters', 9, 9]].map(([label, x, y], i) => ({ id: `m_${i}`, layerId: 'z0', label, x, y })),
        markers: [['keeper', 'Innkeeper'], ['guard', 'Gate captain'], ['cat', 'A cat']].map(([id, label]) => ({ id, layerId: 'z0', label, x: 9, y: 9 })),
    }) });
    const inn = at(marked, 'Inn Quarters', 'quarters')[0];
    const spot = (id) => marked.markers.find((m) => m.id === `layout_${id}`);
    if (spot('keeper').x !== inn.x || spot('keeper').y !== inn.y || (inn.x === 9 && inn.y === 9)) { fail('the innkeeper follows the moved inn'); }
    for (const id of ['guard', 'cat']) { if (spot(id).x !== 9 || spot(id).y !== 9) { fail(`${id} stays at the authored cell`); } }
    ok('markers follow the place they name');

    // hidden_ ids stay out of the player's view, with or without a layout.
    const secretState = parseSettlementState({ ...baseState, incidents: [{ id: 'i1', worldTurn: 1, kind: 'hidden_lab', severity: 'info', resolved: false, text: 'x' }],
        structures: [...baseState.structures, { id: 'hidden_lab', name: 'Secret Workshop', status: 'intact', layerId: 'z0', note: 'Secret note' }] });
    const secretLayout = parseSettlementLayout({ version: 1, settlementId: baseState.settlementId, layers: ['z0'], zones: [],
        markers: [{ id: 'hidden_tunnel', layerId: 'z0', label: 'Secret Tunnel', x: 4, y: 4 }] });
    for (const layout of [undefined, secretLayout]) {
        if (/secret|hidden_/i.test(JSON.stringify(buildSettlementViewSnapshot({ state: secretState, layout })))) { fail('a hidden place or marker reached the player view'); }
        if (!/secret/i.test(JSON.stringify(buildSettlementViewSnapshot({ state: secretState, layout, options: { revealHidden: true } })))) { fail('revealHidden still shows it'); }
    }
    ok('hidden places, notes, incidents and markers are not sent');

    // The same for hidden people, stocks and incident ids, and for a layer that only holds hidden things.
    const secretPeople = { ...parseSettlementState(baseState), residents: [{ npcId: 'hidden_spy' }], visitors: [{ npcId: 'hidden_envoy' }],
        merchants: [{ npcId: 'hidden_fence', wares: [] }], stocks: [{ id: 'hidden_poison', amount: 0 }],
        incidents: [{ id: 'hidden_cult', worldTurn: 1, kind: 'shrine', severity: 'info', resolved: false, text: 'x' }] };
    const cellar = (extra) => parseSettlementLayout({ version: 1, settlementId: baseState.settlementId, layers: ['z0'], markers: [],
        zones: [{ id: 'hall', layerId: 'z0', label: 'Hall', x: 3, y: 3 }, ...extra] });
    const secret = cellar([{ id: 'hidden_tunnel', layerId: 'z-1', label: 'Tunnel', x: 4, y: 4 }]);
    for (const layout of [undefined, secret]) {
        if (/hidden_/.test(JSON.stringify(buildSettlementViewSnapshot({ state: secretPeople, layout })))) { fail('a hidden person, stock or incident reached the player view'); }
        if (!/hidden_spy/.test(JSON.stringify(buildSettlementViewSnapshot({ state: secretPeople, layout, options: { revealHidden: true } })))) { fail('revealHidden still shows hidden people'); }
    }
    const shown = (layout, options) => buildSettlementViewSnapshot({ state: secretPeople, layout, options }).layers.map((l) => l.id);
    if (shown(secret).includes('z-1')) { fail('a secret layer is listed'); }
    if (!shown(secret, { revealHidden: true }).includes('z-1')) { fail('revealHidden lists the secret layer'); }
    if (!shown(cellar([{ id: 'hidden_tunnel', layerId: 'z-1', label: 'T', x: 4, y: 4 }, { id: 'cellar', layerId: 'z-1', label: 'Cellar', x: 2, y: 2 }])).includes('z-1')) { fail('a known cellar with a secret stays listed'); }
    const previews = (layout) => JSON.stringify(buildSettlementExpansionPreviews(secretPeople, layout));
    if (previews(secret) !== previews(cellar([]))) { fail('expansion previews tell that a secret layer exists'); }
    ok('hidden people, stocks, incident ids and secret layers are not sent');
}

if (failed > 0) {
    console.error(`\n${failed} test(s) failed.`);
    process.exit(1);
}
console.log('settlement view core: all tests passed.');
