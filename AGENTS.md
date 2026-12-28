# RigPolice Embed (WordPress Gutenberg block)

A dynamic block that lets any WordPress author drop a free RigPolice gear-test tool
(mouse / keyboard / monitor / CPS / sensitivity converter) into a post. The widget loads in its own
iframe from `rigpolice.com` and auto-resizes.

## Rules

Read `.agents/rules/project.md` before any change. Read the others before you touch their files, if they are not already loaded:

- `.agents/rules/editor.md`: `index.js`, `editor.css`, `index.asset.php`, `block.json`.
- `.agents/rules/php.md`: `render.php`, `rigpolice-embed.php`, `index.asset.php`, `.wp-env/`.
- `.agents/rules/ci.md`: `.github/`, `.gitattributes`, `.wp-env.json`.
- `.agents/rules/release.md`: versions in `rigpolice-embed.php`, `readme.txt`, `.wordpress-org/`, `.github/workflows/release.yml`,
  `.gitattributes`, tags, WordPress.org.

This repository is public: plans, keyword research and outreach do not belong here.
