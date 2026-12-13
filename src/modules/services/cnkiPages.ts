function normalizePages(value: string): string | undefined {
  const pages = value
    .normalize("NFKC")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, "");
  return /^\d+(?:-\d+)?(?:\+\d+(?:-\d+)?)*$/.test(pages) ? pages : undefined;
}

export function getCNKISupplementaryPages(
  current: string,
  candidate?: string,
): string | undefined {
  if (!candidate?.includes("+")) return undefined;
  const [mainPages] = candidate.split("+", 1);
  if (!current.trim() || normalizePages(current) === mainPages)
    return candidate;
  return undefined;
}

export function extractCNKIPagesFromCitation(
  citation: string,
): string | undefined {
  const text = citation
    .replace(/<[^>]*>/g, " ")
    .normalize("NFKC")
    .replace(/\s+/g, " ");
  const match = text.match(
    /[,，.。]\s*\d{4}\s*(?:[,，]\s*\d+)?\s*(?:\([\w\s-]+\))?\s*[:：]\s*(\d+(?:\s*[-–—−]\s*\d+)?(?:\s*\+\s*\d+(?:\s*[-–—−]\s*\d+)?)*)\s*(?:[.。]|$)/u,
  );
  return match ? normalizePages(match[1]) : undefined;
}

export function getCNKIPagesFromDocument(doc: Document): string | undefined {
  const values = [
    doc.querySelector('meta[name="citation_pages"]')?.getAttribute("content") ||
      "",
  ];
  for (const field of doc.querySelectorAll(".total-inform > span")) {
    const match = field?.textContent
      ?.trim()
      .match(/^(?:页码|Pages?)\s*[:：]\s*(.+)$/i);
    if (match) values.push(match[1]);
  }
  const citationPages = extractCNKIPagesFromCitation(
    doc.querySelector(".top-tip")?.textContent || "",
  );
  if (citationPages) values.push(citationPages);
  const pages = values
    .map(normalizePages)
    .filter((value): value is string => value !== undefined);
  return pages.find((value) => value.includes("+")) || pages[0];
}
