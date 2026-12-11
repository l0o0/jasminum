# 元数据设置
pref-group-metadata = 中文元数据抓取设置
label-isMainlandChina = 
  .label = 当前位于中国大陆（不包括中国香港、中国澳门及中国台湾），海外用户请取消勾选
label-autoupdate-metadata = 
  .label = 添加中文PDF/CAJ时自动从知网抓取元数据
label-rename = 
  .label = 根据元数据重命名附件（依赖Attanger或zotmoov插件）
label-filename-pattern = 文件名解析模板
label-namepattern = 文件名解析模板
label-namepattern-auto = 
  .label = 智能识别
  .tooltiptext = 利用茉莉花内置的算法智能识别文件名的作者或标题
label-namepattern-tg = 
  .label = 标题_作者(默认设置)
  .tooltiptext =「标题_第一作者」格式命名文件，如「无人机多余度航空电子系统设计与应用_杨璐.caj」
label-namepattern-t = 
  .label = 标题
  .tooltiptext =「标题」格式命名文件，如「无人机多余度航空电子系统设计与应用.caj」
label-namepattern-info = 文件名识别模板，从下拉菜单中选择对应格式或直接输入
label-namepattern-custom = 
  .label = 自定义
  .tooltiptext = 设置自定义规则，识别文件名中的标题、作者信息用于元数据抓取
label-choose-namepattern =
  .label = 选择模板

label-metadata-source = 元数据抓取来源
label-choose-source =
  .label = 选择数据源
label-metadata-source-pubscholar =
  .label = PubScholar公益学术平台
label-metadata-source-ncpssd =
  .label = 国家哲学社会科学文献中心NCPSSD
label-metadata-source-cnki =
  .label = 中国知网CNKI
label-metadata-source-wanfangdata =
  .label = 万方数据WanfangData
label-metadata-source-yiigle =
  .label = 中华医学期刊Yiigle
label-metadata-source-chinadoi =
  .label = 中文DOI ChinaDOI
metadata-source-desc =
  .tooltiptext = 选择元数据抓取来源，一般情况下不用切换。如果你觉得有些数据源不需要，可以取消勾选。
info-metadata-source-required = 至少要选择一个检索数据源。


namepattern-desc = 
  .tooltiptext = 根据文件名抓取知网元数据，文件名格式设置:
  {"{"}%t{"}"}=标题，{"{"}%g{"}"}=作者，{"{"}%y{"}"}=年份，{"{"}%j{"}"}=其他（例如来源信息）；分隔符依实情指定，可连续使用多个；不用考虑文件后缀名。
  默认使用{"{"}%t{"}"}_{"{"}%g{"}"}，可识别大部分知网下载的文件名格式，包括文件名只包括标题无分隔符号。

# 附件查找设置
pref-group-attachment = 本地附件查找设置
attachment-folder-desc = 
  .tooltiptext = 从下载目录中查找附件，并匹配到缺少附件的条目中。
  此处请设置为浏览器的下载目录，插件就可以批量从下载目录中导入和查询附件。
label-pdf-match-folder = 附件下载文件夹
action-after-import = 附件匹配到条目之后，如何处理原始下载的附件文件：
label-choose-folder =
  .label = 选择文件夹
nothing-label =
  .label = 无须处理
backup-label =
  .label = 备份附件
delete-label =
  .label = 删除附件
action-after-import-desc =
  .tooltiptext = 附件成功匹配到条目之后，您可以选择以下操作：
  1. 无须处理：不做任何操作，下载的附件还在下载目录中；
  2. 备份附件：将原始下载的附件文件备份到指定目录；
  3. 删除附件：删除原始下载的附件文件，该附件已经匹配到条目，保存到Zotero中，可放心删除。

# 转换器设置
pref-group-translators = 中文转换器设置
label-translator-source = 转换器下载源
label-best-speed = 选择最快源
translatorSource-desc =
  .tooltiptext = 选择转换器下载源，一般情况下不用切换。如果您无法下载中文转换器，可选择尝试其他源或点击 选择最快源 按钮。
label-auto-update-translators = 
  .label = 自动更新转换器
label-translators-force-update = 
  .label = 立即更新转换器
label-translators-detail = 转换器详情
label-translators-detail-click = 点击查看

# 大纲书签设置
pref-group-bookmark = 大纲书签设置
label-disableZoteroOutline = 
  .label = 禁用 Zotero 自带的大纲
label-enableBookmark = 
  .label = 启用大纲书签
label-showSelectionPopupActions =
  .label = 在划词弹窗中显示添加书签和大纲按钮
  .tooltiptext = 关闭后仍可通过右键菜单添加书签和大纲。重新划词后生效。
outline-desc = 
  .tooltiptext = 请注意，当您修改大纲或书签时，需要点击保存按钮才会保存到PDF文件中。默认将书签大纲信息与PDF文件分开保存。

# 小工具设置
pref-group-tools = 小工具设置
label-format-citation-title-brackets =
  .label = 按引注层级调整中文题名中的书名号
label-auto-split-name = 
  .label = 导入新条目时自动拆分姓名
label-split-en-name = 
  .label = 拆分/合并姓名时包括英文名
label-language = 手动设置语言
label-tools-info-1 = 💡 
label-tools-info-2 = 提供更丰富的元数据检查功能
label-tools-linter = Linter 插件

# WPS 插件安装
pref-group-wps = WPS Zotero 插件
label-wps = 为 WPS 安装 Zotero 加载项
label-wps-help = 使用帮助
label-install-wps-plugin-click =
  .label = 点击安装

# 其他
pref-group-about = 关于
pref-help = 版本 { $version } 构建于 { $time } ❤️
label-zotero-chinese = Zotero中文社区
label-remote-help = 🌸茉莉花/知网遇到问题，点击右侧按钮：
label-show-remote-help-qr =
  .label = 免费🎁答疑
title-remote-help-qr = 手机淘宝扫描二维码，客服免费排查
pref-group-ai = AI 识别 · OpenAI 兼容接口
llm-config-title = AI 识别
llm-config-description = 配置用于文献识别的 OpenAI 兼容接口。
pref-popup-autosave = 更改自动保存
ai-recognition-description =
    .tooltiptext = 配置 Base URL（通常以 /v1 结尾）、API Key 和支持图片及 JSON Object 输出的模型，并在「配置来源」中勾选「AI 识别」。数据源按列表顺序执行。轮到 AI 且此前没有可靠结果时，将 PDF 前三页发送至此接口识别（需 Zotero 10）。
label-configure-llm =
    .label = 配置接口
label-llm-provider = 接口平台
llm-provider-custom = 自定义（OpenAI 兼容）
llm-provider-magiczotero = MagicZotero
llm-provider-siliconflow = 硅基流动
llm-provider-deepseek = DeepSeek
llm-magiczotero-guide-title = 获取 MagicZotero API Key
llm-magiczotero-guide-install = 在插件商店安装 Garden 插件，并注册账号。
llm-magiczotero-guide-copy = <a data-l10n-name="model-store">打开模型商店</a>，点击 deepseek-v4-flash 模型，在右下角依次选择「查看详情」→「显示配置」，复制 API Key。
llm-magiczotero-guide-paste = 将 API Key 粘贴到下方，然后点击「测试连接」。
llm-magiczotero-store-unavailable = 请先安装或更新 Garden 插件，并启用后重试。
llm-magiczotero-store-failed = 模型商店打开失败，请在 Garden 插件中重试。
label-llm-model = 模型 ID
llm-model-placeholder =
    .placeholder = 填写该平台的模型 ID
label-metadata-source-ai =
    .label = AI 识别（需配置 LLM 接口）
metadata-source-up = 上移
metadata-source-down = 下移
metadata-source-remove = 移除
metadata-source-add = 添加来源
metadata-source-select =
    .aria-label = 选择要添加的数据源
metadata-source-ai-name = AI 识别
metadata-source-unavailable = 暂不可用
metadata-source-order-description =
    .tooltiptext = 按从上到下的顺序抓取，调整后自动保存。精确匹配后停止；AI 仅在此前无可靠结果时执行，识别成功后停止。至少保留一个来源。
metadata-source-configure =
    .label = 配置来源
metadata-source-title = 数据来源
metadata-source-description = 按顺序检索，精确匹配后停止。可用箭头调整优先级。
metadata-source-summary =
    .label = 配置来源 · { $count } 个已启用
    .tooltiptext = { $sources }
metadata-source-enabled = 已启用
metadata-source-other = 其他来源
metadata-source-pubscholar-description = 公益学术平台 · 综合学科
    .title = { metadata-source-pubscholar-description }
metadata-source-ncpssd-description = 国家哲学社会科学文献中心
    .title = { metadata-source-ncpssd-description }
metadata-source-cnki-description = 中国知网 · 中文学术文献
    .title = { metadata-source-cnki-description }
metadata-source-yiigle-description = 中华医学期刊 · 医学文献
    .title = { metadata-source-yiigle-description }
metadata-source-ai-description = 识别 PDF 前三页 · 需配置接口
    .title = { metadata-source-ai-description }
metadata-source-unknown-description = 此来源暂不可用，检索时将跳过
    .title = { metadata-source-unknown-description }
metadata-source-move-up =
    .aria-label = 上移 { $source }
    .title = 上移 { $source }
metadata-source-move-down =
    .aria-label = 下移 { $source }
    .title = 下移 { $source }
metadata-source-minimum = 至少保留一个来源
metadata-source-configured = 已填写接口配置
metadata-source-unconfigured = 未配置接口
metadata-source-all-enabled = 所有可用来源均已启用。
llm-test-button = 测试连接

llm-profile-list = 已保存接口
llm-profile-add = 新增
llm-profile-delete = 删除
llm-profile-name = 配置名称
