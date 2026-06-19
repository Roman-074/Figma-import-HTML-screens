(function () {
  const params = new URLSearchParams(window.location.search);
  if (params.get("figma-import") !== "1" || window.__htmlFigmaBridgeLoaded) {
    return;
  }
  window.__htmlFigmaBridgeLoaded = true;

  const ignoredTags = new Set([
    "SCRIPT",
    "STYLE",
    "LINK",
    "META",
    "HEAD",
    "NOSCRIPT",
    "OPTION"
  ]);

  async function exportScreen() {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    await nextFrame();
    await nextFrame();

    const nodes = [];
    walk(document.body, nodes);

    const title = document.querySelector("h1");
    const screen = {
      id: params.get("figma-id") || window.location.pathname,
      name: params.get("figma-name") || (title ? title.textContent.trim() : document.title),
      width: Math.round(window.innerWidth),
      height: Math.round(window.innerHeight),
      backgroundColor: getComputedStyle(document.body).backgroundColor,
      nodes
    };

    window.parent.postMessage({
      source: "html-figma-export",
      type: "screen-ready",
      screen
    }, "*");
  }

  function walk(element, nodes) {
    if (!(element instanceof Element) || ignoredTags.has(element.tagName)) {
      return;
    }

    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    if (!isVisible(element, style, rect)) {
      return;
    }

    if (element.localName === "svg") {
      nodes.push(serializeSvg(element, style, rect));
      return;
    }

    const rectangle = serializeRectangle(element, style, rect);
    if (rectangle) {
      nodes.push(rectangle);
    }

    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const textLines = serializeTextNode(child, element, style);
        nodes.push(...textLines);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child, nodes);
      }
    }

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      const controlText = serializeControlValue(element, style, rect);
      if (controlText) nodes.push(controlText);
    }
  }

  function isVisible(element, style, rect) {
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (Number(style.opacity) === 0) return false;
    if (rect.width <= 0.25 || rect.height <= 0.25) return false;
    if (rect.right <= 0 || rect.bottom <= 0) return false;
    if (rect.left >= window.innerWidth || rect.top >= window.innerHeight) return false;
    return !element.hasAttribute("data-figma-ignore");
  }

  function serializeRectangle(element, style, rawRect) {
    const rect = clippedRect(rawRect, element.parentElement);
    const borders = {
      top: borderSide(style.borderTopWidth, style.borderTopColor),
      right: borderSide(style.borderRightWidth, style.borderRightColor),
      bottom: borderSide(style.borderBottomWidth, style.borderBottomColor),
      left: borderSide(style.borderLeftWidth, style.borderLeftColor)
    };
    const borderWidth = Math.max(
      borders.top.width,
      borders.right.width,
      borders.bottom.width,
      borders.left.width
    );
    const hasBackground = alpha(style.backgroundColor) > 0;
    const hasGradient = style.backgroundImage && style.backgroundImage !== "none";
    const hasBorder = Object.values(borders).some((border) => border.width > 0 && alpha(border.color) > 0);
    const hasShadow = style.boxShadow && style.boxShadow !== "none";

    if (!hasBackground && !hasGradient && !hasBorder && !hasShadow) {
      return null;
    }

    return {
      kind: "rect",
      name: layerName(element),
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      opacity: Number(style.opacity) || 1,
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      borderColor: style.borderTopColor,
      borderWidth,
      borders,
      radii: {
        topLeft: px(style.borderTopLeftRadius),
        topRight: px(style.borderTopRightRadius),
        bottomRight: px(style.borderBottomRightRadius),
        bottomLeft: px(style.borderBottomLeftRadius)
      },
      shadow: parseShadow(style.boxShadow)
    };
  }

  function serializeTextNode(node, parent, style) {
    if (parent instanceof HTMLInputElement || parent instanceof HTMLTextAreaElement || parent instanceof HTMLSelectElement) {
      return [];
    }

    return visualTextLines(node, parent, style).map((line) => (
      textDescriptor(line.text, parent, style, line.rect)
    ));
  }

  function serializeControlValue(element, style, rawRect) {
    let value = "";
    if (element instanceof HTMLSelectElement) {
      value = element.selectedOptions[0] ? element.selectedOptions[0].textContent.trim() : "";
    } else {
      value = element.value || element.placeholder || "";
    }
    if (!value) return null;

    const left = px(style.paddingLeft);
    const right = px(style.paddingRight);
    const top = px(style.paddingTop);
    const rect = clippedRect({
      left: rawRect.left + left,
      top: rawRect.top + top,
      right: rawRect.right - right,
      bottom: rawRect.bottom - px(style.paddingBottom),
      width: Math.max(1, rawRect.width - left - right),
      height: Math.max(1, rawRect.height - top - px(style.paddingBottom))
    }, element);
    return textDescriptor(value, element, style, rect);
  }

  function visualTextLines(node, parent, style) {
    const source = node.textContent;
    if (!source || !source.trim()) return [];

    const range = document.createRange();
    const lines = [];
    const topTolerance = Math.max(1, px(style.fontSize) * 0.25);
    let current = null;

    for (let offset = 0; offset < source.length; offset += 1) {
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      const character = /\s/.test(source[offset]) ? " " : source[offset];
      const characterRect = range.getBoundingClientRect();

      if (characterRect.width <= 0.05 || characterRect.height <= 0.25) {
        if (character === " " && current && !current.text.endsWith(" ")) current.text += " ";
        continue;
      }

      const sameLine = current && Math.abs(current.top - characterRect.top) <= topTolerance;
      if (!sameLine) {
        current = {
          text: "",
          left: characterRect.left,
          top: characterRect.top,
          right: characterRect.right,
          bottom: characterRect.bottom
        };
        lines.push(current);
      }

      current.text += character;
      current.left = Math.min(current.left, characterRect.left);
      current.top = Math.min(current.top, characterRect.top);
      current.right = Math.max(current.right, characterRect.right);
      current.bottom = Math.max(current.bottom, characterRect.bottom);
    }

    return lines
      .map((line) => ({
        text: line.text.replace(/\s+/g, " ").trim(),
        rect: clippedRect({
          left: line.left,
          top: line.top,
          right: line.right,
          bottom: line.bottom,
          width: line.right - line.left,
          height: line.bottom - line.top
        }, parent)
      }))
      .filter((line) => line.text && line.rect.width > 0.25 && line.rect.height > 0.25);
  }

  function textDescriptor(text, element, style, rect) {
    const lineHeight = style.lineHeight === "normal"
      ? px(style.fontSize) * 1.2
      : px(style.lineHeight);
    const letterSpacing = style.letterSpacing === "normal" ? 0 : px(style.letterSpacing);

    return {
      kind: "text",
      name: `Text · ${text.slice(0, 28)}`,
      text,
      x: rect.x,
      y: rect.y,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      color: style.color,
      opacity: Number(style.opacity) || 1,
      fontSize: px(style.fontSize) || 16,
      fontWeight: Number(style.fontWeight) || 400,
      lineHeight,
      letterSpacing,
      textAlign: style.textAlign,
      direction: style.direction || element.dir || "ltr",
      singleLine: true
    };
  }

  function serializeSvg(svg, style, rawRect) {
    const rect = clippedRect(rawRect, svg.parentElement);
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(rect.width));
    clone.setAttribute("height", String(rect.height));

    const sourceShapes = svg.querySelectorAll("path,rect,circle,line,polyline,polygon,ellipse");
    const clonedShapes = clone.querySelectorAll("path,rect,circle,line,polyline,polygon,ellipse");
    sourceShapes.forEach((shape, index) => {
      const target = clonedShapes[index];
      if (!target) return;
      const shapeStyle = getComputedStyle(shape);
      target.setAttribute("fill", shapeStyle.fill);
      target.setAttribute("stroke", shapeStyle.stroke);
      target.setAttribute("stroke-width", shapeStyle.strokeWidth || "1");
      target.setAttribute("stroke-linecap", shapeStyle.strokeLinecap || "round");
      target.setAttribute("stroke-linejoin", shapeStyle.strokeLinejoin || "round");
    });

    return {
      kind: "svg",
      name: `Icon · ${svg.getAttribute("aria-label") || svg.parentElement?.textContent?.trim().slice(0, 20) || "SVG"}`,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      opacity: Number(style.opacity) || 1,
      markup: clone.outerHTML
    };
  }

  function parseShadow(value) {
    if (!value || value === "none") return null;
    const first = value.split(/,(?![^()]*\))/)[0];
    const colorMatch = first.match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}/);
    const color = colorMatch ? colorMatch[0] : "rgba(16, 32, 51, 0.12)";
    const dimensions = first.replace(color, "").match(/-?[\d.]+px/g) || [];
    return {
      color,
      x: px(dimensions[0]),
      y: px(dimensions[1]),
      blur: Math.max(0, px(dimensions[2]))
    };
  }

  function borderSide(width, color) {
    return { width: px(width), color };
  }

  function clippedRect(rect, clipElement) {
    let left = Math.max(0, rect.left);
    let top = Math.max(0, rect.top);
    let right = Math.min(window.innerWidth, rect.right != null ? rect.right : rect.left + rect.width);
    let bottom = Math.min(window.innerHeight, rect.bottom != null ? rect.bottom : rect.top + rect.height);
    let ancestor = clipElement;

    while (ancestor && ancestor !== document.documentElement) {
      const style = getComputedStyle(ancestor);
      const ancestorRect = ancestor.getBoundingClientRect();
      if (isClippingOverflow(style.overflowX)) {
        left = Math.max(left, ancestorRect.left);
        right = Math.min(right, ancestorRect.right);
      }
      if (isClippingOverflow(style.overflowY)) {
        top = Math.max(top, ancestorRect.top);
        bottom = Math.min(bottom, ancestorRect.bottom);
      }
      ancestor = ancestor.parentElement;
    }

    return {
      x: round(left),
      y: round(top),
      width: round(Math.max(0, right - left)),
      height: round(Math.max(0, bottom - top))
    };
  }

  function isClippingOverflow(value) {
    return value === "hidden" || value === "clip" || value === "scroll" || value === "auto";
  }

  function layerName(element) {
    const className = typeof element.className === "string"
      ? element.className.trim().split(/\s+/).slice(0, 2).join(" · ")
      : "";
    return className || element.getAttribute("aria-label") || element.tagName.toLowerCase();
  }

  function alpha(value) {
    const match = String(value || "").match(/rgba?\(([^)]+)\)/);
    if (!match) return value && value !== "transparent" ? 1 : 0;
    const parts = match[1].split(",").map(Number);
    return parts[3] == null ? 1 : parts[3];
  }

  function px(value) {
    const number = parseFloat(value);
    return Number.isFinite(number) ? number : 0;
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }

  exportScreen().catch((error) => {
    window.parent.postMessage({
      source: "html-figma-export",
      type: "screen-error",
      screenId: params.get("figma-id") || window.location.pathname,
      message: error instanceof Error ? error.message : String(error)
    }, "*");
  });
})();
