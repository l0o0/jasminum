const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const SOURCE = "https://source.test/translators_CN";
const CACHE = "/test-library/translators_CN.json";
const NOW = Date.now();
const REMOTE_DATE = "2026-11-30 10:00:00";
const catalog = {
  "CNKI.js": { label: "CNKI", lastUpdated: REMOTE_DATE },
  "Douban.js": { label: "Douban", lastUpdated: REMOTE_DATE },
};
const code = (date) =>
  JSON.stringify({ lastUpdated: date }) + "\nfunction doWeb() {}\n";

function harness() {
  const prefs = {
    firstRun: false,
    translatorsMended: true,
    translatorSource: "",
    translatorUpdateTime: "0",
  };
  const state = {
    prefs,
    index: { "CNKI.js": catalog["CNKI.js"] },
    files: new Map(),
    downloadFailures: new Set(),
    writeFailures: new Set(),
    downloads: [],
    requests: [],
    cacheWrites: [],
    cacheWriteFailure: false,
    timestampWrites: [],
    windows: [],
    translatorState: { updating: false },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync("src/modules/translators.ts", "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    {
      exports,
      require: (name) =>
        name.endsWith("/prefs")
          ? {
              getPref: (key) => prefs[key],
              setPref: (key, value) => {
                prefs[key] = value;
                if (key === "translatorUpdateTime")
                  state.timestampWrites.push(value);
              },
              getTranslatorSource: () => SOURCE,
            }
          : { getString: (key) => key },
      Date: class extends Date {
        static now() {
          return NOW;
        }
      },
      PathUtils: { join: (...parts) => path.posix.join(...parts) },
      IOUtils: {
        exists: async (file) => state.files.has(file),
        writeUTF8: async (file, contents) => {
          if (state.writeFailures.has(path.posix.basename(file)))
            throw new Error("Read-only translator file");
          state.files.set(file, contents);
        },
      },
      Zotero: {
        DataDirectory: { dir: "/test-library" },
        Schema: { schemaUpdatePromise: Promise.resolve() },
        Translators: { get: async () => ({}), reinit: async () => {} },
        File: {
          getContentsAsync: async (file) => state.files.get(file),
          putContentsAsync: async (file, contents) => {
            state.cacheWrites.push({ file, contents });
            if (state.cacheWriteFailure)
              throw new Error("Cache file is read-only");
            state.files.set(file, contents);
          },
          getContentsFromURLAsync: async (url) => {
            state.requests.push(url);
            assert(
              url.startsWith(SOURCE + "/"),
              "downloads must use the resolved source",
            );
            if (url === SOURCE + "/data/translators.json") {
              if (state.index instanceof Error) throw state.index;
              return typeof state.index === "string"
                ? state.index
                : JSON.stringify(state.index);
            }
            const filename = url.slice(SOURCE.length + 1);
            state.downloads.push(filename);
            if (state.downloadFailures.has(filename))
              throw new Error("Download unavailable");
            return code(REMOTE_DATE);
          },
        },
      },
      addon: { data: { translators: state.translatorState } },
      ztoolkit: {
        log() {},
        ProgressWindow: class {
          constructor() {
            state.windows.push(this);
          }
          createLine() {
            return this;
          }
          show() {
            return this;
          }
          changeLine() {}
          startCloseTimer() {}
        },
      },
    },
  );
  return {
    ...state,
    update: exports.updateTranslators,
    getMap: exports.getLastUpdatedMap,
    state,
  };
}

const invalidCatalogs = [
  "{}",
  "null",
  "[]",
  JSON.stringify("Server maintenance"),
  JSON.stringify({ error: "Unavailable" }),
  JSON.stringify({ "CNKI.js": { lastUpdated: REMOTE_DATE } }),
  JSON.stringify({ "CNKI.js": { label: "CNKI", lastUpdated: "not-a-date" } }),
  JSON.stringify({ "../CNKI.js": catalog["CNKI.js"] }),
  JSON.stringify({ "nested\\CNKI.js": catalog["CNKI.js"] }),
];

async function testInvalidCatalogsDoNotPoisonCache() {
  for (const index of invalidCatalogs) {
    const h = harness();
    h.state.index = index;
    const previousCache = JSON.stringify(catalog);
    h.files.set(CACHE, previousCache);
    assert.equal(await h.update(), false, index);
    assert.equal(
      h.cacheWrites.length,
      0,
      "reject invalid data before writing cache",
    );
    assert.equal(h.files.get(CACHE), previousCache);
    assert.equal(h.downloads.length, 0);
    assert.equal(h.windows.length, 0);
    assert.equal(h.timestampWrites.length, 0);
  }
}

async function testCacheRecoveryAndWriteFailure() {
  for (const contents of ["{invalid JSON", ...invalidCatalogs]) {
    const h = harness();
    h.files.set(CACHE, contents);
    const map = await h.getMap(false);
    assert.deepEqual(Object.keys(map), ["CNKI.js"]);
    assert.equal(map["CNKI.js"].label, "CNKI");
    assert.equal(
      h.requests.length,
      1,
      "recover a bad cache from the remote catalog",
    );
    assert.equal(h.cacheWrites.length, 1);
    assert.equal(JSON.parse(h.files.get(CACHE))["CNKI.js"].label, "CNKI");
  }
  const cached = harness();
  cached.files.set(CACHE, JSON.stringify(catalog));
  assert.deepEqual(Object.keys(await cached.getMap(false)), [
    "CNKI.js",
    "Douban.js",
  ]);
  assert.equal(
    cached.requests.length,
    0,
    "reuse a valid cache without network requests",
  );

  const offline = harness();
  offline.files.set(CACHE, "null");
  offline.state.index = new Error("Offline");
  assert.equal(Object.keys(await offline.getMap(false)).length, 0);
  assert.equal(offline.cacheWrites.length, 0);

  const readOnlyCache = harness();
  readOnlyCache.state.cacheWriteFailure = true;
  assert.equal(
    await readOnlyCache.update(),
    true,
    "a cache write failure must not discard valid remote data",
  );
  assert.equal(readOnlyCache.cacheWrites.length, 1);
  assert.equal(readOnlyCache.files.has(CACHE), false);
  assert(readOnlyCache.files.has("/test-library/translators/CNKI.js"));
  assert.equal(readOnlyCache.prefs.translatorUpdateTime, String(NOW));
}

async function testCatalogFailureAndRetry() {
  for (const failure of [new Error("Offline"), "{invalid JSON", {}]) {
    const h = harness();
    h.state.index = failure;
    assert.equal(await h.update(), false);
    assert.equal(h.prefs.translatorUpdateTime, "0");
    assert.equal(h.timestampWrites.length, 0);
    assert.equal(
      h.windows.length,
      0,
      "a failed or empty catalog is not a successful update",
    );
    assert.equal(h.translatorState.updating, false);
    h.state.index = { "CNKI.js": catalog["CNKI.js"] };
    assert.equal(
      await h.update(),
      true,
      "the next attempt must not wait another 12 hours",
    );
    assert.equal(h.downloads.join(), "CNKI.js");
    assert.equal(h.prefs.translatorUpdateTime, String(NOW));
  }
}

async function testPartialFailureAndRetry() {
  for (const failedStage of ["downloadFailures", "writeFailures"]) {
    const h = harness();
    h.state.index = catalog;
    h[failedStage].add("Douban.js");
    assert.equal(await h.update(), false, failedStage);
    assert.equal(h.timestampWrites.length, 0);
    assert.equal(h.translatorState.updating, false);
    assert(h.files.has("/test-library/translators/CNKI.js"));
    assert(!h.files.has("/test-library/translators/Douban.js"));
    h[failedStage].clear();
    assert.equal(await h.update(), true);
    assert.equal(
      h.downloads.filter((name) => name === "CNKI.js").length,
      1,
      "do not redownload an already updated file",
    );
    assert.equal(h.downloads.filter((name) => name === "Douban.js").length, 2);
    assert.equal(h.timestampWrites.length, 1);
    assert.equal(h.prefs.translatorUpdateTime, String(NOW));
  }
  const allFailed = harness();
  allFailed.downloadFailures.add("CNKI.js");
  assert.equal(await allFailed.update(), false);
  assert.equal(allFailed.timestampWrites.length, 0);
}

async function testAlreadyCurrentAndInterval() {
  const h = harness();
  h.state.index = catalog;
  h.files.set("/test-library/translators/CNKI.js", code(REMOTE_DATE));
  h.files.set(
    "/test-library/translators/Douban.js",
    code("2026-12-01 10:00:00"),
  );
  assert.equal(await h.update(), true);
  assert.equal(h.downloads.length, 0);
  assert.equal(h.prefs.translatorUpdateTime, String(NOW));
  const requests = h.requests.length;
  assert.equal(
    await h.update(),
    false,
    "respect the interval after a successful update",
  );
  assert.equal(h.requests.length, requests);
  assert.equal(
    await h.update(true),
    true,
    "manual force bypasses the interval",
  );
  assert.equal(h.requests.length, requests + 1);
}

async function testInvalidTimestampsAndBusyGuard() {
  for (const timestamp of [
    "",
    "not-a-timestamp",
    "Infinity",
    "999999999999999bad",
  ]) {
    const h = harness();
    h.prefs.translatorUpdateTime = timestamp;
    assert.equal(
      await h.update(),
      true,
      `retry invalid timestamp: ${timestamp}`,
    );
    assert.equal(h.prefs.translatorUpdateTime, String(NOW));
  }
  const busy = harness();
  busy.translatorState.updating = true;
  assert.equal(await busy.update(), false);
  assert.equal(busy.requests.length, 0);
  assert.equal(
    busy.translatorState.updating,
    true,
    "the guard must not release another update's lock",
  );
}

(async () => {
  await testInvalidCatalogsDoNotPoisonCache();
  await testCacheRecoveryAndWriteFailure();
  await testCatalogFailureAndRetry();
  await testPartialFailureAndRetry();
  await testAlreadyCurrentAndInterval();
  await testInvalidTimestampsAndBusyGuard();
  console.log(
    "Translator catalog validation, cache recovery, download retries, timestamps and source resolution passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
