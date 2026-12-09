// Run: node apps-script/test-parse.js
const fs = require('fs'), assert = require('assert');
const src = fs.readFileSync(__dirname + '/Code.gs', 'utf8');
const m = src.match(/function parseClaudeBody_[\s\S]*?\n}\n/);
const parseClaudeBody_ = new Function(m[0] + '; return parseClaudeBody_;')();
const reply = { lang: 'id', verses: [{ ref: 'Matius 11:28', text: 'Marilah ...', translation: 'TB' }], detect: { type: 'none', title: '', matches_prayer_id: null } };

assert.deepStrictEqual(parseClaudeBody_(JSON.stringify({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'hi' }, { type: 'tool_use', name: 'reply_with_verses', input: reply }] })), reply);
assert.deepStrictEqual(parseClaudeBody_(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here:\n```json\n' + JSON.stringify(reply) + '\n```' }] })), reply);
assert.throws(() => parseClaudeBody_(JSON.stringify({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"lang":"id","verses":[{"ref":"Mat' }] })), /cut off \(max_tokens\)/);
assert.throws(() => parseClaudeBody_(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'nope' }] })), /stop_reason: end_turn/);
assert.throws(() => parseClaudeBody_('<html>'), /unreadable/);
console.log('all parse tests passed');
