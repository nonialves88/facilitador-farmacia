const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
test('scripts válidos e hashes CSP coerentes',()=>{
  assert.equal(scripts.length,2);
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  for(const script of scripts){
    new vm.Script(script);
    assert.ok(policy.includes("'sha256-"+crypto.createHash('sha256').update(script).digest('base64')+"'"));
  }
  assert.doesNotMatch(policy,/unsafe-inline|unsafe-eval/);
  assert.match(policy,/object-src 'none'/);
});
test('sem parser de planilha ou PDF legado',()=>{
  assert.doesNotMatch(html,/https?:[^"'\s]+(?:xlsx-js-style|\/xlsx\/0\.18\.5|pdf\.js\/3\.11\.174)/);
  assert.match(html,/xlsx-0\.20\.3\/package\/dist\/xlsx.full.min.js/);
  assert.match(html,/PDFJS_VERSION = "6\.5\.438"/);
  assert.match(html,/isEvalSupported:false, enableScripting:false/);
  assert.equal((html.match(/function ensurePdfReader\(/g)||[]).length,1);
  assert.equal((html.match(/function ensurePdfComposer\(/g)||[]).length,1);
  assert.equal((html.match(/pdfjsLib\.getDocument\(/g)||[]).length,1);
});
test('toda biblioteca carrega por mapa de integridade fixado',()=>{
  const manifest=JSON.parse(html.match(/var SCRIPT_INTEGRITY = Object\.freeze\((\{[\s\S]*?\})\);/)[1]);
  assert.equal(Object.keys(manifest).length,11);
  for(const [url,hash] of Object.entries(manifest)){
    assert.ok(url.startsWith('https://'));
    assert.match(hash,/^sha384-[A-Za-z0-9+/]{64}$/);
  }
  for(const m of html.matchAll(/(?:loadScript\(|ensureNamedLib\("[^"]+",)"(https:[^"]+)"/g)){
    assert.ok(manifest[m[1]],'URL sem SRI: '+m[1]);
  }
  assert.match(html,/s\.integrity = SCRIPT_INTEGRITY\[src\]/);
  assert.match(html,/subtle\.digest\("SHA-384", bytes\)/);
  assert.match(html,/integrity !== SCRIPT_INTEGRITY\[PDFJS_WORKER_URL\]/);
});
