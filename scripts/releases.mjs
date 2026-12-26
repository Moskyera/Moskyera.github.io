// Refresh explicit release pins only. The published pages require no GitHub API calls.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const file = path => new URL(`../${path}`, import.meta.url);
const read = path => readFileSync(file(path), 'utf8').replace(/\r\n/g, '\n');
const pins = JSON.parse(read('releases.json'));
const inventory = JSON.parse(read('release-assets.json'));
const wallet = 'hacash-wallet', mining = 'fullnodedev';
const tags = {
  desktop: /^v\d+\.\d+\.\d+-desktop$/,
  linux: /^v\d+\.\d+\.\d+-linux$/,
  mobile: /^v\d+\.\d+\.\d+-mobile$/,
  hub: /^v\d+\.\d+\.\d+-hub$/,
  node: /^mainnet-v\d+\.\d+\.\d+-\d+$/,
  miner: /^v\d+\.\d+\.\d+$/,
  pool: /^pool-v\d+\.\d+\.\d+$/,
  beta: /^v\d+\.\d+\.\d+-beta\.\d+$/,
  linuxBeta: /^v\d+\.\d+\.\d+-linux-beta\.\d+$/,
};
const icon = name => `<svg aria-hidden="true" class="icon"><use href="#i-${name}"/></svg>`;

function catalog(config) {
  const groups = {};
  for (const key of ['windowsFull','hubDownloads']) {
    if (config[key] !== undefined) assert.equal(typeof config[key], 'boolean', `Invalid ${key} flag`);
  }
  assert.equal(typeof config.beta.published, 'boolean');
  assert.equal(typeof config.linuxBeta.published, 'boolean');
  for (const [channel, pattern] of Object.entries(tags)) {
    if (channel === 'linux' && config.linux === undefined) continue;
    const tag = ['beta','linuxBeta'].includes(channel) ? config[channel].tag : config[channel];
    assert.match(tag, pattern, `Invalid ${channel} tag`);
    const version = tag.match(/v\d+\.\d+\.\d+/)[0];
    const repo = ['miner','node','pool'].includes(channel) ? mining : wallet;
    const base = `https://github.com/Moskyera/${repo}/releases`;
    groups[channel] = { repo, tag, version, base, items: {} };
  }
  // Older releases shipped both platforms under a single desktop tag.
  groups.linux ??= {...groups.desktop, items: {}};
  const add = (channel, key, label, name, checksum = name+'.sha256') => {
    groups[channel].items[key] = {label, name, checksum};
  };
  const desk = `hacash-wallet-desktop-${groups.desktop.version}-x64`;
  const winSums = `SHA256SUMS-${groups.desktop.tag}.txt`;
  add('desktop','win-setup',config.windowsFull ? 'Light installer' : 'Windows installer',desk+'-setup.exe',winSums);
  if (config.windowsFull) add('desktop','win-full','Full installer',desk+'-full-setup.exe',winSums);
  add('desktop','win-msi','MSI installer',desk+'.msi',winSums);
  add('desktop','win-portable','Portable EXE',desk+'-portable.exe',winSums);
  const linuxBuilds = [
    ['appimage','AppImage','.AppImage'],['deb','Debian / Ubuntu','.deb'],['portable','Portable binary','-portable'],
  ];
  for (const [id,label,ext] of linuxBuilds) {
    add('linux',`linux-${id}`,label,`hacash-wallet-desktop-${groups.linux.version}-x64${ext}`,`SHA256SUMS-${groups.linux.tag}.txt`);
  }
  add('mobile','mobile','Android APK',`hacash-wallet-mobile-${groups.mobile.version}-arm64.apk`,`SHA256SUMS-${groups.mobile.tag}.txt`);
  for (const [platform,system,pack] of [['windows','Windows','windows-x64'],['linux','Linux','linux-x86_64']]) {
    const ext = platform === 'windows' ? 'zip' : 'tar.gz';
    for (const mode of ['full','only']) {
      const key = platform === 'windows' ? mode : `${mode}-linux`;
      add('miner',key,`${system} · ${ext.toUpperCase()}`,`hacash-miner-${mode}-${pack}-${groups.miner.tag}.${ext}`);
    }
    add('node','node-'+platform,`${system} · ${ext.toUpperCase()}`,`hacash-fullnode-${pack}-${groups.node.tag}.${ext}`);
    const hub = `hpay-fast-pay-hub-${groups.hub.version}-${platform}-x64`;
    if (config.hubDownloads !== false) {
      add('hub','hub-'+platform,`${system} · ${ext.toUpperCase()}`,`${hub}.${ext}`,`SHA256SUMS-${hub}.txt`);
    }
  }
  add('pool','pool','Linux · TAR.GZ',`hbit-pool-linux-x86_64-${groups.pool.tag}.tar.gz`);
  for (const variant of ['Full','Light']) {
    add('beta',variant.toLowerCase()+'-beta',`${variant} installer`,`HPAY-${groups.beta.version.slice(1)}-Windows-x64-${variant}-setup.exe`,'SHA256SUMS.txt');
  }
  if (!config.beta.published) delete groups.beta;
  for (const [id,label,ext] of linuxBuilds) {
    add('linuxBeta',`linux-beta-${id}`,label,`hacash-wallet-desktop-${groups.linuxBeta.version}-x64${ext}`,'SHA256SUMS.txt');
  }
  if (!config.linuxBeta.published) delete groups.linuxBeta;
  return groups;
}

function complete(group, data) {
  const expected = new Set(Object.values(group.items).flatMap(item => [item.name,item.checksum]));
  for (const name of expected) {
    const [bytes,digest] = data?.[name] ?? [];
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0 && /^[a-f0-9]{64}$/.test(digest),
      `Missing ${group.tag}/${name} or invalid size/digest. Run node scripts/releases.mjs --refresh`);
  }
  return Object.fromEntries([...expected].map(name => [name,data[name]]));
}

// Fetch a shared desktop/Linux tag once, including all its files even when
// the operator refreshes just one platform. Notes-only channels need no assets.
function refreshPlan(groups, channels = Object.keys(groups)) {
  const requested = new Set(channels.map(key => {
    assert.ok(Object.hasOwn(groups,key),`Unknown or disabled channel ${key}`);
    return groups[key].tag;
  }));
  const releases = new Map();
  for (const [key,group] of Object.entries(groups)) {
    if (!requested.has(group.tag) || !Object.keys(group.items).length) continue;
    if (!releases.has(group.tag)) releases.set(group.tag, [key,{...group,items:{}}]);
    Object.assign(releases.get(group.tag)[1].items,group.items);
  }
  return [...releases.values()];
}

async function fetchAssets(channel, group, request = fetch) {
  const res = await request(`https://api.github.com/repos/Moskyera/${group.repo}/releases/tags/${group.tag}`,
    {redirect:'error', signal: AbortSignal.timeout(20000),headers:{Accept:'application/vnd.github+json'}});
  assert.ok(res.ok, `GitHub ${res.status} for ${group.tag}`);
  const release = await res.json();
  assert.equal(release.tag_name, group.tag);
  assert.equal(release.draft, false);
  assert.equal(release.prerelease, ['beta','linuxBeta'].includes(channel));
  const data = {};
  for (const asset of release.assets) {
    if (asset.state !== 'uploaded' || !asset.digest?.startsWith('sha256:')) continue;
    if (asset.browser_download_url !== `${group.base}/download/${group.tag}/${asset.name}`) continue;
    data[asset.name] = [asset.size,asset.digest.slice(7)];
  }
  const verified = complete(group,data);
  const manifests = new Map();
  for (const {name,checksum} of Object.values(group.items)) {
    if (!manifests.has(checksum)) {
      const [size,expected] = verified[checksum];
      assert.ok(size <= 1024 * 1024, 'Unexpected checksum file size');
      const response = await request(`${group.base}/download/${group.tag}/${checksum}`,
        {signal: AbortSignal.timeout(20000)});
      assert.ok(response.ok, `Cannot read ${checksum}`);
      const content = Buffer.from(await response.arrayBuffer());
      assert.equal(content.length,size,checksum);
      assert.equal(createHash('sha256').update(content).digest('hex'),expected,checksum);
      manifests.set(checksum,content.toString('utf8').trim().split(/\r?\n/));
    }
    const matches = manifests.get(checksum).map(line => /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line))
      .filter(parts => parts && parts[2] === name);
    assert.equal(matches.length,1,`Missing or duplicated entry for ${name} in ${checksum}`);
    assert.equal(matches[0][1].toLowerCase(),verified[name][1],`Mismatched SHA-256 for ${name}`);
  }
  return verified;
}

function render(config, source) {
  const groups = catalog(config);
  const fragments = {'win-full':'','hub-windows':'','hub-linux':''};
  for (const [key,group] of Object.entries(groups)) {
    const {tag, base, items} = group;
    const assets = complete(group, source[tag]);
    const url = `${base}/download/${tag}/`;
    fragments[key+'-version'] = `<a class="version" href="${base}/tag/${tag}" aria-label="Release notes for ${tag}">${tag}${icon('external')}</a>`;
    for (const [id,{name,label,checksum}] of Object.entries(items)) {
      const [bytes,digest] = assets[name];
      const size = `${(bytes/1e6).toFixed(1)} MB`;
      const href = url+name;
      fragments[id] = `<div class="build">
          <a id="btn-${id}" href="${href}" title="${name}" aria-label="Download ${name}, ${size}">${icon('download')}<span>${label}</span><small>${size}</small></a>
          <details class="hash">
            <summary>SHA-256<span class="sr"> for ${name}</span></summary>
            <p>${name}</p><code>${digest}</code>
            <a href="${url+checksum}">Download checksum file ${icon('external')}</a>
          </details>
        </div>`;
      if (id === 'win-setup' && !config.windowsFull) {
        fragments.featured = `<a class="primary" href="${href}">${icon('download')}Download for Windows</a>
        <p class="meta">Stable ${group.version} · Windows x64 · ${size}</p>`;
      }
      if (id === 'win-full') {
        const light = items['win-setup'].name;
        const lightSize = (assets[light][0]/1e6).toFixed(1);
        fragments.featured = `<div class="editions">
          <a class="primary" href="${href}" aria-label="Download HPAY Full for Windows with full node, ${size}">${icon('download')}Windows Full</a>
          <a class="light-edition" href="${url+light}" aria-label="Download HPAY Light for Windows, ${lightSize} MB">${icon('download')}Light</a>
        </div><p class="meta">Stable ${group.version} · Windows x64 · Full ${size} · Light ${lightSize} MB</p>`;
      }
      if (id === 'pool') {
        fragments['pool-commands'] = `<pre><code>curl -fLO ${href}
curl -fLO ${url+checksum}
sha256sum -c ${checksum}
gh attestation verify ${name} --repo Moskyera/fullnodedev</code></pre>`;
        fragments.extract = `<pre><code>tar -xzf ${name}
cd hbit-pool-linux-x86_64</code></pre>`;
      }
    }
  }
  fragments.beta = groups.beta ? `<div class="beta" id="beta"><div class="beta-intro">
        <h3>Windows beta ${fragments['beta-version']}</h3>
        <p>HUSD #1027 on Hacash mainnet, transfer history and optional private alerts. Full includes a 1.4.1 node (DB1). Light uses an existing node.</p>
        <p class="caution">Unsigned installers for manual testing only. No automatic updates to the beta. These builds share the stable profile. Use a separate Windows account and a wallet without funds.</p>
      </div><div class="downloads">${fragments['full-beta']}${fragments['light-beta']}</div></div>` : '';
  fragments.linuxBeta = groups.linuxBeta ? `<div class="beta" id="linux-beta">
      <div class="beta-intro"><h3>Linux Light beta ${fragments['linuxBeta-version']}</h3>
      <p>HUSD on Hacash mainnet for x64 systems using an existing node.</p><p class="caution">Manual testing only. Back up your wallet offline and use a separate user account without funds.</p></div>
      <div class="downloads">${fragments['linux-beta-appimage']}${fragments['linux-beta-deb']}${fragments['linux-beta-portable']}</div></div>` : '';
  return fragments;
}

function inject(html, fragments) {
  return html.replace(/<!-- release:([\w-]+) -->[\s\S]*?<!-- \/release -->/g, (match,name) => {
    assert.ok(Object.hasOwn(fragments,name),`Unknown release slot ${name}`);
    return `<!-- release:${name} -->${fragments[name]}<!-- /release -->`;
  });
}

async function main(args) {
  const groups = catalog(pins);
  if (args[0] === '--refresh') {
    for (const [key,group] of refreshPlan(groups,args.length > 1 ? args.slice(1) : undefined)) {
      inventory[group.tag] = await fetchAssets(key,group);
    }
  } else assert.ok(!args.length || args[0]==='--check', 'Use --refresh [channel] or --check');
  const fragments = render(pins,inventory);
  const pages = ['index.html','pool.html'].map(path => [path,read(path)]);
  const output = pages.map(([path,html]) => [path,inject(html,fragments)]);
  const index = output[0][1];
  for (const {items} of Object.values(groups)) {
    for (const id of Object.keys(items)) assert.equal(index.split(`id="btn-${id}"`).length, 2, `Missing or duplicate ${id}`);
  }
  for (const [path,html] of output) {
    assert.ok(!html.includes('/releases/latest') && !html.includes('href="#"'));
    if (!pins.beta.published) assert.ok(!html.includes(`/download/${pins.beta.tag}/`));
    if (!pins.linuxBeta.published) assert.ok(!html.includes(`/download/${pins.linuxBeta.tag}/`));
    if (args[0] === '--check') assert.ok(html === read(path), `${path} needs regeneration`);
    else writeFileSync(file(path),html);
  }
  if (args[0] === '--refresh') {
    const active = refreshPlan(groups).map(([, {tag}]) => [tag,inventory[tag]]);
    writeFileSync(file('release-assets.json'),JSON.stringify(Object.fromEntries(active),null,2)+'\n');
  }
  console.info(`Checked ${Object.keys(groups).join(', ')} in both pages.`);
}

export {catalog, complete, render, inject, refreshPlan, fetchAssets};
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
