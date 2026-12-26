#!/usr/bin/env node
'use strict';
/** The world diagram opens with readable names and the current place in view, however wide it is. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'webview', 'modules', '85-world.js'), 'utf8');
const start = source.indexOf('let _mapPanZoomReady');
const end = source.indexOf('function addMapPanZoomHint(');
assert(start >= 0 && end > start);
const context = vm.createContext({ document: {} });
vm.runInContext(`${source.slice(start, end)}
globalThis.home = homeMapView; globalThis.state = () => ({ ..._mapPanState });`, context);

const ROOM = { width: 254, height: 300 };
/** A diagram `units` wide, drawn at the width of the panel, with the current place at a share of its size. */
function open(units, ratio, at) {
    const width = ROOM.width;
    const height = width * ratio;
    const rect = (left, top, w, h) => ({ left, top, width: w, height: h });
    const node = at && { textContent: '★ here', getBoundingClientRect: () => rect(at.x * width, at.y * height, 0, 0) };
    const svg = {
        style: {}, viewBox: { baseVal: { width: units } },
        getBoundingClientRect: () => rect(0, 0, width, height),
        querySelector: () => null, querySelectorAll: () => (node ? [node] : []),
    };
    context.home({ querySelector: () => svg, getBoundingClientRect: () => rect(0, 0, ROOM.width, ROOM.height) }, 16);
    const { scale, tx, ty } = context.state();
    return { text: 16 * (width / units) * scale, scale, tx, ty, width: width * scale, height: height * scale,
        here: at && { x: tx + at.x * width * scale, y: ty + at.y * height * scale } };
}

for (const units of [300, 640, 3148]) {
    for (const x of [0.02, 0.5, 0.98]) {
        const view = open(units, 0.6, { x, y: 0.5 });
        assert(view.text >= 10.99, `${units}: names are ${view.text}px`);
        assert(view.here.x >= 0 && view.here.x <= ROOM.width, `${units}: the current place is off the side`);
        assert(view.here.y >= 0 && view.here.y <= ROOM.height, `${units}: the current place is off the top or bottom`);
        assert(view.tx <= 0.01 && view.tx + view.width >= ROOM.width - 0.01, `${units}: empty space beside the map`);
    }
}
assert.strictEqual(open(200, 0.6).scale, 1, 'a small diagram is not enlarged');

// Not on screen yet: nothing is measured, and nothing breaks.
const hidden = { style: {}, viewBox: { baseVal: { width: 640 } }, getBoundingClientRect: () => ({ width: 0, height: 0 }) };
context.home({ querySelector: () => hidden, getBoundingClientRect: () => ({ width: 0, height: 0 }) }, 16);
assert.strictEqual(JSON.stringify(context.state()), '{"scale":1,"tx":0,"ty":0}');

console.log('OK: world map home view');
