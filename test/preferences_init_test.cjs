const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const PREFIX = "extensions.jasminum.";
const OLD_PREFIX = "extensions.zotero.jasminum.";
const DEFAULT = "https://ftp.zotero-chinese.com/translators_CN";
const CUSTOM = "https://custom.test/translators_CN";

function load(file, mocks, globals) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    { exports, require: (name) => mocks[name], ...globals },
  );
  return exports;
}

function harness({ firstRun = false, env = "production" } = {}) {
  const defaults = new Map(),
    users = new Map(),
    failedWrites = new Set(),
    logs = [],
    probes = [];
  vm.runInNewContext(fs.readFileSync("addon/prefs.js", "utf8"), {
    pref: (key, value) => defaults.set(PREFIX + key, value),
  });
  const full = (name, raw) => (raw ? name : "extensions.zotero." + name);
  const read = (name) =>
    users.has(name) ? users.get(name) : defaults.get(name);
  let resolveRegion, rejectRegion;
  const region = new Promise((resolve, reject) => {
    resolveRegion = resolve;
    rejectRegion = reject;
  });
  const addon = { data: { env, alive: true } };
  const globals = {
    addon,
    Zotero: {
      Prefs: {
        get: (name, raw) => read(full(name, raw)),
        set: (name, value, raw) => {
          name = full(name, raw);
          if (failedWrites.has(name))
            throw new Error("Preference write failed");
          if (defaults.has(name) && defaults.get(name) === value)
            users.delete(name);
          else users.set(name, value);
        },
        clear: (name, raw) => users.delete(full(name, raw)),
      },
    },
    Services: {
      prefs: { prefHasUserValue: (name) => users.has(name) },
      dirsvc: { get: () => ({ path: "/Downloads" }) },
    },
    Ci: { nsIFile: {} },
    ztoolkit: { log: (...args) => logs.push(args) },
  };
  const prefs = load(
    "src/utils/prefs.ts",
    {
      "../../package.json": { config: { prefsPrefix: "extensions.jasminum" } },
    },
    globals,
  );
  const { initPrefs } = load(
    "src/modules/preferences/initialization.ts",
    {
      "../../../package.json": {
        config: { prefsPrefix: "extensions.jasminum" },
      },
      "../../utils/prefs": prefs,
      "../../utils/http": {
        isMainlandChina: () => {
          probes.push({
            source: prefs.getPref("translatorSource"),
            auto: prefs.getPref("autoUpdateTranslators"),
          });
          return region;
        },
      },
    },
    globals,
  );
  users.set(PREFIX + "firstRun", firstRun);
  return {
    prefs,
    users,
    failedWrites,
    logs,
    probes,
    resolveRegion,
    rejectRegion,
    addon,
    init: initPrefs,
    set: (key, value) => globals.Zotero.Prefs.set(PREFIX + key, value, true),
    get: (key) => read(PREFIX + key),
  };
}

async function testLocalRepairBeforeNetwork() {
  for (const source of [undefined, "", " \t ", 7]) {
    const h = harness({ firstRun: true });
    if (source !== undefined) h.set("translatorSource", source);
    h.set("autoUpdateTranslators", false);
    h.set("translatorUpdateTime", String(Date.now()));
    assert.equal(
      h.init(),
      undefined,
      "initialization must finish synchronously",
    );
    assert.equal(h.get("translatorSource"), DEFAULT);
    assert.equal(h.users.has(PREFIX + "translatorSource"), false);
    assert.equal(h.get("translatorSourceInitialized"), true);
    assert.equal(h.get("autoUpdateTranslators"), true);
    assert.equal(h.get("translatorUpdateTime"), "0");
    assert.equal(h.get("firstRun"), false);
    assert.equal(h.get("pdfMatchFolder"), "/Downloads");
    assert.deepEqual(
      h.probes,
      [{ source: DEFAULT, auto: true }],
      "repair before the first network call",
    );
    h.rejectRegion(new Error("Offline"));
    await new Promise((resolve) => setImmediate(resolve));
    assert(
      h.logs.some((args) =>
        String(args[0]).includes("region detection failed"),
      ),
    );
    assert.equal(h.get("translatorSource"), DEFAULT);
    h.set("autoUpdateTranslators", false);
    h.init();
    assert.equal(
      h.get("autoUpdateTranslators"),
      false,
      "preserve a later opt-out",
    );
  }
  const upgrade = harness();
  upgrade.set("translatorSource", "");
  upgrade.set("autoUpdateTranslators", false);
  upgrade.init();
  assert.equal(
    upgrade.get("translatorSource"),
    DEFAULT,
    "repair existing users outside firstRun",
  );
  assert.equal(upgrade.get("autoUpdateTranslators"), true);
  assert.equal(upgrade.probes.length, 0);
}

async function testExistingChoicesAndSourceFallback() {
  for (const env of ["production", "development"]) {
    const h = harness({ firstRun: true, env });
    const now = String(Date.now());
    h.set("translatorSource", CUSTOM);
    h.set("autoUpdateTranslators", false);
    h.set("translatorUpdateTime", now);
    h.set("isMainlandChina", false);
    h.set("llmProfiles", "stored profiles");
    h.set("llmApiKey", "test-only-key");
    h.set("autoUpdateMetadata", false);
    h.init();
    assert.equal(h.get("translatorSource"), CUSTOM);
    assert.equal(h.get("autoUpdateTranslators"), false);
    assert.equal(h.get("translatorUpdateTime"), now);
    assert.equal(h.get("llmProfiles"), "stored profiles");
    assert.equal(h.get("llmApiKey"), "test-only-key");
    assert.equal(h.get("autoUpdateMetadata"), false);
    assert.equal(h.get("isMainlandChina"), false);
    assert.equal(h.probes.length, 0, "preserve a manually selected region");
  }
  const h = harness();
  h.set("translatorSource", "   ");
  h.set("autoUpdateTranslators", false);
  assert.equal(h.prefs.getTranslatorSource(), DEFAULT);
  assert.equal(
    h.get("autoUpdateTranslators"),
    false,
    "download fallback does not change preferences",
  );
  h.set("translatorSource", CUSTOM + "///");
  assert.equal(h.prefs.getTranslatorSource(), CUSTOM);
  h.set("translatorSource", "https://ftp.linxingzhong.top/translators_CN/");
  h.set("translatorUpdateTime", String(Date.now()));
  h.init();
  assert.equal(h.get("translatorSource"), DEFAULT);
  assert.equal(h.get("autoUpdateTranslators"), false);
  assert.equal(h.get("translatorUpdateTime"), "0");

  const repeated = harness({ env: "development" });
  repeated.init();
  assert.equal(repeated.get("translatorSourceInitialized"), true);
  assert(!repeated.users.has(PREFIX + "translatorSource"));
  repeated.set("autoUpdateTranslators", false);
  repeated.init();
  repeated.init();
  assert.equal(
    repeated.get("autoUpdateTranslators"),
    false,
    "development reloads must preserve an opt-out with the default source",
  );
  repeated.set("translatorSource", " \t ");
  repeated.init();
  assert.equal(repeated.get("translatorSource"), DEFAULT);
  assert.equal(
    repeated.get("autoUpdateTranslators"),
    true,
    "repair a new explicit blank value even after initialization",
  );
}

async function testLegacyMigration() {
  const old = harness({ firstRun: true });
  old.users.set(OLD_PREFIX + "translatorSource", CUSTOM);
  old.users.set(OLD_PREFIX + "autoUpdateTranslators", false);
  old.users.set(PREFIX + "zhnamesplit", true);
  old.set("llmProfiles", "current profiles");
  old.init();
  assert.equal(old.get("translatorSource"), CUSTOM);
  assert.equal(old.get("autoUpdateTranslators"), false);
  assert.equal(old.get("autoSplitName"), true);
  assert.equal(old.get("llmProfiles"), "current profiles");
  assert(!old.users.has(OLD_PREFIX + "translatorSource"));
  assert(!old.users.has(PREFIX + "zhnamesplit"));

  const priority = harness({ firstRun: true });
  priority.set("translatorSource", CUSTOM);
  priority.set("autoUpdateTranslators", false);
  priority.users.set(
    OLD_PREFIX + "translatorSource",
    "https://old.test/translators_CN",
  );
  priority.users.set(OLD_PREFIX + "autoUpdateTranslators", true);
  priority.init();
  assert.equal(priority.get("translatorSource"), CUSTOM);
  assert.equal(priority.get("autoUpdateTranslators"), false);

  const restore = harness({ firstRun: true });
  restore.set("translatorSource", "");
  restore.set("translatorUpdateTime", String(Date.now()));
  restore.set("autoUpdateTranslators", false);
  restore.users.set(OLD_PREFIX + "translatorSource", CUSTOM);
  restore.init();
  assert.equal(restore.get("translatorSource"), CUSTOM);
  assert.equal(restore.get("autoUpdateTranslators"), false);
  assert.equal(restore.get("translatorUpdateTime"), "0");

  const failed = harness({ firstRun: true });
  failed.users.set(PREFIX + "namepatternCustom", "legacy pattern");
  failed.failedWrites.add(PREFIX + "namePatternCustom");
  failed.users.set(OLD_PREFIX + "language", false);
  failed.init();
  assert.equal(failed.get("translatorSource"), DEFAULT);
  assert.equal(failed.get("autoUpdateTranslators"), true);
  assert.equal(
    failed.users.get(PREFIX + "namepatternCustom"),
    "legacy pattern",
    "keep the legacy value after a failed write",
  );
  assert.equal(
    failed.get("language"),
    "zh",
    "ignore incompatible legacy types",
  );
}

async function testRegionAndTimestamp() {
  for (const value of [
    "",
    "Infinity",
    "not a timestamp",
    "123bad",
    "999999999999999999999",
    String(Date.now() + 100000),
  ]) {
    const h = harness();
    h.set("translatorSource", CUSTOM);
    h.set("translatorUpdateTime", value);
    h.init();
    assert.equal(h.get("translatorUpdateTime"), "0", value);
  }
  const changed = harness({ firstRun: true });
  changed.init();
  changed.set("isMainlandChina", false);
  changed.resolveRegion(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    changed.get("isMainlandChina"),
    false,
    "do not overwrite a change made during detection",
  );
  const stopped = harness({ firstRun: true });
  stopped.init();
  stopped.addon.data.alive = false;
  stopped.resolveRegion(false);
  await new Promise((resolve) => setImmediate(resolve));
  assert(
    !stopped.users.has(PREFIX + "isMainlandChina"),
    "ignore detection after plugin shutdown",
  );
}

(async () => {
  await testLocalRepairBeforeNetwork();
  await testExistingChoicesAndSourceFallback();
  await testLegacyMigration();
  await testRegionAndTimestamp();
  console.log(
    "Synchronous source repair, one-time auto-update, safe migrations and offline initialization passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
