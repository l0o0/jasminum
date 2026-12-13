interface PDFDOMRenderOptions {
  scale: number;
  password?: string;
}

interface RenderedPDFPage {
  pageIndex: number;
  buf: ArrayBuffer;
}

/** Only used for pages whose SVG filters require a real ownerDocument. */
export async function renderPDFPagesWithDOM(
  source: ArrayBuffer,
  pageIndexes: number[],
  options: PDFDOMRenderOptions,
): Promise<RenderedPDFPage[]> {
  const owner = Zotero.getMainWindow();
  const doc = owner.document;
  const frame = doc.createElementNS(
    "http://www.w3.org/1999/xhtml",
    "iframe",
  ) as HTMLIFrameElement;
  frame.setAttribute("data-jasminum-pdf-renderer", "true");
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("tabindex", "-1");
  frame.style.cssText =
    "position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none";
  let cleanup = () => frame.remove();
  try {
    return await new Promise<RenderedPDFPage[]>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(new Error("PDF DOM rendering timed out after 120 seconds")),
        120000,
      );
      const onLoad = async (event: Event) => {
        if ((event.target as Document)?.documentURI !== frame.src) return;
        frame.removeEventListener("load", onLoad, true);
        try {
          const content = Cu.waiveXrays(frame.contentWindow) as Window & {
            renderPDFPages?: (
              source: ArrayBuffer,
              indexes: number[],
              options: PDFDOMRenderOptions,
            ) => Promise<RenderedPDFPage[]>;
          };
          if (typeof content.renderPDFPages !== "function")
            throw new Error("PDF DOM renderer failed to load");
          resolve(await content.renderPDFPages(source, pageIndexes, options));
        } catch (error) {
          reject(error);
        }
      };
      const onError = (event: Event) =>
        reject(
          new Error(
            (event as ErrorEvent).message || "PDF DOM renderer failed to load",
          ),
        );
      const onUnload = () => reject(new Error("PDF rendering window closed"));
      cleanup = () => {
        clearTimeout(timer);
        frame.removeEventListener("load", onLoad, true);
        frame.removeEventListener("error", onError);
        owner.removeEventListener("unload", onUnload);
        frame.remove();
      };
      // In a chrome document, subdocument load events reach the embedding
      // iframe during capture rather than through a bubbling frame event.
      frame.addEventListener("load", onLoad, true);
      frame.addEventListener("error", onError, { once: true });
      owner.addEventListener("unload", onUnload, { once: true });
      frame.src = "chrome://jasminum/content/pdf-render.xhtml";
      doc.documentElement.appendChild(frame);
    });
  } finally {
    cleanup();
  }
}
