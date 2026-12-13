import { getDocument } from "resource://zotero/reader/pdf/build/pdf.mjs";
import * as pdfjsWorker from "resource://zotero/reader/pdf/build/pdf.worker.mjs";

// Use PDF.js's embedded handler, as Zotero's document-worker also does.
// This fallback needs the real document for SVG transfer filters.
globalThis.pdfjsWorker = pdfjsWorker;

globalThis.renderPDFPages = async (
  source,
  pageIndexes,
  { scale, password },
) => {
  const task = getDocument({
    data: new Uint8Array(source),
    password,
    ownerDocument: globalThis.document,
    cMapUrl: "resource://zotero/reader/pdf/web/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "resource://zotero/reader/pdf/web/standard_fonts/",
    wasmUrl: "resource://zotero/reader/pdf/web/wasm/",
    isOffscreenCanvasSupported: false,
    useWorkerFetch: false,
  });
  const abort = () => {
    void task.destroy().catch(() => {});
  };
  globalThis.addEventListener("unload", abort, { once: true });
  try {
    const pdf = await task.promise;
    const images = [];
    for (const pageIndex of pageIndexes) {
      const page = await pdf.getPage(pageIndex + 1);
      const size = page.getViewport({ scale: 1 });
      const renderScale = Math.min(
        scale,
        Math.sqrt(16777216 / (size.width * size.height)),
      );
      const viewport = page.getViewport({ scale: renderScale });
      const canvas = globalThis.document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      try {
        const rendering = page.render({
          canvasContext: canvas.getContext("2d", { alpha: false }),
          viewport,
          // Hidden frames do not receive animation frames. Print rendering
          // runs the PDF.js drawing loop without requestAnimationFrame.
          intent: "print",
        });
        rendering.onContinue = (resume) => globalThis.setTimeout(resume, 0);
        await rendering.promise;
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (result) =>
              result
                ? resolve(result)
                : reject(new Error("Failed to encode PDF page")),
            "image/png",
          );
        });
        images.push({ pageIndex, buf: await blob.arrayBuffer() });
      } finally {
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
    return images;
  } finally {
    globalThis.removeEventListener("unload", abort);
    await task.destroy();
  }
};
