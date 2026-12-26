const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const exportsObject = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync("src/utils/detect.ts", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
  { exports: exportsObject },
);
const { isChineseAttachmentFilename, isChineseTopAttachment } = exportsObject;

for (const filename of [
  "日本語の研究について.pdf",
  "情報処理システム.pdf",
  "日本語ｶﾀｶﾅ.pdf",
  "日本語ひらがな.CAJ",
]) {
  assert.equal(isChineseAttachmentFilename(filename), false, filename);
  assert.equal(
    isChineseTopAttachment({
      isAttachment: () => true,
      isTopLevelItem: () => true,
      attachmentFilename: filename,
    }),
    false,
  );
}
for (const filename of [
  "中国历史与文化.pdf",
  "圖書資訊學研究.PDF",
  "中国学术研究_作者.caj",
  "中文文献研究.kdh",
  "中文学位论文.nh",
]) {
  assert.equal(isChineseAttachmentFilename(filename), true, filename);
}
for (const filename of [
  "研究.pdf",
  "English paper.pdf",
  "中文文献研究.pdf.zip",
]) {
  assert.equal(isChineseAttachmentFilename(filename), false, filename);
}
console.log(
  "Chinese attachment filtering preserves Chinese files and excludes Japanese kana.",
);
