const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const exportsObject = {};
let selectedTranslator;
let importOptions;
let unavailable = false;
const fallbackItems = [];
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync("src/modules/services/pubscholar.ts", "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText,
  {
    exports: exportsObject,
    ztoolkit: { log() {} },
    Zotero: {
      Translate: {
        Import: class {
          setTranslator(id) {
            selectedTranslator = id;
            assert.equal(id, "32d59d2d-b65a-4da4-b0a3-bdd3cfb979e7");
          }
          setString(text) {
            assert.ok(text.startsWith("TY  - JOUR\n"));
            assert.deepEqual(
              text.split("\n").filter((s) => s.startsWith("KW  - ")),
              ["KW  - 来源关键词", "KW  - Marine, coastal and delta studies"],
            );
          }
          async translate(options) {
            if (unavailable) throw new Error("RIS translator unavailable");
            importOptions = options;
            return [{ itemType: "journalArticle", fromRIS: true }];
          }
        },
      },
      ItemFields: { getFieldIDFromTypeAndBase: () => true },
      Item: class {
        constructor(itemType) {
          this.itemType = itemType;
          this.fields = {};
          fallbackItems.push(this);
        }
        setField(name, value) {
          this.fields[name] = value;
        }
        setCreators(creators) {
          this.creators = creators;
        }
        setTags(tags) {
          this.tags = tags;
        }
        async saveTx() {
          this.saved = true;
        }
      },
    },
  },
);

(async () => {
  const article = {
    title: "测试论文",
    author: ["测试作者"],
    article_type: "期刊论文",
    first_page: "18",
    last_page: "30",
    keywords: ["来源关键词", "Marine, coastal and delta studies"],
  };
  const result = exportsObject.articleToSearchResult(article);
  const service = new exportsObject.PubScholar();
  const imported = await service.translate(result, 8, false);
  assert.equal(imported.status, "success");
  assert.equal(imported.items[0].fromRIS, true);
  assert.equal(selectedTranslator, "32d59d2d-b65a-4da4-b0a3-bdd3cfb979e7");
  assert.equal(importOptions.forceTagType, 1);
  assert.equal(importOptions.libraryID, 8);
  assert.equal(importOptions.saveAttachments, false);
  assert.equal(
    fallbackItems.length,
    0,
    "use RIS when the native translator is available",
  );

  unavailable = true;
  const fallback = await service.translate(result, 8, false);
  assert.equal(fallback.status, "success");
  assert.equal(fallback.items[0].saved, true);
  assert.equal(fallback.items[0].fields.title, "测试论文");
  assert.equal(fallback.items[0].fields.pages, "18-30");
  assert.equal(fallback.items[0].tags[0].tag, "来源关键词");
  assert.equal(fallback.items[0].tags[1].tag, article.keywords[1]);
  assert.equal(fallback.items[0].tags[0].type, 1);
  console.log(
    "PubScholar native RIS selection, automatic keyword types and fallback passed.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
