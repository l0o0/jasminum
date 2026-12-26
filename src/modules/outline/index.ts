import { followOutlinePages } from "./follow";
import { openOutlineTask } from "./taskView";
import { wait } from "zotero-plugin-toolkit";
import { getString } from "../../utils/locale";
import { initEventListener } from "./events";
import {
  addButton,
  createTreeNodes,
  getOutlineFromPDF,
  registerOutlineCSS,
  registerThemeChange,
  updateOutlineFontSize,
  loadOutlineInfoFromJSON,
  DEFAULT_BASE_FONT_SIZE,
} from "./outline";
import {
  addBookmarkButton,
  createBookmarkNodes,
  updateBookmarkFontSize,
  loadBookmarkInfoFromJSON,
  DEFAULT_BOOKMARK_FONT_SIZE,
} from "./bookmark";
import { ICONS } from "./style";
import { getPref } from "../../utils/prefs";

export function renderTree(
  reader: _ZoteroTypes.ReaderInstance,
  doc: Document,
  data: OutlineNode[] | null,
) {
  const dropIndicator = ztoolkit.UI.createElement(doc, "div", {
    classList: ["drop-indicator"],
  });
  const toolbar = ztoolkit.UI.createElement(doc, "div", {
    namespace: "html",
    id: "j-outline-toolbar",
    classList: ["j-hidden"], // 默认隐藏
    children: [
      {
        tag: "button",
        id: "j-outline-expand-all",
        classList: ["j-outline-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.expand },
        attributes: { title: getString("outline-expand-all") },
      },
      {
        tag: "button",
        id: "j-outline-collapse-all",
        classList: ["j-outline-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.collapse },
        attributes: { title: getString("outline-collapse-all") },
      },
      {
        tag: "button",
        id: "j-outline-add-node",
        classList: ["j-outline-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.outlineAdd },
        attributes: { title: getString("outline-add") },
      },
      {
        tag: "button",
        id: "j-outline-delete-node",
        classList: ["j-outline-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.outlineDelete },
        attributes: { title: getString("outline-delete") },
      },
      {
        tag: "button",
        id: "j-outline-ai",
        classList: ["j-outline-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.ai },
        attributes: {
          title: getString("outline-ai-title"),
          "aria-label": getString("outline-ai-title"),
        },
      },
      {
        tag: "button",
        id: "j-outline-save-pdf",
        classList: ["j-outline-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.save },
        attributes: { title: getString("outline-save-to-pdf") },
      },
    ],
  });
  for (const [action, icon] of [
    ["promote", ICONS.minus],
    ["demote", ICONS.plus],
  ] as const) {
    const button = doc.createElement("button");
    button.id = `j-outline-${action}`;
    button.type = "button";
    button.className = "j-outline-toolbar-button toolbar-button";
    button.innerHTML = icon;
    button.title = getString(`outline-${action}`);
    button.setAttribute("aria-label", button.title);
    toolbar.append(button);
  }
  const more = doc.createElement("button");
  more.id = "j-outline-more";
  more.type = "button";
  more.className = "j-outline-toolbar-button toolbar-button";
  more.innerHTML = ICONS.more;
  more.title = getString("outline-more-actions");
  more.setAttribute("aria-label", more.title);
  more.setAttribute("aria-haspopup", "menu");
  more.setAttribute("aria-expanded", "false");
  more.setAttribute("aria-controls", "j-outline-more-menu");
  const menu = doc.createElement("div");
  menu.id = "j-outline-more-menu";
  menu.setAttribute("popover", "auto");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", more.title);
  for (const id of ["j-outline-ai", "j-outline-save-pdf"]) {
    const button = toolbar.querySelector<HTMLButtonElement>(`#${id}`)!;
    button.setAttribute("role", "menuitem");
    const label = doc.createElement("span");
    label.textContent = button.title;
    button.append(label);
    button.addEventListener("click", () => menu.hidePopover());
    menu.append(button);
  }
  toolbar.append(more, menu);
  more.addEventListener("click", (event) => {
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      return;
    }
    menu.showPopover();
    const anchor = more.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const win = doc.defaultView!;
    menu.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, win.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(anchor.bottom + 4, win.innerHeight - bounds.height - 8))}px`;
    // Keyboard activation has no pointer click count. Mouse users keep focus
    // on the trigger instead of immediately highlighting the first menu item.
    if (event.detail === 0) {
      menu.querySelector<HTMLButtonElement>("button")?.focus();
    }
  });
  more.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!menu.matches(":popover-open")) more.click();
    const selector =
      event.key === "ArrowDown" ? "button:first-child" : "button:last-child";
    menu.querySelector<HTMLButtonElement>(selector)?.focus();
  });
  menu.addEventListener("toggle", () => {
    more.setAttribute("aria-expanded", String(menu.matches(":popover-open")));
  });
  menu.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const buttons = Array.from(
      menu.querySelectorAll<HTMLButtonElement>("button"),
    );
    const index = buttons.indexOf(doc.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
            buttons.length;
    (buttons[next] as HTMLButtonElement | undefined)?.focus();
  });
  const treeContainer = ztoolkit.UI.createElement(doc, "div", {
    id: "jasminum-outline",
    classList: ["hidden"], // 默认隐藏
    namespace: "html",
    children: [
      {
        tag: "div",
        namespace: "html",
        id: "j-outline-viewer",
        classList: ["outline-view"],
        attributes: {
          tabindex: "-1",
          "data-tabstop": "1",
          role: "tabpanel",
          "aria-labelledby": "j-outline-button",
        },
        children: [
          {
            tag: "ul",
            namespace: "html",
            id: "root-list",
            classList: ["tree-list"],
          },
        ],
      },
      {
        tag: "div",
        namespace: "html",
        classList: ["jasminum-sidebar-bottom"],
        children: [
          {
            tag: "button",
            namespace: "html",
            id: "j-outline-zoom-in",
            classList: ["j-outline-toolbar-button", "toolbar-button"],
            properties: { innerHTML: ICONS.plus },
            attributes: { title: "字体变大" },
            styles: { paddingBottom: "7px" },
          },
          {
            tag: "button",
            namespace: "html",
            id: "j-outline-zoom-out",
            classList: ["j-outline-toolbar-button", "toolbar-button"],
            properties: { innerHTML: ICONS.minus },
            attributes: { title: "字体变小" },
            styles: { paddingBottom: "7px" },
          },
        ],
      },
    ],
  });
  // 添加工具栏
  doc
    .getElementById("sidebarContainer")!
    .insertBefore(toolbar, doc.getElementById("sidebarContent")!);
  treeContainer.appendChild(dropIndicator);
  toolbar
    .querySelector("#j-outline-ai")
    ?.addEventListener("click", () => openOutlineTask(reader._item));
  createTreeNodes(data, treeContainer.querySelector("#root-list")!, doc);
  doc.querySelector("#sidebarContent")?.appendChild(treeContainer);

  return treeContainer;
}

export function renderBookmarkTree(
  reader: _ZoteroTypes.ReaderInstance,
  doc: Document,
  data: BookmarkNode[] | null,
) {
  const dropIndicator = ztoolkit.UI.createElement(doc, "div", {
    classList: ["bookmark-drop-indicator"],
  });
  const toolbar = ztoolkit.UI.createElement(doc, "div", {
    namespace: "html",
    id: "j-bookmark-toolbar",
    classList: ["j-hidden"], // 默认隐藏
    children: [
      {
        tag: "button",
        id: "j-bookmark-add",
        classList: ["j-bookmark-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.add },
        attributes: { title: getString("bookmark-add") },
      },
      {
        tag: "button",
        id: "j-bookmark-delete",
        classList: ["j-bookmark-toolbar-button", "toolbar-button"],
        properties: { innerHTML: ICONS.del },
        attributes: { title: getString("bookmark-delete") },
      },
    ],
  });
  const bookmarkContainer = ztoolkit.UI.createElement(doc, "div", {
    id: "jasminum-bookmarks",
    classList: ["hidden"], // 默认隐藏
    namespace: "html",
    children: [
      {
        tag: "div",
        namespace: "html",
        id: "j-bookmark-viewer",
        classList: ["bookmark-view"],
        attributes: {
          tabindex: "-1",
          "data-tabstop": "1",
          role: "tabpanel",
          "aria-labelledby": "j-bookmark-button",
        },
        children: [
          {
            tag: "ul",
            namespace: "html",
            id: "bookmark-root-list",
            classList: ["bookmark-list"],
          },
        ],
      },
    ],
  });

  // 添加工具栏
  doc
    .getElementById("sidebarContainer")!
    .insertBefore(toolbar, doc.getElementById("sidebarContent")!);
  bookmarkContainer.appendChild(dropIndicator);
  createBookmarkNodes(
    data,
    bookmarkContainer.querySelector("#bookmark-root-list")!,
    doc,
  );
  doc.querySelector("#sidebarContent")?.appendChild(bookmarkContainer);

  return bookmarkContainer;
}

type Sidebar = {
  doc: Document;
  pending?: Promise<void>;
  unmount?: () => void;
  dispose: () => void;
};

const sidebars = new WeakMap<_ZoteroTypes.ReaderInstance, Sidebar>();

// React removes the whole sidebar on close, including when toggled by Zotero
// without a toolbar click. Keep only one observer for the reader document.
function watchSidebar(reader: _ZoteroTypes.ReaderInstance) {
  const win = reader._iframeWindow!;
  const doc = win.document;
  const previous = sidebars.get(reader);
  if (previous?.doc === doc) return previous;
  previous?.dispose();

  let container = doc.getElementById("sidebarContainer");
  const observer = new win.MutationObserver(() => {
    const next = doc.getElementById("sidebarContainer");
    if (container === next) return;
    container = next;
    sidebar.unmount?.();
    sidebar.unmount = undefined;
    if (next) {
      void addOutlineToReader(reader).catch((error) =>
        ztoolkit.log("Unable to initialize outline", error),
      );
    }
  });
  const sidebar: Sidebar = {
    doc,
    dispose() {
      observer.disconnect();
      win.removeEventListener("unload", sidebar.dispose);
      sidebars.delete(reader);
      sidebar.unmount?.();
    },
  };
  sidebars.set(reader, sidebar);
  win.addEventListener("unload", sidebar.dispose, { once: true });
  observer.observe(doc.body, { childList: true, subtree: true });
  return sidebar;
}

export function addOutlineToReader(
  reader: _ZoteroTypes.ReaderInstance,
): Promise<void> {
  const sidebar = watchSidebar(reader);
  return (sidebar.pending ??= initializeOutline(reader, sidebar).finally(() => {
    sidebar.pending = undefined;
  }));
}

async function initializeOutline(
  reader: _ZoteroTypes.ReaderInstance,
  sidebar: Sidebar,
) {
  const { doc } = sidebar;
  if (doc.getElementById("bookmark-root-list")) return;
  // Selection actions can call us before React has rendered the toolbar.
  await wait.waitUtilAsync(
    () => !!doc.querySelector("#sidebarContainer div.start"),
    5,
    5000,
  );
  if (sidebars.get(reader) !== sidebar) return;

  let outline: OutlineNode[] | null | undefined;
  let outlineBaseFontSize = DEFAULT_BASE_FONT_SIZE;
  try {
    const outlineInfo = await loadOutlineInfoFromJSON(reader._item);
    outline = outlineInfo?.outline ?? (await getOutlineFromPDF(reader));
    outlineBaseFontSize = outlineInfo?.baseFontSize ?? DEFAULT_BASE_FONT_SIZE;
  } catch (error) {
    // A PDF can open in Zotero even when our worker cannot read its outline.
    ztoolkit.log("Unable to load Jasminum outline", error);
  }
  const bookmarkInfo = await loadBookmarkInfoFromJSON(reader._item);
  // The tab or its sidebar may have closed during the PDF/JSON reads.
  if (
    sidebars.get(reader) !== sidebar ||
    !doc.getElementById("sidebarContainer")
  )
    return;
  const removeCSS = registerOutlineCSS(
    doc,
    outline !== undefined && !!getPref("disableZoteroOutline"),
  );
  const stopTheme = registerThemeChange(reader._iframeWindow!);
  const cleanups = [removeCSS, stopTheme];
  sidebar.unmount = () => {
    for (const cleanup of cleanups) cleanup();
  };

  if (outline !== undefined) {
    addButton(doc);
    updateOutlineFontSize(doc, outlineBaseFontSize);
    renderTree(reader, doc, outline);
  }
  addBookmarkButton(doc);
  updateBookmarkFontSize(
    doc,
    bookmarkInfo?.baseFontSize ?? DEFAULT_BOOKMARK_FONT_SIZE,
  );
  renderBookmarkTree(reader, doc, bookmarkInfo?.bookmarks ?? null);
  cleanups.push(initEventListener(reader, doc));
  if (outline !== undefined) cleanups.push(followOutlinePages(reader, doc));
}

export async function registerOutline(tabID: string) {
  if (!tabID) return;
  try {
    const reader = Zotero.Reader.getByTabID(tabID);
    if (!reader || reader._item.attachmentContentType !== "application/pdf")
      return;
    await reader._initPromise;
    if (!addon.data.alive || Zotero.Reader.getByTabID(tabID) !== reader) return;
    const { doc } = watchSidebar(reader);
    if (doc.getElementById("sidebarContainer"))
      await addOutlineToReader(reader);
  } catch (error) {
    ztoolkit.log("Unable to register outline", error);
  }
}

export function unregisterOutlines() {
  for (const reader of Zotero.Reader._readers ?? []) {
    const sidebar = sidebars.get(reader);
    if (!sidebar) continue;
    try {
      sidebar.dispose();
      // Leave a valid native view selected when the plugin is disabled.
      const view: string | undefined =
        reader._internalReader?._state?.sidebarView;
      if (view === "jasminum-outline" || view === "jasminum-bookmarks") {
        reader.setSidebarView("annotations");
      }
    } catch (error) {
      // A closing tab can already have a dead iframe.
      ztoolkit.log("Unable to clean up reader sidebar", error);
    }
  }
}
