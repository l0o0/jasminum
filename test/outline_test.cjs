const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const pdf = require("pdf-lib");

function load(file, mocks = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    Error,
    require: (n) => mocks[n] ?? require(n),
    console: { log() {} },
    ...globals,
  });
  return exports;
}

async function main() {
  const input = await pdf.PDFDocument.create();
  input.addPage();
  let bytes = await input.save(),
    writes = 0;
  const worker = load(
    "src/modules/workers/outline.ts",
    {},
    {
      IOUtils: {
        read: async () => bytes,
        write: async (path, data, options) => {
          assert.ok(options.tmpPath);
          bytes = data;
          writes++;
        },
      },
    },
  );
  const node = (title, children = []) => ({
    title,
    level: 1,
    page: 1,
    x: 10,
    y: 100,
    children,
  });
  await worker.addOutlineToPDF("memory.pdf", [
    node("A", [node("B", [node("C")])]),
    node("D"),
  ]);
  const saved = await pdf.PDFDocument.load(bytes),
    name = pdf.PDFName.of;
  const rootRef = saved.catalog.get(name("Outlines"));
  const root = saved.context.lookup(rootRef, pdf.PDFDict);
  assert.equal(root.get(name("Count")).asNumber(), 4);
  let parentRef = rootRef,
    ref = root.get(name("First"));
  for (const title of ["A", "B", "C"]) {
    const entry = saved.context.lookup(ref, pdf.PDFDict);
    assert.equal(entry.get(name("Title")).decodeText(), title);
    assert.equal(entry.get(name("Parent")).toString(), parentRef.toString());
    parentRef = ref;
    ref = entry.get(name("First"));
  }
  const native = await worker.readNativeOutline("memory.pdf");
  assert.equal(native[0].title, "A");
  assert.equal(native[0].x, 10);
  assert.equal(native[0].y, 100);
  assert.equal(native[0].children[0].children[0].level, 3);
  const before = bytes;
  await assert.rejects(
    worker.addOutlineToPDF("memory.pdf", [{ ...node("Invalid"), page: 2 }]),
    /Invalid outline destination/,
  );
  assert.equal(bytes, before);
  assert.equal(writes, 1);
  await worker.addOutlineToPDF("memory.pdf", []);
  assert.equal(
    (await pdf.PDFDocument.load(bytes)).catalog.has(name("Outlines")),
    false,
  );
  assert.equal((await pdf.PDFDocument.load(bytes)).getPageCount(), 1);

  let reply;
  const workerSelf = {
    postMessage: (data) => {
      reply = data;
    },
  };
  load(
    "src/modules/workers/index.ts",
    {
      "./outline": {
        addOutlineToPDF: async () => {
          throw new Error("Read only");
        },
      },
    },
    { self: workerSelf },
  );
  await workerSelf.onmessage({ data: { action: "addOutline", jobID: "test" } });
  assert.equal(reply.status, "error");
  assert.equal(reply.jobID, "test");
  assert.equal(reply.error, "Read only");

  const events = load(
    "src/modules/outline/events.ts",
    {
      "./savePDF": {},
      "./outline": { saveOutlineToJSON: async () => {} },
      "./bookmark": { saveBookmarksToJSON: async () => {} },
      "./style": {},
      "../../utils/locale": {},
      "../../utils/prefs": {},
    },
    { ztoolkit: { log() {} } },
  );
  // Capture from the bound reader's active split pane, not the global tab.
  // Round-trip PDF points at different zoom levels and page rotations.
  for (const scale of [0.75, 2]) {
    for (const rotated of [false, true]) {
      const scroll = { scrollLeft: 135, scrollTop: 940 };
      const page = {
        offsetLeft: 20,
        offsetTop: 700,
        clientLeft: 1,
        clientTop: 1,
      };
      const toPDF = (x, y) =>
        rotated ? [y / scale, x / scale] : [x / scale, 800 - y / scale];
      const toView = (x, y) =>
        rotated ? [y * scale, x * scale] : [x * scale, (800 - y) * scale];
      let destination;
      const active = {
        _iframeWindow: {
          document: { getElementById: () => scroll },
          PDFViewerApplication: {
            pdfViewer: {
              currentPageNumber: 3,
              _getVisiblePages: () => ({ first: { id: 3 } }),
              getPageView(index) {
                assert.equal(index, 2);
                return { div: page, viewport: { convertToPdfPoint: toPDF } };
              },
            },
          },
        },
      };
      const reader = {
        _internalReader: { _lastView: active, _primaryView: {} },
        async navigate(location) {
          destination = location.dest;
        },
      };
      const { position } = events.getReaderPagePosition(reader);
      const [x, y] = position.rects[0];
      const attrs = { page: "3", x: String(x), y: String(y) };
      events.clickToPosition(
        { closest: () => ({ getAttribute: (k) => attrs[k] }) },
        reader,
      );
      assert.equal(destination[0], 2);
      assert.equal(destination[1].name, "XYZ");
      assert.equal(destination[4], null); // Preserve current zoom.
      const [left, top] = toView(destination[2], destination[3]);
      assert.ok(
        Math.abs(left + page.offsetLeft + page.clientLeft - scroll.scrollLeft) <
          1e-8,
      );
      assert.ok(
        Math.abs(top + page.offsetTop + page.clientTop - scroll.scrollTop) <
          1e-8,
      );
      // PDF.js can mark the next page as current while the viewport still
      // starts inside the preceding page. Manual outlines must retain that point.
      const viewer = active._iframeWindow.PDFViewerApplication.pdfViewer;
      viewer.currentPageNumber = 4;
      const captured = events.getReaderPagePosition(reader).position;
      assert.equal(captured.pageIndex, 2);
      assert.deepEqual(Array.from(captured.rects[0]), [x, y, x, y]);
      viewer.currentPageNumber = 3;
      // Older readers without _lastView still use their own primary view.
      reader._internalReader = { _primaryView: active };
      assert.equal(events.getReaderPagePosition(reader).position.pageIndex, 2);
      scroll.scrollLeft = 0;
      scroll.scrollTop = 0;
      const origin = events.getReaderPagePosition(reader).position.rects[0];
      assert.deepEqual(Array.from(origin).slice(0, 2), toPDF(0, 0));
    }
  }
  // Zotero's window pointerdown handler cancels native drag outside its built-in views.
  // Isolate left drags, while preserving right-click and inline editing behavior.
  for (const [button, draggable, expected] of [
    [0, true, true],
    [2, true, false],
    [0, false, false],
  ]) {
    let stopped = false;
    events.handleBookmarkPointerDown({
      button,
      target: { closest: () => (draggable ? {} : null) },
      stopPropagation() {
        stopped = true;
      },
    });
    assert.equal(stopped, expected);
  }
  // The plugin sandbox has no global setTimeout. Drag state must be set immediately.
  for (const kind of ["bookmark", "tree"]) {
    const classes = new Set();
    const row = {
      innerText: "Drag me",
      classList: { add: (name) => classes.add(name) },
    };
    const target = {
      classList: { contains: (name) => name === `${kind}-node` },
      closest: () => row,
    };
    const transfer = {
      setData(type, value) {
        assert.equal(type, "text/plain");
        assert.equal(value, "Drag me");
      },
    };
    events[kind === "bookmark" ? "handleBookmarkDragStart" : "handleDragStart"](
      { target, dataTransfer: transfer },
    );
    assert.equal(transfer.effectAllowed, "move");
    assert.equal(classes.has("dragging"), true);
  }
  for (const kind of ["bookmark", "outline"]) {
    for (const [drag, targetIndex, y, expected] of [
      [0, 2, 65, "BAC"],
      [0, 2, 85, "BCA"],
      [2, 0, 5, "CAB"],
      [2, 0, 25, "ACB"],
    ]) {
      const list = ["A", "B", "C"].map((id) => ({ id }));
      const dragged = list[drag],
        targetLi = list[targetIndex];
      const parent = {
        id: "root-list",
        tagName: "UL",
        children: list,
        removeChild(n) {
          list.splice(list.indexOf(n), 1);
        },
        insertBefore(n, ref) {
          list.splice(ref ? list.indexOf(ref) : list.length, 0, n);
        },
      };
      for (const n of list) {
        n.parentNode = parent;
        n.querySelector = (s) =>
          s === "ul"
            ? null
            : { classList: { add() {}, remove() {} }, setAttribute() {} };
        Object.defineProperty(n, "nextSibling", {
          get: () => list[list.indexOf(n) + 1] || null,
        });
      }
      const doc = {
        defaultView: {},
        querySelector: (s) =>
          s === ".dragging" ? dragged : { classList: { remove() {} } },
        querySelectorAll: () => [],
      };
      const target = {
        ownerDocument: doc,
        closest: (s) => (s === "li" ? targetLi : target),
        getBoundingClientRect: () => ({
          top: list.indexOf(targetLi) * 30,
          height: 30,
        }),
      };
      await events[kind === "bookmark" ? "handleBookmarkDrop" : "handleDrop"]({
        preventDefault() {},
        target,
        clientY: y,
      });
      assert.equal(list.map((n) => n.id).join(""), expected);
    }
  }
  // Preview lines must use the positioned parent's coordinates, including scrolling.
  // Dropping in a row gap must perform the same move as the preview.
  for (const [y, expectedTop, expected] of [
    [137, "75px", "BA"],
    [101, "39px", "AB"],
  ]) {
    const list = [{ id: "A" }, { id: "B" }];
    const dragged = list[0],
      destination = list[1];
    const parent = {
      removeChild(node) {
        list.splice(list.indexOf(node), 1);
      },
      insertBefore(node, reference) {
        list.splice(reference ? list.indexOf(reference) : list.length, 0, node);
      },
    };
    for (const row of list) {
      row.parentNode = parent;
      Object.defineProperty(row, "nextSibling", {
        get: () => list[list.indexOf(row) + 1] ?? null,
      });
    }
    const indicator = {
      classList: { add() {}, remove() {} },
      style: {},
      offsetParent: {
        getBoundingClientRect: () => ({ left: 20, top: 80 }),
        clientLeft: 2,
        clientTop: 2,
        scrollLeft: 5,
        scrollTop: 25,
      },
    };
    const doc = {
      querySelector: (selector) =>
        selector === ".dragging" ? dragged : indicator,
      querySelectorAll: () => [],
    };
    const node = {
      ownerDocument: doc,
      closest: () => destination,
      classList: { add() {}, remove() {} },
      getBoundingClientRect: () => ({
        left: 30,
        top: 98,
        bottom: 132,
        height: 34,
        width: 200,
      }),
    };
    const viewer = { querySelectorAll: () => [node] };
    const target = {
      ownerDocument: doc,
      closest: (selector) =>
        selector === "#j-bookmark-viewer" ? viewer : null,
    };
    const event = { target, clientY: y, dataTransfer: {}, preventDefault() {} };
    events.handleBookmarkDragOver(event);
    assert.equal(indicator.style.left, "13px");
    assert.equal(indicator.style.top, expectedTop);
    assert.equal(indicator.style.width, "200px");
    await events.handleBookmarkDrop(event);
    assert.equal(list.map((row) => row.id).join(""), expected);
  }
  // Every terminal worker outcome must restore the save button and release the worker.
  for (const mode of [
    "success",
    "failure",
    "error",
    "messageerror",
    "posterror",
  ]) {
    let terminated = 0,
      reloaded = 0,
      alerts = 0;
    const handlers = new Map();
    const elements = new Map();
    const doc = {
      querySelector: () => ({ addEventListener() {} }),
      getElementById: (id) => {
        if (!elements.has(id))
          elements.set(id, {
            addEventListener(type, fn) {
              handlers.set(`${id}:${type}`, fn);
            },
            disabled: false,
          });
        return elements.get(id);
      },
    };
    const reader = {
      _iframeWindow: {
        document: doc,
        alert() {
          alerts++;
        },
      },
      _item: { getFilePathAsync: async () => "memory.pdf" },
      async reload() {
        assert.equal(this, reader);
        reloaded++;
        if (mode === "refresherror") throw new Error("Refresh failed");
      },
    };
    class FakeWorker {
      terminate() {
        terminated++;
      }
      postMessage(request) {
        if (mode === "posterror") throw new Error("Cannot post");
        if (mode === "error")
          this.onerror({ preventDefault() {}, message: "Crashed" });
        else if (mode === "messageerror") this.onmessageerror();
        else
          this.onmessage({
            data: {
              ...request,
              action: "addOutlineReturn",
              status: ["success", "refresherror"].includes(mode)
                ? "success"
                : "error",
            },
          });
      }
    }
    const pdfWriter = load(
      "src/modules/outline/savePDF.ts",
      {},
      {
        Worker: FakeWorker,
        Zotero: { Utilities: { randomString: () => "test" } },
      },
    );
    const runner = load(
      "src/modules/outline/events.ts",
      {
        "./savePDF": pdfWriter,
        "./outline": {
          getOutlineFromPage: (d) => {
            assert.equal(d, doc);
            return [];
          },
          saveOutlineToJSON: async (item) => assert.equal(item, reader._item),
        },
        "./bookmark": {},
        "./style": {},
        "../../utils/locale": { getString: (x) => x },
        "../../utils/prefs": {},
      },
      {
        Worker: FakeWorker,
        Zotero: { Utilities: { randomString: () => "test" } },
        ztoolkit: { log() {} },
      },
    );
    runner.initEventListener(reader, doc);
    const button = doc.getElementById("j-outline-save-pdf");
    await handlers.get("j-outline-save-pdf:click")({ currentTarget: button });
    assert.equal(button.disabled, false);
    assert.equal(terminated, 1);
    assert.equal(reloaded, ["success", "refresherror"].includes(mode) ? 1 : 0);
    assert.equal(alerts, mode === "success" ? 0 : 1);
  }

  let added,
    initialized = 0,
    clicked,
    sidebarConnected = true;
  const doc = {
    querySelector: () => null,
    getElementById: (id) => ({
      get isConnected() {
        return sidebarConnected;
      },
      querySelector: () => null,
      replaceChildren() {},
      querySelectorAll() {
        return [];
      },
      click() {
        clicked = id;
      },
    }),
  };
  const selectedReader = {
    _item: { attachmentContentType: "application/pdf" },
    _iframeWindow: { document: doc },
    _internalReader: {
      toggleSidebar() {},
      _lastView: {
        _selectionRanges: [
          {
            text: "  Heading\n one ",
            position: { pageIndex: 2, rects: [[10, 20, 30, 40]] },
          },
        ],
      },
    },
  };
  let showSelectionPopupActions = true;
  const selection = load(
    "src/modules/outline/selection.ts",
    {
      "../../utils/prefs": {
        getPref: (key) =>
          key === "showSelectionPopupActions"
            ? showSelectionPopupActions
            : true,
      },
      "../../utils/locale": { getString: (x) => x },
      "./index": {
        addOutlineToReader: async (reader) => {
          assert.equal(reader, selectedReader);
          initialized++;
        },
      },
      "./outline": {
        getOutlineFromPage: () => [],
        createTreeNodes() {},
        saveOutlineToJSON: async (item, data) => {
          assert.equal(item, selectedReader._item);
          added = data;
        },
      },
      "./bookmark": {
        DEFAULT_BOOKMARK_COLORS: ["blue"],
        getBookmarksFromPage: () => [],
        createBookmarkNodes() {},
        saveBookmarksToJSON: async (item, data) => {
          assert.equal(item, selectedReader._item);
          added = data;
        },
      },
    },
    { Zotero: { Utilities: { randomString: () => "test" } } },
  );
  // Page-based insertion must preserve existing hierarchy and same-page order.
  const outlineNode = (title, page, children = []) => ({
    title,
    page,
    level: 1,
    children,
  });
  const chapter = outlineNode("Chapter", 1, [
    outlineNode("Section A", 3),
    outlineNode("Section B", 8),
  ]);
  chapter.children.forEach((n) => (n.level = 2));
  chapter.collapsed = true;
  const tree = [chapter, outlineNode("Next chapter", 12)];
  const middle = outlineNode("New section", 5);
  assert.equal(selection.insertOutlineByPage(tree, middle), 2);
  assert.equal(chapter.children[1], middle);
  assert.equal(middle.level, 2);
  assert.equal(chapter.collapsed, false);
  assert.equal(tree[1].title, "Next chapter");
  const samePage = outlineNode("Same page", 5);
  selection.insertOutlineByPage(tree, samePage);
  assert.equal(chapter.children[2], samePage);
  const first = outlineNode("Before all", 0);
  selection.insertOutlineByPage(tree, first);
  assert.equal(tree[0], first);
  const last = outlineNode("After all", 20);
  selection.insertOutlineByPage(tree, last);
  assert.equal(tree.at(-1), last);
  assert.equal(last.level, 1);
  const emptyTree = [];
  assert.equal(
    selection.insertOutlineByPage(emptyTree, outlineNode("Only", 1)),
    0,
  );
  assert.equal(emptyTree.length, 1);
  const unordered = [outlineNode("Ten", 10), outlineNode("Two", 2)];
  selection.insertOutlineByPage(unordered, outlineNode("Five", 5));
  assert.equal(unordered[1].title, "Ten");
  assert.equal(unordered[2].title, "Two");
  // Turning off popup actions must not remove the two context-menu actions.
  showSelectionPopupActions = false;
  selectedReader._item.attachmentContentType = "application/pdf";
  selection.onSelectionPopup({
    reader: selectedReader,
    append() {
      assert.fail("Popup must be hidden");
    },
  });
  const menuActions = [];
  selection.onSelectionContextMenu({
    reader: selectedReader,
    append: (action) => menuActions.push(action),
  });
  assert.deepEqual(
    menuActions.map((action) => action.label),
    ["selection-add-outline", "selection-add-bookmark"],
  );
  assert.ok(
    menuActions.every((action) => action.disabled === false),
    "Reader context menu actions must explicitly be enabled",
  );
  showSelectionPopupActions = true;
  const snapshot = selection.getSelectedPDFText(selectedReader);
  assert.equal(snapshot.text, "Heading one");
  selectedReader._internalReader._lastView._selectionRanges[0].position.rects[0][3] = 999;
  for (const kind of ["bookmark", "outline"]) {
    await selection.addSelectionEntry(selectedReader, snapshot, kind);
    assert.equal(added[0].title, "Heading one");
    assert.equal(added[0].page, 3);
    assert.equal(added[0].y, 40);
    assert.equal(clicked, `j-${kind}-button`);
  }
  assert.equal(initialized, 2);
  // Closing the sidebar during a save must not make a persisted bookmark fail.
  clicked = null;
  sidebarConnected = false;
  await selection.addSelectionEntry(selectedReader, snapshot, "bookmark");
  assert.equal(added[0].title, "Heading one");
  assert.equal(clicked, null);

  selectedReader._internalReader._lastView._selectionRanges[0].collapsed = true;
  assert.equal(selection.getSelectedPDFText(selectedReader), null);
  assert.equal(
    selection.normalizeSelection({ text: " ", position: snapshot.position }),
    null,
  );
  assert.equal(
    selection.normalizeSelection({
      text: "x",
      position: { pageIndex: -1, rects: [[0, 0, 0, 0]] },
    }),
    null,
  );
  console.log(
    "Outline PDF structure, empty/invalid saves, worker lifecycle, bookmark reordering, and text selection passed.",
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
