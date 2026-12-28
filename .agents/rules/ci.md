---
paths:
  - '.github/**'
  - '.gitattributes'
  - '.wp-env.json'
---

# RigPolice Embed — CI gates and contract harnesses

(Release mechanics — tag-driven deploy, the version literals, `git archive` vs rsync, the 10up SVN
action, the Playground blueprint — live in `release.md`. This file is about the GATES.)

## The plugin gates (`ci.yml`)

- **All of them are `workflow_call`-able and `release.yml` gates the deploy on them (`needs: ci`)** — a
  tag can never ship code that didn't pass the same checks a branch runs.
- **`plugin-check`** (`wordpress/plugin-check-action`) — WordPress.org compliance (escaping, readme,
  i18n, guidelines). Catches the class of mistake that gets a release REJECTED by WP.org.
- **`contracts` / render-contract** (`.github/render-contract.php`) — asserts render.php's OUTPUT through
  `do_blocks()` in a REAL WordPress via `wp eval-file`. `save()` returns null, so render.php IS what readers
  get: a regression here ships.
- **`contracts` / editor-contract** (`.github/editor-contract.mjs`) — asserts the EDITOR contract by driving
  the real block editor in headless Chrome. **render-contract cannot see `index.js` at all**, and index.js is
  where this block lives (it drives core's Dropdown / Popover / ComboboxControl, whose behavior is
  WP-version-dependent). This is the ONLY gate that would have caught the **1.4.8 `focusOnMount:
  'firstInputElement'`** regression — a value that exists only from WP 7.0 on, so on 6.3–6.9 the popover focused
  its own container, the list never expanded, and arrow keys did nothing while every PHP gate stayed green.
  That regression is the reason the matrix exists.
- **Zero-build stays intact**: no root `package.json`, no `composer.json`. The CI tools (wp-env, eslint) live in
  `.github/tools/package.json` (export-ignored with `.github`, never shipped) so Dependabot can bump them; jobs
  `npm ci --prefix .github/tools` and put its `.bin` on `PATH`. Its `overrides` patch wp-env's vulnerable
  transitive deps: drop each once wp-env ships the fix. plugin-check brings its own WordPress.

## Pull requests are the only way into `main`

The rulesets match `rigpolice-probe` and the Latency Toolbox repositories. The Actions settings match the Latency Toolbox, the stricter of the two.

- **The ruleset "main" requires a pull request with the code owner's approval, resolved conversations, a linear history
  and a branch that is up to date with `main`.** Merges are squash or rebase only. Direct pushes, force pushes and deletion are rejected,
  the maintainer's included. A new push dismisses the approval, and the last push needs an approval from someone else.
- **Required checks, all from GitHub Actions:** `No comments (JS / CSS / PHP)`, `Plugin Check (WordPress.org compliance)`,
  `Contracts (floor)`, `Contracts (ceiling)`, `workflows` (zizmor), `analyze` (CodeQL), `scan` (gitleaks). `workflows` sends its findings to the Security tab and stays green, as in `rigpolice-probe`: look there before a merge that touches `.github`. `catalog-alive` and the RC leg stay out.
  Renaming a required job blocks every merge until the ruleset lists the new name, so the contract legs are named by role, not by version.
- **In a pull request `analyze` sees only alerts in the changed lines; on `main` it sees all of them, and a red one there blocks the release.** Look at the
  `main` run before tagging. `.github/codeql/codeql-config.yml` leaves out only `editor-contract.mjs`: it drives a local Chrome by building code from its own
  constants, which CodeQL reports as injection.
- The maintainer cannot approve their own pull request and bypasses the ruleset inside it: wait for the checks, then
  `gh pr merge --squash --admin`. The bypass skips red checks too, so look at them first.
- **Create the pull request with its label:** `gh pr create --label <label>`. The title becomes a line of the release notes and the label picks its
  category in `.github/release.yml`: `enhancement`, `bug`, `documentation`, `dependencies`. No label means Other. Write the title for the plugin's user.
- **Every action is pinned to a full commit SHA with its version in a comment.** The repository rejects an unpinned action, also one nested in
  another action, and any action outside GitHub's own and the allowlist: `wordpress/plugin-check-action`, `nick-fields/retry` (nested in it),
  `10up/action-wordpress-plugin-deploy`, `zizmorcore/zizmor-action`. A new one needs the allowlist (Settings, Actions, General) first.
- Workflows start with `permissions: {}`, each job asks for what it needs, and checkouts set `persist-credentials: false`.

## The release gate lives in `release.yml`: `gate`

- **It checks everything that must hold before the WordPress.org deploy:** the commit is on `main`, the tag is `vX.Y.Z`, no GitHub
  release exists for it, both version literals equal the tag, the changelog section exists, and the generated notes hold a `/pull/<n>` link.
- **The changelog check exists because NOTHING else notices a version with no changelog entry.** Plugin Check does not read the
  changelog at all (grep its `Plugin_Readme_Check` — zero mentions). So `v1.4.11` with no `= 1.4.11 =` section would ship
  green, and WordPress.org would show a plugin whose changelog never mentions the version people just
  installed.
- **It is a JOB that `wordpress-org` needs, and `release` needs `wordpress-org`.** The SVN publish is IRREVERSIBLE, the version number is burned,
  so any future release-blocking check belongs in this job, never in a step after the deploy. The one exception is "Require the highest version tag":
  it runs inside `wordpress-org`, because "Re-run failed jobs" skips a passed `gate` and a re-run of an old release would put its version back into trunk.
- **The match is EXACT (`$0 == "= X.Y.Z ="`), never a prefix** — `= 1.4 =` must not be satisfied by
  `= 1.4.10 =`. Same leak as a word-prefix entry in the comment allowlist (see `project.md`).
- **It checks presence and non-emptiness, not quality.** A one-word section passes. A machine can guarantee
  that notes were WRITTEN, not that they are good; the writing itself stays a human step (`release.md`,
  release workflow).
- **Both `readme.txt` and the workflow are read from the TAGGED commit.** Adding the section to `main` after
  the tag does nothing, and a `v*` tag can be neither moved nor deleted. Recovery is the next patch version.

## The matrix — two ends, not every version

- The legs are the **floor** (`Requires at least: 6.3` in BOTH `rigpolice-embed.php` and
  `readme.txt`) and the **ceiling** (readme's `Tested up to` at its latest patch: a bare `x.y` zip is `x.y.0`, not what sites run once a patch ships). In-between versions buy almost nothing: core
  only ADDS component APIs across a range like this, so what bites is using something too NEW — which the
  floor catches.
- **A third leg, `rc`, runs only while the next WordPress is in RC** (its latest RC): it proves the next version before
  `Tested up to` may claim it. On the final release it replaces the old ceiling and `Tested up to` moves with it.
- **Move each end honestly**: raise the floor only by raising `Requires at least` in BOTH manifests; move the
  ceiling when `Tested up to` moves.
- `fail-fast: false` — "the floor is broken, the current one is fine" is the whole point; fail-fast would hide
  it behind the first red.
- **`WP_ENV_CORE`** overrides `.wp-env.json`'s `core` per matrix entry, so the local stand keeps its own pin
  and no file changes. It points at the **zip** (`wordpress.org/wordpress-<v>.zip`, ~30 MB), not the
  `WordPress/WordPress#<ref>` git source the local stand uses (that partial-clones ~440 MB).
- **The `Confirm the WordPress under test really is <v>` step is load-bearing, not decorative.** wp-env
  silently falls back to the WordPress bundled in its Docker image when it believes it is offline, so an
  ignored `WP_ENV_CORE` would run the SAME WordPress on every matrix leg and report all-green — a matrix that
  tests one version while claiming to test the range. The step greps `wp core version` and `exit 1`s on
  mismatch.
- **`WP_ENV_PHP_VERSION`: the floor leg runs the PHP floor, the rest `8.1`.** The floor leg pairs WP `6.3` with
  `Requires PHP: 7.4`, so PHP-8-only syntax reds before a 7.4 site fatals; raise it with `Requires PHP` in BOTH
  manifests. `8.1` elsewhere sits inside every supported set (WP 6.3 predates PHP 8.3, wp-env's default), so a
  red is the plugin's fault, not the interpreter's.
- **`node-version: '26'` is a REQUIREMENT, not a preference** — the CDP harness talks over Node's BUILT-IN
  `WebSocket` global (no puppeteer, no playwright), stable only from Node 22 (wp-env 12 also needs `>=22.13`).
- `@wordpress/env` and `eslint` are exact-pinned in `.github/tools/package.json` like every action here — an unpinned toolchain reds every open branch on
  an upstream release with nobody having changed code.

## The two guards that read backwards

- **`ignore-codes: ${{ !inputs.strict-readme && 'outdated_tested_upto_header' || '' }}` is NEGATED on
  purpose.** GH Actions treats `''` as FALSY, so the natural-reading `strict && '' || 'code'` would fall
  THROUGH to the code and MUTE the check at the one gate meant to enforce it. Written negated, strict mode
  lands on the `||` branch and yields `''`.
  On `push`/`pull_request` the **`inputs` context does not exist at all** (a `workflow_call` `default:` is
  applied by the CALLER): `inputs.strict-readme` → `''` → falsy → negated true → the code is passed → check
  muted. Which is exactly what branch runs want — `release.yml` passes `strict-readme: true`, because a stale
  `Tested up to` must block the RELEASE, not turn every open branch red the day WordPress ships a version.
- **`concurrency` groups by pull request number, or by commit outside one** — each contracts leg
  boots its own WordPress + browser, so a superseded push to a pull request must not keep paying for it, while every commit of `main` keeps its own run; **tags are EXEMPT** (a
  release run must never be cancelled by a later push).

## `plugin-check` input = the shipped set, not the working tree

- The job runs `git archive --format=tar --prefix=rigpolice-embed/ HEAD | tar -xf - -C build` and points
  `build-dir` at `./build/rigpolice-embed`. So the checker sees exactly what ships, scoped by the ONE list
  (`.gitattributes` `export-ignore`) — the same command `release.yml` packages the zip with.
- Pointing it at the working tree would make it see `AGENTS.md` / `.github` / `.wp-env` (files that never
  ship) and force a SECOND exclude list here, free to drift from the first.
- `.gitattributes`: everything NOT listed **does ship** (LICENSE, readme.txt, rigpolice-embed.php, render.php,
  block.json, index.js, index.asset.php, editor.css). `.wordpress-org` is export-ignored from trunk on purpose
  — the 10up action copies it into SVN `assets/`, so trunk would duplicate it.

## `catalog-alive` — a SIGNAL, never a gate

- `continue-on-error: true`. The editor fills its pickers from the two live catalogs, so a dead/malformed one
  breaks the editor with no plugin change — worth knowing, but it is not the PR's fault and a network hiccup
  must never block a merge.
- **The editor contract does not depend on it**: `editor-contract.mjs` stubs BOTH catalogs at the network
  layer (CDP `Fetch.enable` on `*rigpolice.com/*.json*` → `Fetch.fulfillRequest` with fixture bodies), so it
  tests the BLOCK against CORE's components, not rigpolice.com.
- `curl -fsSL`: **`-L` because `index.js` uses `fetch()`, which FOLLOWS redirects** — without it a 301
  (origin→CDN, http→https) would warn about a catalog the editor loads fine.
- `jq -e 'type == "array"'`, **not grep**: `index.js` treats a 2xx non-array body as a failure (error envelope,
  soft-404 HTML that parsed), not as an empty catalog. `grep '^\s*\['` matches any LINE opening a bracket, so
  a nested array inside an error envelope would pass; jq asserts the WHOLE body is an array, which is what
  `Array.isArray` does.
- **`embeds.json` also gets a `modes` shape check** (absent, or an array of `{value: number|string, label: string, link: string starting with /}`): the editor reads `modes` by field name, so a reshaped list breaks the Mode picker with no plugin change. Same signal-only status.

## `render-contract.php` invariants

- **Slugs are FICTIONAL on purpose** (`test-tool`, `test-converter`). render.php never validates a slug — it
  passes it straight into the loader URL — so a real catalog slug proves nothing extra and would red the suite
  whenever a tool is renamed on rigpolice.com.
- **Assertions match SUBSTRINGS, never a whole tag**: `wp_get_script_tag()` SORTS the attributes it emits
  (async, data-nocredit, src) and that order is core's business.
- **Tallies live in a `static`, NOT in globals.** `wp eval-file` runs the file inside a function scope, so a
  top-level `$failures` is a local there and a `global` here would bind to an empty global — counts stay 0 and
  the script exits 0 no matter what failed (a test that cannot go red).
- Pinned output contract: empty `tool` renders NOTHING (no bare wrapper, no loader with an empty slug URL); the loader
  carries `src="https://rigpolice.com/embed/<tool>.js"` + `async` and no `data-anchor`, even from a legacy saved `anchor` attribute; `data-nocredit` is
  present BY DEFAULT (credit link is opt-in — **WP.org Guideline 10**, so dropping it is a guideline violation,
  not a cosmetic bug) and `showcredit` drops it; `data-from`/`data-to` are emitted only when both games are set
  AND differ (the same guard the loader applies); absent `width` emits NO `data-width` (the loader falls back to
  the tool's default only when the attribute is missing); a quote in `tool` (`rawurlencode`d) or in a game
  (`esc_attr` via `wp_get_script_tag()`) cannot break out; a game is the case that proves `&quot;`; a mode emits `data-<kind>` and `data-link` only for a lowercase-word, non-reserved kind (fictional `testkind`; `width`, `link`, `nocredit`, `nofollow`, `from`, `to` and `width\n` pinned), a link that starts with `/`, and a trimmed kind; no mode attributes change nothing.

## `editor-contract.mjs` invariants

- Zero deps by design: headless Chrome (preinstalled on `ubuntu-latest`; `CHROME_BIN` overrides) driven over
  CDP on Node's built-in `WebSocket`. `WP_BASE_URL` defaults to `http://localhost:8888` (the wp-env port).
- **Throwaway profile + `--remote-debugging-port=0`, port read back from `DevToolsActivePort`.** A FIXED port
  silently attaches to a leftover browser from an earlier run, and the script then waits forever on a page that
  will never navigate.
- **A gate that HANGS is worse than one that fails** (CI sits on it to the job timeout with no output): a 240 s
  unref'd watchdog fails the run loudly.
- Drives `wp.data` (`insertBlock`) instead of clicking the inserter, but only AFTER `iframe[name="editor-canvas"]`
  exists — the canvas iframe is the signal the editor has actually MOUNTED; dispatching earlier lands in a store
  the editor re-initialises from the post and the block vanishes. It also disables the `welcomeGuide` preference
  (the modal steals focus and covers the canvas).
- Pickers live in the canvas IFRAME; the popover they open lives in the TOP document — clicks into the iframe
  must offset by the frame's own `getBoundingClientRect()`.
- The four focus assertions are the 1.4.8 regression pinned: the popover opens; **focus lands in the search
  `input[role=combobox]`, not on a section chip**; a **discriminator** assertion proves a chip really IS the
  popover's first tabbable (so core's own `focusOnMount` would land there and the test can actually fail); and
  the suggestion list is expanded on open with no typing. Then ArrowDown moves `aria-activedescendant`, and
  Enter commits `tool` into the block attributes.
- The Mode picker is pinned against a fixture `cps-test` row carrying `preset: 'duration'` and two `modes`: the field exists only for a tool with modes (or a stored mode), the list is Default then the catalog order, a pick stores `modekind` / `mode` / `modelink` and closes, Default clears all three and closes, a tool change clears them, and a stored mode missing from the catalog shows an alert that names it and an orphan option. The live catalog carries no modes until the site deploys them, so the contract never reads it.
- The tool-picker wait is wrapped so a timeout reports WHY (block registered? blocks in editor? canvas found?
  placeholder text?) — a bare "timed out" is almost always either an unregistered block or a stub that didn't
  take.
