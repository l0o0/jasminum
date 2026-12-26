import { getString } from "../utils/locale";
import { getPref, setPref, getTranslatorSource } from "../utils/prefs";

export async function bestSpeedBaseUrl() {
  const baseUrls = [
    "https://oss.wwang.de/translators_CN",
    "https://www.wieke.cn/translators_CN",
    "https://ftp.zotero-chinese.com/translators_CN",
  ];

  const testUrl = async (
    url: string,
  ): Promise<{ url: string; time: number }> => {
    const startTime = Date.now();
    try {
      await Zotero.HTTP.request("HEAD", `${url}/data/translators.json`, {
        timeout: 5000,
      });
      const time = Date.now() - startTime;
      ztoolkit.log(`${url} response time: ${time}ms`);
      return { url, time };
    } catch (error) {
      ztoolkit.log(`${url} request failed: ${error}`);
      return { url, time: Infinity };
    }
  };

  const results = await Promise.all(baseUrls.map(testUrl));
  const fastest = results.reduce((prev, curr) =>
    curr.time < prev.time ? curr : prev,
  );

  ztoolkit.log(`use fastest base url: ${fastest.url} (${fastest.time}ms)`);
  return fastest.url;
}

/**
 * Get lastUpdated time from translator file
 * @param filename translator filename with extension
 * @returns lastUpdated time or false if failed
 */
export async function getLastUpdatedFromFile(
  filename: string,
): Promise<string | false> {
  const desPath = PathUtils.join(
    Zotero.DataDirectory.dir,
    "translators",
    filename,
  );
  const isFileExist = await IOUtils.exists(desPath);
  if (isFileExist === false) {
    ztoolkit.log(`get lastUpdated from file ${desPath} failed: file not exist`);
    return false;
  }
  try {
    // Assert source is a string in try block
    const source = (await Zotero.File.getContentsAsync(desPath)) as string;
    const infoRe = /^\s*{[\S\s]*?}\s*?[\r\n]/;
    const metaData = JSON.parse(infoRe.exec(source)![0]);
    ztoolkit.log(
      `get lastUpdated from file ${desPath}: ${metaData.lastUpdated}`,
    );
    return metaData.lastUpdated;
  } catch (error) {
    ztoolkit.log(`get lastUpdated from file ${desPath} failed: ${error}`);
    return false;
  }
}

/** Install a missing translator or update a version incompatible with a service. */
export async function ensureTranslator(
  translatorID: string,
  filename: string,
  minimumLastUpdated = "",
) {
  const installed = await Zotero.Translators.get(translatorID);
  if (
    installed &&
    installed.lastUpdated >= minimumLastUpdated &&
    installed.path &&
    (await IOUtils.exists(installed.path))
  )
    return installed;

  try {
    const source = getTranslatorSource();
    const download = (baseURL: string) =>
      Zotero.File.getContentsFromURLAsync(
        `${baseURL.replace(/\/+$/, "")}/${filename}`,
        { noCache: true },
      );
    let code: string;
    try {
      code = await download(source);
    } catch {
      code = await download(await bestSpeedBaseUrl());
    }
    const header = /^\s*{[\S\s]*?}\s*?[\r\n]/.exec(code);
    if (!header) throw new Error("Invalid translator metadata");
    const metadata = JSON.parse(header[0]);
    if (
      metadata.translatorID !== translatorID ||
      !(metadata.translatorType & 4) ||
      typeof metadata.lastUpdated !== "string" ||
      metadata.lastUpdated < minimumLastUpdated
    )
      throw new Error("Unexpected translator or unsupported version");
    await Zotero.Translators.save(metadata, code.slice(header[0].length));
    // @ts-ignore - reinit is not typed.
    await Zotero.Translators.reinit({ fromSchemaUpdate: false });
    const translator = await Zotero.Translators.get(translatorID);
    if (!translator)
      throw new Error("Translator failed to load after updating");
    return translator;
  } catch (error) {
    ztoolkit.log(`Unable to load ${filename}`, error);
    throw new Error(
      getString("book-metadata-translator-unavailable", {
        args: { name: filename.replace(/\.js$/i, "") },
      }),
    );
  }
}

function parseTranslatorMap(contents: string): LastUpdatedMap {
  const data = JSON.parse(contents);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !Object.keys(data).length
  )
    throw new Error("Invalid translator catalog");
  for (const [filename, metadata] of Object.entries(data)) {
    const entry = metadata as LastUpdatedMap[string] | null;
    if (
      !/^[^/\\]+\.js$/i.test(filename) ||
      !entry ||
      typeof entry.label !== "string" ||
      typeof entry.lastUpdated !== "string" ||
      !Number.isFinite(Date.parse(entry.lastUpdated))
    )
      throw new Error(`Invalid translator catalog entry: ${filename}`);
  }
  return data;
}

export async function getLastUpdatedMap(
  refresh = true,
): Promise<LastUpdatedMap> {
  const cachePath = PathUtils.join(
    Zotero.DataDirectory.dir,
    "translators_CN.json",
  );

  if (refresh === false) {
    try {
      if (await IOUtils.exists(cachePath)) {
        const contents = await Zotero.File.getContentsAsync(cachePath, "utf8");
        const data = parseTranslatorMap(contents as string);
        ztoolkit.log(
          `translator data has been loaded from cache: ${cachePath}`,
        );
        return data;
      }
    } catch (error) {
      ztoolkit.log("Invalid translator cache; fetching a fresh catalog", error);
    }
  }
  try {
    const baseUrl = getTranslatorSource();
    const contents = await Zotero.File.getContentsFromURLAsync(
      `${baseUrl}/data/translators.json`,
    );
    ztoolkit.log(`translator data has been loaded from remote: ${baseUrl}`);
    const data = parseTranslatorMap(contents);
    try {
      await Zotero.File.putContentsAsync(cachePath, contents);
    } catch (error) {
      ztoolkit.log("Unable to cache translator catalog", error);
    }
    return data;
  } catch (event) {
    ztoolkit.log(`getTranslatorsData failed: ${event}`);
    return {};
  }
}

async function mendTranslators() {
  // Detect Endnote XML translator, if it's missing, it means the translators are broken, try to reset them.
  // Return False if missing.
  const endNoteTranslator = await Zotero.Translators.get(
    "eb7059a4-35ec-4961-a915-3cf58eb9784b",
  );
  // 727 is the number of translators at the time of writing
  if (
    !getPref("firstRun") &&
    !getPref("translatorsMended") &&
    !endNoteTranslator
  ) {
    ztoolkit.log(
      "jasminum has been installed, and translators seems to be missing, try to reset them",
    );
    const reset = await Zotero.Schema.resetTranslators();
    ztoolkit.log(`reset translators ${reset ? "successfully" : "failed"}`);
    setPref("translatorsMended", true);
  }
}

/**
 * Download outdated translators from the source, with 12 hours interval by default.
 *
 * TODO: Download error when file is read-only in windows.
 * @param force Whether ignore the time interval and force to download
 */
export async function updateTranslators(force = false): Promise<boolean> {
  if (addon.data.translators.updating) {
    ztoolkit.log("translators are updating, skip this update");
    return false;
  }
  try {
    addon.data.translators.updating = true;
    return await _updateTranslators(force);
  } catch (error) {
    return false;
  } finally {
    addon.data.translators.updating = false;
  }
}

async function _updateTranslators(force = false): Promise<boolean> {
  await Zotero.Schema.schemaUpdatePromise;
  await mendTranslators();
  let needUpdate = false;
  const lastUpdateTime = Number(getPref("translatorUpdateTime"));
  const now = Date.now();
  if (
    force ||
    !Number.isSafeInteger(lastUpdateTime) ||
    lastUpdateTime < 0 ||
    lastUpdateTime > now
  ) {
    ztoolkit.log(
      `need to update translators, force: ${force}, lastUpdateTime: ${lastUpdateTime}`,
    );
    needUpdate = true;
  } else {
    if (now - lastUpdateTime > 1000 * 60 * 60 * 12) {
      ztoolkit.log(
        "need to update translators, it has been over 12 hours since the last update",
      );
      needUpdate = true;
    } else {
      ztoolkit.log(
        "no need to update translators, it has been less than 12 hours since the last update",
      );
    }
  }

  if (needUpdate === false) return false;

  const baseUrl = getTranslatorSource();
  const translatorData = await getLastUpdatedMap(needUpdate);
  if (!Object.keys(translatorData).length) {
    ztoolkit.log(
      "Translator update returned no entries; retaining last successful update time",
    );
    return false;
  }
  ztoolkit.log(`update translators from base: ${baseUrl}`);
  const popupWin = new ztoolkit.ProgressWindow(getString("plugin-name"), {
    closeOnClick: true,
    closeTime: -1,
  })
    .createLine({
      text: getString("update-translators-start"),
      type: "default",
      progress: 0,
    })
    .show();
  const progressStep = 100 / Object.keys(translatorData).length;
  let progress = 0;
  let successCounts = 0;
  let skipCounts = 0;
  let failCounts = 0;
  const translatorUpdateTasks = Object.keys(translatorData).map(
    async (filename) => {
      let type = "default",
        text = "";
      const localUpdateTime = await getLastUpdatedFromFile(filename);
      const remoteUpdateTime = translatorData[filename].lastUpdated;
      if (
        localUpdateTime === false ||
        new Date(remoteUpdateTime) > new Date(localUpdateTime)
      ) {
        try {
          const url = `${baseUrl}/${filename}`;
          const code = await Zotero.File.getContentsFromURLAsync(url, {
            noCache: true,
          });
          const desPath = PathUtils.join(
            Zotero.DataDirectory.dir,
            "translators",
            filename,
          );
          await IOUtils.writeUTF8(desPath, code);
          type = "success";
          text = getString("update-successfully", {
            args: { name: filename },
          });
          successCounts += 1;
        } catch (error) {
          type = "fail";
          text = getString("update-failed", {
            args: { name: filename },
          });
          failCounts += 1;
          ztoolkit.log(`update translator ${filename} failed: ${error}`);
        }
      } else {
        skipCounts += 1;
        type = "default";
        text = getString("update-skipped", {
          args: { name: filename },
        });
        ztoolkit.log(`translator ${filename} is already up to date, skipped`);
      }
      progress += progressStep;
      popupWin.changeLine({
        type,
        text,
        progress,
      });
    },
  );
  await Promise.all(translatorUpdateTasks);
  // @ts-ignore Translators is missing
  await Zotero.Translators.reinit({ fromSchemaUpdate: false });
  if (!failCounts) setPref("translatorUpdateTime", now.toString());
  popupWin.changeLine({
    text: getString("update-translators-complete", {
      args: { successCounts, failCounts, skipCounts },
    }),
    type: "default",
    progress: 100,
  });
  popupWin.startCloseTimer(3000);
  ztoolkit.log(
    `translators updated at ${new Date(now)}, success: ${successCounts}, skip: ${skipCounts}, fail: ${failCounts}`,
  );
  return failCounts === 0;
}
