# 17同游 iOS（原生 SwiftUI）

当前源码/手机已安装版本：1.0.31 (32)，2026-12-30 安装；发布记录见 `../docs/dev_docs/mobile-release-management.txt`。以下为 1.0.29 (30) 的说明：底部独立「足迹」页，原生可旋转/缩放地球、城市点亮、全景复位、到访记录面板；「我的」旧入口跳到同一标签。空态可查看合肥/武汉/长沙/北京的临时点亮预览，明确标注不计入真实足迹。2026-11-14 已覆盖安装到 Yucheng 的 iPhone，版本与启动核验通过，并通过 iPhone 镜像检查首屏、复位、表单取消、记录面板、标签切换及四城预览。地球 40 项与原足迹 16 项自动化检查通过；XCTest UI 自动化尚未执行。所需后端沿用 11 月 13 日已上线接口。

上一版 1.0.26 (27) 的能力继续保留：协同行程支持卡片内直接编辑名称、时间、备注，保存反馈、冲突选择及撤销；跨天移动可撤销，一句话生成可编辑草稿并批量确认；投票通知直达、外观切换与逐日投票。

其他能力：行程/记账截图导入；旅行搭子游游：轻点问 AI，长按打开摸摸、出发检查与设置；可换边、减少动态或隐藏，任务状态与真实生成结果同步。攻略分享使用简版逐日计划单，可预览、保存相册和系统分享，长行程分多张。同行邀请支持行程卡、链接复制/系统分享与用户名邀请反馈，并适配深浅色与减少动态。行程大地图 + 可拖动底部面板、景点详情、紧凑时间摘要继续保留。主导航为旅行 / 足迹 / 记账 / 我的；支持 AI 草稿与会话收起恢复。默认联网开启、深度推理关闭，保留用户明确关闭联网的偏好。

原生 iOS 26 App，直接调用线上接口 `https://17tongyou.com/travel/api`，界面使用 SwiftUI + Liquid Glass（`glassEffect`、`.glass` 按钮、自定义四项玻璃底栏），足迹地球使用原生 SceneKit。

| 模块 | 文件 | 内容 |
| --- | --- | --- |
| 登录 | Features/LoginView.swift | 登录 / 邀请码注册，token 存 Keychain |
| 旅行首页 / AI | Features/TravelHomeView.swift、Features/HomeView.swift | 旅行册横滑、新建/导入、目的地灵感、通知；独立 AI 面板、任务回填与历史 |
| 对话 | Features/Chat/* | 800 ms 轮询、思考进度与子任务、候选目的地、登录确认/扫码卡、深度推理提示、Markdown 攻略、参考来源、预算明细、手账海报、转协同行程、图片上传（最多 4 张） |
| 历史 | Features/HistoryView.swift | 搜索、左滑删除 |
| 行程 | Features/Trips/* | 新建、邀请处理、按天切换、地图与当天时间线同屏、地点联动定位、详情隐藏底部主导航、Apple 地图标注与路线（GCJ-02 转 WGS-84）、时间线、一键导航；原生编辑：增删改地点、拖动排序、行程设置、成员邀请、让 AI 改行程（采纳/忽略/撤销）、行程群聊、记账 |
| 记账 | Features/LedgerView.swift | 可选关联行程、独立成员邀请与编辑/只读权限、链接分享/粘贴加入、支出增改删、原币分类与逐日汇总、自选汇总币种、在线最新参考汇率与刷新；原币金额保留 |
| 旧社交代码 | Features/SocialView.swift | 主入口已移除，保留原数据和代码；该文件同时提供通知中心 |
| 我的 | Features/Me/* | 记忆、技能、连接（扫码）、公告、联系客服；管理员：用户管理（角色调整）、邀请码、发布/撤回公告、客服收件箱 |
| 网页兜底 | Web/* | 尚未原生的少数功能可用网页打开，自动带上原生登录状态；下载与 PDF 走系统分享 |

## 构建

```bash
python3 scripts/generate-project.py      # 新增 Swift 文件后重跑
xcodebuild -project Tongyou.xcodeproj -scheme Tongyou -destination 'id=<设备ID>' -allowProvisioningUpdates build
```

最低系统 iOS 26。签名使用个人免费开发者团队，7 天后需要重新安装。图标由 `scripts/render-icon.swift` 按 `frontend/public/favicon.svg` 绘制。

自 1.0.6（7）起：账本网页邀请支持点击“在 App 中打开”，协议为
`tongyou://ledger/join?token=…`。接收后先登录、预览，再由用户确认加入；分享出去仍为
`https://17tongyou.com/travel/?ledger_join=…`，与 Android/Web 互通。
免费个人团队未启用 Associated Domains，因此这里不是 HTTPS 自动 Universal Links。
测试：`xcrun swiftc Tongyou/Core/LedgerDeepLink.swift tests/LedgerDeepLinkTests.swift -o /tmp/tongyou-ios-link-tests && /tmp/tongyou-ios-link-tests`。
冷/热启动及系统确认 UI 测试：`python3 scripts/test-links-ui.py --device <专用模拟器 UDID>`。

## 验证与发布状态

当前发布仍为个人签名安装，未上架 App Store / TestFlight。Android 的 APK 更新清单不用于 iOS。三端分别管理，详见[发布记录](../docs/dev_docs/mobile-release-management.txt)。

2026-11-13：1.0.26 (27) 新增编辑状态逻辑 34 项、原摘要 7 项及通知目标测试通过；Release 严格签名和真机覆盖安装、启动与进程存活核验通过。个人描述文件有效至 2026-11-17 18:57:00 +08:00。真机 UI 测试 Runner 因免费签名 3 App 上限未能安装，未执行 UI 断言，未卸载任何现有应用；交互验收待补齐。测试说明见 `../docs/test_cases/iOS协同行程直接编辑与真机安装-2026-11-13.md`。

2026-10-22 游游首版：1.0.15 (16) Release 签名验证通过，已从 1.0.14 (15) 覆盖安装到连接的 iPhone 17 Pro Max，查询实际版本并成功启动。沿用原团队与包名，未卸载应用；描述文件到期时间为 2026-10-29 09:29:48 +08:00。开发阶段的 Swift 21 项检查及 4 项 UI 测试全部通过，详见 `../docs/test_cases/旅行搭子游游首版-2026-10-22.md`。

```bash
# 在 ios/ 下；选择本机可用的专用模拟器
xcodebuild -project Tongyou.xcodeproj -scheme Tongyou -configuration Debug -destination 'platform=iOS Simulator,id=<模拟器ID>' -only-testing:TongyouUITests/JourneyUITests CODE_SIGNING_ALLOWED=NO test
swiftc Tongyou/Features/Trips/TripModels.swift tests/TripSummaryTests.swift -o /tmp/tongyou-trip-summary-tests
/tmp/tongyou-trip-summary-tests
```

2026-10-22：分享/邀请三项与 JourneyUITests 两项通过；最后的深色小字对比度修正后复跑分享三项通过。摘要解析 14 项、6 张实际 PNG 像素、完整 PDF 多页及末尾内容检查通过；1.0.12 (13) 实机 Release 编译、签名、覆盖安装与启动成功。UI fixture 仅在 DEBUG 且显式测试参数下启用，不连接真实账号。景点图片与事实来自后端已鉴权详情接口；无图保留中性占位。

分享专项：`-only-testing:TongyouUITests/ShareUITests`；测试 App 的 Documents/share-qa 产物可用 `python3 scripts/verify-share-export.py <目录>` 检查。测试与发布详情见 `../docs/test_cases/双端简版分享与邀请动效-2026-10-22.md`。
