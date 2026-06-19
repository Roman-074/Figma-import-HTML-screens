# HTML Screens to Figma

A reusable Agent Skill that scaffolds a local Figma Development Plugin for importing HTML screens as editable Figma layers.

The skill follows the open [Agent Skills specification](https://agentskills.io/specification) and is not tied to a particular LLM provider. It can run in any compatible agent client that can read local files and execute Node.js commands.

The generated plugin works without cloud services, request quotas, or an internet connection at import time. It supports editable rectangles, fills, per-side borders, shadows, text, and inline SVG.

## Install the Agent Skill

Clone this repository and copy the skill into the skills directory used by your agent client:

```bash
export AGENT_SKILLS_DIR=/path/to/your/agent/skills
mkdir -p "$AGENT_SKILLS_DIR"
cp -R skills/figma-import-html-screens "$AGENT_SKILLS_DIR"/
```

Restart or reload the agent client if the skill does not appear immediately. Invoke it through the client's skill picker or ask for it explicitly:

```text
Use the figma-import-html-screens skill to import my HTML screens into Figma.
```

Clients that support `$` skill mentions can also use `$figma-import-html-screens`.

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
- Playwright available locally or through `PLAYWRIGHT_MODULE_PATH`
- Figma Desktop for running Development Plugins

Complex canvas content, video, CSS filters, transforms, pseudo-elements, and some clipping effects may be simplified during editable-layer conversion.

## License

Released under the [MIT License](LICENSE).
