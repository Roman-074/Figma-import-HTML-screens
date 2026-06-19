---
name: figma-import-html-screens
description: Create, configure, and validate reusable local Figma Development Plugins that convert one or more HTML pages into editable Figma layers. Use when the user asks to import or render HTML into Figma without quotas, reuse the HTML-to-Figma importer in another project, scaffold a screens.json-based importer, add screens to it, regenerate its embedded package, or troubleshoot its local generation workflow.
---

# Import HTML Screens Into Figma

Create a project-local importer from the bundled template. Keep all project-specific settings in `screens.json`; do not hardcode screen lists in plugin source.

## Scaffold

1. Resolve this skill directory from the location of `SKILL.md`.
2. Run:

```bash
node <skill-dir>/scripts/create-importer.mjs \
  --target <project-dir>/figma-html-importer \
  --name "Project Name" \
  --plugin-name "Project Name HTML Importer" \
  --page-name "Project Name"
```

3. Do not overwrite an existing target. Update its `screens.json` in place instead.

## Prepare Screens

1. Put each HTML page and every required local asset under `<target>/to-import/` while preserving relative paths.
2. Do not add the bridge script to source HTML. The generator injects it after the page is ready.
3. Replace the example entry in `screens.json` with the real screens. Use unique ASCII IDs matching `^[a-zA-Z0-9][a-zA-Z0-9_-]*$`.
4. Set one project viewport or override it per screen.
5. For delayed application states, set `waitForSelector`, `waitAfterLoadMs`, or `waitUntil` on that screen.

Use this shape:

```json
{
  "project": {
    "name": "Operations Console",
    "pluginName": "Operations Console HTML Importer",
    "pageName": "Operations Console",
    "locale": "en-US"
  },
  "sourceDir": "to-import",
  "viewport": { "width": 1440, "height": 960 },
  "layout": { "columns": 2, "gapX": 120, "gapY": 120 },
  "screens": [
    { "id": "dashboard", "name": "01 · Dashboard", "file": "dashboard.html" }
  ]
}
```

## Build And Validate

Run from the importer target:

```bash
node figma-plugin/generate-import-data.mjs
node figma-plugin/smoke-test.js
```

The first command starts a temporary local server, renders configured pages in headless Chrome, writes `to-import/figma-import-data.json`, embeds the package into `figma-plugin/ui.html`, and updates the manifest name. Prefer a project-local Playwright installation. If the agent environment provides Playwright elsewhere, set `PLAYWRIGHT_MODULE_PATH` to its module entrypoint. Otherwise install `playwright` only after receiving approval for network access.

After any HTML or `screens.json` change, regenerate and rerun the smoke test. Check that every configured screen reports a positive layer count and that `git diff --check` passes.

## Use In Figma

Tell the user to import `<target>/figma-plugin/manifest.json` through Figma Desktop: `Plugins` → `Development` → `Import plugin from manifest`. Running the plugin requires no server or internet connection. Close and reopen the plugin after rebuilding; existing imported pages do not update automatically.

## Fidelity Rules

- Prefer fixed desktop or mobile viewports and deterministic UI states.
- Keep fonts and assets local when exact rendering matters.
- Expect rectangles, fills, borders, shadows, text, and inline SVG to remain editable.
- Explain that canvas, video, complex filters, pseudo-elements, transforms, and some clipping can be simplified.
- Preserve visual line breaks and per-side borders in the bridge and natural text sizing in the Figma runtime; do not regress these safeguards.
