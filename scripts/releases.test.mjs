import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { webcrypto, createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { catalog, render, inject, refreshPlan, fetchAssets } from './releases.mjs';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const config = JSON.parse(read('releases.json'));
const inventory = JSON.parse(read('release-assets.json'));
const html = read('index.html');
const pool = read('pool.html');
const start = read('start.html');
const groups = catalog(config);

test('setup guides match the published mainnet packages and preserve the separate Hub warning', () => {
  const docs = [...start.matchAll(/fullnodedev\/blob\/([^/]+)\//g)].map(m=>m[1]);
  assert.deepEqual(new Set(docs), new Set([groups.node.tag,groups.miner.tag]));
  assert.ok(pool.includes('/blob/'+groups.pool.tag+'/docs/POOL-OPERATOR.md'));
  for (const text of ['START-NODE.bat','START-NODE.sh','SETUP-MINER.bat','SETUP.bat','SETUP-LINUX.sh','hacash-db1.ini','No GPU']) {
    assert.ok(start.includes(text),text);
  }
  assert.ok(pool.includes('./START-NODE.sh') && !pool.includes('<code>./hacash</code>'));
  assert.ok(html.includes('Both parties must cooperate'));
  assert.ok(start.includes('hpay-db1.ini') && start.includes('mainnet-bounded-pilot'));
  assert.ok(start.includes('/v1/readiness/mainnet') && start.includes('trusted_bounded_pilot'));
  assert.ok(start.includes('No GPU') && start.includes('RX 9070 XT'));
  assert.ok(html.includes('16-round hashes') && start.includes('HACASH_REPEAT16_BENCH_SECONDS'));
  assert.ok(start.includes('X16RS repeat=16 CPU/GPU integrity self-test passed'));
  assert.ok(start.includes('PCI address') && start.includes('temperature limit'));
  assert.ok(start.includes('Max GPU temp') && start.includes('without throttling'));
  assert.ok(start.includes('fewer work groups'));
  assert.doesNotMatch(html + start, /repeat\s*=\s*1\b/);
  if (config.hubDownloads) {
    assert.ok(start.includes('/blob/'+groups.hub.tag+'/docs/HUB-OPERATOR.md'));
    for (const os of ['windows','linux']) assert.ok(html.includes('id="btn-hub-'+os+'"'));
  }
  assert.throws(()=>catalog({...config,node:'node-v1.0.10-hpay.4'}),/Invalid node/);
});

test('navigation between the three download and setup pages resolves to real anchors', () => {
  const pages = {'index.html':html, 'start.html':start, 'pool.html':pool};
  for(const [name,page] of Object.entries(pages)) {
    const ids = [...page.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(ids).size,ids.length);
    for (const [,file,id] of page.matchAll(/href="([\w-]+\.html)?#([^"]+)"/g)) {
      assert.ok(pages[file || name]?.includes('id="'+id+'"'),name+' -> '+(file || name)+'#'+id);
    }
  }
});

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
    if (!Object.keys(items).length) continue;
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
  assert.equal(disabled.beta,'');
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
  assert.ok(both.beta.startsWith('<div class="beta" id="beta">'));
  assert.equal((both.linuxBeta.match(/id="btn-/g)||[]).length,3);
  assert.ok(both.beta.includes('Unsigned') && both.beta.includes('manual'));
  enabled.beta.published='false';
  assert.throws(()=>catalog(enabled));
});

// Exercise the exact stable artifact names before publication without writing
// fixtures to the site's real, GitHub-verified inventory.
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function fixture(group) {
  const files = {};
  const sums = {};
  for (const {name,checksum} of Object.values(group.items)) {
    const bytes = Buffer.from('local test file '+name);
    files[name] = [bytes.length,sha(bytes)];
    sums[checksum] = (sums[checksum] || '') + sha(bytes)+'  '+name+'\n';
  }
  for (const [name,text] of Object.entries(sums)) files[name]=[Buffer.byteLength(text),sha(text)];
  return {files,sums};
}

test('Linux stable can move independently of Windows, with the original desktop fallback', () => {
  const legacy = {...config,desktop:'v1.0.3-desktop',windowsFull:false};
  delete legacy.linux;
  const stable = {...legacy,linux:'v1.1.2-linux'};
  const before = catalog(legacy);
  const after = catalog(stable);
  assert.deepEqual(before.desktop,after.desktop);
  assert.equal(before.linux.tag,legacy.desktop);
  assert.equal(after.linux.repo,'hacash-wallet');
  assert.equal(after.linux.tag,stable.linux);
  assert.deepEqual(Object.keys(after.linux.items),['linux-appimage','linux-deb','linux-portable']);
  const shared = refreshPlan(before,['desktop']);
  assert.equal(shared.length,1);
  assert.deepEqual(shared,refreshPlan(before,['linux']));
  assert.deepEqual(shared,refreshPlan(before,['desktop','linux']));
  assert.deepEqual(shared[0][1].items,{...before.desktop.items,...before.linux.items});
  assert.deepEqual(refreshPlan(after,['linux']),[['linux',after.linux]]);
  const data = {...inventory,[legacy.desktop]:fixture(shared[0][1]).files,[stable.linux]:fixture(after.linux).files};
  const old = render(legacy,data);
  const updated = render(stable,data);
  assert.equal(old['linux-version'],old['desktop-version']);
  assert.ok(updated['linux-version'].includes('/tag/v1.1.2-linux"'));
  for (const id of ['featured','desktop-version','win-setup','win-msi','win-portable','beta','linuxBeta']) {
    assert.equal(updated[id],old[id],id);
  }
  for (const [id,ext] of [['linux-appimage','.AppImage'],['linux-deb','.deb'],['linux-portable','-portable']]) {
    const name = 'hacash-wallet-desktop-v1.1.2-x64'+ext;
    assert.ok(old[id].includes('/download/v1.0.3-desktop/SHA256SUMS-v1.0.3-desktop.txt'));
    assert.ok(updated[id].includes('/download/v1.1.2-linux/'+name+'"'));
    assert.ok(updated[id].includes('/download/v1.1.2-linux/SHA256SUMS-v1.1.2-linux.txt'));
    assert.ok(updated[id].includes('<code>'+data[stable.linux][name][1]+'</code>'));
  }
  for (const linux of [legacy.desktop,config.linuxBeta.tag,'latest',null,'','v1.1.2-linux/other']) {
    assert.throws(()=>catalog({...legacy,linux}),/Invalid linux/);
  }
});

test('stable Windows Full and Light share one manifest and do not depend on either preview', () => {
  const stable = {...config,desktop:'v1.1.2-desktop',linux:'v1.1.2-linux',windowsFull:true,hubDownloads:false,
    beta:{...config.beta,published:false},linuxBeta:{...config.linuxBeta,published:false}};
  const {desktop,linux,hub} = catalog(stable);
  const data = {...inventory,[desktop.tag]:fixture(desktop).files,[linux.tag]:fixture(linux).files};
  delete data[hub.tag];
  delete data[stable.beta.tag];
  delete data[stable.linuxBeta.tag];
  const rendered = render(stable,data);
  assert.equal(Object.keys(desktop.items).length,4);
  assert.equal(rendered.beta,'');
  assert.equal(rendered.linuxBeta,'');
  assert.ok(rendered.featured.includes('hacash-wallet-desktop-v1.1.2-x64-setup.exe'));
  assert.ok(rendered.featured.includes('hacash-wallet-desktop-v1.1.2-x64-full-setup.exe'));
  assert.ok(rendered.featured.includes('Windows Full'));
  assert.ok(rendered.featured.includes('Light'));
  for (const [id,ext,label] of [['win-setup','-setup.exe','Light installer'],['win-full','-full-setup.exe','Full installer']]) {
    const name = 'hacash-wallet-desktop-v1.1.2-x64'+ext;
    assert.ok(rendered[id].includes('/download/v1.1.2-desktop/'+name+'"'));
    assert.ok(rendered[id].includes('/download/v1.1.2-desktop/SHA256SUMS-v1.1.2-desktop.txt'));
    assert.ok(rendered[id].includes('<code>'+data[desktop.tag][name][1]+'</code>'));
    assert.ok(rendered[id].includes(label));
  }
  assert.equal(rendered['hub-windows'],'');
  assert.equal(rendered['hub-linux'],'');
  assert.ok(rendered['hub-version'].includes('/tag/'+hub.tag+'"'));
  assert.deepEqual(refreshPlan(catalog(stable),['hub']),[]);
  assert.ok(!Object.values(rendered).join('').includes('/download/'+hub.tag+'/'));
  delete data[desktop.tag][desktop.items['win-full'].name];
  assert.throws(()=>render(stable,data),/Missing/);
  const lightOnly = render({...stable,windowsFull:false},data);
  assert.equal(lightOnly['win-full'],'');
  assert.ok(lightOnly['win-setup'].includes('Windows installer'));
  for (const key of ['hubDownloads','windowsFull']) {
    assert.throws(()=>catalog({...stable,[key]:'false'}),/Invalid/);
  }
});

test('operator downloads require a stable Hub release and separate verified manifests', async () => {
  const {hub} = catalog({...config,hub:'v1.1.2-hub',hubDownloads:true});
  const {files,sums} = fixture(hub);
  const base = hub.base+'/download/'+hub.tag+'/';
  const release = {
    tag_name:hub.tag, draft:false, prerelease:false,
    assets:Object.entries(files).map(([name,[size,digest]])=>({
      name, size, state:'uploaded', digest:'sha256:'+digest, browser_download_url:base+name,
    })),
  };
  const request = async url => url.startsWith('https://api.github.com/')
    ? Response.json(release) : new Response(sums[url.slice(base.length)]);
  assert.deepEqual(Object.keys(hub.items).sort(),['hub-linux','hub-windows']);
  assert.equal(Object.keys(sums).length,2);
  assert.deepEqual(await fetchAssets('hub',hub,request),files);
  release.prerelease = true;
  await assert.rejects(fetchAssets('hub',hub,request));
  release.prerelease = false;
  release.assets = release.assets.filter(a=>a.name !== hub.items['hub-linux'].checksum);
  await assert.rejects(fetchAssets('hub',hub,request),/Missing/);
});

test('stable release refresh verifies all filenames, sizes, digests and manifest entries', async () => {
  const stable = catalog({...config,linux:'v1.1.2-linux',desktop:'v1.1.2-desktop',windowsFull:true});
  for (const key of ['linux','desktop']) {
    const group = stable[key];
    const {files,sums} = fixture(group);
    const base = group.base+'/download/'+group.tag+'/';
    const release = {tag_name:group.tag,draft:false,prerelease:false,assets:
      Object.entries(files).map(([name,[size,digest]])=>({
        state:'uploaded',name,size,digest:'sha256:'+digest,browser_download_url:base+name,
      })),
    };
    const request = async url => {
      if (url === 'https://api.github.com/repos/Moskyera/hacash-wallet/releases/tags/'+group.tag) {
        return Response.json(release);
      }
      assert.equal(url,base+'SHA256SUMS-'+group.tag+'.txt');
      return new Response(sums[url.slice(base.length)]);
    };
    assert.deepEqual(await fetchAssets(key,group,request),files);
    release.prerelease = true;
    await assert.rejects(fetchAssets(key,group,request));
    release.prerelease = false;
    release.assets[0].digest = 'sha256:'+sha('corrupt');
    await assert.rejects(fetchAssets(key,group,request),/Mismatched SHA-256/);
    release.assets.shift();
    await assert.rejects(fetchAssets(key,group,request),/Missing/);
  }
});

test('published stable channels have an independent version and no disabled downloads', () => {
  if (config.linux !== undefined) {
    assert.ok(html.includes('<!-- release:linux-version -->'+render(config,inventory)['linux-version']));
  }
  if (config.hubDownloads === false) {
    assert.ok(html.includes('/releases/tag/'+groups.hub.tag+'"'));
    assert.ok(!html.includes('/download/'+groups.hub.tag+'/'));
  }
  if (!config.beta.published && !config.linuxBeta.published) {
    assert.ok(!html.includes('class="beta"') && !html.includes('id="linux-beta"'));
    for (const {tag} of [config.beta,config.linuxBeta]) assert.ok(!html.includes(tag));
  }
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
