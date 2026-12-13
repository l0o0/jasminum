// Reuse Zotero's renderer, passing resource URLs directly. The built-in
// pdf.renderArea message handler drops these options on Zotero 10 beta.26.
importScripts("resource://zotero/document-worker/worker.js");

function requireDOMElement(name) {
  const error = new Error(`Unsupported PDF renderer element: ${name}`);
  error.code = "PDF_RENDERER_REQUIRES_DOM";
  throw error;
}

// PDF.js's resource loader and font loader expect a document even in a worker.
self.document = {
  URL: self.location.href,
  baseURI: self.location.href,
  fonts: self.fonts,
  createElement(name) {
    if (name === "canvas") return new OffscreenCanvas(1, 1);
    return requireDOMElement(name);
  },
  createElementNS(_namespace, name) {
    return requireDOMElement(name);
  },
};

self.onmessage = async ({ data }) => {
  try {
    if (data.action === "text") {
      const result = await self.worker.pdf.getRecognizerData(
        data.buf,
        undefined,
        async (path) => {
          const response = await fetch(
            path.startsWith("wasm/")
              ? `resource://zotero/document-worker/${path}`
              : `resource://zotero/reader/pdf/web/${path}`,
          );
          if (!response.ok)
            throw new Error(`Unable to load PDF font resource: ${path}`);
          return new Uint8Array(await response.arrayBuffer());
        },
      );
      self.postMessage({ textPages: result.pages });
      return;
    }
    const images = [];
    for (const pageIndex of data.pageIndexes) {
      try {
        const canvas = await self.worker.pdf.renderArea(
          data.buf.slice(0),
          pageIndex,
          [
            Number.MIN_SAFE_INTEGER,
            Number.MIN_SAFE_INTEGER,
            Number.MAX_SAFE_INTEGER,
            Number.MAX_SAFE_INTEGER,
          ],
          {
            scale: data.scale,
            password: data.password,
            cMapUrl: "resource://zotero/reader/pdf/web/cmaps/",
            standardFontDataUrl:
              "resource://zotero/reader/pdf/web/standard_fonts/",
            wasmUrl: "resource://zotero/document-worker/wasm/",
          },
        );
        if (!canvas)
          throw new Error(`Failed to render PDF page ${pageIndex + 1}`);
        const blob = await canvas.convertToBlob({ type: "image/png" });
        images.push({ pageIndex, buf: await blob.arrayBuffer() });
      } catch (error) {
        if (error.code !== "PDF_RENDERER_REQUIRES_DOM") throw error;
        images.push({ pageIndex, requiresDOM: true });
      }
    }
    // Return the original bytes only when a page needs the DOM renderer.
    const source = images.some((image) => image.requiresDOM)
      ? data.buf
      : undefined;
    self.postMessage({ images, source }, [
      ...images.filter((image) => image.buf).map(({ buf }) => buf),
      ...(source ? [source] : []),
    ]);
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
