'use strict';
/**
 * Puts the compiled combat core into one file that a browser can load:
 *   node scripts/build_field_battle.js               -> out/webview/field-core.js
 *   node scripts/build_field_battle.js --page <dir>  -> also a page that opens without VS Code
 * Runs after tsc. Only our own modules may go in; anything of Node's is an error,
 * except the hash that names a battle for its record, which the page does not use.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'out');
const HASH_STAND_IN = "exports.createHash = () => ({ update() { return this; }, digest: () => '' });";

function bundleFieldCore(entry = path.join(outDir, 'fieldBattleWebCore.js')) {
    const ids = new Map();
    const bodies = [];
    const add = (file) => {
        if (ids.has(file)) { return ids.get(file); }
        const id = ids.size;
        ids.set(file, id);
        const source = file === 'crypto' ? HASH_STAND_IN : fs.readFileSync(file, 'utf8')
            .replace(/^\/\/# sourceMappingURL=.*$/m, '')
            .replace(/\brequire\((['"])([^'"]+)\1\)/g, (_, _quote, name) => {
                if (name === 'crypto' || name === 'node:crypto') { return `require(${add('crypto')})`; }
                if (!name.startsWith('.')) { throw new Error(`${path.basename(file)} needs "${name}", which a browser does not have`); }
                return `require(${add(require.resolve(path.resolve(path.dirname(file), name)))})`;
            });
        bodies[id] = `/* ${file === 'crypto' ? file : path.basename(file)} */ function (exports, require, module) {\n${source}\n}`;
        return id;
    };
    add(entry);
    return `var Core = (function () {
var made = {}, parts = [
${bodies.join(',\n')}
];
function need(id) {
  if (!made[id]) { var module = made[id] = { exports: {} }; parts[id](module.exports, need, module); }
  return made[id].exports;
}
return need(0);
})();
`;
}

function writeStandalonePage(dir, core) {
    const { renderFieldPage } = require(path.join(outDir, 'fieldPracticeCore.js'));
    const from = path.join(root, 'webview', 'field-battle');
    fs.mkdirSync(dir, { recursive: true });
    const template = fs.readFileSync(path.join(from, 'index.html'), 'utf8')
        .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '').replace(/ nonce="\{\{nonce\}\}"/g, '')
        .replace('<link ', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=Zen+Maru+Gothic:wght@500;700&display=swap">\n<link ');
    fs.writeFileSync(path.join(dir, 'index.html'), renderFieldPage(template, {
        title: '戦車狩りと小隊長', styleUri: 'field-battle.css', scriptUri: 'field-battle.js', partyUri: 'field-party.js', coreUri: 'core.js', cspSource: '', nonce: '',
    }));
    for (const name of ['field-battle.css', 'field-battle.js', 'field-party.js']) { fs.copyFileSync(path.join(from, name), path.join(dir, name)); }
    fs.writeFileSync(path.join(dir, 'core.js'), core);
}

module.exports = { bundleFieldCore };

if (require.main === module) {
    const core = bundleFieldCore();
    fs.mkdirSync(path.join(outDir, 'webview'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'webview', 'field-core.js'), core);
    const at = process.argv.indexOf('--page');
    if (at > 0) { writeStandalonePage(path.resolve(process.argv[at + 1]), core); }
}
