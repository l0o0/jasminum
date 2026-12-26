const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const { outputText } = ts.transpileModule(
  fs.readFileSync("src/modules/services/cnkiJournal.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
);
const title = "一种稳健的循环平稳信号时延估计算法";
const correct = {
  source: "CNKI",
  articleTitle: title,
  journal: "火力与指挥控制",
};
const other = { ...correct, journal: "指挥控制" };
const pdf = { id: 42, isPDFAttachment: () => true };

// First-page coordinates from the PDF in #489. The worker may return the
// masthead after the article text, and the title includes a footnote marker.
const rows = [
  [107, title + "*"],
  [149, "翟晓光，武传华"],
  [49, "Vol.42，No.1"],
  [49, "火力与指挥控制"],
  [49, "第42卷第1期"],
  [60, "FireControl&CommandControl"],
];

function setup(lines = rows) {
  const exports = {};
  const calls = [];
  const PDFWorker = {
    async getRecognizerData(...args) {
      calls.push(args);
      if (lines instanceof Error) throw lines;
      const data = lines.map(([y, text]) => [
        [[0, y, 100, y + 10, 10, 0, y + 10, 0, 0, 0, 0, 0, 0, text]],
      ]);
      return { pages: [[595, 842, [[[[0, 0, 0, 0, data]]]]]] };
    },
  };
  vm.runInNewContext(outputText, { exports, Zotero: { PDFWorker } });
  return { find: exports.findUniqueCNKIJournalMatch, calls };
}

test("match one exact title and full journal on the PDF issue row", async () => {
  const { find, calls } = setup();
  assert.equal(await find(pdf, title, [other, correct]), correct);
  assert.deepEqual(calls, [[42, false]]);
  const spaced = { ...correct, journal: "火 力 与 指 挥 控 制" };
  assert.equal(await find(pdf, title, [spaced, other]), spaced);
});

test("retain manual selection on ambiguity or an approximate title", async () => {
  const { find } = setup();
  const similar = { ...correct, articleTitle: title + "研究" };
  for (const candidates of [
    [other, correct, similar],
    [other, similar],
    [other, { ...correct, journal: "电子学报" }],
  ]) {
    assert.equal(await find(pdf, title, candidates), undefined);
  }
});

test("ignore body text, missing issue marks, title mismatches and PDF errors", async () => {
  for (const lines of [
    [
      [49, correct.journal],
      [107, title],
    ],
    [
      [49, "第42卷"],
      [85, correct.journal],
      [107, title],
    ],
    [
      [49, "第42卷"],
      [49, correct.journal],
      [107, title + "研究"],
    ],
    [
      [49, title],
      [90, correct.journal],
      [90, "第42卷"],
    ],
    [
      [200, correct.journal],
      [200, "第42卷"],
      [250, title],
    ],
    [...rows, [49, other.journal]],
    [],
    new Error("protected"),
  ]) {
    assert.equal(
      await setup(lines).find(pdf, title, [correct, other]),
      undefined,
    );
  }
});

test("do not read the PDF when CNKI cannot be disambiguated", async () => {
  const { find, calls } = setup();
  for (const candidates of [
    [correct],
    [correct, { ...correct }],
    [correct, { ...other, journal: "" }],
    [correct, { ...other, source: "PubScholar" }],
  ]) {
    assert.equal(await find(pdf, title, candidates), undefined);
  }
  assert.equal(await find(pdf, "不同标题", [correct, other]), undefined);
  const caj = { isPDFAttachment: () => false };
  assert.equal(await find(caj, title, [correct, other]), undefined);
  assert.deepEqual(calls, []);
});
