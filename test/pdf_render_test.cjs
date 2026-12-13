const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, mocks = {}, globals = {}) {
  const context = { exports: {}, require: (name) => mocks[name], ...globals };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    context,
  );
  return context;
}

async function testWorker() {
  const messages = [];
  const self = {
    location: {
      href: "chrome://jasminum/content/scripts/pdf-render-worker.js",
    },
    postMessage: (data, transfer) => messages.push({ data, transfer }),
    worker: {
      pdf: {
        async renderArea(_source, index) {
          if (index === 1)
            self.document.createElementNS(
              "http://www.w3.org/2000/svg",
              "filter",
            );
          if (index === 3) throw new Error("Incorrect Password");
          return {
            convertToBlob: async () => ({
              arrayBuffer: async () => new Uint8Array([index]).buffer,
            }),
          };
        },
        getRecognizerData: async () => ({ pages: ["text"] }),
      },
    },
  };
  vm.runInNewContext(
    fs.readFileSync(
      "addon/chrome/content/scripts/pdf-render-worker.js",
      "utf8",
    ),
    {
      self,
      importScripts() {},
      OffscreenCanvas: class {},
    },
  );
  assert.equal(self.document.URL, self.document.baseURI);
  for (const create of [
    () => self.document.createElement("div"),
    () => self.document.createElementNS("svg", "filter"),
  ]) {
    assert.throws(
      create,
      (error) => error.code === "PDF_RENDERER_REQUIRES_DOM",
    );
  }
  const source = new Uint8Array([37, 80, 68, 70]).buffer;
  await self.onmessage({
    data: { buf: source, pageIndexes: [2, 1, 0], scale: 2 },
  });
  const result = messages.pop();
  assert.deepEqual(
    Array.from(result.data.images, (i) => i.pageIndex),
    [2, 1, 0],
  );
  assert.equal(result.data.images[1].requiresDOM, true);
  assert.equal(result.data.source, source);
  assert(
    result.transfer.includes(source),
    "return original bytes for the fallback",
  );
  assert.equal(
    result.transfer.length,
    3,
    "transfer only PNG buffers and the source",
  );

  await self.onmessage({
    data: { buf: source, pageIndexes: [0, 2], scale: 2 },
  });
  assert.equal(messages.at(-1).data.source, undefined);
  assert.equal(messages.at(-1).transfer.length, 2);
  await self.onmessage({ data: { buf: source, pageIndexes: [3], scale: 2 } });
  assert.match(messages.at(-1).data.error, /Incorrect Password/);
  assert.equal(messages.at(-1).data.images, undefined);
  await self.onmessage({ data: { buf: source, action: "text" } });
  assert.equal(messages.at(-1).data.textPages[0], "text");
}

function imageHarness(response, fallback) {
  const calls = { dom: [], terminated: 0, timers: new Set() };
  const { exports } = load(
    "src/utils/pdfImage.ts",
    {
      "./pdfDOMRenderer": {
        renderPDFPagesWithDOM: async (...args) => {
          calls.dom.push(args);
          return fallback;
        },
      },
    },
    {
      Zotero: {
        version: "10.0.6",
        Items: {
          getAsync: async () => ({
            isPDFAttachment: () => true,
            getFilePathAsync: async () => "/fixture.pdf",
          }),
        },
        PDFWorker: { _enqueue: async (callback) => callback() },
      },
      IOUtils: { read: async () => new Uint8Array([37, 80, 68, 70]) },
      setTimeout: (callback) => {
        calls.timers.add(callback);
        return callback;
      },
      clearTimeout: (id) => calls.timers.delete(id),
      Worker: class {
        postMessage() {
          this.onmessage({ data: { ready: true } });
          this.onmessage({ data: response });
        }
        terminate() {
          calls.terminated++;
        }
      },
      ztoolkit: { log() {} },
    },
  );
  return {
    render: (indexes) =>
      exports.renderPDFPagesAsPNG(1, indexes, {
        saveDiagnostics: false,
        scale: 1.5,
        password: "test",
      }),
    calls,
  };
}

async function testImageFallback() {
  const png = (index) => ({
    pageIndex: index,
    buf: new Uint8Array([index, 137, 80, 78, 71]).buffer,
  });
  const mixed = imageHarness(
    {
      images: [png(2), { pageIndex: 0, requiresDOM: true }, png(1)],
      source: new ArrayBuffer(4),
    },
    [png(0)],
  );
  const images = await mixed.render([2, 0, 1]);
  assert.deepEqual(
    Array.from(images, (image) => image.pageIndex),
    [2, 0, 1],
  );
  assert.deepEqual(
    Array.from(images, (image) => image.data[0]),
    [2, 0, 1],
  );
  assert.equal(mixed.calls.dom.length, 1);
  assert.deepEqual(Array.from(mixed.calls.dom[0][1]), [0]);
  assert.equal(mixed.calls.dom[0][2].scale, 1.5);
  assert.equal(mixed.calls.dom[0][2].password, "test");
  assert.equal(mixed.calls.terminated, 1);
  assert.equal(mixed.calls.timers.size, 0);
  const plain = imageHarness({ images: [png(0)] });
  await plain.render([0]);
  assert.equal(
    plain.calls.dom.length,
    0,
    "normal pages never load a DOM renderer",
  );
  for (const [response, fallback, error] of [
    [{ error: "Incorrect Password" }, [], /Incorrect Password/],
    [
      { images: [{ pageIndex: 0, requiresDOM: true }] },
      [],
      /Missing PDF source/,
    ],
    [
      {
        images: [{ pageIndex: 0, requiresDOM: true }],
        source: new ArrayBuffer(4),
      },
      [],
      /Failed to render PDF page 1/,
    ],
  ]) {
    const failed = imageHarness(response, fallback);
    await assert.rejects(failed.render([0]), error);
    assert.equal(failed.calls.terminated, 1);
    assert.equal(failed.calls.timers.size, 0);
  }
}

async function testFrameCleanup() {
  for (const scenario of [
    "success",
    "render-error",
    "load-error",
    "timeout",
    "window-close",
  ]) {
    const listeners = new Map(),
      ownerListeners = new Map(),
      timers = new Set();
    let removed = 0;
    const frame = {
      style: {},
      setAttribute() {},
      contentWindow: {
        renderPDFPages: async () => {
          if (scenario === "render-error")
            throw new Error("Failed to decode page");
          return [{ pageIndex: 0, buf: new ArrayBuffer(1) }];
        },
      },
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: (name) => listeners.delete(name),
      remove: () => removed++,
    };
    const owner = {
      document: {
        createElementNS: () => frame,
        documentElement: { appendChild() {} },
      },
      addEventListener: (name, fn) => ownerListeners.set(name, fn),
      removeEventListener: (name) => ownerListeners.delete(name),
    };
    const { exports } = load(
      "src/utils/pdfDOMRenderer.ts",
      {},
      {
        Zotero: { getMainWindow: () => owner },
        Cu: { waiveXrays: (value) => value },
        setTimeout: (callback) => {
          timers.add(callback);
          return callback;
        },
        clearTimeout: (callback) => timers.delete(callback),
      },
    );
    const pending = exports.renderPDFPagesWithDOM(new ArrayBuffer(1), [0], {
      scale: 2,
    });
    if (scenario === "timeout") [...timers][0]();
    else if (scenario === "window-close") ownerListeners.get("unload")();
    else if (scenario === "load-error") listeners.get("error")({});
    else {
      await listeners.get("load")({ target: { documentURI: "about:blank" } });
      assert.equal(removed, 0, "ignore the initial blank document");
      await listeners.get("load")({ target: { documentURI: frame.src } });
    }
    if (scenario === "success") assert.equal((await pending).length, 1);
    else
      await assert.rejects(
        pending,
        /Failed to decode|failed to load|timed out|window closed/,
      );
    assert.equal(removed, 1, scenario);
    assert.equal(timers.size, 0, scenario);
    assert.equal(listeners.size, 0, scenario);
    assert.equal(ownerListeners.size, 0, scenario);
  }
}

async function testDOMDrawingCleanup() {
  for (const scenario of [
    "success",
    "parse-error",
    "render-error",
    "encode-error",
  ]) {
    const calls = { destroyed: 0, cleaned: 0, canvas: [], handlers: new Map() };
    let options;
    const page = {
      getViewport: ({ scale }) => ({
        width: 10000 * scale,
        height: 20000 * scale,
      }),
      cleanup: () => calls.cleaned++,
      render: ({ canvasContext, viewport }) => {
        assert.equal(canvasContext.canvas.width, Math.floor(viewport.width));
        assert(
          canvasContext.canvas.width * canvasContext.canvas.height <= 16777216,
        );
        return {
          promise:
            scenario === "render-error"
              ? Promise.reject(new Error("Page drawing failed"))
              : Promise.resolve(),
        };
      },
    };
    const context = load(
      "addon/chrome/content/scripts/pdf-render-dom.mjs",
      {
        "resource://zotero/reader/pdf/build/pdf.mjs": {
          getDocument: (value) => {
            options = value;
            return {
              promise:
                scenario === "parse-error"
                  ? Promise.reject(new Error("Invalid PDF"))
                  : Promise.resolve({ getPage: async () => page }),
              destroy: async () => calls.destroyed++,
            };
          },
        },
        "resource://zotero/reader/pdf/build/pdf.worker.mjs": {
          WorkerMessageHandler: {},
        },
      },
      {
        setTimeout,
        addEventListener: (name, fn) => calls.handlers.set(name, fn),
        removeEventListener: (name) => calls.handlers.delete(name),
        document: {
          createElement: () => {
            const canvas = {
              getContext: () => ({ canvas }),
              toBlob: (callback) =>
                callback(
                  scenario === "encode-error"
                    ? null
                    : { arrayBuffer: async () => new ArrayBuffer(4) },
                ),
            };
            calls.canvas.push(canvas);
            return canvas;
          },
        },
      },
    );
    const result = context.renderPDFPages(new ArrayBuffer(4), [0], {
      scale: 2,
      password: "password",
    });
    if (scenario === "success")
      assert.equal((await result)[0].buf.byteLength, 4);
    else await assert.rejects(result, /Invalid PDF|Page drawing|encode PDF/);
    assert.equal(options.isOffscreenCanvasSupported, false);
    assert.equal(options.password, "password");
    assert.equal(calls.destroyed, 1, scenario);
    assert.equal(calls.handlers.size, 0, scenario);
    assert.equal(calls.cleaned, scenario === "parse-error" ? 0 : 1);
    for (const canvas of calls.canvas)
      assert.equal(canvas.width + canvas.height, 0);
  }
}

(async () => {
  await testWorker();
  await testImageFallback();
  await testFrameCleanup();
  await testDOMDrawingCleanup();
  console.log(
    "PDF DOM-filter fallback, page order, unrelated errors and resource cleanup passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
