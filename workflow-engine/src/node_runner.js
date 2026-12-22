/**
 * Executes an n8n Code-node JS snippet with a minimal n8n-compatible shim.
 * Input (JSON via stdin): { code, items, nodeOutputs, $json, $now }
 * Output (JSON via stdout): { items: [ {json:...}, ... ] }
 */
const fs = require('fs');

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

function normalizeItems(out, inputItems) {
  // n8n Code node allows: return [{json:{}}]; or return items; or return {json:{}}
  if (out === undefined || out === null) {
    // no explicit return: n8n uses last expression in some cases, but we can't capture it.
    // fall back to input items (common no-op) 
    return inputItems;
  }
  let arr = out;
  if (!Array.isArray(arr)) {
    // single item, single json, or a primitive return value (e.g. an expression
    // such as `return ($json.query);` used by parameter expressions)
    if (arr && typeof arr === 'object' && ('json' in arr || 'binary' in arr)) arr = [arr];
    else if (arr && typeof arr === 'object') arr = [{ json: arr }];
    else arr = [{ json: { value: arr } }];
  }
  return arr.map(it => {
    if (it && typeof it === 'object' && ('json' in it)) return it;
    if (it && typeof it === 'object') return { json: it };
    return { json: { value: it } };
  });
}

function makeSelector(nodeOutputs, nodeName) {
  const entries = nodeOutputs[nodeName] || [];
  return {
    first: () => entries[0] || { json: {} },
    last: () => entries[entries.length - 1] || { json: {} },
    all: () => entries.length ? entries : [],
    item: entries[0] || { json: {} },
  };
}

(async () => {
  const raw = readStdin();
  let payload;
  try { payload = JSON.parse(raw || '{}'); } catch (e) {
    process.stdout.write(JSON.stringify({ error: 'Invalid JSON input: ' + e.message }));
    process.exit(1);
  }
  const code = payload.code || '';
  const items = Array.isArray(payload.items) ? payload.items : [];
  const nodeOutputs = payload.nodeOutputs || {};
  const extra = payload.extra || {};

  // n8n globals/shims
  const $input = {
    first: () => items[0] || { json: {} },
    last: () => items[items.length - 1] || { json: {} },
    all: () => items,
    item: items[0] || { json: {} },
  };
  const $ = (name) => makeSelector(nodeOutputs, name);
  const $json = (items[0] && items[0].json) || {};
  const $node = $;
  const $now = new Date();
  const $today = new Date($now.getFullYear(), $now.getMonth(), $now.getDate());
  const helpers = { httpRequest: async () => { throw new Error('helpers.httpRequest not implemented in shim'); } };

  try {
    // Provide common globals. Wrap as async function so `await` works if used.
    const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
    const fn = new AsyncFunction(
      'items', '$input', '$', '$json', '$node', '$now', '$today', 'helpers', 'Buffer', 'console', 'require',
      '"use strict";\n' + code
    );
    const out = await fn(items, $input, $, $json, $node, $now, $today, helpers, Buffer, console, require);
    const resultItems = normalizeItems(out, items);
    process.stdout.write(JSON.stringify({ items: resultItems }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ error: String(e && e.stack || e), nodeOutputsKeys: Object.keys(nodeOutputs) }));
    process.exit(2);
  }
})();
