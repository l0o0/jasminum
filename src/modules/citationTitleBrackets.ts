import { config } from "../../package.json";
import { getPref } from "../utils/prefs";

const titleVariables = new Set([
  "title",
  "title-short",
  "volume-title",
  "container-title",
  "container-title-short",
]);

const inlineTag =
  /<\/?(?:i|b|sub|sup|span|sc|small|em|strong|a)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
const closingQuote: Record<string, string> = {
  "“": "”",
  "‘": "’",
  "「": "」",
  "『": "』",
  '"': '"',
  "'": "'",
  "«": "»",
  "‹": "›",
};
// Quoted runs of symbols are examples of the characters themselves. Exclude
// quote delimiters from the run so adjacent examples are matched separately.
const quotedMarks =
  /([“‘「『"'«‹])[^\p{L}\p{M}\p{N}“”‘’「」『』"'«»‹›]+([”’」』"'»›])/gu;
const mask = (s: string) => " ".repeat(s.length);

function formatTitle(text: string, insideDoubleMarks: boolean) {
  // Mask markup and quoted punctuation examples without shifting UTF-16 offsets.
  const visible = text
    .replace(inlineTag, mask)
    .replace(quotedMarks, (span, open, close) =>
      closingQuote[open] === close ? mask(span) : span,
    );
  const chars = text.split("");
  const expected: string[] = [];
  for (const { 0: mark, index } of visible.matchAll(/[《》〈〉]/g)) {
    if (mark === "《" || mark === "〈") {
      chars[index] =
        (expected.length % 2 === 0) === insideDoubleMarks ? "〈" : "《";
      expected.push(mark === "《" ? "》" : "〉");
    } else {
      if (expected.pop() !== mark) return text;
      chars[index] =
        (expected.length % 2 === 0) === insideDoubleMarks ? "〉" : "》";
    }
  }
  return expected.length ? text : chars.join("");
}

type Token = {
  strings?: { prefix?: string; suffix?: string };
  variables?: string[];
  decorations?: [string, string][];
};
type StyleNode = {
  name: string;
  attrs: Record<string, string>;
  children: (string | StyleNode)[];
};
type Queue = {
  state: {
    getTerm: (name: string) => string;
    tmp: { area: string; lang_array: string[] };
    cslXml: { dataObj: StyleNode };
  };
  current: { mystack: Token[] };
  append: (...args: unknown[]) => unknown;
};

const bookMark = /[《》〈〉]/;
const supportedLayouts = new WeakMap<StyleNode, boolean>();

// A title token cannot see a literal printed by a later sibling, nor the
// locale-dependent layout affixes applied after the output queue is assembled.
// Leave such styles alone rather than guessing whether the title is enclosed.
function supportsTitleContext(style: StyleNode): boolean {
  const cached = supportedLayouts.get(style);
  if (cached !== undefined) return cached;
  function supported(node: StyleNode): boolean {
    const { prefix = "", suffix = "", value = "", delimiter = "" } = node.attrs;
    if (bookMark.test(delimiter) || bookMark.test(value)) return false;
    if (bookMark.test(prefix) || bookMark.test(suffix)) {
      if (
        node.name === "layout" ||
        outerForm({ strings: { prefix, suffix } }) === undefined
      )
        return false;
    }
    if (
      node.name === "term" &&
      node.children.some(
        (child) => typeof child === "string" && bookMark.test(child),
      )
    )
      return false;
    return node.children.every(
      (child) => typeof child === "string" || supported(child),
    );
  }
  const result = supported(style);
  supportedLayouts.set(style, result);
  return result;
}

// A group or macro can supply the marks even when cs:text has no affixes.
function outerForm(token: Token, state?: Queue["state"]): boolean | undefined {
  // quotes="true" resolves in the active output locale, inside the affixes.
  if (
    state &&
    token.decorations?.some(
      ([key, value]) => key === "@quotes" && value === "true",
    )
  ) {
    const open = state.getTerm("open-quote"),
      close = state.getTerm("close-quote");
    if (open === "《" && close === "》") return true;
    if (open === "〈" && close === "〉") return false;
  }
  const prefix = token.strings?.prefix?.trimEnd();
  const suffix = token.strings?.suffix?.trimStart();
  if (prefix?.endsWith("《") && suffix?.startsWith("》")) return true;
  if (prefix?.endsWith("〈") && suffix?.startsWith("〉")) return false;
  return undefined;
}

function insideDoubleMarks(queue: Queue, token: Token): boolean {
  const direct = outerForm(token, queue.state);
  if (direct !== undefined) return direct;
  const ancestors = queue.current.mystack;
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const form = outerForm(ancestors[i], queue.state);
    if (form !== undefined) return form;
  }
  return false;
}

function isChineseTitle(text: string, variable: string, languages: string[]) {
  // citeStart appends the style fallback after the item language (if set).
  // For multilingual fields the transform prepends the rendered field language.
  // container-title-short is an ordinary field in citeproc-js.
  const [primary, fallback] = languages;
  const hasItemLanguage =
    languages.length >= (variable === "container-title-short" ? 2 : 3);
  const explicitFieldLanguage =
    languages.length === 2 &&
    primary.split(/[-_]/)[0].toLowerCase() !==
      fallback.split(/[-_]/)[0].toLowerCase();
  if (hasItemLanguage || explicitFieldLanguage)
    return /^zh(?:[-_]|$)/i.test(primary);
  const visible = text.replace(inlineTag, "");
  return (
    /\p{Unified_Ideograph}/u.test(visible) &&
    !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(visible)
  );
}

let removePatch: (() => void) | undefined;
function enablePatch() {
  const queue: Queue | undefined =
    // @ts-expect-error - Zotero does not publish types for its bundled citeproc-js.
    Zotero.CiteProc?.CSL?.Output?.Queue?.prototype;
  if (removePatch || typeof queue?.append !== "function") return;

  const original = queue.append;
  // A later plugin may retain this proxy. Keep its handler in the processor's
  // compartment so deleting the trap restores native forwarding on unload.
  const realm = Components.utils.getGlobalForObject(queue);
  const handler: ProxyHandler<typeof original> = new realm.Object();
  handler.apply = (append, self: Queue, args) => {
    const [text, token] = args as [unknown, Token | undefined];
    if (
      typeof text === "string" &&
      /[《〈]/.test(text) &&
      token?.variables?.[0] &&
      titleVariables.has(token.variables[0]) &&
      ["citation", "bibliography"].includes(self.state.tmp.area) &&
      isChineseTitle(text, token.variables[0], self.state.tmp.lang_array) &&
      self.current?.mystack &&
      self.state.cslXml?.dataObj &&
      supportsTitleContext(self.state.cslXml.dataObj)
    ) {
      args[0] = formatTitle(text, insideDoubleMarks(self, token));
    }
    return Reflect.apply(append, self, args);
  };
  const wrapped = new realm.Proxy(original, handler);
  queue.append = wrapped;
  removePatch = () => {
    delete handler.apply;
    if (queue.append === wrapped) queue.append = original;
  };
}

function disablePatch() {
  removePatch?.();
  removePatch = undefined;
}

let prefObserver: symbol | undefined;

export function registerCitationTitleBrackets() {
  if (prefObserver) return;
  function update() {
    if (getPref("formatCitationTitleBrackets")) enablePatch();
    else disablePatch();
  }
  prefObserver = Zotero.Prefs.registerObserver(
    config.prefsPrefix + ".formatCitationTitleBrackets",
    update,
    true,
  );
  update();
}

export function unregisterCitationTitleBrackets() {
  if (prefObserver) Zotero.Prefs.unregisterObserver(prefObserver);
  prefObserver = undefined;
  disablePatch();
}
