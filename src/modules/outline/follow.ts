import { ICONS } from "./style";

/** Find the nearest preceding chapter without depending on manual tree order. */
export function outlineIndexForPage(pages: number[], page: number): number {
  let index = -1;
  let best = -Infinity;
  for (let i = 0; i < pages.length; i++) {
    if (
      Number.isInteger(pages[i]) &&
      pages[i] > 0 &&
      pages[i] <= page &&
      pages[i] >= best
    ) {
      best = pages[i];
      index = i;
    }
  }
  return index;
}

export function clearOutlineFollowExpansion(doc: Document) {
  const nodes = Array.from(
    doc.querySelectorAll("#root-list .outline-follow-expanded"),
  ) as HTMLElement[];
  for (const node of nodes) {
    node.classList.remove("outline-follow-expanded");
    const expander = node.querySelector(".expander");
    if (expander && node.classList.contains("collapsed"))
      expander.innerHTML = ICONS.right;
  }
}

export function expandOutlineAncestors(current: HTMLElement) {
  let owner = current.closest("li")?.parentElement?.closest("li");
  while (owner) {
    // Keep the saved collapsed state; this class only affects the current view.
    if (owner.classList.contains("collapsed")) {
      owner.classList.add("outline-follow-expanded");
      const expander = owner.querySelector(".expander");
      if (expander) expander.innerHTML = ICONS.down;
    }
    owner = owner.parentElement?.closest("li") ?? null;
  }
}

/** Scroll only the outline viewport, leaving the PDF and keyboard focus alone. */
export function revealOutlineNode(viewport: HTMLElement, node: HTMLElement) {
  const bounds = viewport.getBoundingClientRect();
  const row = node.getBoundingClientRect();
  const top = bounds.top + viewport.clientTop;
  const bottom = top + viewport.clientHeight;
  if (row.top < top) viewport.scrollTop += row.top - top;
  else if (row.bottom > bottom) viewport.scrollTop += row.bottom - bottom;
}

type PDFView = {
  _iframeWindow?: Window & {
    PDFViewerApplication?: { pdfViewer?: { currentPageNumber: number } };
  };
};

export function followOutlinePages(
  reader: _ZoteroTypes.ReaderInstance,
  doc: Document,
) {
  const internal = reader._internalReader as unknown as {
    _primaryView?: PDFView;
    _secondaryView?: PDFView;
    _lastView?: PDFView;
  };
  const win = doc.defaultView!;
  const bound = new Set<HTMLElement>();
  let timer: number | undefined;
  let last: HTMLElement | undefined;
  let disposed = false;
  const update = () => {
    timer = undefined;
    if (disposed || !doc.getElementById("root-list")) return;
    const panel = doc.getElementById("jasminum-outline");
    if (!panel || panel.classList.contains("hidden")) return;
    // Do not interrupt an edit or drag, or alter the user's editing selection.
    if (doc.querySelector("#root-list input, #root-list .dragging")) return;
    const view = internal._lastView || internal._primaryView;
    const page =
      view?._iframeWindow?.PDFViewerApplication?.pdfViewer?.currentPageNumber;
    if (!page) return;
    const nodes = Array.from(
      doc.querySelectorAll("#root-list .tree-node"),
    ) as HTMLElement[];
    const index = outlineIndexForPage(
      nodes.map((n) => Number(n.getAttribute("page"))),
      page,
    );
    const current = nodes[index];
    const viewport = doc.getElementById("j-outline-viewer");
    if (last === current) {
      if (current && viewport) revealOutlineNode(viewport, current);
      return;
    }
    for (const node of nodes) node.classList.remove("outline-reading-current");
    clearOutlineFollowExpansion(doc);
    last = current;
    if (!current) return;
    current.classList.add("outline-reading-current");
    expandOutlineAncestors(current);
    if (viewport) revealOutlineNode(viewport, current);
  };
  const schedule = () => {
    if (!disposed && timer === undefined) timer = win.setTimeout(update, 120);
  };
  const bindViews = () => {
    if (disposed) return;
    // A detached iframe can still have an internally connected viewerContainer.
    const current = [internal._primaryView, internal._secondaryView].map(
      (view) => view?._iframeWindow?.document.getElementById("viewerContainer"),
    );
    for (const container of bound) {
      if (!current.includes(container)) {
        container.removeEventListener("scroll", schedule);
        bound.delete(container);
      }
    }
    for (const container of current) {
      if (!container || bound.has(container)) continue;
      container.addEventListener("scroll", schedule, { passive: true });
      bound.add(container);
    }
  };
  const onClick = (event: Event) => {
    bindViews();
    if ((event.target as Element).closest("#j-outline-button"))
      last = undefined;
    schedule();
  };
  // Split views and their frames may be created after the sidebar initializes.
  const observer = new win.MutationObserver(() => {
    bindViews();
    schedule();
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  doc.addEventListener("click", onClick);
  doc.addEventListener("load", bindViews, { capture: true });
  bindViews();
  schedule();
  return () => {
    disposed = true;
    if (timer !== undefined) win.clearTimeout(timer);
    observer.disconnect();
    clearOutlineFollowExpansion(doc);
    for (const container of bound)
      container.removeEventListener("scroll", schedule);
    bound.clear();
    doc.removeEventListener("click", onClick);
    doc.removeEventListener("load", bindViews, { capture: true });
  };
}
