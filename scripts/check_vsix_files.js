'use strict';
// Checks the file names of a packaged VSIX: `unzip -Z1 lorerelay.vsix | node scripts/check_vsix_files.js`
const REQUIRED = [
    'package.json', 'package.nls.json', 'package.nls.ja.json', 'readme.md', 'changelog.md', 'LICENSE.txt',
    'out/extension.js', 'out/playerMcp.js',
    'webview/index.html', 'webview/script.js', 'webview/style.css',
    'webview/vendor/three.min.js', 'webview/vendor/mermaid.min.js',
    'webview/assets/genesis/background_fantasy.png',
    'webview/battle-view/battle-view.js',
    'webview/field-battle/index.html', 'webview/field-battle/field-battle.js', 'webview/field-battle/field-party.js', 'webview/field-battle/field-battle.css', 'out/webview/field-core.js',
    'locales/en.json', 'locales/ja.json', 'locales/zh-CN.json', 'locales/zh-TW.json',
    'resources/browser-start/settings.schema.json', 'resources/combat-abilities/v1-reference-abilities.json',
    'sample-scenarios/', 'remote-player/', 'comfyui/',
    'antigravity-skill/text-adventure-gm/scripts/deepseek_gm.py',
    'antigravity-skill/text-adventure-gm/scripts/comfyui_generate.py',
    'scripts/comfyui_generate_cartography.py', 'scripts/render_cartography_layout.py',
    'scripts/cartography_path_utils.py', 'scripts/cartography_theme_styles.py',
    'scripts/cartographyThemeStyles.json', 'scripts/package_scenario.py',
    'node_modules/ws/package.json', 'node_modules/zod/package.json',
    'node_modules/@modelcontextprotocol/client/package.json', 'node_modules/@modelcontextprotocol/server/package.json',
];
// Notes and tests for developers; some name folders of the computer they were written on.
const FORBIDDEN = [/^docs\//, /^src\//, /^test\//, /^scripts\/test_/, /^out\/.*\.test\.js$/, /^\.(git|claude|codex|test-runs|tmp|vscode)/,
    /^AI_/, /(^|\/)auth\.json$/, /\.(vsix|log|pem|env)$/];

function checkVsixFiles(names) {
    const files = names.filter((n) => n.startsWith('extension/') && !n.endsWith('/')).map((n) => n.slice('extension/'.length));
    const missing = REQUIRED.filter((want) => !files.some((f) => want.endsWith('/') ? f.startsWith(want) : f.toLowerCase() === want.toLowerCase()));
    const extra = files.filter((f) => FORBIDDEN.some((rule) => rule.test(f)));
    return { count: files.length, missing, extra };
}

module.exports = { checkVsixFiles, REQUIRED };

if (require.main === module) {
    const { count, missing, extra } = checkVsixFiles(require('fs').readFileSync(0, 'utf8').split(/\r?\n/));
    console.log(`${count} files`);
    if (missing.length) { console.error('Missing from the VSIX:\n  ' + missing.join('\n  ')); }
    if (extra.length) { console.error('Must not be in the VSIX:\n  ' + extra.slice(0, 20).join('\n  ')); }
    process.exit(missing.length || extra.length ? 1 : 0);
}
