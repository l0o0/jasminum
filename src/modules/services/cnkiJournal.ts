function compact(text: string): string {
  return text.normalize("NFKC").replace(/\s+/g, "");
}

/** Only consider standalone masthead text on the same row as a volume/issue. */
function getMasthead(page: RecognizerPage, title: string): Set<string> {
  const lines = page[2][0][0][0][4]
    .filter(([words]) => words.length && words[0][1] < page[1] * 0.4)
    .map(([words]) => ({
      y: words[0][1],
      text: compact(words.map((word) => word[13]).join("")),
    }));
  const heading = lines.find(
    (line) => line.text.replace(/[*∗]+$/, "") === title,
  );
  if (!heading) return new Set();

  // Zotero can return headers after the body, so use coordinates, not array order.
  const header = lines.filter(
    ({ y }) => y >= 0 && y < heading.y && y < page[1] * 0.15,
  );
  const issues = header.filter(({ text }) =>
    /^(?:第\d+卷(?:第\d+期)?|第\d+期|Vol\.?\d+,?No\.?\d+)$/i.test(text),
  );
  return new Set(
    header
      .filter(
        (line) =>
          !issues.includes(line) &&
          issues.some((issue) => Math.abs(issue.y - line.y) <= 3),
      )
      .map(({ text }) => text),
  );
}

export async function findUniqueCNKIJournalMatch(
  item: Zotero.Item,
  searchTitle: string,
  results: ScrapeSearchResult[],
): Promise<ScrapeSearchResult | undefined> {
  const title = compact(searchTitle);
  const exact = (result: ScrapeSearchResult) =>
    typeof result.articleTitle === "string" &&
    compact(result.articleTitle) === title;
  if (
    results.length < 2 ||
    !title ||
    results.some((result) => result.source !== "CNKI") ||
    !results.some(exact) ||
    !item.isPDFAttachment()
  )
    return;

  const journals = results.map(({ journal }) =>
    typeof journal === "string" ? compact(journal) : "",
  );
  if (journals.includes("") || new Set(journals).size < 2) return;

  let masthead: Set<string>;
  try {
    const data: RecognizerData = await Zotero.PDFWorker.getRecognizerData(
      item.id,
      false,
    );
    masthead = getMasthead(data.pages[0], title);
  } catch {
    // Scanned, protected or unreadable PDFs still allow manual selection.
    return;
  }
  const matches = results.filter((_, index) => masthead.has(journals[index]));
  if (matches.length === 1 && exact(matches[0])) return matches[0];
}
