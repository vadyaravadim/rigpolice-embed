# RigPolice Embed

A **zero-build** WordPress Gutenberg block that embeds free [RigPolice](https://rigpolice.com) gear-test
tools — mouse, monitor, keyboard, click, and network testers — into any post or page. Pick a tool,
publish, and the widget loads in its own frame and auto-resizes to fit.

[![WordPress.org plugin](https://img.shields.io/wordpress/plugin/v/rigpolice-embed.svg?label=WordPress.org)](https://wordpress.org/plugins/rigpolice-embed/)
[![License: GPL v2+](https://img.shields.io/badge/License-GPL_v2+-blue.svg)](LICENSE)
![WordPress 6.3+](https://img.shields.io/badge/WordPress-6.3+-21759b.svg)
![PHP 7.4+](https://img.shields.io/badge/PHP-7.4+-777bb4.svg)
![Build: none](https://img.shields.io/badge/build-zero-brightgreen.svg)

## Features

- **Every embeddable RigPolice tool**, fetched **live** from `rigpolice.com` — a tool added on the site
  appears in the block automatically, so the plugin and the site can never drift.
- **Sensitivity-converter game-pair preset** (e.g. CS:GO → Valorant) so the embedded converter opens on
  the conversion your post covers.
- **Mode preset** for tools that come in several modes (a CPS test duration, a tone frequency): the
  block lists the modes the site publishes and the embed opens on the one you pick.
- **Auto-resizing frame** — it opens at the tool's default height, then the widget reports its real
  height over `postMessage`; no inner scrollbar, no height to maintain.
- **No credit link by default**: opt in per embed to a small credit link under the tool;
  opting in also tells the frame to hide its own credit, so RigPolice is credited in exactly one place
  either way.
- **No sign-up**: the plugin does not track readers or set cookies on your site.
- **Zero build step** — no bundler, no npm dependencies, no `@wordpress/scripts`.

## Installation

### From the WordPress.org directory (recommended)

1. In WordPress: **Plugins → Add New**, search for **“RigPolice Embed”**, then **Install** and **Activate**. Or install it straight from the [plugin's directory page](https://wordpress.org/plugins/rigpolice-embed/).
2. Edit a post or page, add the **“RigPolice Tool”** block, and pick a tool.

### From a GitHub release

1. Download the latest `rigpolice-embed.zip` from the [Releases](../../releases) page.
2. In WordPress: **Plugins → Add New → Upload Plugin**, choose the zip, **Install**, then **Activate**.

### Manual

Copy the `rigpolice-embed/` folder into `wp-content/plugins/` and activate it from the Plugins screen.

## How it works

The block is **dynamic**: `save()` returns `null` and `render.php` prints the self-locating per-tool loader
(`embed/<tool>.js`) `<script>` on the server, so WordPress's KSES filter never strips it (a stored static `<script>`
would be removed for non-admin editors).

The emitted snippet loads `https://rigpolice.com/embed/<tool>.js` and carries `data-from`/`data-to` for the sensitivity
converter, an optional `data-<kind>` + `data-link` for a mode preset, an optional `data-width`, and `data-nocredit` by default (dropped when you opt into the credit
link). Everything else (the iframe dimensions, `allow` flags, the credit text and its `rel`) lives in
the loader on `rigpolice.com`, so the block stays tiny and never needs a release to keep up with the site. The editor fetches the tool list from
[`/embeds.json`](https://rigpolice.com/embeds.json) and the converter games from
[`/games.json`](https://rigpolice.com/games.json) live (both send `Access-Control-Allow-Origin: *`).

## Development

Zero-build by design: plain `wp.*` globals in `index.js`, dependencies declared by hand in
`index.asset.php`. No bundler, no transpile step — edit and reload the editor.

| File | Role |
|------|------|
| `rigpolice-embed.php` | Plugin header + `register_block_type()` on `init`. |
| `block.json` | Block metadata (attributes, editor script, dynamic render). |
| `index.js` | Editor UI (tool picker, mode picker, size preview, converter pair picker, credit-link toggle). |
| `index.asset.php` | Hand-written dependency manifest for `index.js` (version read from the plugin header). |
| `render.php` | Server render → the loader snippet. |
| `readme.txt` | WordPress.org-style readme. |

### Releasing

Releases are automated by `.github/workflows/release.yml` (tag-driven). To cut one:

1. Bump the version in **two** places — the `Version:` header in `rigpolice-embed.php` and `readme.txt`'s
   `Stable tag:` — and add a `readme.txt` changelog entry. (`block.json` has no `version`; `index.asset.php`
   reads it from the header, so both stay in sync automatically.)
2. Merge that through a pull request, then push a matching tag on the merged commit of `main`:

   ```bash
   git tag vX.Y.Z <sha> && git push origin vX.Y.Z
   ```

The workflow verifies those two versions equal the tag (fails loud on any mismatch), deploys the plugin to the WordPress.org SVN repo
(trunk, `tags/<version>`, and `.wordpress-org/*` into `assets/`), then packages the same set with `git archive`
(plugin at `rigpolice-embed/rigpolice-embed.php` inside) and publishes a GitHub Release with notes generated from the merged
pull requests. For a one-off local build use that same `git archive`: `.gitattributes`
`export-ignore` is the ONE list scoping what ships, and a plain `zip -r` of a checkout ignores it.

## Links

- WordPress.org plugin page: <https://wordpress.org/plugins/rigpolice-embed/>
- Rate the plugin: <https://wordpress.org/support/plugin/rigpolice-embed/reviews/#new-post>
- Embed hub & tool catalog: <https://rigpolice.com/embed-tools/>
- For video creators: <https://rigpolice.com/for-creators/>

## License

[GPL-2.0-or-later](LICENSE). © RigPolice.
