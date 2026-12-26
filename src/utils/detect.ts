// 这里有许多类型判断，判断不同的条目类型

/**
 * 主要检测知网等其他数据库下载的附件文件名是否至少有3个汉字
 * Created by DeepSeek
 * @param filename
 * @returns
 */

const CHINESE_FILENAME_REGEX =
  /^(?=(.*?\p{Unified_Ideograph}){3})(?=(.*\p{Unified_Ideograph}){3}).+\.(pdf|caj|kdh|nh)$/iu;
const JAPANESE_KANA_REGEX = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
export function isChineseAttachmentFilename(filename: string): boolean {
  return (
    !JAPANESE_KANA_REGEX.test(filename) && CHINESE_FILENAME_REGEX.test(filename)
  );
}

/**
 * Return true when item is a top level Chinese PDF/CAJ item.
 */
export function isChineseTopAttachment(item: Zotero.Item): boolean {
  return (
    item.isAttachment() &&
    item.isTopLevelItem() &&
    isChineseAttachmentFilename(item.attachmentFilename)
  );
}

// Only gate automatic searches. An unreadable or scanned first page is not
// evidence against a Chinese filename, and manual retrieval remains available.
export async function shouldAutoRetrieveMetadata(item: Zotero.Item) {
  if (!isChineseTopAttachment(item) || item.deleted || !item.isEditable())
    return false;
  if (!item.isPDFAttachment()) return true;
  try {
    const { text }: { text: string } = await Zotero.PDFWorker.getFullText(
      item.id,
      1,
      false,
    );
    const han = text.match(/\p{Unified_Ideograph}/gu)?.length ?? 0;
    const kana =
      text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
    if (kana >= 6 && kana * 4 >= han) return false;
    if (han < 3) {
      const englishWords = text.match(/[A-Za-z]{3,}/g)?.length ?? 0;
      const hasDOI = /\b10\.\d{4,9}\/\S+/i.test(text);
      if (englishWords >= 30 || (hasDOI && englishWords >= 5)) return false;
    }
  } catch {
    // Some PDF workers cannot extract text from encrypted or malformed files.
  }
  // Zotero may have recognized or removed the attachment during extraction.
  return !item.deleted && item.isTopLevelItem() && item.isEditable();
}

/**
 * 检测是否是中文的顶层条目
 * @param item
 * @returns
 */
export function isChineseTopItem(item: Zotero.Item): boolean {
  return (
    item.isRegularItem() &&
    item.isTopLevelItem() &&
    /\p{Unified_Ideograph}/iu.test(item.getField("title"))
  );
}

/**
 * CNKI Snapshot attachment item，注意是附件条目
 * CNKI Webpage top level item. 注意是网页类型条目
 * @param item
 * @returns
 */
export function isChinsesSnapshot(item: Zotero.Item): boolean {
  return (
    (item.isSnapshotAttachment() &&
      item.getField("title").includes("- 中国知网")) ||
    (item.isTopLevelItem() &&
      item.itemType == "webpage" &&
      item.getField("title").includes("- 中国知网"))
  );
}
