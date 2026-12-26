/* global require, EventTarget, Event, setImmediate */
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { getEventListeners } = require("node:events");
const fs = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");
/* eslint-enable @typescript-eslint/no-require-imports */

function load(name, mocks = {}, globals = {}) {
  const exports = {};
  const source = fs.readFileSync(`src/modules/outline/${name}.ts`, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  vm.runInNewContext(compiled.outputText, {
    exports,
    require: (key) => mocks[key] ?? {},
    ...globals,
  });
  return exports;
}

test("Zotero sidebar remounts restore the active panel and release listeners", async () => {
  const elements = new Map();
  const observers = new Set();
  const create = ({ id, classList = [], children = [] } = {}) => {
    const classes = new Set(classList);
    const node = Object.assign(new EventTarget(), {
      id,
      classList: {
        contains: (c) => classes.has(c),
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      },
      append() {},
      appendChild() {},
      insertBefore() {},
      setAttribute() {},
      querySelector: (sel) => elements.get(sel.slice(1)),
      remove: () => elements.delete(node.id),
    });
    if (id) elements.set(id, node);
    children.forEach(create);
    return node;
  };
  const viewer = new EventTarget();
  const theme = new EventTarget();
  const toolbar = create();
  const doc = Object.assign(new EventTarget(), {
    documentElement: { getAttribute: () => null, removeAttribute() {} },
    head: { append: (e) => elements.set(e.id, e) },
    createElement: () => create(),
    getElementById: (id) => elements.get(id),
    querySelector: () => toolbar,
    querySelectorAll: () => [],
  });
  const win = Object.assign(new EventTarget(), {
    document: doc,
    matchMedia: () => theme,
    setTimeout: () => 1,
    clearTimeout() {},
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
      }
      observe() {
        observers.add(this.callback);
      }
      disconnect() {
        observers.delete(this.callback);
      }
    },
  });
  doc.defaultView = win;
  const state = { sidebarView: "jasminum-bookmarks" };
  const reader = {
    _item: { attachmentContentType: "application/pdf" },
    _iframeWindow: win,
    _internalReader: {
      _state: state,
      _primaryView: {
        _iframeWindow: { document: { getElementById: () => viewer } },
      },
    },
    setSidebarView: (view) => {
      state.sidebarView = view;
    },
  };
  const closingReader = {
    ...reader,
    _iframeWindow: Object.assign(new EventTarget(), {
      document: { getElementById: () => null },
      MutationObserver: win.MutationObserver,
    }),
    get _internalReader() {
      throw new Error("Dead iframe");
    },
  };
  const errors = [];
  let reads = 0;
  const sidebar = load(
    "index",
    {
      "./events": load("events"),
      "./follow": load("follow"),
      "./style": { ICONS: {} },
      "./outline": {
        ...load("outline"),
        loadOutlineInfoFromJSON: async () => {
          reads++;
          return { outline: [] };
        },
        addButton: () => create({ id: "j-outline-button" }),
        updateOutlineFontSize() {},
        createTreeNodes() {},
      },
      "./bookmark": {
        loadBookmarkInfoFromJSON: async () => null,
        addBookmarkButton: () => create({ id: "j-bookmark-button" }),
        updateBookmarkFontSize() {},
        createBookmarkNodes() {},
      },
      "../../utils/locale": { getString: (key) => key },
      "../../utils/prefs": { getPref: () => false },
      "zotero-plugin-toolkit": {
        wait: { waitUtilAsync: async (ready) => assert.ok(ready()) },
      },
    },
    {
      Zotero: {
        Reader: {
          _readers: [closingReader, reader],
          getByTabID: (id) => (id === "closing" ? closingReader : reader),
        },
      },
      addon: { data: { alive: true } },
      ztoolkit: {
        log: (_, error) => errors.push(error.message),
        UI: { createElement: (_doc, _tag, props) => create(props) },
      },
    },
  );
  const checkListeners = (count) => {
    for (const [node, type] of [
      [viewer, "scroll"],
      [doc, "click"],
      [doc, "load"],
      [toolbar, "click"],
      [theme, "change"],
    ]) {
      assert.equal(getEventListeners(node, type).length, count, type);
    }
    assert.equal(elements.has("jasminum-outline-style"), count === 1);
  };
  const toggle = async (open) => {
    if (open) create({ id: "sidebarContainer" });
    else {
      for (const id of elements.keys()) {
        if (id !== "jasminum-outline-style") elements.delete(id);
      }
    }
    for (const notify of [...observers]) notify();
    await new Promise(setImmediate);
  };
  await sidebar.registerOutline("reader");
  await sidebar.registerOutline("reader");
  assert.equal(observers.size, 1);
  for (const view of ["jasminum-bookmarks", "jasminum-outline", "outline"]) {
    state.sidebarView = view;
    await toggle(true);
    checkListeners(1);
    for (const panel of ["jasminum-bookmarks", "jasminum-outline"]) {
      assert.equal(
        elements.get(panel).classList.contains("hidden"),
        panel !== view,
      );
    }
    await toggle(false);
    checkListeners(0);
  }
  assert.equal(reads, 3);
  await toggle(true);
  win.dispatchEvent(new Event("unload"));
  checkListeners(0);
  assert.equal(observers.size, 0);
  await toggle(false);
  await sidebar.registerOutline("closing");
  await sidebar.registerOutline("reader");
  state.sidebarView = "jasminum-bookmarks";
  await toggle(true);
  sidebar.unregisterOutlines();
  checkListeners(0);
  assert.equal(observers.size, 0);
  assert.equal(state.sidebarView, "annotations");
  assert.deepEqual(errors, ["Dead iframe"]);
  assert.equal(getEventListeners(win, "unload").length, 0);
});
