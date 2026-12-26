import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { webcrypto, createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { catalog, render, inject } from './releases.mjs';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const config = JSON.parse(read('releases.json'));
const inventory = JSON.parse(read('release-assets.json'));
const html = read('index.html');
const pool = read('pool.html');
const groups = catalog(config);

test('all rendered links are pinned, versioned and accompanied by matching digests and manifests', () => {
  for (const {items,tag,base} of Object.values(groups)) {
    for (const [id,{name,checksum}] of Object.entries(items)) {
      const row = html.split(`id="btn-${id}"`)[1].split('</details>')[0];
      assert.ok(row.includes(`${base}/download/${tag}/${name}"`),name);
      assert.ok(row.includes(`${base}/download/${tag}/${checksum}"`),checksum);
      assert.ok(row.includes(`<code>${inventory[tag][name][1]}</code>`));
    }
  }
  for(const page of [html,pool]) {
    assert.equal(inject(page,render(config,inventory)),page);
    const ids = [...page.matchAll(/ id="([^"]+)"/g)].map(match=>match[1]);
    assert.equal(new Set(ids).size,ids.length);
    for(const [,id] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id),id);
    assert.ok(!page.includes('releases/latest') && !page.includes('api.github.com'));
  }
});

test('each channel fails on missing, incomplete or incorrect checksum metadata', () => {
  for (const {items, tag} of Object.values(groups)) {
    const {name,checksum} = Object.values(items)[0];
    const broken = structuredClone(inventory);
    delete broken[tag][checksum];
    assert.throws(()=>render(config,broken),/Missing/);
    broken[tag][checksum]=inventory[tag][checksum];
    broken[tag][name]=[513,'abcd'];
    assert.throws(()=>render(config,broken),/invalid/);
  }
  for (const wrong of [config.mobile,config.beta.tag,'latest','v1.0.2-desktop/path']) {
    assert.throws(()=>catalog({...config,desktop:wrong}),/Invalid desktop/);
  }
});

test('beta visibility is independent of every stable package and rejects ambiguous configuration', () => {
  const hidden = structuredClone(config);
  hidden.beta.published = hidden.linuxBeta.published = false;
  const disabled = render(hidden,inventory);
  assert.ok(disabled.featured.includes(groups.desktop.items['win-setup'].name));
  assert.ok(!disabled.beta.includes('/download/'));
  assert.equal(disabled.linuxBeta,'');
  const enabled = structuredClone(config);
  enabled.beta.published = enabled.linuxBeta.published = true;
  const data = structuredClone(inventory);
  const versions = catalog(enabled);
  for (const {items,tag} of [versions.beta,versions.linuxBeta]) {
    data[tag] = {};
    for (const {name,checksum} of Object.values(items)) {
      data[tag][name]=[1000,'0'.repeat(64)];
      data[tag][checksum]=[256,'1'.repeat(64)];
    }
  }
  const both = render(enabled,data);
  assert.equal(both.featured,disabled.featured);
  assert.equal((both.beta.match(/id="btn-/g)||[]).length,2);
  assert.equal((both.linuxBeta.match(/id="btn-/g)||[]).length,3);
  assert.ok(both.beta.includes('Unsigned') && both.beta.includes('manual'));
  enabled.beta.published='false';
  assert.throws(()=>catalog(enabled));
});

test('pool guide covers precisely the archive and checksum offered in the catalog', () => {
  const {name,checksum} = groups.pool.items.pool;
  assert.ok(pool.includes(`sha256sum -c ${checksum}`));
  assert.ok(pool.includes(`gh attestation verify ${name} --repo Moskyera/fullnodedev`));
  assert.ok(pool.includes(`tar -xzf ${name}`));
  assert.ok(pool.includes(`/${groups.pool.tag}/${name}`));
  assert.ok(html.includes('href="pool.html"'));
});

test('file checker handles matched, corrupted and unknown packages without upload', async () => {
  const original = Buffer.from('local test package');
  const name = 'package.zip';
  const checksum = createHash('sha256').update(original).digest('hex');
  let handler;
  const output = {};
  const input = { addEventListener(event,callback) { handler=callback; } };
  const checker = { hidden:true, querySelector(id) { return id==='#result'?output:input; } };
  const document = {
    querySelector(){return checker;},
    querySelectorAll(){return [{querySelector(node){return {textContent:node==='p'?name:checksum};}}];},
  };
  runInNewContext(read('assets/downloads.js'),{document,window:{crypto:webcrypto},crypto:webcrypto});
  assert.equal(checker.hidden,false);
  for (const [file,content,expected] of [
    [name,original,/matches the listed/],
    [name,Buffer.from('bad'),/mismatch/],
    ['other.exe',original,/Unknown/],
  ]) {
    input.files=[{name:file,size:content.byteLength,arrayBuffer:async()=>content}];
    await handler();
    assert.match(output.textContent,expected);
  }
});
