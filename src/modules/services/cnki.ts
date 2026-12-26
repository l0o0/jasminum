import { requestDocument } from "../../utils/http";
import { DocTools, jsonToFormUrlEncoded, text2HTMLDoc } from "../../utils/http";
import { getPref } from "../../utils/prefs";
import { ScraperTask } from "../../utils/task";
import { getCookieInfo } from "../../utils/cookiebox";
import {
  extractCNKIPagesFromCitation,
  getCNKIPagesFromDocument,
  getCNKISupplementaryPages,
} from "./cnkiPages";

/**
 * Create post data for CNKI search.
 * @param searchOption
 * @returns
 */
function createSearchPostOptions(searchOption: SearchOption) {
  let url;
  const headers = {
    Host: "kns.cnki.net",
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:147.0) Gecko/20100101 Firefox/147.0",
    Accept: "*/*",
    "Accept-Language": "zh-CN,en-US;q=0.9,en;q=0.8",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "X-Requested-With": "XMLHttpRequest",
    Origin: "https://kns.cnki.net",
    Referer: `https://kns.cnki.net/kns8s/defaultresult/index?crossids=YSTT4HG0%2CLSTPFY1C%2CJUP3MUPD%2CMPMFIG1A%2CWQ0UVIAA%2CBLZOG7CK%2CPWFIRAGL%2CEMRPGLPA%2CNLBO1Z6R%2CNN3FJMUV&korder=SU&kw=`,
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
  }; // SU may find more results than TI. SU %= | TI %=
  let searchExp: string;
  if (searchOption.title.includes(" ")) {
    // 过滤掉短的主题词，可以避免出现大量无关结果
    const titleParts = searchOption.title
      .split(" ")
      .filter((i) => i.length > 4);
    searchExp =
      "(TI %= " +
      `'${searchOption.title}'` +
      // " OR SU %= " +
      // `${titleParts.join("+")}` +
      // " OR TI %=" + // 保留全部的标题主题题作为标题，排除最后一个，因这个可能是作者
      // titleParts.map((_i) => `'${_i}'`).join(" % ") +
      ")";
  } else {
    searchExp = `TI %= '${searchOption.title}'`;
  }
  if (searchOption.author)
    searchExp = searchExp + ` AND AU='${searchOption.author}'`;
  ztoolkit.log("Search expression: ", searchExp);
  const searchExpAside = searchExp.replace(/'/g, "&#39;");
  let queryJson;

  if (getPref("isMainlandChina")) {
    ztoolkit.log("CNKI in mainland China.");
    url = "https://kns.cnki.net/kns8s/brief/grid";

    queryJson = {
      boolSearch: "true",
      QueryJson: {
        Platform: "",
        Resource: "CROSSDB",
        Classid: "WD0FTY92",
        Products: "",
        QNode: {
          QGroup: [
            {
              Key: "Subject",
              Title: "",
              Logic: 0,
              Items: [
                {
                  Key: "Expert",
                  Title: "",
                  Logic: 0,
                  Field: "EXPERT",
                  Operator: 0,
                  Value: searchExp,
                  Value2: "",
                },
              ],
              ChildItems: [],
            },
            {
              Key: "ControlGroup",
              Title: "",
              Logic: 0,
              Items: [],
              ChildItems: [],
            },
          ],
        },
        ExScope: "1",
        SearchType: 4,
        Rlang: "CHINESE",
        KuaKuCode:
          "YSTT4HG0,LSTPFY1C,JUP3MUPD,MPMFIG1A,WQ0UVIAA,BLZOG7CK,PWFIRAGL,EMRPGLPA,NLBO1Z6R,NN3FJMUV",
        SearchFrom: 1,
      },
      pageNum: "1",
      pageSize: "20",
      sortField: "",
      sortType: "",
      dstyle: "listmode",
      productStr:
        "YSTT4HG0,LSTPFY1C,RMJLXHZ3,JQIRZIYA,JUP3MUPD,1UR4K4HZ,BPBAFJ5S,R79MZMCB,MPMFIG1A,WQ0UVIAA,NB3BWEHK,XVLO76FD,HR1YT1Z9,BLZOG7CK,PWFIRAGL,EMRPGLPA,J708GVCE,ML4DRIDX,NLBO1Z6R,NN3FJMUV,",
      aside: `(${searchExpAside})`,
      searchFrom: "资源范围：总库;++中英文扩展;++时间范围：更新时间：不限;++",
      CurPage: "1",
    };
  } else {
    ztoolkit.log("Using CNKI oversea.");
    url = "https://chn.oversea.cnki.net/kns/Brief/GetGridTableHtml";
    headers.Host = "www.cnki.net";
    headers.Referer = "https://www.cnki.net/kns/defaultresult/index";
    headers.Origin = "https://www.cnki.net";
    headers.Accept = "text/html, */*; q=0.01";
    headers["Accept-Language"] = "zh-CN,zh;q=0.9";

    queryJson = {
      IsSearch: "true",
      QueryJson: {
        Platform: "",
        DBCode: "CFLS",
        KuaKuCode:
          "CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFN",
        QNode: {
          QGroup: [
            {
              Key: "Subject",
              Title: "",
              Logic: 4,
              Items: [
                {
                  Key: "Expert",
                  Title: "",
                  Logic: 0,
                  Name: "",
                  Operate: "",
                  Value: searchExp,
                  ExtendType: 12,
                  ExtendValue: "中英文对照",
                  Value2: "",
                  BlurType: "",
                },
              ],
              ChildItems: [],
            },
            {
              Key: "ControlGroup",
              Title: "",
              Logic: 1,
              Items: [],
              ChildItems: [],
            },
          ],
        },
        ExScope: 1,
        CodeLang: "",
      },
      PageName: "AdvSearch",
      DBCode: "CFLS",
      KuaKuCodes:
        "CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFQ,CDMD,CIPD,CCND,CYFD,CCJD,BDZK,CISD,CJFN",
      CurPage: "1",
      RecordsCntPerPage: "20",
      CurDisplayMode: "listmode",
      CurrSortField: "",
      CurrSortFieldType: "desc",
      IsSentenceSearch: "false",
      Subject: "",
    };
  }
  // ztoolkit.log(queryJson);
  // ztoolkit.log(jsonToFormUrlEncoded(queryJson));
  return {
    url: url,
    data: jsonToFormUrlEncoded(queryJson),
    headers: headers,
  };
}

interface CNKIExportReferences {
  endNote?: string;
  citation?: string;
}

async function getCNKIExportReferences(
  searchResult: ScrapeSearchResult,
  citationCookieId?: number,
): Promise<CNKIExportReferences | null> {
  const headers = {
    Accept: "text/plain, */*; q=0.01",
    "Accept-Language": "zh-CN,en-US;q=0.7,en;q=0.3",
    "Content-Type": "application/x-www-form-urlencoded",
    Host: "kns.cnki.net",
    Origin: "https://www.cnki.net",
    Priority: "u=0",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0",
    Referer: searchResult.url,
  };
  const isMainlandChina = getPref("isMainlandChina");
  if (isMainlandChina) {
    // "1": row's sequence in search result page, defualt 1; "0": index of page in search result pages, defualt 0.
    const platform = "NZKPT";
    const apiUrl = "https://kns.cnki.net/dm8/API/GetExport";
    let responseText: string;
    const exportID =
      searchResult.exportID ||
      (searchResult.dbname && searchResult.filename
        ? `${searchResult.dbname}!${searchResult.filename}!1!0`
        : "");
    if (!exportID) return null;
    const citationOnly = citationCookieId !== undefined;
    const format = citationOnly ? "GBTREFER" : "GBTREFER%2Celearning%2CEndNote";
    const postData = `filename=${exportID}&uniplatform=${platform}&displaymode=${format}`;
    const resp = await Zotero.HTTP.request("POST", apiUrl, {
      body: postData,
      headers: headers,
      // @ts-ignore Not typed
      userContextId:
        citationCookieId ??
        (await addon.data.myCookieSandbox.getCNKIHomeCookieId()),
      timeout: citationOnly ? 5000 : 10000,
      ...(citationOnly ? { errorDelayMax: 0 } : {}),
      successCodes: [200, 403],
    });
    ztoolkit.log(`Endnote reference text from CNKI: ${resp.responseText}`);
    responseText = resp.responseText;
    if (resp.status === 403) {
      // Supplementary pages are optional after the article has been imported.
      if (citationOnly) return null;
      ztoolkit.log(
        "CNKI access forbidden (403). This is likely due to missing or invalid cookies.",
      );
      const respJson = JSON.parse(resp.responseText);

      ztoolkit.log("Retrying CNKI search after updating cookies...");
      headers["Referer"] = respJson.message;
      const resp2 = await Zotero.HTTP.request("POST", apiUrl, {
        headers: headers,
        body: postData,
        // @ts-ignore Not typed
        userContextId: await addon.data.myCookieSandbox.passCaptchaToCookieBox(
          respJson.message,
          "CNKI:Home",
        ),
        timeout: 10000,
        successCodes: [200, 403],
      });
      responseText = resp2.responseText;
    }
    const returnJson = JSON.parse(responseText);
    if (returnJson.code != 1) {
      return null;
    } else {
      const endnoteRef = returnJson.data.find(
        (i: Record<string, string>) => i.key === "EndNote",
      );
      const citationRef = returnJson.data.find(
        (i: Record<string, string>) => i.key === "GBTREFER",
      );
      return {
        endNote: endnoteRef?.value?.[0]?.replace(/<br\s*\/?>/gi, "\n"),
        citation: citationRef?.value?.[0],
      };
    }
  } else {
    ztoolkit.log("CNKI oversea export reference.");
    const apiUrl = "https://chn.oversea.cnki.net/kns/Manage/APIGetExport";
    // TODO: implement oversea export
    return null;
  }
}

async function getSnapshotItem(
  item: Zotero.Item,
): Promise<Zotero.Item | undefined> {
  const regx = new RegExp(
    "/(kns8?s?|kcms2?)/(article/abstract\\?|detail/detail\\.aspx\\?)",
    "i",
  );
  if (item.itemType == "webpage" && regx.test(item.getField("url"))) {
    const attachmentItem = Zotero.Items.get(item.getAttachments()).find(
      (attachment) => {
        return (
          attachment.isSnapshotAttachment() &&
          regx.test(attachment.getField("url"))
        );
      },
    );
    if (attachmentItem === undefined) return undefined;
    const filePath = await attachmentItem.getFilePathAsync();
    if (filePath) return attachmentItem;
  }
  return undefined;
}

export class CNKI implements ScrapeService {
  async search(
    searchOption: SearchOption,
  ): Promise<ScrapeSearchResult[] | null> {
    ztoolkit.log("serch options: ", searchOption);
    const postOption = createSearchPostOptions(searchOption);
    let responseText: string;
    const cookieBoxId = await addon.data.myCookieSandbox.getCNKIHomeCookieId();
    ztoolkit.log("Cookie id in sandbox: ", cookieBoxId);
    ztoolkit.log(addon.taskRunner.runningTask);
    addon.taskRunner.runningTask?.addMsg(
      `CNKI site info: ${getCookieInfo(cookieBoxId, "kns.cnki.net")}`,
    );
    const resp = await Zotero.HTTP.request("POST", postOption.url, {
      headers: postOption.headers,
      body: postOption.data,
      // @ts-ignore Not typed
      userContextId: cookieBoxId,
      timeout: 10000,
      successCodes: [200, 403],
    });
    responseText = resp.responseText;
    if (resp.status === 403) {
      ztoolkit.log(
        "CNKI search access forbidden (403). This is likely due to missing or invalid cookies.",
      );
      const respJson = JSON.parse(resp.responseText);
      ztoolkit.log("Retrying CNKI search after updating cookies...");
      await addon.data.myCookieSandbox.passCaptchaToCookieBox(
        respJson.message,
        "CNKI:Home",
      );
      postOption.headers["Referer"] = respJson.message;
      ztoolkit.log("Refer", postOption.headers);
      const resp2 = await Zotero.HTTP.request("POST", postOption.url, {
        headers: postOption.headers,
        body: postOption.data,
        // @ts-ignore Not typed
        userContextId: await addon.data.myCookieSandbox.getCNKIHomeCookieId(),
        timeout: 10000,
        successCodes: [200, 403],
      });
      ztoolkit.log("CNKI retry search response: ", resp2);
      responseText = resp2.responseText;
    }
    ztoolkit.log("CNKI final search response: ", responseText);
    const searchDoc = text2HTMLDoc(responseText);
    const resultRows = searchDoc.querySelectorAll(
      "table.result-table-list > tbody > tr",
    );
    ztoolkit.log(`CNKI search result: ${resultRows.length}`);
    if (resultRows.length == 0) {
      ztoolkit.log("CNKI no items found.");
      return null;
    } else {
      const resultData = Array.from(resultRows).map((r) => {
        const dt = new DocTools(r as HTMLElement);
        let url = dt.attr("a.fz14", "href")!;
        // Missing host in CNKI oversea.
        if (!url.startsWith("http")) {
          url = "https://chn.oversea.cnki.net" + url;
        }
        const journal = dt.innerText("td.source");
        const title = ` ${dt.innerText("td.seq")} ${dt.innerText("td.data")} ${dt.innerText("td.name a")} ${dt.innerText("td.author").replace(" ", ",")} ${journal} ${dt.innerText("td.date")}`;
        return {
          source: "CNKI",
          title: title,
          articleTitle: dt.innerText("td.name a"),
          journal,
          url: url,
          date: Zotero.Date.strToISO(dt.innerText("td.date")) || "",
          netFirst: dt.innerText("td.name > b.marktip"),
          citation: dt.innerText("td.quote"),
          exportID: dt.attr("td.seq input", "value"),
          dbname: dt.attr("td.operat > [data-dbname]", "data-dbname"),
          filename: dt.attr("td.operat > [data-dbname]", "data-filename"),
        };
      });
      return resultData;
    }
  }

  async translate(
    searchResult: ScrapeSearchResult,
    libraryID: number,
    saveAttachments: false,
  ): Promise<ScrapeTranslateResult> {
    let translatedItems: Zotero.Item[] = [];
    let doc: Document | undefined;
    let references: CNKIExportReferences | null = null;
    let userContextId: number | undefined;
    let isWebTranslated = true;
    try {
      userContextId = await addon.data.myCookieSandbox.getCNKIHomeCookieId();
      doc = await requestDocument(searchResult.url, {
        headers: {
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          Referer: "https://kns.cnki.net/kns8s/AdvSearch",
          "Accept-Language": "zh-CN,en-US;q=0.7,en;q=0.3",
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:147.0) Gecko/20100101 Firefox/147.0",
        },
        // @ts-ignore Not typed
        userContextId,
      });
      ztoolkit.log(`Document title: ${doc.title}`);
      if (doc.title != "知网节超时验证" && doc.title != "captcha") {
        // @ts-ignore - Translate is not typed.
        const translator = new Zotero.Translate.Web();
        const cnkiTranslator = await Zotero.Translators.get(
          "9b2409a0-34b1-480c-a9e0-1bda74eadcd7",
        );
        translator.setTranslator(
          cnkiTranslator || "5c95b67b-41c5-4f55-b71a-48d5d7183063",
        );
        translator.setDocument(doc);
        translatedItems = await translator.translate({
          libraryID: libraryID,
          saveAttachments: saveAttachments,
        });
      } else {
        isWebTranslated = false;
      }
    } catch (e) {
      ztoolkit.log(`CNKI web translation failed: ${e}`);
      addon.taskRunner.runningTask?.addMsg(`CNKI web translation failed: ${e}`);
      isWebTranslated = false;
    }

    // Another translation for CNKI.
    if (isWebTranslated == false) {
      try {
        ztoolkit.log("知网网页出现验证码或其他异常，准备获取其他格式文献信息");
        references = await getCNKIExportReferences(searchResult);
        const refworksText = references?.endNote;
        if (!refworksText) {
          ztoolkit.log("CNKI reference text is null.");
          addon.taskRunner.runningTask?.addMsg("CNKI reference text is null.");
          return { status: "empty", items: [] };
        }
        ztoolkit.log("Formated Refworks text: ", refworksText);
        const translate = new Zotero.Translate.Import();
        translate.setTranslator("7b6b135a-ed39-4d90-8e38-65516671c5bc");
        translate.setString(refworksText);
        translatedItems = await translate.translate({
          libraryID: libraryID,
          saveAttachments: false,
          forceTagType: 1,
        });
      } catch (e) {
        ztoolkit.log(`CNKI refwork translation failed: ${e}`);
        return {
          status: "error",
          error: `CNKI refwork translation failed: ${e}`,
        };
      }
    }
    if (translatedItems.length === 0) {
      return { status: "empty", items: [] };
    }
    if (
      translatedItems.length === 1 &&
      translatedItems[0].itemType === "journalArticle"
    ) {
      const item = translatedItems[0];
      try {
        const current = String(item.getField("pages") || "");
        if (!current.includes("+")) {
          let pages = getCNKISupplementaryPages(
            current,
            doc && getCNKIPagesFromDocument(doc),
          );
          if (!pages) {
            if (!references && userContextId !== undefined)
              references = await getCNKIExportReferences(
                searchResult,
                userContextId,
              );
            pages = getCNKISupplementaryPages(
              current,
              extractCNKIPagesFromCitation(references?.citation || ""),
            );
          }
          if (pages) item.setField("pages", pages);
        }
      } catch (error) {
        ztoolkit.log("Unable to check CNKI supplementary pages", error);
      }
    }
    return { status: "success", items: translatedItems };
  }

  // CNKI webpage item or snapshot item.
  async searchSnapshot(
    task: ScraperTask,
  ): Promise<ScrapeSearchResult[] | null> {
    ztoolkit.log("Start to search for snapshot");
    let webpageItem: Zotero.Item;
    let attachmentItem: Zotero.Item | undefined;
    let searchResults: ScrapeSearchResult[] | null = null;

    if (task.item.isTopLevelItem()) {
      webpageItem = task.item;
      attachmentItem = await getSnapshotItem(task.item);
    } else {
      // Snapshot item must have an valid parent item?
      webpageItem = task.item.parentItem!;
      attachmentItem = task.item;
    }
    // Find snapshot attachment,
    if (attachmentItem) {
      const filePath = (await attachmentItem.getFilePathAsync()) as string;
      // Maybe we can find some usefull data from the snapshot page.
      const doc = text2HTMLDoc(
        (await Zotero.File.getContentsAsync(filePath)) as string,
        attachmentItem.getField("url"),
      );
      const dt = new DocTools(doc);
      // http://x.cnki.net/search/common/testlunbo?dbcode=CJFQ&tablename=CJFDAUTO&filename=ZWBH202405039&filesourcetype=1
      const noteUrl = dt.attr("li[title='记笔记'].btn-note > a", "href");
      // https://aiplus.cnki.net/aiplus/direct?cid=Pe2nFq1PBOM11SpCErZ-LwM1UHjV0uMR_icN4IXwgidjURR2ddM6CTa9OS-R4yps7kfD7g5Wa4sKEufH3KeS74nDa1x0Roidi_RcpyaNH-4!&mimetype=XML
      const aiUrl = dt.attr("li.btn-cnki-ai > a", "href");
      const noteParams = new URLSearchParams(noteUrl.split("?")[1]);
      const aiParams = new URLSearchParams(aiUrl.split("?")[1]);
      searchResults = [
        {
          source: "CNKI",
          title: attachmentItem.getField("title"),
          url: attachmentItem.getField("url"),
          dbcode: noteParams.get("dbcode"),
          dbname: noteParams.get("tablename"),
          filename: noteParams.get("filename"),
          exportID: aiParams.get("cid"),
        },
      ];
      ztoolkit.log("Found searchResult in snapshot page", searchResults[0]);
    }

    // Found nothing in the snapshot page. Use CNKI search.
    if (searchResults === null) {
      const searchOption: SearchOption = {
        title: webpageItem.getField("title").replace(/ - 中国知网$/g, ""),
      };
      searchResults = await this.search(searchOption);
      ztoolkit.log("Found searchResult from CNKI search", searchResults);
    }
    return searchResults || null;
  }
}
