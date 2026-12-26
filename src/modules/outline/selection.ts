import { getPref } from "../../utils/prefs";
import { getString } from "../../utils/locale";
import { addOutlineToReader } from "./index";
import {
  createTreeNodes,
  getOutlineFromPage,
  saveOutlineToJSON,
} from "./outline";
import {
  createBookmarkNodes,
  getBookmarksFromPage,
  saveBookmarksToJSON,
  DEFAULT_BOOKMARK_COLORS,
} from "./bookmark";

type Selection = { text: string; position: PdfPosition["position"] };
type SelectionView = {
  _selectionRanges?: (Selection & { collapsed?: boolean })[];
};

// Capture the active PDF view's selection when the menu opens, before focus changes.
export function getSelectedPDFText(
  reader: _ZoteroTypes.ReaderInstance,
): Selection | null {
  const internal = reader._internalReader as unknown as {
    _lastView?: SelectionView;
  };
  const ranges = internal._lastView?._selectionRanges;
  if (!ranges?.length || ranges[0].collapsed) return null;
  const ordered = [...ranges].sort(
    (a, b) => a.position.pageIndex - b.position.pageIndex,
  );
  return normalizeSelection({
    text: ordered.map((range) => range.text).join(" "),
    position: ordered[0].position,
  });
}

export function normalizeSelection(value: Selection): Selection | null {
  const text = value.text?.replace(/\s+/g, " ").trim();
  const position = value.position;
  const rect = position?.rects?.[0];
  if (
    !text ||
    !Number.isInteger(position?.pageIndex) ||
    position.pageIndex < 0 ||
    !rect ||
    rect.length !== 4 ||
    !rect.every(Number.isFinite)
  )
    return null;
  return {
    text,
    position: { pageIndex: position.pageIndex, rects: [[...rect]] },
  };
}

/** Insert before the first later page, keeping existing order and subtrees intact.
 * Same-page entries retain their order; page numbers alone do not imply a level.
 * The new entry inherits the following entry's level, or is appended at root.
 */
export function insertOutlineByPage(
  outline: OutlineNode[],
  node: OutlineNode,
): number {
  let index = 0;
  const insert = (siblings: OutlineNode[], depth: number): boolean => {
    for (let i = 0; i < siblings.length; i++) {
      const current = siblings[i];
      if (Number.isFinite(current.page) && current.page > node.page) {
        node.level = depth;
        siblings.splice(i, 0, node);
        return true;
      }
      index++;
      if (current.children?.length && insert(current.children, depth + 1)) {
        current.collapsed = false;
        return true;
      }
    }
    return false;
  };
  if (!insert(outline, 1)) {
    node.level = 1;
    outline.push(node);
  }
  return index;
}

export async function addSelectionEntry(
  reader: _ZoteroTypes.ReaderInstance,
  selection: Selection,
  kind: "bookmark" | "outline",
) {
  if (!getPref("enableBookmark")) return;
  const snapshot = normalizeSelection(selection);
  if (!snapshot) return;
  reader._internalReader.toggleSidebar(true);
  await addOutlineToReader(reader);
  const doc = reader._iframeWindow!.document;
  const { text, position } = snapshot;
  const [x, , , y] = position.rects[0];
  const location = { title: text, page: position.pageIndex + 1, x, y };
  const root = doc.getElementById(
    kind === "bookmark" ? "bookmark-root-list" : "root-list",
  );
  const button = doc.getElementById(`j-${kind}-button`);
  if (!root || !button) throw new Error(`${kind} sidebar is unavailable`);
  if (kind === "bookmark") {
    const bookmarks = getBookmarksFromPage(doc);
    const node: BookmarkNode = {
      ...location,
      id: `bookmark_${Zotero.Utilities.randomString()}`,
      order: bookmarks.length,
      createdAt: Date.now(),
      color: DEFAULT_BOOKMARK_COLORS[0],
    };
    await saveBookmarksToJSON(reader._item, [...bookmarks, node]);
    if (!root.isConnected) return;
    root.querySelector(".empty-bookmark-prompt")?.remove();
    createBookmarkNodes([node], root, doc);
    button.click();
  } else {
    const node: OutlineNode = { ...location, level: 1, children: [] };
    const outline = getOutlineFromPage(doc);
    const index = insertOutlineByPage(outline, node);
    await saveOutlineToJSON(reader._item, outline);
    if (!root.isConnected) return;
    root.replaceChildren();
    createTreeNodes(outline, root, doc);
    button.click();
    const inserted = root.querySelectorAll<HTMLElement>(".tree-node")[index];
    if (inserted) {
      inserted.classList.add("node-selected");
      inserted.focus();
      inserted.scrollIntoView({ block: "nearest" });
    }
  }
}

export const onSelectionContextMenu: _ZoteroTypes.Reader.EventHandler<
  "createViewContextMenu"
> = ({ reader, append }) => {
  if (
    !getPref("enableBookmark") ||
    reader._item.attachmentContentType !== "application/pdf"
  )
    return;
  const selection = getSelectedPDFText(reader);
  if (!selection) return;
  for (const kind of ["outline", "bookmark"] as const) {
    append({
      // Zotero passes this directly to toggleAttribute; undefined toggles it on.
      disabled: false,
      label: getString(
        kind === "bookmark"
          ? "selection-add-bookmark"
          : "selection-add-outline",
      ),
      onCommand: () => {
        void addSelectionEntry(reader, selection, kind).catch((error) => {
          ztoolkit.log("Failed to add selected text", error);
          reader._iframeWindow!.alert(getString("selection-add-failed"));
        });
      },
    });
  }
};

// Keep a snapshot before clicking the popup moves focus away from the PDF.
export const onSelectionPopup: _ZoteroTypes.Reader.EventHandler<
  "renderTextSelectionPopup"
> = ({ reader, doc, append }) => {
  if (
    !getPref("enableBookmark") ||
    !getPref("showSelectionPopupActions") ||
    reader._item.attachmentContentType !== "application/pdf"
  )
    return;
  const selection = getSelectedPDFText(reader);
  if (!selection) return;
  if (!doc.getElementById("jasminum-selection-actions-style")) {
    const style = doc.createElement("style");
    style.id = "jasminum-selection-actions-style";
    style.textContent = `
      .selection-popup:has(.jasminum-selection-actions) {
        max-width: none;
      }
      .jasminum-selection-actions button.wide-button {
        flex: 1 0 auto;
        width: auto;
        min-width: max-content;
        padding: 0 6px;
        white-space: nowrap;
        text-align: center;
        border-radius: 4px;
        transition: background-color 120ms ease;
      }
      .jasminum-selection-actions button:not(:disabled):hover {
        background-color: color-mix(in srgb, currentColor 12%, transparent);
        cursor: pointer;
      }
      .jasminum-selection-actions button:not(:disabled):active {
        background-color: color-mix(in srgb, currentColor 20%, transparent);
      }
      .jasminum-selection-actions button:focus-visible {
        outline: 2px solid Highlight;
        outline-offset: 1px;
      }
    `;
    doc.head.append(style);
  }
  const row = doc.createElement("div");
  row.className = "jasminum-selection-actions";
  row.style.cssText =
    "display:flex;align-items:center;gap:4px;width:100%;box-sizing:border-box;padding:4px 0;";
  for (const kind of ["outline", "bookmark"] as const) {
    const button = doc.createElement("button");
    button.className = "wide-button";
    button.type = "button";
    button.textContent = getString(`selection-popup-add-${kind}`);
    button.title = getString(`selection-add-${kind}`);
    button.addEventListener("click", () => {
      button.disabled = true;
      void addSelectionEntry(reader, selection, kind).catch((error) => {
        button.disabled = false;
        ztoolkit.log("Failed to add selected text", error);
        reader._iframeWindow!.alert(getString("selection-add-failed"));
      });
    });
    row.append(button);
  }
  append(row);
};
