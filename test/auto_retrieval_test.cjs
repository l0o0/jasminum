const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, Zotero) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    { exports, Zotero, ztoolkit: { log() {} } },
  );
  return exports;
}

function attachment(
  attachmentFilename = "英文论文样本 - Original English Title.pdf",
) {
  return {
    attachmentFilename,
    id: 5,
    isAttachment: () => true,
    isPDFAttachment: () => attachmentFilename.endsWith(".pdf"),
    isTopLevelItem: () => true,
    isEditable: () => true,
  };
}

test("only skip automatic retrieval with clear foreign text on the first page", async () => {
  const english =
    "Original English Title. Abstract: Short study of tidal variations. DOI: 10.1234/example";
  let text;
  const detector = load("src/utils/detect.ts", {
    PDFWorker: { getFullText: async () => ({ text }) },
  });
  for (const [page, expected] of [
    [english, false],
    ["研究者はデータを詳しく調べました。結果をここに示します。", false],
    [
      "The findings of this paper are consistent with earlier observations. ".repeat(
        4,
      ),
      false,
    ],
    ["摘要：这是中文期刊的第一篇文章。" + english, true],
    [
      "中日语言对比研究：平假名あいうえおか的用法。本文通过大量调查和语料，分析了语义和语法的变化情况。",
      true,
    ],
    ["DOI: 10.1234/example", true],
    ["", true],
  ]) {
    text = page;
    const item = attachment();
    assert.equal(
      await detector.shouldAutoRetrieveMetadata(item),
      expected,
      page,
    );
    assert.equal(
      detector.isChineseTopAttachment(item),
      true,
      "manual action remains available",
    );
  }
});

test("only inspect eligible PDFs, and re-check after asynchronous text extraction", async () => {
  let calls = 0;
  let item;
  const detector = load("src/utils/detect.ts", {
    PDFWorker: {
      async getFullText(...args) {
        calls++;
        assert.deepEqual(args, [5, 1, false]);
        if (item) item.isTopLevelItem = () => false;
        throw Error("no text");
      },
    },
  });
  assert.equal(
    await detector.shouldAutoRetrieveMetadata(attachment("中文论文.caj")),
    true,
  );
  assert.equal(
    await detector.shouldAutoRetrieveMetadata(attachment("English.pdf")),
    false,
  );
  assert.equal(
    await detector.shouldAutoRetrieveMetadata({
      ...attachment(),
      deleted: true,
    }),
    false,
  );
  assert.equal(calls, 0);
  assert.equal(await detector.shouldAutoRetrieveMetadata(attachment()), true);
  item = attachment();
  assert.equal(await detector.shouldAutoRetrieveMetadata(item), false);
  assert.equal(calls, 2);
});

function pubScholar(responses) {
  const calls = [];
  const { PubScholar } = load("src/modules/services/pubscholar.ts", {
    HTTP: {
      async request(method, url, options) {
        calls.push(JSON.parse(options.body));
        assert.ok(options.successCodes.includes(429));
        const content = responses.shift();
        if (!content) throw Error("unexpected extra request");
        if (content === 429)
          return { status: 429, responseText: "Too many requests" };
        return { status: 200, responseText: JSON.stringify(content) };
      },
    },
  });
  return { service: new PubScholar(), calls };
}

const title = "中文文献的查询测试";
const limit = {
  error: true,
  error_code: "A0500",
  error_message: "Exceeding the access frequency limit",
};

test("A0500 and HTTP 429 stop all alternate PubScholar queries for this task only", async () => {
  for (const response of [limit, { error_code: "A0500" }, 429]) {
    const { service, calls } = pubScholar([response, { content: [{ title }] }]);
    await assert.rejects(service.search({ title }), /rate limit reached/);
    assert.equal(calls.length, 1);
    const later = await service.search({ title });
    assert.equal(later[0].articleTitle, title);
    assert.equal(calls.length, 2);
  }
});

test("a later rate limit preserves earlier candidates and an ordinary miss can retry", async () => {
  const { service, calls } = pubScholar([
    { content: [] },
    { content: [{ title: "其他候选" }] },
    limit,
  ]);
  const results = await service.search({ title });
  assert.equal(calls.length, 3);
  assert.equal(results.length, 1);
  assert.equal(results[0].articleTitle, "其他候选");
});
