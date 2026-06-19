const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function createMockNode(type) {
  return {
    type,
    name: type,
    children: [],
    fills: [],
    strokes: [],
    effects: [],
    selection: [],
    resize(width, height) {
      this.width = width;
      this.height = height;
    },
    appendChild(node) {
      this.children.push(node);
    }
  };
}

async function main() {
  const ui = fs.readFileSync(path.join(__dirname, "ui.html"), "utf8");
  const importDataMatch = ui.match(/<script id="html-figma-import-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(importDataMatch, "embedded import data is missing");
  const importData = JSON.parse(importDataMatch[1]);
  assert.ok(importData.project && importData.project.name);
  assert.ok(importData.screens.length > 0);
  const importNodeCount = importData.screens.reduce((total, screen) => total + screen.nodes.length, 0);
  assert.ok(importNodeCount > 0);
  assert.ok(importData.screens.every((screen) => screen.nodes.length > 0));

  const messages = [];
  const initialPage = createMockNode("PAGE");
  const figma = {
    currentPage: initialPage,
    showUI() {},
    ui: {
      onmessage: null,
      postMessage(message) {
        messages.push(message);
      }
    },
    viewport: {
      scrollAndZoomIntoView() {}
    },
    notify() {},
    createPage() {
      return createMockNode("PAGE");
    },
    async setCurrentPageAsync(page) {
      this.currentPage = page;
    },
    async loadFontAsync() {},
    createFrame() {
      return createMockNode("FRAME");
    },
    createRectangle() {
      return createMockNode("RECTANGLE");
    },
    createText() {
      const node = createMockNode("TEXT");
      node.paragraphDirection = "LTR";
      return node;
    },
    createNodeFromSvg() {
      return createMockNode("SVG");
    }
  };

  const context = vm.createContext({
    figma,
    __html__: "",
    console,
    Date,
    Intl,
    Error,
    Number,
    String,
    Math,
    Array,
    Object,
    Promise,
    parseInt
  });
  const code = fs.readFileSync(path.join(__dirname, "code.js"), "utf8");
  vm.runInContext(code, context);

  await figma.ui.onmessage({ type: "start-import", total: 1 });
  await figma.ui.onmessage({
    type: "import-screen",
    index: 0,
    screen: {
      id: "smoke",
      name: "Smoke screen",
      width: 1440,
      height: 960,
      backgroundColor: "rgb(238, 243, 248)",
      nodes: [
        {
          kind: "rect",
          name: "Panel",
          x: 10,
          y: 10,
          width: 200,
          height: 100,
          opacity: 1,
          backgroundColor: "rgb(255, 255, 255)",
          backgroundImage: "none",
          borderColor: "rgb(217, 225, 235)",
          borderWidth: 1,
          radii: { topLeft: 8, topRight: 8, bottomRight: 8, bottomLeft: 8 }
        },
        {
          kind: "text",
          name: "Title",
          text: "Таксометр",
          x: 24,
          y: 24,
          width: 140,
          height: 28,
          color: "rgb(16, 32, 51)",
          opacity: 1,
          fontSize: 22,
          fontWeight: 700,
          lineHeight: 26,
          letterSpacing: 0,
          textAlign: "left",
          direction: "ltr"
        },
        {
          kind: "svg",
          name: "Icon",
          x: 170,
          y: 24,
          width: 24,
          height: 24,
          opacity: 1,
          markup: "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M4 12h16\"/></svg>"
        }
      ]
    }
  });
  await figma.ui.onmessage({ type: "finish-import" });

  assert.equal(figma.currentPage.children.length, 1);
  assert.equal(figma.currentPage.children[0].children.length, 3);
  assert.ok(messages.some((message) => message.type === "import-finished"));

  await figma.ui.onmessage({
    type: "start-import",
    total: importData.screens.length,
    project: importData.project
  });
  for (const [index, screen] of importData.screens.entries()) {
    await figma.ui.onmessage({ type: "import-screen", index, screen });
  }
  await figma.ui.onmessage({ type: "finish-import" });
  assert.equal(figma.currentPage.children.length, importData.screens.length);
  assert.equal(
    figma.currentPage.children.reduce((total, frame) => total + frame.children.length, 0),
    importNodeCount
  );
  console.log("plugin smoke test ok");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
