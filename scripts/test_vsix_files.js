'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { checkVsixFiles, REQUIRED } = require('./check_vsix_files');

const root = path.join(__dirname, '..');
// vsce writes these three under other names.
const source = { 'readme.md': 'README.md', 'changelog.md': 'CHANGELOG.md', 'LICENSE.txt': 'LICENSE' };
for (const file of REQUIRED) {
    assert(fs.existsSync(path.join(root, source[file] || file)), `the packaging check asks for a file that is gone: ${file}`);
}

const whole = REQUIRED.map((f) => 'extension/' + (f.endsWith('/') ? f + 'a.json' : f));
assert.deepStrictEqual(checkVsixFiles(whole), { count: whole.length, missing: [], extra: [] });
assert.deepStrictEqual(checkVsixFiles(whole.filter((f) => !f.endsWith('out/extension.js'))).missing, ['out/extension.js']);
assert.deepStrictEqual(checkVsixFiles([...whole, 'extension/docs/notes.md', 'extension/out/a.test.js']).extra, ['docs/notes.md', 'out/a.test.js']);
console.log('test_vsix_files: OK');
