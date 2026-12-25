/* global document, window */

// ---------------------------------------------------------------------------
// Tile Overmap (roguelike ASCII renderer)
//
// Tile data arrives pre-computed from tileOvermapCore.ts as single-char biome
// codes. Theme key is resolved in the extension (overmapThemeKey on worldView).
// This module maps codes to visuals — an image tileset (CDDA tile_config.json
// style: code → sprite atlas index) can replace drawOvermapTile() later.
// ---------------------------------------------------------------------------

let _tileOvermapMsg = null;
let _overmapResizeTimer;

// --- Graphics Upgrade Track 1: Atmosphere Pass -----------------------------
// Decorative-only animation phase driven by LR_anim (webview/modules/84a-webview-anim.js).
// Never persisted, never read back into state; when motion is disabled (reduced-motion or
// effects tier "off") drawTileOvermap() falls back to the exact pre-animation static formulas.
let _tileAnimPhase = 0;
let _tileAnimRegistered = false;

function registerTileOvermapAnimation() {
    if (_tileAnimRegistered || !window.LR_anim) { return; }
    _tileAnimRegistered = true;
    window.LR_anim.register('tile-overmap', (phase) => {
        _tileAnimPhase = phase;
        if (typeof isReliefCurrent === 'function' && isReliefCurrent()) { return; } // the 3D map moves by itself
        drawTileOvermap();
    }, { fps: 10 });
}

function unregisterTileOvermapAnimation() {
    _tileAnimRegistered = false;
    if (window.LR_anim) { window.LR_anim.unregister('tile-overmap'); }
}

function effectsTierLabel(tier) {
    const key = `webview.world.effectsTier.${tier}`;
    const translated = typeof T === 'function' ? T(key) : '';
    return translated && translated !== key ? translated : tier;
}

function updateEffectsTierButton() {
    const btn = document.getElementById('world-effects-tier-btn');
    if (!btn || !window.LR_anim) { return; }
    const tier = window.LR_anim.getEffectsTier();
    const titlePrefix = typeof T === 'function' ? T('webview.world.effectsTierTitle') : 'Motion effects';
    btn.textContent = `✨ ${effectsTierLabel(tier)}`;
    btn.classList.toggle('is-off', tier === 'off');
    btn.classList.toggle('is-full', tier === 'full');
    btn.title = `${titlePrefix}: ${effectsTierLabel(tier)}`;
    btn.setAttribute('aria-label', btn.title);
}

function initEffectsTierButton() {
    const btn = document.getElementById('world-effects-tier-btn');
    if (!btn || !window.LR_anim) { return; }
    updateEffectsTierButton();
    btn.addEventListener('click', () => {
        const order = window.LR_anim.TIERS;
        const current = window.LR_anim.getEffectsTier();
        window.LR_anim.setEffectsTier(order[(order.indexOf(current) + 1) % order.length]);
        updateEffectsTierButton();
    });
    window.LR_anim.onTierChange(() => {
        updateEffectsTierButton();
        if (typeof worldMapMode !== 'undefined' && worldMapMode === 'tile') { drawTileOvermap(); }
    });
}
// ---------------------------------------------------------------------------

window.addEventListener('resize', () => {
    if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'tile') { return; }
    clearTimeout(_overmapResizeTimer);
    _overmapResizeTimer = setTimeout(() => drawTileOvermap(), 150);
});

let _tileOvermapClickReady = false;

function initTileOvermapPinClicks() {
    if (_tileOvermapClickReady) { return; }
    _tileOvermapClickReady = true;
    const canvas = document.getElementById('world-overmap-canvas');
    if (!canvas) { return; }
    canvas.addEventListener('click', (e) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'tile') { return; }
        const overlayMarker = hitTestMapOverlayMarker(e.clientX, e.clientY, canvas);
        if (overlayMarker) {
            const labels = window.LR_vehicleLabels;
            const vehicleId = labels && typeof labels.vehicleIdFromOverlayMarker === 'function'
                ? labels.vehicleIdFromOverlayMarker(overlayMarker)
                : null;
            if (vehicleId && typeof window.openVehicleFromMapMarker === 'function') {
                e.stopPropagation();
                window.openVehicleFromMapMarker(vehicleId);
                return;
            }
        }
        if (typeof hitTestWorldPin !== 'function' || typeof selectWorldLocationPin !== 'function') { return; }
        const locationId = hitTestWorldPin(e.clientX, e.clientY, canvas);
        if (locationId) {
            e.stopPropagation();
            selectWorldLocationPin(locationId);
        } else if (typeof clearWorldLocationPinSelection === 'function') {
            clearWorldLocationPinSelection();
        }
    });
}

window.addEventListener('DOMContentLoaded', () => {
    initTileOvermapPinClicks();
    initMapOverlayHover();
    initEffectsTierButton();
});

function ensureMapOverlayTooltip() {
    if (_mapOverlayTooltipEl) { return _mapOverlayTooltipEl; }
    const panel = document.getElementById('world-overmap');
    if (!panel) { return null; }
    const el = document.createElement('div');
    el.id = 'world-map-overlay-tooltip';
    el.className = 'world-map-overlay-tooltip hidden';
    el.setAttribute('role', 'tooltip');
    panel.appendChild(el);
    _mapOverlayTooltipEl = el;
    return el;
}

function hideMapOverlayTooltip() {
    if (_mapOverlayTooltipEl) {
        _mapOverlayTooltipEl.classList.add('hidden');
        _mapOverlayTooltipEl.textContent = '';
    }
}

function showMapOverlayTooltip(marker, clientX, clientY, cluster) {
    const el = ensureMapOverlayTooltip();
    if (!el || !marker) { return; }
    let parts;
    if (Array.isArray(cluster) && cluster.length > 1) {
        parts = cluster.slice(0, 4).map((m) => (m && m.label) || '');
        if (cluster.length > 4) { parts.push(`+${cluster.length - 4}`); }
    } else {
        parts = [marker.label || ''];
        if (marker.detail) { parts.push(marker.detail); }
    }
    el.textContent = parts.filter(Boolean).join(' · ');
    el.classList.remove('hidden');
    const panel = document.getElementById('world-overmap');
    if (!panel) { return; }
    const rect = panel.getBoundingClientRect();
    const left = Math.min(Math.max(clientX - rect.left + 8, 4), rect.width - 4);
    const top = Math.min(Math.max(clientY - rect.top - 28, 4), rect.height - 4);
    el.style.left = `${left + (panel.scrollLeft || 0)}px`;
    el.style.top = `${top + (panel.scrollTop || 0)}px`;
}

/** Returns the full hit record ({ marker, cluster, px, py }) for the nearest marker/cluster under the cursor, or null. */
function hitTestMapOverlayMarkerHit(clientX, clientY, canvas) {
    if (!canvas || !_overlayMarkerHits.length) { return null; }
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = null;
    let bestDist = MAP_OVERLAY_HIT_RADIUS_PX + 1;
    for (const hit of _overlayMarkerHits) {
        const dist = Math.hypot(hit.px - x, hit.py - y);
        if (dist <= MAP_OVERLAY_HIT_RADIUS_PX && dist < bestDist) {
            bestDist = dist;
            best = hit;
        }
    }
    return best;
}

function hitTestMapOverlayMarker(clientX, clientY, canvas) {
    const hit = hitTestMapOverlayMarkerHit(clientX, clientY, canvas);
    return hit ? hit.marker : null;
}

function initMapOverlayHover() {
    if (_mapOverlayHoverReady) { return; }
    _mapOverlayHoverReady = true;
    const canvas = document.getElementById('world-overmap-canvas');
    if (!canvas) { return; }
    canvas.addEventListener('mousemove', (e) => {
        if (typeof worldMapMode !== 'undefined' && worldMapMode !== 'tile') {
            hideMapOverlayTooltip();
            return;
        }
        const hit = hitTestMapOverlayMarkerHit(e.clientX, e.clientY, canvas);
        if (hit) {
            showMapOverlayTooltip(hit.marker, e.clientX, e.clientY, hit.cluster);
        } else {
            hideMapOverlayTooltip();
        }
    });
    canvas.addEventListener('mouseleave', hideMapOverlayTooltip);
}

function resolveOverlayMarkerColor(marker) {
    if (marker.kind === 'settlement_pressure' && marker.detail) {
        const match = /Mood:\s*(calm|strained|unrest|crisis)/i.exec(marker.detail);
        if (match) {
            return MAP_OVERLAY_PRESSURE_COLORS[match[1].toLowerCase()] || MAP_OVERLAY_MARKER_STYLE.settlement_pressure.fg;
        }
    }
    if (marker.tone && MAP_OVERLAY_TONE_COLORS[marker.tone]) {
        return MAP_OVERLAY_TONE_COLORS[marker.tone];
    }
    const base = MAP_OVERLAY_MARKER_STYLE[marker.kind];
    return base ? base.fg : MAP_OVERLAY_TONE_COLORS.neutral;
}

function resolveOverlayMarkerGlyph(marker) {
    const base = MAP_OVERLAY_MARKER_STYLE[marker.kind];
    if (!base) { return '·'; }
    if (marker.fogVisibility === 'rumored' && marker.kind !== 'settlement_pressure') {
        return '?';
    }
    return base.glyph;
}

/** Groups markers sharing the same tile so overlapping entries draw as one glyph + count badge instead of a stacked blob (F13). */
function groupOverlayMarkersByCell(markers) {
    const groups = new Map();
    for (const marker of markers) {
        const key = `${marker.x},${marker.y}`;
        if (!groups.has(key)) { groups.set(key, []); }
        groups.get(key).push(marker);
    }
    return groups;
}

function drawMapOverlayMarkers(ctx, msg, cell, cssWidth, cssHeight) {
    _overlayMarkerHits = [];
    const overlay = msg && msg.mapOverlay;
    const markers = overlay && Array.isArray(overlay.markers) ? overlay.markers : [];
    if (!markers.length) { return; }

    const om = msg.tileOvermap;
    const cols = om && om.cols ? om.cols : 64;
    const rows = om && om.rows ? om.rows : 64;

    const inBounds = markers.filter((marker) => (
        marker && typeof marker.x === 'number' && typeof marker.y === 'number'
        && marker.x >= 0 && marker.y >= 0 && marker.x < cols && marker.y < rows
    ));
    if (!inBounds.length) { return; }

    const motionOn = Boolean(window.LR_anim && window.LR_anim.isMotionEnabled());

    ctx.save();
    // Floors keep glyphs legible at narrow sidebar widths where `cell` shrinks toward its minimum (F13).
    const fontPx = Math.max(8, cell);
    const badgeFontPx = Math.max(7, Math.round(fontPx * 0.72));
    ctx.font = `600 ${fontPx}px "Courier New", monospace`;

    for (const group of groupOverlayMarkersByCell(inBounds).values()) {
        const marker = group[0];
        const px = marker.x * cell + cell / 2;
        const py = marker.y * cell + cell / 2;
        const rumored = marker.fogVisibility === 'rumored';
        const glyph = resolveOverlayMarkerGlyph(marker);
        let color = resolveOverlayMarkerColor(marker);
        if (rumored) {
            color = MAP_OVERLAY_TONE_COLORS.unknown;
        }

        if (rumored && motionOn) {
            // Deterministic per-marker phase offset so rumored markers don't all flicker in lockstep.
            const offset = overmapHash(marker.x, marker.y, 4271) * Math.PI * 2;
            ctx.globalAlpha = 0.4 + 0.25 * (0.5 + 0.5 * Math.sin(_tileAnimPhase / 650 + offset));
        } else {
            ctx.globalAlpha = rumored ? 0.52 : 1;
        }
        const radius = Math.max(4, cell * 0.42);
        ctx.fillStyle = rumored ? 'rgba(12, 16, 24, 0.55)' : 'rgba(8, 12, 20, 0.72)';
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 ${fontPx}px "Courier New", monospace`;
        drawOvermapOutlinedText(ctx, glyph, px, py, color);

        if (group.length > 1) {
            ctx.font = `700 ${badgeFontPx}px "Courier New", monospace`;
            drawOvermapOutlinedText(ctx, `+${group.length - 1}`, px + radius * 0.85, py - radius * 0.85, '#ffe9a8');
        }
        ctx.globalAlpha = 1;

        _overlayMarkerHits.push({ marker, cluster: group, px, py });
    }

    ctx.restore();
}

const TILE_OVERMAP_ASCII_THEME = {
    s: { bg: '#0a1420', fg: ['#2f5f92', '#3e78b2', '#356a9e'], glyphs: ['~', '≈', '~'] },
    c: { bg: '#0d1a24', fg: ['#4a8ab2', '#5a9ac2', '#3f7aa2'], glyphs: ['~', '.', '≈'] },
    p: { bg: '#11150b', fg: ['#7d9c4d', '#93b060', '#6d8a41'], glyphs: ['.', ',', "'"] },
    f: { bg: '#0b120c', fg: ['#2e7d3e', '#3f9950', '#57aa5f'], glyphs: ['♠', '♣', '♠'] },
    m: { bg: '#141210', fg: ['#9a9188', '#b0a89e', '#7d766e'], glyphs: ['^', '▲', '^'] },
    d: { bg: '#171208', fg: ['#c8a85a', '#d8bc72', '#b09048'], glyphs: ['~', '.', '~'] },
    w: { bg: '#0d120e', fg: ['#5d8060', '#4d6a50', '#6f9472'], glyphs: ['"', '%', ','] },
    x: { bg: '#141108', fg: ['#a08a68', '#8a7658', '#b09a78'], glyphs: ['.', '~', ','] },
    y: { bg: '#161311', fg: ['#c07a4a', '#d08a5a', '#a86a3e'], glyphs: ['#', '⌂', '#'] },
    r: { bg: '#121012', fg: ['#8a8090', '#9a90a0', '#7a7080'], glyphs: ['Π', '.', ','] },
    g: { bg: '#100c14', fg: ['#8a6aa8', '#7a5a98', '#9a7ab8'], glyphs: ['Ω', '∩', '.'] },
    u: { bg: '#0e0c12', fg: ['#6a6a8a', '#7a7a9a', '#5a5a7a'], glyphs: ['∩', '.', 'o'] },
    n: { bg: '#131720', fg: ['#cdd8e0', '#b8c4d0', '#dde8f0'], glyphs: ['*', '.', '·'] },
    v: { bg: '#170c08', fg: ['#c05030', '#d06040', '#a04028'], glyphs: ['^', '▲', '~'] },
    o: { bg: '#121212', fg: ['#888880', '#989890', '#787870'], glyphs: ['.', ',', '·'] },
};
const TILE_OVERMAP_WATER_CODES = new Set(['s', 'c']);

const TILE_OVERMAP_THEME_OVERRIDES = {
    cyberpunk: {
        y: { bg: '#0d0a16', fg: ['#00c8c8', '#e040c0', '#8060ff'], glyphs: ['#', '▓', '■'] },
        p: { bg: '#0f1014', fg: ['#5a6a7a', '#6a7a8a', '#4a5a6a'], glyphs: ['.', ':', '·'] },
        f: { bg: '#0b100d', fg: ['#2a5a3a', '#356a45', '#204a30'], glyphs: ['↑', '♣', '.'] },
        x: { bg: '#12100c', fg: ['#7a6a50', '#8a7a5a', '#6a5a45'], glyphs: ['%', '≡', '.'] },
        s: { bg: '#08141a', fg: ['#3a5a6a', '#2f4f5f', '#456a7a'], glyphs: ['~', '≈', '~'] },
    },
    postapoc: {
        p: { bg: '#12100a', fg: ['#8a7a55', '#9a8a60', '#7a6a4a'], glyphs: ['.', ',', '"'] },
        f: { bg: '#100f0b', fg: ['#6a5f4f', '#7a6f5a', '#5a5045'], glyphs: ['†', '↑', ','] },
        y: { bg: '#121210', fg: ['#8a8a85', '#9a9a90', '#75756f'], glyphs: ['#', '≡', 'Π'] },
        s: { bg: '#0a1512', fg: ['#4a6a5a', '#3f5f50', '#557a65'], glyphs: ['~', '≈', '~'] },
        x: { bg: '#141108', fg: ['#b09a68', '#c0aa72', '#9a8658'], glyphs: ['~', '.', '∙'] },
    },
    zombie: {
        y: { bg: '#140d0d', fg: ['#9a4040', '#8a5a5a', '#aa5045'], glyphs: ['#', '⌂', '†'] },
        p: { bg: '#10130b', fg: ['#6a8a4a', '#7a9a55', '#5a7a40'], glyphs: ['"', ',', '.'] },
        r: { bg: '#121010', fg: ['#8a7070', '#9a8080', '#7a6060'], glyphs: ['Π', '†', ','] },
    },
    scifi: {
        p: { bg: '#101018', fg: ['#8a8a9a', '#9a9aaa', '#7a7a8a'], glyphs: ['.', '∙', '·'] },
        y: { bg: '#0a1416', fg: ['#40c0c0', '#50d0d0', '#30a0a0'], glyphs: ['∩', '#', '■'] },
        x: { bg: '#131008', fg: ['#9a7a6a', '#aa8a7a', '#8a6a5a'], glyphs: ['o', '.', '°'] },
        s: { bg: '#0e0a1a', fg: ['#5a4a9a', '#6a5aaa', '#4a3f8a'], glyphs: ['~', '≈', '~'] },
    },
    steampunk: {
        y: { bg: '#151009', fg: ['#b08050', '#c09060', '#906a40'], glyphs: ['#', '⌂', '■'] },
        x: { bg: '#121110', fg: ['#7a7068', '#8a8078', '#6a6058'], glyphs: ['%', '≡', '.'] },
        s: { bg: '#0a1216', fg: ['#4a6a7a', '#3f5f6f', '#557a8a'], glyphs: ['~', '≈', '~'] },
    },
    horror: {
        s: { bg: '#070a12', fg: ['#3a4a6a', '#2f3f5f', '#455a7a'], glyphs: ['~', '≈', '~'] },
        w: { bg: '#0d1010', fg: ['#5a6a6a', '#6a7a7a', '#4a5a5a'], glyphs: ['"', '~', ','] },
        f: { bg: '#0a100d', fg: ['#3a5a4a', '#2f4f40', '#456a55'], glyphs: ['♠', '†', '♣'] },
        r: { bg: '#0e1014', fg: ['#6a7a8a', '#7a8a9a', '#5a6a7a'], glyphs: ['Π', '◊', '.'] },
        c: { bg: '#0a1116', fg: ['#4a6a7a', '#3f5f6f', '#557a8a'], glyphs: ['~', '.', '≈'] },
    },
    oriental: {
        f: { bg: '#0b120c', fg: ['#4a9a50', '#5aaa5a', '#3f8a45'], glyphs: ['|', '↑', '♣'] },
        m: { bg: '#12141a', fg: ['#8a95a5', '#9aa5b5', '#7a8595'], glyphs: ['^', '▲', '∧'] },
        p: { bg: '#11150b', fg: ['#7aa050', '#8ab060', '#6a9045'], glyphs: ['.', '=', ','] },
        y: { bg: '#151109', fg: ['#c08a50', '#d09a60', '#a87a45'], glyphs: ['⌂', '#', '⌂'] },
    },
    modern: {
        y: { bg: '#101216', fg: ['#8a9aaa', '#9aaabb', '#7a8a9a'], glyphs: ['#', '▓', '⌂'] },
        p: { bg: '#10140b', fg: ['#7a9a5a', '#8aaa65', '#6a8a50'], glyphs: ['.', ':', ','] },
    },
};

const TILE_OVERMAP_HAZARD_STYLE = {
    radiation: { glyph: '☢', fg: '#b0e030', tint: 'rgba(140,200,30,0.16)' },
    toxic: { glyph: '☣', fg: '#80d060', tint: 'rgba(90,180,70,0.16)' },
    infested: { glyph: '☠', fg: '#e06050', tint: 'rgba(200,60,50,0.16)' },
    quarantine: { glyph: '╬', fg: '#e0b040', tint: 'rgba(220,170,50,0.14)' },
    anomaly: { glyph: '◊', fg: '#b080f0', tint: 'rgba(150,100,240,0.16)' },
    haunted: { glyph: '†', fg: '#a0b0d0', tint: 'rgba(130,150,210,0.14)' },
    storm: { glyph: '§', fg: '#70c0e0', tint: 'rgba(90,180,230,0.14)' },
    corrupted: { glyph: '▒', fg: '#c060a0', tint: 'rgba(190,80,160,0.14)' },
};

const MAP_OVERLAY_TONE_COLORS = {
    friendly: '#6ecf8a',
    neutral: '#b8c4d0',
    hostile: '#e07070',
    unknown: '#9aa8b8',
};

const MAP_OVERLAY_MARKER_STYLE = {
    npc: { glyph: '●', fg: '#5ab0e8' },
    merchant: { glyph: '$', fg: '#e8c87a' },
    caravan: { glyph: '⇄', fg: '#d8a050' },
    faction_control: { glyph: '⚑', fg: '#b8c4d0' },
    quest: { glyph: '!', fg: '#b080f0' },
    discovery: { glyph: '✦', fg: '#50c8b8' },
    settlement_pressure: { glyph: '▲', fg: '#e8b050' },
    vehicle: { glyph: 'V', fg: '#70b8f0' },
    vehicle_parking: { glyph: 'P', fg: '#a0a8b8' },
};

const MAP_OVERLAY_PRESSURE_COLORS = {
    calm: '#6ecf8a',
    strained: '#e8c87a',
    unrest: '#e09050',
    crisis: '#e05050',
};

const MAP_OVERLAY_HIT_RADIUS_PX = 10;
let _overlayMarkerHits = [];
let _mapOverlayHoverReady = false;
let _mapOverlayTooltipEl = null;

const MAP_OVERLAY_LEGEND_I18N_KEY = {
    npc: 'webview.world.overlayLegendNpc',
    merchant: 'webview.world.overlayLegendMerchant',
    caravan: 'webview.world.overlayLegendCaravan',
    faction_control: 'webview.world.overlayLegendFaction',
    quest: 'webview.world.overlayLegendQuest',
    discovery: 'webview.world.overlayLegendDiscovery',
    settlement_pressure: 'webview.world.overlayLegendPressure',
    vehicle: 'webview.world.overlayLegendVehicle',
    vehicle_parking: 'webview.world.overlayLegendVehicleParking',
};
const MAP_OVERLAY_LEGEND_FALLBACK = {
    npc: 'NPC',
    merchant: 'Merchant',
    caravan: 'Caravan',
    faction_control: 'Faction control',
    quest: 'Quest lead',
    discovery: 'Discovery',
    settlement_pressure: 'Settlement pressure',
    vehicle: 'Vehicle',
    vehicle_parking: 'Vehicle parking',
    rumored: 'Rumored (unconfirmed)',
};

function overlayLegendLabel(kind) {
    const key = MAP_OVERLAY_LEGEND_I18N_KEY[kind];
    const translated = key && typeof T === 'function' ? T(key) : '';
    return translated && translated !== key ? translated : MAP_OVERLAY_LEGEND_FALLBACK[kind] || kind;
}

/** Display-only legend: lists marker kinds present in the current sanitized snapshot. No state writes. */
function renderMapOverlayLegend(msg) {
    const el = document.getElementById('world-overmap-legend');
    if (!el) { return; }
    const markers = msg && msg.mapOverlay && Array.isArray(msg.mapOverlay.markers) ? msg.mapOverlay.markers : [];
    if (!markers.length) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }
    const seenKinds = [];
    let hasRumored = false;
    for (const marker of markers) {
        if (marker && marker.kind && MAP_OVERLAY_MARKER_STYLE[marker.kind] && !seenKinds.includes(marker.kind)) {
            seenKinds.push(marker.kind);
        }
        if (marker && marker.fogVisibility === 'rumored') { hasRumored = true; }
    }
    if (!seenKinds.length) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }
    const items = seenKinds.map((kind) => {
        const style = MAP_OVERLAY_MARKER_STYLE[kind];
        const label = escapeHtml(overlayLegendLabel(kind));
        return `<span class="world-map-overlay-legend-item"><span class="world-map-overlay-legend-glyph" style="color:${style.fg}">${style.glyph}</span>${label}</span>`;
    });
    if (hasRumored) {
        const rumoredLabel = escapeHtml(overlayLegendLabel('rumored'));
        items.push(`<span class="world-map-overlay-legend-item world-map-overlay-legend-hint"><span class="world-map-overlay-legend-glyph">?</span>${rumoredLabel}</span>`);
    }
    const vehicleMarkers = markers.filter((m) => m && (m.kind === 'vehicle' || m.kind === 'vehicle_parking'));
    if (vehicleMarkers.length) {
        const listLabel = typeof T === 'function' ? T('webview.world.overlayVehicleList') : 'Vehicles on map';
        const listItems = vehicleMarkers.slice(0, 6).map((m) => {
            const vid = window.LR_vehicleLabels?.vehicleIdFromOverlayMarker?.(m);
            const clickable = vid ? ` data-vehicle-marker-id="${escapeHtml(vid)}"` : '';
            return `<li class="world-map-overlay-vehicle-item"${clickable}>${escapeHtml(m.label || m.kind)}</li>`;
        }).join('');
        items.push(`<div class="world-map-overlay-vehicle-list" role="list"><span class="world-map-overlay-vehicle-list-title">${escapeHtml(listLabel)}</span><ul>${listItems}</ul></div>`);
    }
    el.innerHTML = items.join('');
    el.classList.remove('hidden');
    el.querySelectorAll('[data-vehicle-marker-id]').forEach((node) => {
        node.addEventListener('click', () => {
            const id = node.getAttribute('data-vehicle-marker-id');
            if (id && typeof window.openVehicleFromMapMarker === 'function') {
                window.openVehicleFromMapMarker(id);
            }
        });
    });
}

function syncVehicleTileHint(msg) {
    const el = document.getElementById('world-vehicle-tile-hint');
    if (!el) { return; }
    const enabled = msg && msg.enableVehicleSystem === true;
    const hasVehicleMarkers = Boolean(
        msg && msg.mapOverlay && Array.isArray(msg.mapOverlay.markers)
        && msg.mapOverlay.markers.some((m) => m && (m.kind === 'vehicle' || m.kind === 'vehicle_parking'))
    );
    const notTile = typeof worldMapMode !== 'undefined' && worldMapMode !== 'tile';
    el.classList.toggle('hidden', !(enabled && hasVehicleMarkers && notTile));
}

function flashMapOverlayMarkerTooltip(marker) {
    if (typeof focusReliefMarker === 'function' && focusReliefMarker(marker)) { return; }
    const hit = _overlayMarkerHits.find((h) => h.marker && h.marker.id === marker.id);
    if (!hit) { return; }
    const panel = document.getElementById('world-overmap');
    const canvas = document.getElementById('world-overmap-canvas');
    if (!panel || !canvas) { return; }
    const rect = canvas.getBoundingClientRect();
    showMapOverlayTooltip(marker, rect.left + hit.px, rect.top + hit.py, hit.cluster);
    window.setTimeout(() => hideMapOverlayTooltip(), 3200);
}

window.focusVehicleOnMap = function focusVehicleOnMap(vehicleId) {
    if (!vehicleId || !_tileOvermapMsg) { return; }
    const markers = _tileOvermapMsg.mapOverlay && Array.isArray(_tileOvermapMsg.mapOverlay.markers)
        ? _tileOvermapMsg.mapOverlay.markers
        : [];
    const marker = markers.find((m) => {
        const vid = window.LR_vehicleLabels?.vehicleIdFromOverlayMarker?.(m);
        return vid === vehicleId;
    });
    if (typeof activateStatusPane === 'function') {
        activateStatusPane('pane-world', true);
    } else {
        document.getElementById('tab-btn-world')?.click();
    }
    if (typeof setWorldMapMode === 'function') {
        setWorldMapMode('tile', { persist: true });
    }
    requestAnimationFrame(() => {
        drawTileOvermap();
        if (marker) {
            requestAnimationFrame(() => flashMapOverlayMarkerTooltip(marker));
        }
    });
};

function getRegionFogVisibility(regionId, fog) {
    if (!fog || !regionId) { return 'discovered'; }
    const discovered = new Set(fog.discoveredRegionIds || []);
    const rumored = new Set(fog.rumoredRegionIds || []);
    if (discovered.has(regionId)) { return 'discovered'; }
    if (rumored.has(regionId)) { return 'rumored'; }
    return 'unknown';
}

function buildPinMetaMap(msg) {
    const map = new Map();
    const catalog = Array.isArray(msg.locationPinCatalog) ? msg.locationPinCatalog : [];
    for (const entry of catalog) {
        if (entry?.locationId) { map.set(entry.locationId, entry); }
    }
    return map;
}

function buildRegionFeedbackMapFromMsg(msg) {
    const map = new Map();
    const rows = Array.isArray(msg.regionMapFeedback) ? msg.regionMapFeedback : [];
    for (const row of rows) {
        if (row?.regionId) { map.set(row.regionId, row); }
    }
    return map;
}

function drawDangerRing(ctx, px, py, tier, cell) {
    if (tier !== 'medium' && tier !== 'high') { return; }
    ctx.save();
    ctx.strokeStyle = tier === 'high' ? 'rgba(192,64,64,0.95)' : 'rgba(232,168,56,0.9)';
    ctx.lineWidth = tier === 'high' ? 2.5 : 2;
    ctx.beginPath();
    ctx.arc(px, py, cell * (tier === 'high' ? 0.88 : 0.72), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

function drawMapEventBadge(ctx, px, py, cell, severity) {
    const glyph = severity === 'critical' ? '‼' : '🔥';
    ctx.font = `600 ${Math.max(7, cell - 1)}px sans-serif`;
    drawOvermapOutlinedText(ctx, glyph, px + cell * 0.65, py - cell * 0.45, '#ffb347');
}

function resolveTileRegionFog(tx, ty, cols, rows, layout, fog) {
    if (!fog || !Array.isArray(layout) || layout.length === 0) { return 'discovered'; }
    const leftPct = ((tx + 0.5) / cols) * 100;
    const topPct = ((ty + 0.5) / rows) * 100;
    let bestId = layout[0].regionId;
    let bestScore = Infinity;
    for (const entry of layout) {
        const dx = entry.leftPct - leftPct;
        const dy = entry.topPct - topPct;
        const radius = Math.max(2, entry.radiusPct || 7);
        const score = Math.sqrt(dx * dx + dy * dy) / radius;
        if (score < bestScore) {
            bestScore = score;
            bestId = entry.regionId;
        }
    }
    return getRegionFogVisibility(bestId, fog);
}

/** Same integer hash as tileOvermapCore.hash2 — cosmetic per-tile variation only. */
function overmapHash(x, y, s) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function drawOvermapTile(ctx, tx, ty, cell, style, glyph, fg) {
    ctx.fillStyle = style.bg;
    ctx.fillRect(tx * cell, ty * cell, cell, cell);
    ctx.fillStyle = fg;
    ctx.fillText(glyph, tx * cell + cell / 2, ty * cell + cell / 2 + 1);
}

function drawOvermapOutlinedText(ctx, text, x, y, fill) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
}

/** Scales the alpha channel of an `rgba(...)` string; returns the input unchanged if it doesn't match. */
function scaleRgbaAlpha(rgba, factor) {
    const m = /^rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)$/.exec(rgba);
    if (!m) { return rgba; }
    const alpha = Math.max(0, Math.min(1, parseFloat(m[4]) * factor));
    return `rgba(${m[1]},${m[2]},${m[3]},${alpha.toFixed(3)})`;
}

/** "Full" effects tier only: sparse, deterministic rising embers over a hazard tile. Decorative, not persisted. */
function drawEmberParticle(ctx, tx, ty, cell, phase, seed) {
    const chance = overmapHash(tx, ty, seed + 311);
    if (chance > 0.18) { return; }
    const cycleMs = 1800;
    const t = ((phase + chance * cycleMs) % cycleMs) / cycleMs;
    const xJitter = (overmapHash(tx, ty, seed + 727) - 0.5) * cell * 0.6;
    const px = tx * cell + cell / 2 + xJitter;
    const py = ty * cell + cell * (1 - t * 0.9);
    const alpha = Math.max(0, 1 - t);
    if (alpha <= 0) { return; }
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(1, cell * 0.06), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function drawTileOvermap() {
    const canvas = document.getElementById('world-overmap-canvas');
    const empty = document.getElementById('world-overmap-empty');
    if (!canvas) { return; }

    const msg = _tileOvermapMsg;
    const om = msg && msg.tileOvermap;
    const hasData = Boolean(om && Array.isArray(om.tileRows) && om.tileRows.length > 0 && (msg.regionCount ?? 0) > 0);
    if (empty) { empty.classList.toggle('hidden', hasData); }
    canvas.style.display = hasData ? 'block' : 'none';
    if (!hasData) {
        renderMapOverlayLegend(null);
        if (typeof leaveWorldMap === 'function') { leaveWorldMap(); }
        return;
    }

    if (drawWorldMapStyle(msg, canvas)) { // the painted 2D map or the 3D map (86h, 86i)
        renderMapOverlayLegend(msg);
        syncVehicleTileHint(msg);
        return;
    }

    const panel = canvas.parentElement;
    const panelWidth = panel ? panel.clientWidth : 0;
    if (!panelWidth) { return; }

    const cell = Math.max(5, Math.floor(panelWidth / om.cols)) * (typeof waterTileZoom === 'number' ? waterTileZoom : 1);
    const dpr = window.devicePixelRatio || 1;
    const cssWidth = om.cols * cell;
    const cssHeight = om.rows * cell;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.style.borderRadius = '4px';

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(6, cell - 2)}px "Courier New", monospace`;

    const seed = om.seed >>> 0;
    const roadSet = new Set((om.roads || []).map(([x, y]) => `${x},${y}`));
    const themeKey = msg.overmapThemeKey || 'fantasy';
    const themeOverrides = TILE_OVERMAP_THEME_OVERRIDES[themeKey] || {};

    const fogLayout = Array.isArray(msg.fogRegionLayout) ? msg.fogRegionLayout : [];
    const fog = msg.fog;

    // Graphics Upgrade Track 1 (Atmosphere Pass): when motion is disabled, every branch below
    // falls back to the original static formula, so the rendered frame is unchanged from before.
    const motionOn = Boolean(window.LR_anim && window.LR_anim.isMotionEnabled());
    const effectsTier = window.LR_anim ? window.LR_anim.getEffectsTier() : 'light';

    for (let ty = 0; ty < om.rows; ty++) {
        const row = om.tileRows[ty] || '';
        for (let tx = 0; tx < om.cols; tx++) {
            const code = row[tx] || 'o';
            const style = themeOverrides[code] || TILE_OVERMAP_ASCII_THEME[code] || TILE_OVERMAP_ASCII_THEME.o;
            const variant = overmapHash(tx, ty, seed + 99);
            let glyph;
            if (motionOn && TILE_OVERMAP_WATER_CODES.has(code)) {
                const cyclePos = (variant * style.glyphs.length + _tileAnimPhase / 500) % style.glyphs.length;
                glyph = style.glyphs[Math.floor(cyclePos)];
            } else {
                glyph = style.glyphs[Math.floor(variant * style.glyphs.length)];
            }
            let fg = style.fg[Math.floor(overmapHash(tx, ty, seed + 55) * style.fg.length)];
            if (roadSet.has(`${tx},${ty}`)) {
                glyph = TILE_OVERMAP_WATER_CODES.has(code) ? '=' : '·';
                fg = TILE_OVERMAP_WATER_CODES.has(code) ? '#8aa0b8' : '#c9b083';
            }
            drawOvermapTile(ctx, tx, ty, cell, style, glyph, fg);

            const tileFog = resolveTileRegionFog(tx, ty, om.cols, om.rows, fogLayout, fog);
            if (tileFog === 'unknown') {
                ctx.fillStyle = 'rgba(6, 8, 14, 0.78)';
                ctx.fillRect(tx * cell, ty * cell, cell, cell);
            } else if (tileFog === 'rumored') {
                ctx.fillStyle = 'rgba(10, 14, 22, 0.42)';
                ctx.fillRect(tx * cell, ty * cell, cell, cell);
            }
        }
    }

    const regionFeedbackMap = buildRegionFeedbackMapFromMsg(msg);
    const pinMetaMap = buildPinMetaMap(msg);

    const hazardGroups = Array.isArray(om.hazards) ? om.hazards : [];
    for (const group of hazardGroups) {
        const hz = TILE_OVERMAP_HAZARD_STYLE[group.hazard];
        if (!hz || !Array.isArray(group.tiles)) { continue; }
        for (const [tx, ty] of group.tiles) {
            const tileFog = resolveTileRegionFog(tx, ty, om.cols, om.rows, fogLayout, fog);
            if (tileFog !== 'discovered') { continue; }
            const regionId = resolveTileRegionId(tx, ty, om.cols, om.rows, fogLayout);
            const feedback = regionFeedbackMap.get(regionId);
            const boost = feedback?.dangerTier === 'high';
            let tint = boost ? hz.tint.replace('0.16', '0.28') : hz.tint;
            if (motionOn) {
                const offset = overmapHash(tx, ty, seed + 613) * Math.PI * 2;
                tint = scaleRgbaAlpha(tint, 0.8 + 0.2 * Math.sin(_tileAnimPhase / 900 + offset));
            }
            ctx.fillStyle = tint;
            ctx.fillRect(tx * cell, ty * cell, cell, cell);
            ctx.fillStyle = hz.fg;
            ctx.fillText(hz.glyph, tx * cell + cell / 2, ty * cell + cell / 2 + 1);
            if (motionOn && effectsTier === 'full') {
                drawEmberParticle(ctx, tx, ty, cell, _tileAnimPhase, seed);
            }
        }
    }

    function resolveTileRegionId(tx, ty, cols, rows, layout) {
        if (!layout.length) { return ''; }
        const leftPct = ((tx + 0.5) / cols) * 100;
        const topPct = ((ty + 0.5) / rows) * 100;
        let bestId = layout[0].regionId;
        let bestScore = Infinity;
        for (const entry of layout) {
            const dx = entry.leftPct - leftPct;
            const dy = entry.topPct - topPct;
            const radius = Math.max(2, entry.radiusPct || 7);
            const score = Math.sqrt(dx * dx + dy * dy) / radius;
            if (score < bestScore) {
                bestScore = score;
                bestId = entry.regionId;
            }
        }
        return bestId;
    }

    if (typeof drawWaterNavigationCanvas === 'function') drawWaterNavigationCanvas(ctx, msg, cssWidth, cssHeight);
    const pins = Array.isArray(msg.cartographyPins) ? msg.cartographyPins : [];
    ctx.font = `600 ${Math.max(8, cell)}px "Courier New", monospace`;
    let currentPin = null;
    for (const pin of pins) {
        if (typeof pin.leftPct !== 'number' || typeof pin.topPct !== 'number') { continue; }
        const pinFog = getRegionFogVisibility(pin.regionId, fog);
        if (pinFog === 'unknown') { continue; }
        const px = (pin.leftPct / 100) * cssWidth;
        const py = (pin.topPct / 100) * cssHeight;
        const meta = pin.locationId ? pinMetaMap.get(pin.locationId) : null;
        const isCurrent = pin.locationId && pin.locationId === msg.currentLocationId;
        if (meta?.dangerTier) { drawDangerRing(ctx, px, py, meta.dangerTier, cell); }
        if (meta?.mapHighlight) {
            drawMapEventBadge(ctx, px, py, cell, meta.highlightSeverity || 'info');
        }
        if (isCurrent) { currentPin = { pin, px, py, pinFog, meta }; continue; }
        const glyph = pinFog === 'rumored' ? '?' : '⌂';
        const pinColor = pinFog === 'rumored' ? '#9aa8b8' : (meta?.dangerTier === 'high' ? '#f0a0a0' : '#e8c87a');
        drawOvermapOutlinedText(ctx, glyph, px, py, pinColor);
        if (meta?.dangerTier === 'high') {
            drawOvermapOutlinedText(ctx, '⚠', px + cell * 0.55, py - cell * 0.35, '#ffb0a0');
        }
    }
    if (currentPin) {
        ctx.font = `600 ${Math.max(10, cell + 3)}px "Courier New", monospace`;
        if (motionOn) {
            ctx.globalAlpha = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(_tileAnimPhase / 700));
        }
        drawOvermapOutlinedText(ctx, '@', currentPin.px, currentPin.py, '#ffd75f');
        ctx.globalAlpha = 1;
        if (currentPin.pinFog === 'discovered') {
            ctx.font = '600 11px sans-serif';
            const label = currentPin.pin.locationName || currentPin.pin.locationId || '';
            const lx = Math.min(Math.max(currentPin.px, 30), cssWidth - 30);
            drawOvermapOutlinedText(ctx, label, lx, Math.min(currentPin.py + cell + 8, cssHeight - 6), '#ffe9a8');
        }
    }

    ctx.font = '600 11px sans-serif';
    const labels = Array.isArray(msg.cartographyRegionLabels) ? msg.cartographyRegionLabels : [];
    for (const label of labels) {
        if (typeof label.leftPct !== 'number' || typeof label.topPct !== 'number') { continue; }
        const labelFog = getRegionFogVisibility(label.regionId, fog);
        if (labelFog === 'unknown') { continue; }
        const lx = Math.min(Math.max((label.leftPct / 100) * cssWidth, 36), cssWidth - 36);
        const ly = Math.min(Math.max((label.topPct / 100) * cssHeight, 10), cssHeight - 6);
        const feedback = regionFeedbackMap.get(label.regionId);
        let labelText = label.regionName || label.regionId || '';
        if (labelFog === 'discovered' && feedback?.factionType) {
            const icons = { hostile: '💀', neutral: '⚖️', friendly: '🤝', 'player-faction': '⭐' };
            const icon = icons[feedback.factionType] || '';
            if (icon) { labelText = `${icon} ${labelText}`; }
        }
        const color = labelFog === 'rumored' ? '#8a98a8' : '#b8c4d0';
        drawOvermapOutlinedText(ctx, labelText, lx, ly, color);
    }

    drawMapOverlayMarkers(ctx, msg, cell, cssWidth, cssHeight);
    renderMapOverlayLegend(msg);
    syncVehicleTileHint(msg);
    hideMapOverlayTooltip();
}
