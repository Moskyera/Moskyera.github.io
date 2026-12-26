# moskyera.github.io

Public download page for **HPAY Wallet**, **HPAY Fast Pay Hub**, Hacash mainnet DB1, HAC Miner and HBIT Pool. Open **https://moskyera.github.io**

The standalone node, Miner Full and HBIT packages use Hacash 1.4.1 DB1. The Fast Pay Hub archive includes its own DB1 operator node with network-bound submission. Keep the trusted pilot limits, cooperative close risk and separate database requirements visible.

Direct GitHub release links, package sizes and SHA-256 digests are embedded in both HTML pages. Visitors can download with JavaScript disabled. With Web Crypto available, the optional file checker runs locally.

## Updating a release

Use Node.js 22 or later. No npm dependencies are needed.

1. Publish the release with every expected binary and checksum file.
2. Edit the corresponding tag in `releases.json`. The mainnet channels are `desktop`, `mobile`, `hub`, `node`, `miner` and `pool`. Keep both preview flags off. Use `windowsFull` only when the release includes both NSIS installers. Linux shares the desktop tag unless a separate `linux` tag is configured. Keep `hubDownloads` off until the current node supports the required APIs and channel operations have been verified.
3. Run `node scripts/releases.mjs --refresh miner` for the channel you changed. Replace `miner` with that channel name, or omit it to refresh all active channels. The script checks the exact public tag, release type, uploaded assets, GitHub digests and published checksum files. A new packaging convention needs a matching change to `catalog()` first.
4. Update versioned documentation links and setup steps in `start.html` and `pool.html`. Run `node scripts/releases.mjs --check` and `node --test scripts/releases.test.mjs`. Inspect the rendered links, notes and installation guidance. Commit the pins, asset inventory and updated pages together.

For HTML edits, leave the `release` comment markers in place. Run `node scripts/releases.mjs` to rebuild from the saved inventory without network access. To hide a beta, switch its flag off and rebuild. The Windows download at the top always uses the stable desktop installer.

GitHub Pages publishes only `index.html`, `start.html`, `pool.html` and `assets/` after the offline checks pass.
