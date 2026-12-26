import { config } from "../../../package.json";
import { isMainlandChina } from "../../utils/http";
import {
  getPref,
  setPref,
  getTranslatorSource,
  type PluginPrefsMap,
} from "../../utils/prefs";

const prefix = `${config.prefsPrefix}.`;

/** Finish local configuration before starting any network requests. */
export function initPrefs(): void {
  ztoolkit.log("init some prefs");
  if (addon.data.env === "development") setPref("firstRun", true);
  const firstRun = getPref("firstRun");
  if (firstRun) {
    migratePrefs("extensions.zotero.jasminum.");
    migratePrefs(prefix);
  }

  const savedSource = getPref("translatorSource");
  const sourceInitialized = getPref("translatorSourceInitialized") === true;
  const missingSource =
    (!sourceInitialized &&
      !Services.prefs.prefHasUserValue(`${prefix}translatorSource`)) ||
    typeof savedSource !== "string" ||
    !savedSource.trim();
  const source = getTranslatorSource();
  if (missingSource || savedSource !== source)
    setPref("translatorSource", source);
  if (missingSource) setPref("autoUpdateTranslators", true);
  if (missingSource || savedSource !== source) {
    // A previous empty-source attempt may have incorrectly counted as success.
    setPref("translatorUpdateTime", "0");
  }
  // Gecko may discard user values equal to their defaults. Track the completed
  // repair explicitly so a later auto-update opt-out survives the next startup.
  if (!sourceInitialized) setPref("translatorSourceInitialized", true);
  const updateTime = getPref("translatorUpdateTime");
  if (
    typeof updateTime !== "string" ||
    !/^\d+$/.test(updateTime) ||
    !Number.isSafeInteger(Number(updateTime)) ||
    Number(updateTime) > Date.now()
  )
    setPref("translatorUpdateTime", "0");

  if (!getPref("pdfMatchFolder"))
    setPref(
      "pdfMatchFolder",
      Services.dirsvc.get("DfltDwnld", Ci.nsIFile).path,
    );

  if (firstRun) {
    setPref("firstRun", false);
    if (!Services.prefs.prefHasUserValue(`${prefix}isMainlandChina`)) {
      void isMainlandChina()
        .then((detected) => {
          if (
            addon.data.alive &&
            !Services.prefs.prefHasUserValue(`${prefix}isMainlandChina`)
          )
            setPref("isMainlandChina", detected);
        })
        .catch((error) =>
          ztoolkit.log("Initial region detection failed", error),
        );
    }
  }
}

/** Migrate known legacy user values without deleting current preferences. */
function migratePrefs(oldPrefix: string): void {
  const keys: Record<string, keyof PluginPrefsMap> = {
    firstrun: "firstRun",
    zhnamesplit: "autoSplitName",
    ennamesplit: "splitEnName",
    language: "language",
    autoupdate: "autoUpdateMetadata",
    namepattern: "namePattern",
    namepatternCustom: "namePatternCustom",
    metadataSource: "metadataSource",
    pdfMatchFolder: "pdfMatchFolder",
    autoUpdateTranslators: "autoUpdateTranslators",
    translatorSource: "translatorSource",
  };
  for (const [oldKey, key] of Object.entries(keys)) {
    const oldName = `${oldPrefix}${oldKey}`;
    const newName = `${prefix}${key}`;
    if (oldName === newName || !Services.prefs.prefHasUserValue(oldName))
      continue;
    try {
      const value = Zotero.Prefs.get(oldName, true);
      const current = getPref(key);
      const restoreSource =
        key === "translatorSource" &&
        (typeof current !== "string" || !current.trim()) &&
        typeof value === "string" &&
        !!value.trim();
      if (!Services.prefs.prefHasUserValue(newName) || restoreSource) {
        if (typeof value !== typeof current) continue;
        setPref(key, value as PluginPrefsMap[typeof key]);
        if (key === "translatorSource") setPref("translatorUpdateTime", "0");
      }
      Zotero.Prefs.clear(oldName, true);
    } catch (error) {
      ztoolkit.log(`Unable to migrate preference ${oldName}`, error);
    }
  }
}
