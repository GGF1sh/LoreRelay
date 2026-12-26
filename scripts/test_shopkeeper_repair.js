#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'out');
const gatePath = path.join(out, 'shopkeeperRequestGate.js');
const corePath = path.join(out, 'shopkeeperDirectTradeCore.js');
const persistPath = path.join(out, 'livingWorldCommercePersist.js');
for (const file of [gatePath, corePath, persistPath]) assert(fs.existsSync(file), `${file} missing; run compile`);

function loadPersist(gameOk, worldOk) {
    delete require.cache[require.resolve(persistPath)];
    const original = Module._load;
    Module._load = function(request) {
        if (request === './stateManager') return { commitGameState() { return { ok: gameOk }; } };
        if (request === './worldState') return {
            loadWorldState() { return { worldTurn: 1, markets: {} }; },
            saveWorldState() { return worldOk; },
        };
        if (request === './workspaceWriteHealth') return { recordSplitBrainRisk() {} };
        return original.apply(this, arguments);
    };
    try { return require(persistPath); } finally { Module._load = original; }
}

async function main() {
    const { createShopkeeperRequestGate } = require(gatePath);
    const gate = createShopkeeperRequestGate(2);
    let executions = 0;
    let release;
    const firstExecution = () => new Promise((resolve) => { executions++; release = () => resolve({ type: 'shopkeeperDirectTradeResult', requestId: 'request_001', ok: true, receipt: { persisted: true } }); });
    const first = gate.run('workspace-a', 'request_001', firstExecution);
    const duplicatePending = gate.run('workspace-a', 'request_001', firstExecution);
    const busy = await gate.run('workspace-a', 'request_002', async () => { executions++; throw new Error('must not execute'); });
    assert.strictEqual(busy.ok, false); assert.strictEqual(busy.rejection.code, 'TRADE_IN_PROGRESS'); assert.strictEqual(executions, 1);
    release();
    const [one, same] = await Promise.all([first, duplicatePending]);
    assert.deepStrictEqual(same, one); assert.strictEqual(executions, 1, 'same pending request applies once');
    const replay = await gate.run('workspace-a', 'request_001', async () => { executions++; throw new Error('must not replay'); });
    assert.deepStrictEqual(replay, one); assert.strictEqual(executions, 1, 'completed replay applies no second trade');
    const next = await gate.run('workspace-a', 'request_003', async () => { executions++; return { type: 'shopkeeperDirectTradeResult', requestId: 'request_003', ok: true }; });
    assert.strictEqual(next.ok, true); assert.strictEqual(executions, 2, 'new request after completion executes');
    gate.clearWorkspace('workspace-a'); gate.dispose();

    for (const [gameOk, worldOk, expectedOk, expectedPartial] of [
        [true, true, true, false], [false, false, false, false], [true, false, false, true], [false, true, false, true],
    ]) {
        const persist = loadPersist(gameOk, worldOk); persist.resetCommercePersistForTests();
        persist.scheduleCommercePersist({ gameState: { entries: [] }, commerce: { credits: 1, cargo: [], transportId: 'wagon' }, markets: { m: {} } });
        const result = persist.flushScheduledCommercePersist();
        assert.strictEqual(result.ok, expectedOk); assert.strictEqual(result.partial, expectedPartial);
        assert.strictEqual(result.gameOk, gameOk); assert.strictEqual(result.worldOk, worldOk);
    }

    const { parseShopkeeperIntent } = require(corePath);
    const valid = { op: 'buy', marketLocationId: 'market', commodityId: 'wheat' };
    assert(parseShopkeeperIntent({ ...valid, qty: 1 }));
    for (const qty of [1.5, NaN, Infinity, -1, 0, 1000, '1']) assert.strictEqual(parseShopkeeperIntent({ ...valid, qty }), undefined);

    const ui = fs.readFileSync(path.join(root, 'webview', 'modules', '85-world.js'), 'utf8');
    const bundle = fs.readFileSync(path.join(root, 'webview', 'script.js'), 'utf8');
    const extension = fs.readFileSync(path.join(root, 'src', 'extension.ts'), 'utf8');
    const report = fs.readFileSync(path.join(root, 'docs', 'ai-tasks', 'NOAI-PLAY-P2-SHOPKEEPER-DIRECT-TRADE.md'), 'utf8');
    assert(ui.includes("msg.requestId !== _shopkeeperPendingRequestId"), 'stale response correlation guard missing');
    assert(bundle.includes('shopkeeperDirectTrade') && bundle.includes('webview.world.actionHubOpen'), 'committed shipped bundle lacks repair');
    assert(![ui, bundle, report].some((text) => text.includes('証らす')), 'old copy remains');
    // The screen refresh that follows a trade keeps the line that says what was bought; an unfinished review is cleared.
    const fn = (name) => { const at = ui.indexOf(`function ${name}(`); assert(at >= 0, name); return ui.slice(at, ui.indexOf('\n}', at) + 2).replace(/\r/g, ''); };
    const refresh = (state, text) => {
        const review = { state, textContent: text, getAttribute() { return this.state; }, setAttribute(_name, value) { this.state = value; } };
        const run = new Function('_playerActionHub', 'T', `let _shopkeeperPreviewReady, _shopkeeperPreviewId, _shopkeeperConfirmationToken, _shopkeeperInFlight = false, _hubMutationInFlight = null;
            const hubRecomputeMarket = () => {}, renderHubHeader = () => {}, hubRefreshTradeOptions = () => {}, hubRenderTradeProjection = () => {};
            const hubInvalidateOtherPreviews = () => {};
            ${fn('hubInvalidateTradePreview')} ${fn('refreshPlayerActionHub')} refreshPlayerActionHub();`);
        run({ querySelector: (sel) => (sel === '#shopkeeper-review' ? review : null) }, () => 'hint');
        return [review.state, review.textContent];
    };
    assert.deepStrictEqual(refresh('success', 'bought'), ['success', 'bought']);
    assert.deepStrictEqual(refresh('success-stale', 'bought'), ['success-stale', 'bought']);
    assert.deepStrictEqual(refresh('ready', 'review'), ['idle', 'hint']);
    // A travel or end-of-day review made before the world changed can no longer be confirmed.
    const stale = (section, inFlight) => {
        const parts = {}; const calls = [];
        const part = (sel) => (parts[sel] ??= { disabled: false, setAttribute(_name, value) { this.state = value; } });
        const left = new Function('_playerActionHub', 'T', 'hubLoadEndDay', `let _marketTravelPreviewReady = true, _marketTravelConfirmationToken = 'a', _endDayPreviewReady = true, _endDayConfirmationToken = 'b', _endDayLoaded = true;
            const _playerActionHubSection = ${JSON.stringify(section)}, _hubMutationInFlight = ${JSON.stringify(inFlight)};
            ${fn('hubInvalidateOtherPreviews')} hubInvalidateOtherPreviews();
            return [_marketTravelPreviewReady, _marketTravelConfirmationToken, _endDayPreviewReady, _endDayConfirmationToken, _endDayLoaded];`)({ querySelector: part }, (key) => key, () => calls.push('endDay'));
        return { left, calls, travel: part('#market-travel-confirm').disabled, day: part('#end-day-confirm').disabled };
    };
    assert.deepStrictEqual(stale('trade', null), { left: [false, null, false, null, false], calls: [], travel: true, day: true });
    assert.deepStrictEqual(stale('endday', null).calls, ['endDay'], 'the open end-of-day review is made again');
    assert.deepStrictEqual(stale('endday', 'endday').left.slice(2), [true, 'b', true], 'a submitted day is left alone');
    assert.deepStrictEqual(stale('travel', 'travel').left.slice(0, 2), [true, 'a'], 'a submitted trip is left alone');
    // After a trip the destinations are listed again, so the way back is offered.
    const lists = new Function(`let _worldViewMsg = { currentLocationId: 'a' }, _marketTravelLoaded = false, _marketTravelPreviewReady, _marketTravelPreviewDestinationId, asked = 0;
        const vscode = { postMessage() { asked++; } }; ${fn('hubLoadTravel')}
        hubLoadTravel(); hubLoadTravel(); const first = asked; _worldViewMsg = { currentLocationId: 'b' }; hubLoadTravel(); return [first, asked];`)();
    assert.deepStrictEqual(lists, [1, 2]);
    // The extracted service's real persistence failures are covered by
    // test_game_action_commerce.js, rather than extension.ts source ordering.
    console.log('shopkeeper repair tests passed.');
}

main().catch((error) => { console.error(error.stack || error); process.exit(1); });
