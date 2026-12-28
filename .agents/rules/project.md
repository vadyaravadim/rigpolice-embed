---
description: 'RigPolice Embed engineering facts that hold for every edit: what the block is, the no-comments doctrine, copy standard, dev stand, embeddable set'
---

# RigPolice Embed: engineering facts

A dynamic block that lets any WordPress author drop a free RigPolice gear-test tool
(mouse / keyboard / monitor / CPS / sensitivity converter) into a post. The widget loads in its own
iframe from `rigpolice.com` and auto-resizes.

**Decoupled from the RigPolice site on purpose.** Zero-build (plain `wp.*` globals, hand-written
`index.asset.php`, NO `@wordpress/scripts`, NO npm deps). It loads each tool's loader from rigpolice.com by absolute URL and depends
on nothing from the site codebase, so it ships and versions independently. It reads two public catalogs
live in the editor to fill its pickers: `rigpolice.com/embeds.json` (tools) + `rigpolice.com/games.json`
(converter games), both served with CORS.

**Dynamic block** (`save()` returns `null`): `render.php` emits the loader `<script>` server-side so
WP's KSES never strips it (a static `save()` output would be filtered for non-admin editors). The editor
(`index.js`) fetches the two catalogs live to fill the tool, mode and game pickers.

**Keep the plugin extremely thin.** No settings page, origin-override hook or constant, or build machinery: extra surface is
pure liability in a published plugin, and the site already ships changes without a release. What only local testing needs goes
to the dev mu-plugin in `.wp-env/`. A real bug fix belongs in the plugin.

## Core principle — the code carries no comments

**Where does an invariant live so it reaches whoever is about to break it?** Not in a `//` beside the
code. It goes into `.agents/rules/*.md`. The knowledge is not deleted, it is RELOCATED to
where it is read.

Why, and it is not taste: a comment is seen only if an agent happens to open that exact line, while a rule is
**read before the edit**: it attaches by the `paths:` of the file about to change. A comment also rots silently — the code moves, the comment keeps describing the old
shape, and nothing turns red. A rule is ONE place, so a stale one is findable and fixable once.

**The rule: code contains NO comments,** enforced by the `no-comments` CI job — three real parsers, and
still **zero plugin dependencies** (no root `package.json`; CI tools only in `.github/tools/package.json`):

- **JS** (`index.js`, `.github/*.mjs`) — `eslint .` (from `.github/tools`) against `eslint.config.mjs`, which
  imports nothing and defines the rule inline. `--fix` strips.
- **CSS** (`editor.css`) — `.github/no-comments-css.mjs`, a quote-aware scanner (`content: "/*"` is legal
  CSS, so a regex would cut from inside a string).
- **PHP** (all `*.php`) — `.github/no-comments.php` over `token_get_all()`, the real PHP tokenizer.

**The allowlist is whatever a MACHINE reads — and in WordPress that is more than elsewhere.** These are
syntax, not commentary; deleting one breaks the platform, not the style:

| Comment | Read by | If deleted |
| --- | --- | --- |
| The `/** Plugin Name: … Version: … Text Domain: … */` header in `rigpolice-embed.php` | WordPress core; `get_file_data()` (the `block_type_metadata` filter reads the version back out of it); `release.yml`'s tag-vs-version gate; Plugin Check | **WordPress stops seeing the plugin at all** |
| `// phpcs:disable` / `// phpcs:enable` in `render.php` | the Plugin Check job | Plugin Check reds the release (WPCS does not know `wp_get_script_tag()` escapes) |
| `/* translators: … */` in `index.js` | the WP i18n extractor (into the `.pot`) | translators lose the context |

**Do NOT widen it beyond that.** An allowlist is a bypass hatch by construction, and a word-PREFIX match
leaks (in the sibling repo an entry for the `global` directive let a comment opening "global handler
with…" survive a full strip). Match the exact directive.

**What this obliges you to do:** write a change's rationale into the matching `.agents/rules/*.md` in the
SAME edit; never leave a comment-only block empty; never make a generator emit comments; never disable
the rule. If a fact seems to need a comment, that is the signal it belongs in a rule file.

Rules attach by the `paths:` frontmatter of each `.agents/rules/*.md` file; read one if it is absent.

## Copy standard

User-facing English (editor strings, `readme.txt`, the blueprint demo post) follows the rigpolice.com
standard: simple American English, no em or en dashes, no marketing clichés; a number (CPS ranges and the
like) matches the one the site pins. Past changelog entries stay as shipped.

## Local dev stand (wp-env) — for e2e testing the block

`npm ci --prefix .github/tools`, then `.github/tools/node_modules/.bin/wp-env start` boots WP on `localhost:8888` (admin/password) with the plugin mounted live from
the working tree, so editor edits show up on reload with no build step. Drive the real editor with
`wp.data` (`insertBlock` / `updateBlockAttributes`) rather than clicking the inserter, and create
front-end fixtures with `wp post create --post_content='<!-- wp:rigpolice/embed {...} /-->'` — far faster
and more precise than driving the UI for every permutation. Both catalogs are CORS-open, so the editor's
pickers work against PROD `rigpolice.com` out of the box; the dev mu-plugin no-ops unless
`RIGPOLICE_EMBED_DEV_ORIGIN` is set.

- **`mappings` maps the `.wp-env` DIR onto `mu-plugins`, not the single file — do NOT "tidy" it back to a
  file map.** Docker Desktop on macOS (virtiofs) fails to bind-mount an INDIVIDUAL file into a container
  path that doesn't exist yet, and `wp-env start` dies with
  `mountpoint ... is outside of rootfs`. A directory map mounts reliably; `.wp-env/` holds only the dev
  mu-plugin, so nothing extra leaks into `mu-plugins/`.
- **Against a local site build:** in the site repo run `npm run build && npm run dev:worker`, then set `RIGPOLICE_EMBED_DEV_ORIGIN` to
  `http://localhost:8787`, not `host.docker.internal`: the host browser loads the URL, not the container. Hard-reload after a
  site rebuild, because the loaders are cached for an hour.
- After a change of `core`, run `wp-env run cli wp core update-db`: wp-env keeps the old database.
- Run container commands with `wp-env run cli`, and give paths relative to the WordPress root: Git Bash on Windows rewrites an
  absolute `/var/www/...`.
- Assert `render.php`'s real output server-side (`wp eval 'echo do_blocks(get_post(N)->post_content);'`)
  instead of eyeballing the page — it shows the exact `data-*` set, and `wp_get_script_tag()` escapes every
  attribute (`esc_attr`), so injected quotes in `tool`/`from` cannot break out.

## Tools that are intentionally NOT embeddable

RigPolice decides the embeddable set, and this block offers exactly the rows of `embeds.json`, with no slug
hardcoded. A tool behind a camera, mic or sensor prompt, or an API a cross-origin frame restricts, stays
out of the catalog: a permission dialog from an embedded widget alarms the reader or silently fails. The
site repo pins that list in `src/lib/embeds.test.ts`, which fails on a tool that is neither embedded nor
pinned, so no copy of the list lives here.
