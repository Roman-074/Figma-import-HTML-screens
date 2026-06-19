import { createServer } from "node:http";
import { access, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pluginDir = path.dirname(fileURLToPath(import.meta.url));
const defaultConfigPath = path.resolve(pluginDir, "../screens.json");
const configPath = path.resolve(process.argv[2] || defaultConfigPath);
const configDir = path.dirname(configPath);
const config = JSON.parse(await readFile(configPath, "utf8"));
const project = normalizeProject(config.project);
const viewport = normalizeViewport(config.viewport);
const layout = normalizeLayout(config.layout);
const screens = validateScreens(config.screens);
const sourceDir = path.resolve(configDir, config.sourceDir || "to-import");
const bridgePath = path.resolve(configDir, config.bridgeFile || path.join(config.sourceDir || "to-import", "figma-export-bridge.js"));
const outputPath = path.resolve(configDir, config.outputFile || path.join(config.sourceDir || "to-import", "figma-import-data.json"));
const uiPath = path.join(pluginDir, "ui.html");
const manifestPath = path.join(pluginDir, "manifest.json");

await access(sourceDir);
await access(bridgePath);
await Promise.all(screens.map((screen) => access(path.join(sourceDir, screen.file))));
process.stdout.write(`Конфигурация: ${screens.length} экранов из ${sourceDir}\n`);

const playwright = await loadPlaywright();
const { server, baseUrl } = await startStaticServer(sourceDir);
let browser;

try {
  const executablePath = await resolveBrowserExecutable(config.chromePath);
  browser = await playwright.chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true
  });
  process.stdout.write(`Браузер запущен: ${baseUrl}\n`);

  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: project.locale
  });
  const exportedScreens = [];

  for (const screen of screens) {
    process.stdout.write(`Экспорт: ${screen.name}...\n`);
    const screenViewport = normalizeViewport(screen.viewport || viewport);
    const page = await context.newPage();
    await page.setViewportSize(screenViewport);
    await page.addInitScript(() => {
      window.__htmlFigmaExportResult = null;
      window.addEventListener("message", (event) => {
        const data = event.data;
        if (!data || data.source !== "html-figma-export") return;
        if (data.type === "screen-ready") window.__htmlFigmaExportResult = { screen: data.screen };
        if (data.type === "screen-error") window.__htmlFigmaExportResult = { error: data.message };
      });
    });

    const url = new URL(screen.file, baseUrl);
    url.searchParams.set("figma-import", "1");
    url.searchParams.set("figma-id", screen.id);
    url.searchParams.set("figma-name", screen.name);

    await page.goto(url.toString(), { waitUntil: screen.waitUntil || "load", timeout: 30000 });
    if (screen.waitForSelector) {
      await page.waitForSelector(screen.waitForSelector, { timeout: 30000 });
    }
    const delay = Number(screen.waitAfterLoadMs ?? config.waitAfterLoadMs ?? 0);
    if (delay > 0) await page.waitForTimeout(delay);

    await page.addScriptTag({ path: bridgePath });
    await page.waitForFunction(() => window.__htmlFigmaExportResult, null, { timeout: 30000 });
    const result = await page.evaluate(() => window.__htmlFigmaExportResult);
    await page.close();

    if (result.error) throw new Error(`${screen.file}: ${result.error}`);
    if (!result.screen || !Array.isArray(result.screen.nodes)) {
      throw new Error(`${screen.file}: HTML-экспорт не вернул список слоёв.`);
    }

    exportedScreens.push({ ...result.screen, file: screen.file });
    process.stdout.write(`${screen.name}: ${result.screen.nodes.length} слоёв\n`);
  }

  const importData = {
    version: 2,
    project: { ...project, layout },
    viewport,
    screens: exportedScreens
  };
  const json = JSON.stringify(importData);
  await writeFile(outputPath, `${json}\n`, "utf8");
  await embedDataInUi(json);
  await updateManifest(project.pluginName);

  const nodeCount = exportedScreens.reduce((total, screen) => total + screen.nodes.length, 0);
  process.stdout.write(`Готово: ${exportedScreens.length} экранов, ${nodeCount} слоёв.\n`);
  process.stdout.write(`Проект: ${project.name}\n`);
  process.stdout.write(`Данные встроены в ${uiPath}\n`);
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

function normalizeProject(value = {}) {
  const name = String(value.name || "HTML Screens").trim();
  return {
    name,
    pluginName: String(value.pluginName || `${name} HTML Importer`).trim(),
    pageName: String(value.pageName || name).trim(),
    locale: String(value.locale || "en-US").trim()
  };
}

function normalizeViewport(value = {}) {
  const width = Math.round(Number(value.width) || 1440);
  const height = Math.round(Number(value.height) || 960);
  if (width < 200 || height < 200) throw new Error("Viewport должен быть не меньше 200 × 200.");
  return { width, height };
}

function normalizeLayout(value = {}) {
  return {
    columns: Math.max(1, Math.round(Number(value.columns) || 2)),
    gapX: Math.max(0, Number(value.gapX) || 120),
    gapY: Math.max(0, Number(value.gapY) || 120)
  };
}

function validateScreens(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("В screens.json должен быть хотя бы один экран.");
  }
  const ids = new Set();
  return value.map((screen, index) => {
    const id = String(screen.id || `screen-${index + 1}`).trim();
    const name = String(screen.name || id).trim();
    const file = String(screen.file || "").trim();
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) throw new Error(`Некорректный id экрана: ${id}`);
    if (ids.has(id)) throw new Error(`Повторяющийся id экрана: ${id}`);
    if (!file || path.isAbsolute(file) || file.includes("..")) throw new Error(`Некорректный файл экрана: ${file}`);
    ids.add(id);
    return { ...screen, id, name, file };
  });
}

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch (localError) {
    const runtimeCandidates = [
      process.env.PLAYWRIGHT_MODULE_PATH,
      path.join(
        homedir(),
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs"
      )
    ].filter(Boolean);

    for (const candidate of runtimeCandidates) {
      try {
        return await import(pathToFileURL(path.resolve(candidate)).href);
      } catch (_) {
        // Try the next agent runtime before asking for a local installation.
      }
    }

    throw new Error(
      `Не найден Playwright. Установите его командой npm i -D playwright или укажите PLAYWRIGHT_MODULE_PATH. ${localError.message}`
    );
  }
}

async function resolveBrowserExecutable(configuredPath) {
  const candidates = [
    configuredPath,
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch (_) {
      // Try the next installed browser, then Playwright's bundled Chromium.
    }
  }
  return null;
}

async function startStaticServer(root) {
  const mimeTypes = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2"
  };
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const filePath = path.resolve(root, `.${pathname}`);
      if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      const body = await readFile(filePath);
      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      response.end(body);
    } catch (_) {
      response.writeHead(404).end("Not found");
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return { server, baseUrl: `http://127.0.0.1:${address.port}/` };
}

async function embedDataInUi(json) {
  const startMarker = "<!-- HTML_FIGMA_IMPORT_DATA_START -->";
  const endMarker = "<!-- HTML_FIGMA_IMPORT_DATA_END -->";
  const ui = await readFile(uiPath, "utf8");
  const start = ui.indexOf(startMarker);
  const end = ui.indexOf(endMarker);
  if (start < 0 || end < start) throw new Error("В ui.html не найдены маркеры встроенного пакета.");

  const safeJson = json
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  const block = `${startMarker}\n  <script id="html-figma-import-data" type="application/json">${safeJson}</script>\n  ${endMarker}`;
  const updated = `${ui.slice(0, start)}${block}${ui.slice(end + endMarker.length)}`;
  await writeFile(uiPath, updated, "utf8");
}

async function updateManifest(pluginName) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.name = pluginName;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}
