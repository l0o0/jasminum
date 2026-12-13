const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, mocks = {}, globals = {}) {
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

const pages = load("src/modules/services/cnkiPages.ts");
const { getCNKIPagesFromDocument, extractCNKIPagesFromCitation } = pages;
const citation = (range) => `张三. 研究标题[J]. 测试期刊,2026,10(2):${range}.`;

function document({ meta, labels = [], tip, title = "CNKI" } = {}) {
  return {
    title,
    querySelector(selector) {
      if (selector === 'meta[name="citation_pages"]' && meta)
        return { getAttribute: () => meta };
      if (selector === ".top-tip" && tip) return { textContent: tip };
      return null;
    },
    querySelectorAll(selector) {
      assert.equal(selector, ".total-inform > span");
      return labels.map((textContent) => ({ textContent }));
    },
  };
}

function testPageExtraction() {
  for (const [input, expected] of [
    ["66-81+125", "66-81+125"],
    ["18–30 + 115", "18-30+115"],
    ["18—30 + 115−118 + 200", "18-30+115-118+200"],
    ["６６－８１＋１２５", "66-81+125"],
    ["66-81", "66-81"],
    ["125", "125"],
  ]) {
    assert.equal(extractCNKIPagesFromCitation(citation(input)), expected);
    assert.equal(
      getCNKIPagesFromDocument(document({ labels: [`页码：${input}`] })),
      expected,
    );
  }
  assert.equal(
    getCNKIPagesFromDocument(
      document({ meta: "66-81", labels: ["页数：17", "页码：66-81+125"] }),
    ),
    "66-81+125",
  );
  assert.equal(
    getCNKIPagesFromDocument(
      document({ meta: "66-81", tip: citation("66-81+125") }),
    ),
    "66-81+125",
  );
  assert.equal(
    getCNKIPagesFromDocument(document({ labels: ["Pages: 18–30 + 115"] })),
    "18-30+115",
  );
  for (const tip of [
    "测试期刊.2026,10(2):18-30+115.",
    "测试期刊. 2026(02):18-30+115.",
  ]) {
    assert.equal(getCNKIPagesFromDocument(document({ tip })), "18-30+115");
  }
  assert.equal(
    extractCNKIPagesFromCitation(`<p>${citation("66-81+125")}</p><br />`),
    "66-81+125",
  );
  for (const text of [
    "页数：17",
    "作者. 公式66-81+125的研究[J]. 测试期刊,2026,10(2).",
    "作者. 研究[J]. 测试期刊,2026,10(2). DOI:10.1234/66-81+125.",
    "作者. 研究[J]. 测试期刊,2026,10(2):66-81+unknown.",
  ]) {
    assert.equal(extractCNKIPagesFromCitation(text), undefined, text);
  }
  assert.equal(
    getCNKIPagesFromDocument(
      document({ labels: ["页数：17", "页码：未分配"] }),
    ),
    undefined,
  );
}

function harness(config = {}) {
  const calls = {
    web: [],
    imported: [],
    requests: [],
    translators: [],
    cookieReads: 0,
    captchas: 0,
  };
  const item = {
    itemType: config.itemType || "journalArticle",
    fields: { pages: config.pages ?? "66-81" },
    getField(name) {
      return this.fields[name];
    },
    setField(name, value) {
      this.fields[name] = value;
    },
  };
  const newTranslator = {
    translatorID: "9b2409a0-34b1-480c-a9e0-1bda74eadcd7",
  };
  const { CNKI } = load(
    "src/modules/services/cnki.ts",
    {
      "../../utils/http": {
        requestDocument: async () => config.doc || document(),
      },
      "../../utils/prefs": { getPref: () => config.mainland !== false },
      "../../utils/task": {},
      "../../utils/cookiebox": {},
      "./cnkiPages": pages,
    },
    {
      ztoolkit: { log() {} },
      addon: {
        data: {
          myCookieSandbox: {
            getCNKIHomeCookieId: async () => ++calls.cookieReads,
            passCaptchaToCookieBox: async () => ++calls.captchas,
          },
        },
        taskRunner: { runningTask: { addMsg() {} } },
      },
      Zotero: {
        Translators: {
          get: async (id) => {
            calls.translators.push(id);
            return config.legacy ? false : newTranslator;
          },
        },
        Translate: {
          Web: class {
            setTranslator(value) {
              this.translator = value;
            }
            setDocument(value) {
              this.doc = value;
            }
            async translate(options) {
              calls.web.push({ translator: this.translator, options });
              if (config.webError) throw new Error("Web translator failed");
              return config.empty ? [] : [item];
            }
          },
          Import: class {
            setTranslator(value) {
              this.translator = value;
            }
            setString(value) {
              this.text = value;
            }
            async translate(options) {
              calls.imported.push({
                translator: this.translator,
                text: this.text,
                options,
              });
              return [item];
            }
          },
        },
        HTTP: {
          request: async (method, url, options) => {
            calls.requests.push({ method, url, options });
            if (config.exportError) throw new Error("Export unavailable");
            if (config.exportForbidden)
              return { status: 403, responseText: "Verification required" };
            return {
              status: 200,
              responseText: JSON.stringify({
                code: 1,
                data: [
                  {
                    key: "EndNote",
                    value: [
                      "%0 Journal Article<br />%T Test<br>%P 66-81<br>%W CNKI",
                    ],
                  },
                  {
                    key: "GBTREFER",
                    value: [citation(config.citationPages || "66-81+125")],
                  },
                ],
              }),
            };
          },
        },
      },
    },
  );
  return {
    item,
    calls,
    translate: (overrides) =>
      new CNKI().translate(
        {
          source: "CNKI",
          url: "https://kns.cnki.net/kcms2/article/abstract?example",
          exportID: "CJFD!TEST202601001!1!0",
          ...overrides,
        },
        8,
        false,
      ),
  };
}

async function testTranslation() {
  const html = harness({
    doc: document({ meta: "66-81", labels: ["页码：66-81+125"] }),
  });
  assert.equal((await html.translate()).status, "success");
  assert.equal(html.item.fields.pages, "66-81+125");
  assert.equal(html.calls.requests.length, 0, "reuse the loaded detail page");
  assert.equal(
    html.calls.web[0].translator.translatorID,
    "9b2409a0-34b1-480c-a9e0-1bda74eadcd7",
  );

  const normal = harness({
    doc: document({ labels: ["页码：66-81"] }),
    citationPages: "66-81",
  });
  await normal.translate();
  assert.equal(normal.item.fields.pages, "66-81");

  const exported = harness({ doc: document({ meta: "66-81" }) });
  await exported.translate();
  assert.equal(exported.item.fields.pages, "66-81+125");
  assert.equal(exported.calls.requests.length, 1);
  assert.match(
    exported.calls.requests[0].options.body,
    /displaymode=GBTREFER$/,
  );
  assert.equal(exported.calls.requests[0].options.userContextId, 1);
  assert.equal(exported.calls.requests[0].options.errorDelayMax, 0);
  assert.equal(exported.calls.cookieReads, 1);

  const conflicting = harness({
    pages: "9-12",
    doc: document({ meta: "66-81+125" }),
  });
  await conflicting.translate();
  assert.equal(conflicting.item.fields.pages, "9-12");

  const missing = harness({ pages: "" });
  await missing.translate();
  assert.equal(missing.item.fields.pages, "66-81+125");

  for (const config of [
    { webError: true },
    { doc: document({ title: "captcha" }) },
    { webError: true, doc: document({ labels: ["页码：66-81"] }) },
  ]) {
    const fallback = harness(config);
    assert.equal((await fallback.translate()).status, "success");
    assert.equal(fallback.item.fields.pages, "66-81+125");
    assert.equal(fallback.calls.requests.length, 1, "reuse the same export");
    assert.equal(fallback.calls.imported[0].options.libraryID, 8);
    assert.equal(fallback.calls.imported[0].options.saveAttachments, false);
    assert.equal(
      fallback.calls.imported[0].text,
      "%0 Journal Article\n%T Test\n%P 66-81\n%W CNKI",
    );
  }

  const exportFailure = harness({ exportError: true });
  assert.equal((await exportFailure.translate()).status, "success");
  assert.equal(exportFailure.item.fields.pages, "66-81");

  const forbidden = harness({ exportForbidden: true });
  assert.equal((await forbidden.translate()).status, "success");
  assert.equal(forbidden.item.fields.pages, "66-81");
  assert.equal(forbidden.calls.requests.length, 1);
  assert.equal(forbidden.calls.captchas, 0);

  for (const config of [
    { pages: "18-30+115" },
    { itemType: "thesis" },
    { empty: true },
  ]) {
    const unchanged = harness(config);
    assert.equal(
      (await unchanged.translate()).status,
      config.empty ? "empty" : "success",
    );
    assert.equal(unchanged.item.fields.pages, config.pages || "66-81");
    assert.equal(unchanged.calls.requests.length, 0);
  }

  const snapshot = harness();
  await snapshot.translate({
    exportID: undefined,
    dbname: "CJFD",
    filename: "TEST202601001",
  });
  assert.match(
    snapshot.calls.requests[0].options.body,
    /filename=CJFD!TEST202601001!1!0/,
  );
  assert.equal(snapshot.item.fields.pages, "66-81+125");

  const unknownID = harness();
  assert.equal(
    (await unknownID.translate({ exportID: undefined })).status,
    "success",
  );
  assert.equal(unknownID.calls.requests.length, 0);
  assert.equal(unknownID.item.fields.pages, "66-81");

  const legacy = harness({ legacy: true, doc: document({ meta: "66-81" }) });
  await legacy.translate();
  assert.equal(
    legacy.calls.web[0].translator,
    "5c95b67b-41c5-4f55-b71a-48d5d7183063",
  );
}

(async () => {
  testPageExtraction();
  await testTranslation();
  console.log(
    "CNKI supplementary pages, detail-page reuse and EndNote fallback passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
