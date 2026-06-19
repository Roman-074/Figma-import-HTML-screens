# HTML Screens to Figma

A reusable Codex skill that scaffolds a local Figma Development Plugin for importing HTML screens as editable Figma layers.

The generated plugin works without cloud services, request quotas, or an internet connection at import time. It supports editable rectangles, fills, per-side borders, shadows, text, and inline SVG.

## Install the Codex skill

Clone this repository and copy the skill into the user skills directory:

```bash
mkdir -p ~/.agents/skills
cp -R skills/figma-import-html-screens ~/.agents/skills/
```

Restart Codex if the skill does not appear immediately. Invoke it with:

```text
$figma-import-html-screens
```

## What the skill creates

```text
figma-html-importer/
├── screens.json
├── figma-plugin/
│   ├── manifest.json
│   ├── code.js
│   ├── ui.html
│   └── generate-import-data.mjs
└── to-import/
    ├── dashboard.html
    └── figma-export-bridge.js
```

All project settings live in `screens.json`: project name, Figma page name, viewport, frame layout, and the HTML screen list.

## Direct scaffold command

```bash
node skills/figma-import-html-screens/scripts/create-importer.mjs \
  --target ./figma-html-importer \
  --name "My Project" \
  --plugin-name "My Project HTML Importer" \
  --page-name "My Project"
```

Then edit `figma-html-importer/screens.json` and build the embedded package:

```bash
cd figma-html-importer
node figma-plugin/generate-import-data.mjs
node figma-plugin/smoke-test.js
```

In Figma Desktop, import `figma-plugin/manifest.json` through **Plugins → Development → Import plugin from manifest**.

## Requirements

- Node.js 18 or newer
- Google Chrome, Chromium, or Playwright Chromium
- Playwright available locally or through the Codex bundled runtime
- Figma Desktop for running Development Plugins

Complex canvas content, video, CSS filters, transforms, pseudo-elements, and some clipping effects may be simplified during editable-layer conversion.
