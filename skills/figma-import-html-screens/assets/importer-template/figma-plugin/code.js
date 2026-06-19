figma.showUI(__html__, {
  width: 520,
  height: 700,
  themeColors: true
});

const DEFAULT_LAYOUT = { columns: 2, gapX: 120, gapY: 120 };

let importSession = null;
let regularFont = { family: "Inter", style: "Regular" };
let boldFont = { family: "Inter", style: "Bold" };

figma.ui.onmessage = async (message) => {
  try {
    if (message.type === "start-import") {
      await startImport(message.total, message.project);
      return;
    }

    if (message.type === "import-screen") {
      await importScreen(message.screen, message.index);
      return;
    }

    if (message.type === "finish-import") {
      finishImport();
    }
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    figma.ui.postMessage({ type: "import-error", message: text });
    figma.notify(`Ошибка импорта: ${text}`, { error: true });
  }
};

async function startImport(total, project = {}) {
  const page = figma.createPage();
  const locale = project.locale || "en-US";
  const timestamp = new Date().toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
  page.name = `${project.pageName || project.name || "HTML Import"} - ${timestamp}`;
  await figma.setCurrentPageAsync(page);

  regularFont = await loadAvailableFont([
    { family: "Inter", style: "Regular" },
    { family: "Roboto", style: "Regular" }
  ]);
  boldFont = await loadAvailableFont([
    { family: "Inter", style: "Bold" },
    { family: "Inter", style: "Semi Bold" },
    regularFont
  ]);

  importSession = {
    page,
    frames: [],
    total,
    layout: normalizeLayout(project.layout),
    imported: 0,
    skippedNodes: 0
  };

  figma.ui.postMessage({ type: "import-started", pageName: page.name });
}

async function loadAvailableFont(candidates) {
  for (const candidate of candidates) {
    try {
      await figma.loadFontAsync(candidate);
      return candidate;
    } catch (_) {
      // Try the next locally available font.
    }
  }
  throw new Error("Не удалось загрузить шрифт Inter или Roboto в Figma.");
}

async function importScreen(screen, index) {
  if (!importSession) {
    throw new Error("Сессия импорта не запущена.");
  }

  const frame = figma.createFrame();
  const layout = importSession.layout;
  frame.name = screen.name;
  frame.resize(screen.width, screen.height);
  frame.clipsContent = true;
  frame.x = (index % layout.columns) * (screen.width + layout.gapX);
  frame.y = Math.floor(index / layout.columns) * (screen.height + layout.gapY);
  frame.fills = [solidPaint(screen.backgroundColor || "rgb(238, 243, 248)")];
  importSession.page.appendChild(frame);

  let skipped = 0;
  const nodes = Array.isArray(screen.nodes) ? screen.nodes : [];

  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
    try {
      const layer = await createLayer(nodes[nodeIndex]);
      if (layer) {
        frame.appendChild(layer);
        positionLayer(layer, nodes[nodeIndex]);
      }
    } catch (_) {
      skipped += 1;
    }

    if (nodeIndex > 0 && nodeIndex % 80 === 0) {
      figma.ui.postMessage({
        type: "node-progress",
        screenId: screen.id,
        current: nodeIndex,
        total: nodes.length
      });
    }
  }

  importSession.frames.push(frame);
  importSession.imported += 1;
  importSession.skippedNodes += skipped;

  figma.ui.postMessage({
    type: "screen-imported",
    screenId: screen.id,
    nodeCount: nodes.length - skipped,
    skipped
  });
}

function normalizeLayout(value = {}) {
  return {
    columns: Math.max(1, Math.round(Number(value.columns) || DEFAULT_LAYOUT.columns)),
    gapX: Math.max(0, Number(value.gapX) || DEFAULT_LAYOUT.gapX),
    gapY: Math.max(0, Number(value.gapY) || DEFAULT_LAYOUT.gapY)
  };
}

async function createLayer(data) {
  if (!data || data.width <= 0 || data.height <= 0) {
    return null;
  }

  if (data.kind === "rect") {
    return createRectangleLayer(data);
  }

  if (data.kind === "text") {
    return createTextLayer(data);
  }

  if (data.kind === "svg") {
    return createSvgLayer(data);
  }

  return null;
}

function createRectangleLayer(data) {
  const rectangle = figma.createRectangle();
  rectangle.name = data.name || "Container";
  rectangle.resize(Math.max(0.5, data.width), Math.max(0.5, data.height));
  rectangle.x = data.x;
  rectangle.y = data.y;
  rectangle.opacity = clamp(data.opacity == null ? 1 : data.opacity, 0, 1);

  if (data.backgroundImage && data.backgroundImage !== "none") {
    const gradient = gradientPaint(data.backgroundImage);
    rectangle.fills = gradient ? [gradient] : paintsForColor(data.backgroundColor);
  } else {
    rectangle.fills = paintsForColor(data.backgroundColor);
  }

  const borders = rectangleBorders(data);
  const activeBorder = [borders.top, borders.right, borders.bottom, borders.left]
    .find((border) => border.width > 0 && alphaOf(border.color) > 0);
  if (activeBorder) {
    rectangle.strokes = [solidPaint(activeBorder.color)];
    rectangle.strokeAlign = "INSIDE";
    rectangle.strokeTopWeight = visibleBorderWidth(borders.top);
    rectangle.strokeRightWeight = visibleBorderWidth(borders.right);
    rectangle.strokeBottomWeight = visibleBorderWidth(borders.bottom);
    rectangle.strokeLeftWeight = visibleBorderWidth(borders.left);
  } else {
    rectangle.strokes = [];
  }

  const radii = data.radii || {};
  rectangle.topLeftRadius = clampRadius(radii.topLeft, data);
  rectangle.topRightRadius = clampRadius(radii.topRight, data);
  rectangle.bottomRightRadius = clampRadius(radii.bottomRight, data);
  rectangle.bottomLeftRadius = clampRadius(radii.bottomLeft, data);

  if (data.shadow && alphaOf(data.shadow.color) > 0) {
    rectangle.effects = [{
      type: "DROP_SHADOW",
      color: colorWithAlpha(data.shadow.color),
      offset: { x: data.shadow.x || 0, y: data.shadow.y || 0 },
      radius: Math.max(0, data.shadow.blur || 0),
      visible: true,
      blendMode: "NORMAL"
    }];
  }

  return rectangle;
}

async function createTextLayer(data) {
  const text = figma.createText();
  const font = data.fontWeight >= 600 ? boldFont : regularFont;
  await figma.loadFontAsync(font);

  text.name = data.name || `Text: ${String(data.text).slice(0, 32)}`;
  text.fontName = font;
  text.fontSize = clamp(data.fontSize || 16, 6, 160);
  text.characters = String(data.text || "");
  text.fills = [solidPaint(data.color || "rgb(16, 32, 51)")];
  text.opacity = clamp(data.opacity == null ? 1 : data.opacity, 0, 1);
  text.textAlignHorizontal = mapTextAlign(data.textAlign);

  if (data.lineHeight && Number.isFinite(data.lineHeight)) {
    text.lineHeight = {
      unit: "PIXELS",
      value: clamp(data.lineHeight, 6, 220)
    };
  }

  if (Number.isFinite(data.letterSpacing)) {
    text.letterSpacing = {
      unit: "PIXELS",
      value: data.letterSpacing
    };
  }

  if (data.direction === "rtl" && "paragraphDirection" in text) {
    text.paragraphDirection = "RTL";
  }

  text.textAutoResize = "WIDTH_AND_HEIGHT";

  return text;
}

function positionLayer(layer, data) {
  let x = data.x;
  let y = data.y;

  if (data.kind === "text") {
    const renderedWidth = Number.isFinite(layer.width) ? layer.width : data.width;
    const renderedHeight = Number.isFinite(layer.height) ? layer.height : data.height;
    const align = data.textAlign || "left";
    if (align === "center") {
      x += (data.width - renderedWidth) / 2;
    } else if (align === "right" || align === "end" || data.direction === "rtl") {
      x += data.width - renderedWidth;
    }
    y += (data.height - renderedHeight) / 2;
  }

  layer.x = x;
  layer.y = y;
}

function rectangleBorders(data) {
  if (data.borders) return data.borders;
  const fallback = { width: data.borderWidth || 0, color: data.borderColor || "transparent" };
  return { top: fallback, right: fallback, bottom: fallback, left: fallback };
}

function visibleBorderWidth(border) {
  return border && alphaOf(border.color) > 0 ? Math.max(0, border.width || 0) : 0;
}

function createSvgLayer(data) {
  const node = figma.createNodeFromSvg(data.markup);
  node.name = data.name || "Icon";
  node.x = data.x;
  node.y = data.y;
  node.opacity = clamp(data.opacity == null ? 1 : data.opacity, 0, 1);
  node.resize(Math.max(0.5, data.width), Math.max(0.5, data.height));
  return node;
}

function finishImport() {
  if (!importSession) {
    return;
  }

  if (importSession.frames.length > 0) {
    figma.viewport.scrollAndZoomIntoView(importSession.frames);
    figma.currentPage.selection = importSession.frames;
  }

  const summary = {
    type: "import-finished",
    pageName: importSession.page.name,
    imported: importSession.imported,
    skippedNodes: importSession.skippedNodes
  };

  figma.ui.postMessage(summary);
  figma.notify(`Импортировано экранов: ${importSession.imported}`);
  importSession = null;
}

function mapTextAlign(value) {
  if (value === "center") return "CENTER";
  if (value === "right" || value === "end") return "RIGHT";
  if (value === "justify") return "JUSTIFIED";
  return "LEFT";
}

function paintsForColor(value) {
  if (alphaOf(value) <= 0) {
    return [];
  }
  return [solidPaint(value)];
}

function solidPaint(value) {
  const parsed = parseColor(value);
  return {
    type: "SOLID",
    color: { r: parsed.r, g: parsed.g, b: parsed.b },
    opacity: parsed.a
  };
}

function gradientPaint(value) {
  const matches = String(value).match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/g);
  if (!matches || matches.length < 2) {
    return null;
  }

  const first = parseColor(matches[0]);
  const last = parseColor(matches[matches.length - 1]);

  return {
    type: "GRADIENT_LINEAR",
    gradientTransform: [
      [0.72, 0.72, 0],
      [-0.72, 0.72, 0.5]
    ],
    gradientStops: [
      { position: 0, color: first },
      { position: 1, color: last }
    ]
  };
}

function parseColor(value) {
  const source = String(value || "").trim();
  if (source.startsWith("#")) {
    return parseHexColor(source);
  }

  const values = source.match(/[\d.]+/g);
  if (!values || values.length < 3) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  return {
    r: clamp(Number(values[0]) / 255, 0, 1),
    g: clamp(Number(values[1]) / 255, 0, 1),
    b: clamp(Number(values[2]) / 255, 0, 1),
    a: values[3] == null ? 1 : clamp(Number(values[3]), 0, 1)
  };
}

function parseHexColor(value) {
  let hex = value.slice(1);
  if (hex.length === 3 || hex.length === 4) {
    hex = hex.split("").map((part) => part + part).join("");
  }
  const hasAlpha = hex.length === 8;
  return {
    r: parseInt(hex.slice(0, 2), 16) / 255,
    g: parseInt(hex.slice(2, 4), 16) / 255,
    b: parseInt(hex.slice(4, 6), 16) / 255,
    a: hasAlpha ? parseInt(hex.slice(6, 8), 16) / 255 : 1
  };
}

function colorWithAlpha(value) {
  const color = parseColor(value);
  return { r: color.r, g: color.g, b: color.b, a: color.a };
}

function alphaOf(value) {
  return parseColor(value).a;
}

function clampRadius(value, data) {
  const max = Math.min(data.width, data.height) / 2;
  return clamp(Number(value) || 0, 0, max);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
