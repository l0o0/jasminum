import { config } from "../../package.json";

export type PluginPrefsMap = _ZoteroTypes.Prefs["PluginPrefsMap"];

const PREFS_PREFIX = config.prefsPrefix;

export const DEFAULT_TRANSLATOR_SOURCE =
  "https://ftp.zotero-chinese.com/translators_CN";
const LEGACY_TRANSLATOR_SOURCE = "https://ftp.linxingzhong.top/translators_CN";

/**
 * Get preference value.
 * Wrapper of `Zotero.Prefs.get`.
 * @param key
 */
export function getPref<K extends keyof PluginPrefsMap>(key: K) {
  return Zotero.Prefs.get(`${PREFS_PREFIX}.${key}`, true) as PluginPrefsMap[K];
}

/**
 * Set preference value.
 * Wrapper of `Zotero.Prefs.set`.
 * @param key
 * @param value
 */
export function setPref<K extends keyof PluginPrefsMap>(
  key: K,
  value: PluginPrefsMap[K],
) {
  return Zotero.Prefs.set(`${PREFS_PREFIX}.${key}`, value, true);
}

/**
 * Clear preference value.
 * Wrapper of `Zotero.Prefs.clear`.
 * @param key
 */
export function clearPref(key: string) {
  return Zotero.Prefs.clear(`${PREFS_PREFIX}.${key}`, true);
}

/** Return a usable base even if a preference is cleared while Zotero is running. */
export function getTranslatorSource(): string {
  const saved = getPref("translatorSource");
  const source =
    typeof saved === "string" ? saved.trim().replace(/\/+$/, "") : "";
  return !source || source === LEGACY_TRANSLATOR_SOURCE
    ? DEFAULT_TRANSLATOR_SOURCE
    : source;
}

export function getMetadataSources(): string[] {
  const savedSources = [
    ...new Set(
      getPref("metadataSource")
        .split(",")
        .map((source) => source.trim())
        .filter(Boolean),
    ),
  ];
  const sources = savedSources.filter((source) => source !== "WanFangData");
  if (sources.length !== savedSources.length) {
    // Older versions enabled this unfinished source by default.
    if (!sources.length) sources.push("CNKI");
    setPref("metadataSource", sources.join(", "));
  }
  return sources;
}
