const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const { outputText } = ts.transpileModule(
  fs.readFileSync("src/utils/pdfParser.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
);

function titleFromCover(rows) {
  // Each line contains one recognizer word. The PDF worker reports its bounds,
  // font size, baseline, style flags, font index and text in a fixed tuple.
  const lines = rows.map(([text, size], index) => {
    const y = 50 + index * 40;
    const word = [
      50,
      y,
      350,
      y + size,
      size,
      0,
      y + size,
      0,
      0,
      0,
      0,
      0,
      0,
      text,
    ];
    return [[word]];
  });
  const page = [595, 842, [[[[0, 0, 0, 0, lines]]]]];
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    Zotero: {
      PDFWorker: {
        getRecognizerData: async () => ({
          metadata: {},
          totalPages: 100,
          pages: [page],
        }),
      },
      Utilities: { trimInternal: (value) => value.trim().replace(/\s+/g, " ") },
    },
    ztoolkit: { log() {} },
  });
  return exports.getPDFTitle(1);
}

test("a thesis cover label identifies the title even when the school uses larger type", async () => {
  const title = await titleFromCover([
    ["海湾示例大学", 28],
    ["博士学位论文", 16],
    ["海湾潮汐的季节变化研究", 20],
  ]);
  assert.equal(title, "海湾潮汐的季节变化研究");
});

test("Zotero recognizer words can use Kangxi radicals in degree labels and titles", async () => {
  const title = await titleFromCover([
    ["海湾示例⼤学", 28],
    ["博⼠学位论⽂", 16],
    ["海湾潮汐的季节变化研究⽅法", 20],
  ]);
  assert.equal(title, "海湾潮汐的季节变化研究方法");
});

test("a thesis without a title label falls back to the largest candidate", async () => {
  const title = await titleFromCover([
    ["学校代码：12345", 14],
    ["海湾潮汐的季节变化研究", 20],
    ["作者姓名：王宁", 12],
  ]);
  assert.equal(title, "海湾潮汐的季节变化研究");
});

test("a thesis title above the degree is preferred over the following cover fields", async () => {
  for (const field of [
    "研究生姓名：王明",
    "作者:王明",
    "学号：12345",
    "指导教师：李林",
    "导师姓名：李林",
  ]) {
    const title = await titleFromCover([
      ["海湾示例大学", 30],
      ["海湾潮汐的季节变化研究", 28],
      ["博士学位论文", 16],
      [field, 14],
    ]);
    assert.equal(title, "海湾潮汐的季节变化研究", field);
  }
});

test("cover field words within a thesis title do not disqualify it", async () => {
  const title = await titleFromCover([
    ["海湾示例大学", 28],
    ["硕士学位论文", 16],
    ["研究生与导师的沟通机制研究", 20],
    ["研究生姓名：王明", 14],
  ]);
  assert.equal(title, "研究生与导师的沟通机制研究");
});

test("a cover containing only labels and personal data leaves the title empty", async () => {
  const title = await titleFromCover([
    ["学校代码：12345", 14],
    ["博士学位论文", 24],
    ["研究生姓名：王明", 16],
  ]);
  assert.equal(title, "");
});

test("a multiline thesis title is joined once, including the final line on a page", async () => {
  for (const tail of [[], [["学号：202601", 12]]]) {
    const title = await titleFromCover([
      ["海湾示例大学", 28],
      ["博士学位论文", 16],
      ["海湾潮汐", 20],
      ["的季节变化", 20],
      ["及其成因研究", 20],
      ...tail,
    ]);
    assert.equal(title, "海湾潮汐的季节变化及其成因研究");
  }
});

test("degree, title and author can share the same font size", async () => {
  const title = await titleFromCover([
    ["海湾示例大学", 28],
    ["博士学位论文", 20],
    ["海湾潮汐的季节变化研究", 20],
    ["研究生姓名：王明", 20],
  ]);
  assert.equal(title, "海湾潮汐的季节变化研究");
});
