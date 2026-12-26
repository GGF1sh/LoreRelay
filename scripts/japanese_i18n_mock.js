'use strict';
// Stands in for out/i18n (which needs VS Code) in host tests: the real Japanese strings.
const ja = require('../locales/ja.json');
exports.t = (key, vars = {}) => Object.entries(vars).reduce((text, [name, value]) => text.split(`{${name}}`).join(String(value)), ja[key] ?? key);
