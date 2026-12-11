const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const { test } = require("node:test");

const src = fs.readFileSync("src/modules/citationTitleBrackets.ts", "utf8");
const compiled = ts.transpileModule(src, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function setup(enabled = true) {
  let observer;
  const prefs = {
    registerObserver(_name, fn) {
      observer = fn;
      return Symbol();
    },
    unregisterObserver() {
      observer = undefined;
    },
  };
  function setEnabled(value) {
    enabled = value;
    observer?.();
  }
  const queue = { append: (text) => text };
  const ctx = {
    exports: {},
    require: (name) =>
      name.endsWith("package.json")
        ? require("../package.json")
        : { getPref: () => enabled },
    Zotero: {
      Prefs: prefs,
      CiteProc: { CSL: { Output: { Queue: { prototype: queue } } } },
    },
    Components: { utils: { getGlobalForObject: () => ({ Object, Proxy }) } },
  };
  vm.runInNewContext(compiled, ctx);
  const receiver = {
    state: {
      tmp: { area: "citation", lang_array: ["zh", "zh", "en-US"] },
      cslXml: { dataObj: { name: "style", attrs: {}, children: [] } },
    },
    current: { mystack: [] },
  };
  const title = {
    strings: { prefix: "《", suffix: "》" },
    variables: ["title"],
  };
  const render = (value, token = title) =>
    queue.append.call(receiver, value, token);
  return { queue, title, render, receiver, ctx, setEnabled, ...ctx.exports };
}

test("nest balanced book titles only when the style supplies the outer marks", () => {
  const { registerCitationTitleBrackets, title, render, receiver } = setup();
  registerCitationTitleBrackets();
  for (const [input, expected] of [
    ["论《民法典》中的“善意”", "论〈民法典〉中的“善意”"],
    [
      "评《关于适用〈民法典〉的解释》及《刑法》",
      "评〈关于适用《民法典》的解释〉及〈刑法〉",
    ],
    ["评《甲》中的“《”与“》”", "评〈甲〉中的“《”与“》”"],
    [
      '📖《<span title="《甲》">乙</span>》',
      '📖〈<span title="《甲》">乙</span>〉',
    ],
    ["论〈民法典〉", "论〈民法典〉"],
    ["评《甲》与“《、》”", "评〈甲〉与“《、》”"],
    ["论《甲》和《乙〉", "论《甲》和《乙〉"],
    ["论《甲》和《乙", "论《甲》和《乙"],
  ]) {
    assert.equal(render(input), expected);
  }
  assert.equal(
    render("《甲》", { ...title, variables: ["container-title"] }),
    "〈甲〉",
  );
  assert.equal(render("《甲》", { ...title, strings: {} }), "《甲》");
  assert.equal(
    render("《甲》", { ...title, variables: ["publisher"] }),
    "《甲》",
  );
  receiver.state.tmp.lang_array = ["ja", "ja", "zh-CN"];
  assert.equal(render("《甲》"), "《甲》");
});

test("preserve append arguments, result and any later wrapper on shutdown", () => {
  const {
    queue,
    receiver,
    title,
    registerCitationTitleBrackets,
    unregisterCitationTitleBrackets,
  } = setup();
  const calls = [];
  const original = (queue.append = function (...args) {
    assert.equal(this, receiver);
    calls.push(args);
    return 42;
  });
  registerCitationTitleBrackets();
  const patched = queue.append;
  registerCitationTitleBrackets();
  assert.equal(queue.append, patched);
  assert.equal(patched.call(receiver, "《甲》", title, false), 42);
  assert.deepEqual(calls.pop(), ["〈甲〉", title, false]);
  const later = (queue.append = function (...args) {
    return patched.apply(this, args);
  });
  unregisterCitationTitleBrackets();
  assert.equal(queue.append, later);
  later.call(receiver, "《甲》", title, true);
  assert.deepEqual(calls.pop(), ["《甲》", title, true]);
  queue.append = original;
  registerCitationTitleBrackets();
  unregisterCitationTitleBrackets();
  assert.equal(queue.append, original);
});

test("Jasminum can start without the citeproc-js output queue", () => {
  const {
    ctx,
    registerCitationTitleBrackets,
    unregisterCitationTitleBrackets,
  } = setup();
  delete ctx.Zotero.CiteProc;
  registerCitationTitleBrackets();
  unregisterCitationTitleBrackets();
});

test("reverse and alternate title marks according to the enclosing field or group", () => {
  const { registerCitationTitleBrackets, receiver, render, title } = setup();
  registerCitationTitleBrackets();
  const bare = { ...title, strings: {} };
  const input = "评〈关于适用《民法典》的解释〉与“〈、〉”";
  assert.equal(render(input, bare), "评《关于适用〈民法典〉的解释》与“〈、〉”");
  receiver.current.mystack.push({
    strings: { prefix: "见《", suffix: "》，" },
  });
  assert.equal(render(input, bare), input);
  assert.equal(render("评《甲》", bare), "评〈甲〉");
  assert.equal(
    render("评〈甲〉", { ...title, strings: { prefix: "〈", suffix: "〉" } }),
    "评《甲》",
  );
  receiver.current.mystack.length = 0;
  receiver.state.getTerm = (term) =>
    ({ "open-quote": "《", "close-quote": "》" })[term];
  assert.equal(
    render("评《甲》", { ...bare, decorations: [["@quotes", "true"]] }),
    "评〈甲〉",
  );
  receiver.state.tmp.area = "bibliography_sort";
  assert.equal(render("评《甲》", title), "评《甲》");
});
test("leave literal or layout-level bookends and unbalanced input alone", () => {
  const { registerCitationTitleBrackets, receiver, render, title } = setup();
  registerCitationTitleBrackets();
  const bare = { ...title, strings: {} };
  assert.equal(render("评〈甲〉与〈乙", bare), "评〈甲〉与〈乙");
  for (const node of [
    { name: "text", attrs: { value: "《" }, children: [] },
    { name: "layout", attrs: { prefix: "《", suffix: "》" }, children: [] },
    { name: "term", attrs: { name: "open-quote" }, children: ["《"] },
  ]) {
    receiver.state.cslXml.dataObj = {
      name: "style",
      attrs: {},
      children: [node],
    };
    assert.equal(render("论〈甲〉", bare), "论〈甲〉");
  }
});
test("use the untagged title rather than the style default; respect explicit language", () => {
  const { registerCitationTitleBrackets, receiver, render, title } = setup();
  registerCitationTitleBrackets();
  const bare = { ...title, strings: {} };
  for (const lang of [
    ["en", "en-US"],
    ["zh", "zh-CN"],
  ]) {
    receiver.state.tmp.lang_array = lang;
    assert.equal(render("论〈民法典〉的适用", bare), "论《民法典》的适用");
    assert.equal(render("判例〈民法〉の研究", bare), "判例〈民法〉の研究");
    assert.equal(render("한국 〈民法〉", bare), "한국 〈民法〉");
    assert.equal(render("On 〈H〉", bare), "On 〈H〉");
  }
  receiver.state.tmp.lang_array = ["ja", "ja", "zh-CN"];
  assert.equal(render("判例〈民法〉", bare), "判例〈民法〉");
});
test("preserve quoted punctuation examples with arbitrary separators in both directions", () => {
  const { registerCitationTitleBrackets, render, title } = setup();
  registerCitationTitleBrackets();
  for (const punctuation of [
    "：",
    ":",
    "、",
    "…",
    "·",
    "—",
    "，",
    "§",
    "；",
    " / ",
  ]) {
    const sample = "“《" + punctuation + "》”";
    assert.equal(render("评《甲》与" + sample), "评〈甲〉与" + sample);
    assert.equal(
      render("评〈甲〉与" + sample, { ...title, strings: {} }),
      "评《甲》与" + sample,
    );
  }
});

test("toggle immediately and remove the preference observer on shutdown", () => {
  const {
    queue,
    render,
    registerCitationTitleBrackets,
    unregisterCitationTitleBrackets,
    setEnabled,
  } = setup(false);
  const original = queue.append;
  registerCitationTitleBrackets();
  assert.equal(queue.append, original);
  setEnabled(true);
  assert.equal(render("读《甲》"), "读〈甲〉");
  setEnabled(false);
  assert.equal(queue.append, original);
  unregisterCitationTitleBrackets();
  setEnabled(true);
  assert.equal(queue.append, original);
});
