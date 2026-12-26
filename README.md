# moskyera.github.io

Public download page for **HPAY Wallet**, **HPAY Fast Pay Hub**, the HPAY-compatible Hacash full node, HAC Miner and HBIT Pool. Open **https://moskyera.github.io**

Direct GitHub release links, package sizes and SHA-256 digests are embedded in both HTML pages. Visitors can download with JavaScript disabled. With Web Crypto available, the optional file checker runs locally.

## Updating a release

Use Node.js 22 or later. No npm dependencies are needed.

1. Publish the release with every expected binary and checksum file.
2. Edit the corresponding tag in `releases.json`. The channels are `desktop`, `mobile`, `hub`, `node`, `miner`, `pool`, `beta` and `linuxBeta`. Each beta also requires `published: true`. Stable tags and preview tags are validated separately.
3. Run `node scripts/releases.mjs --refresh miner` for the channel you changed. Replace `miner` with that channel name, or omit it to refresh all active channels. The script checks the exact public tag, release type, uploaded assets, GitHub digests and published checksum files. A new packaging convention needs a matching change to `catalog()` first.
4. Run `node scripts/releases.mjs --check` and `node --test scripts/releases.test.mjs`. Inspect the rendered links, notes and installation guidance. Commit the pins, asset inventory and updated pages together.

For HTML edits, leave the `release` comment markers in place. Run `node scripts/releases.mjs` to rebuild from the saved inventory without network access. To hide a beta, switch its flag off and rebuild. The Windows download at the top always uses the stable desktop installer.

GitHub Pages publishes only `index.html`, `start.html`, `pool.html` and `assets/` after the offline checks pass.
