# HTML to Figma Importer Template

1. Put HTML pages and their local assets in `to-import/`.
2. Edit only `screens.json`.
3. Build the embedded package:

```bash
node figma-plugin/generate-import-data.mjs
```

4. In Figma Desktop, import `figma-plugin/manifest.json` as a Development Plugin.
5. Run the plugin and select the screens to import.

The plugin imports rectangles, fills, borders, shadows, text, and inline SVG as editable Figma layers. No server or internet connection is required when running the Figma plugin.
