# 开发者日志 · CHANGELOG

按版本号记录每次改动的时间点、回溯点文件路径、git commit 信息。
回溯纪律：版本号 + git commit + 开发者日志 + 变更文档（详见各版本 `docs/archive/version/vX-Y-Z.md`）。

## 提交身份

- **2026-12-17**：提交身份由占位身份 `HoloCard Dev <dev@holocard.local>` 改为 GitHub 账号 `Escapeey`（仓库本地配置，邮箱见提交元数据）。
  已经推送的 64 个提交保持原样，不改写历史；本条之后的提交都带该账号。

---

## v0.10.2 — 「空白」素材改成「图片来源」旁边的「默认」按钮（不带图）

- **时间点**：2026-12-15 17:02 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-10-2.md`](version/v0-10-2.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求，把 v0.10.0 加的「空白」从素材缩略图里拿出来，做成「① 图片来源」后面的纯文字按钮「默认」。
  缩略图和槽位下拉回到 8 张；点按钮载入同一张纯黑底图（双卡 A、B 都是它），图片 A 是默认底图时按钮高亮；`?preset=Blank` 仍然有效。
  版本 → v0.10.2（调整）。全量 301 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 | `index.html`、`css/style.css`、`js/app.js` |
| 素材 | `tools/make-blank.mjs`（注释） |
| 测试 | `test/ui_upload.mjs`、`test/capture_site.mjs`、`docs/analysis/test_v0-10-2.log` |
| 说明 | `README.md`、`docs/archive/version/v0-10-2.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `0113a57` | `0113a57557ed4db09dec7f23f2c6a71e40748f63` | fix: v0.10.2 「空白」素材改成「图片来源」旁边的「默认」按钮（不带图） |
| H2 | docs | `a6c4420` | `a6c4420b31be8dd3995cf3cdd27842d9e952d26e` | docs: v0.10.2 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（41 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（179 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-10-2.log`。

---

## v0.10.1 — 彩虹镭射的闪点只在环带里计算，画面不变、每帧约快一倍

- **时间点**：2026-12-15 16:04 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-10-1.md`](version/v0-10-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：闪点用环带亮度当开关，环带外结果必然是 0，却对全卡每个像素都跑两层各 27 格的沃罗诺伊。
  现在 `gate > 0.0` 时才算，环带外直接跳过：画面不变，每帧时间大约减半（18.3–23.8 ms → 8.3–12.4 ms，Intel UHD 630、1022×717）。
  按用户要求不加逐像素回归测试，改前改后各留两张同机位截图供肉眼对比。版本 → v0.10.1（优化）。全量 299 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 着色器 | `js/core.js` |
| 页面 | `js/app.js`、`index.html`（版本号） |
| 留证 | `docs/analysis/shots/spark_{before,after}_{front,yaw012}.jpg`、`docs/analysis/test_v0-10-1.log` |
| 说明 | `README.md`、`docs/archive/version/v0-10-1.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `a181bda` | `a181bda03ad9a9387ffb5ea5bc3a71d63f126168` | perf: v0.10.1 彩虹镭射的闪点只在环带里计算，画面不变、每帧约快一倍 |
| H2 | docs | `af8f9a7` | `af8f9a765cb2bd858e76cbdae5f26a525d3de1f4` | docs: v0.10.1 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（41 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（177 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-10-1.log`。

---

## v0.10.0 — 内置素材「空白」：纯黑底图，排除图片影响只看特效

- **时间点**：2026-12-15 15:13 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-10-0.md`](version/v0-10-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求新增内置素材「空白」：一张 1152×2064 的纯黑底图（`tools/make-blank.mjs` 生成）。
  镭射着色器只取图片的 RGB，黑底让图片对画面贡献为零（实测白底会把镭射冲成一片白），彩虹镭射 / 密集镭射 / 玻璃碎片的形状与颜色原样显示；
  双卡里 A、B 都是空白。版本 → v0.10.0（中版本）。全量 299 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 素材 | `assets/presets/blank.png`、`tools/make-blank.mjs` |
| 页面 | `js/app.js`、`index.html` |
| 测试 | `test/validate.mjs`、`test/ui_upload.mjs`、`test/capture_site.mjs`、`docs/analysis/test_v0-10-0.log` |
| 说明 | `README.md`、`docs/archive/version/v0-10-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `42178a4` | `42178a42e854f1ddb52458ee0ad8a66e75c97fe7` | feat: v0.10.0 内置素材「空白」：纯黑底图，排除图片影响只看特效 |
| H2 | docs | `96d532f` | `96d532fb4e5f2863c26a5f942934712c607f5f79` | docs: v0.10.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（41 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（177 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-10-0.log`。

---

## v0.9.2 — 3D 自动摆动时卡片居中；右键平移只移动卡片整体，旋转轴始终是卡片中心

- **时间点**：2026-12-10 15:58 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-9-2.md`](version/v0-9-2.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户反馈：① 3D 自动摆动时卡片看着偏右 —— 透视下靠近镜头的一侧显得更大，轮廓中心偏向镜头一侧（原来最多偏 14 像素），
  现在把轮廓校正到画面正中（≤ 1 像素）；② 右键平移不再移动相机，而是把整张卡片（连同特效）在屏幕上平移，
  旋转轴始终是卡片中心，特效不随平移变化。版本 → v0.9.2（bugfix）。全量 296 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 3D | `js/view3d.js` |
| 页面 | `index.html`、`js/app.js`（版本号） |
| 测试 | `test/gif_export.mjs`、`test/capture_site.mjs`、`docs/analysis/test_v0-9-2.log` |
| 说明 | `README.md`、`docs/archive/version/v0-9-2.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `8bb7106` | `8bb7106a8546926495dea4b32383205ba1f11c93` | fix: v0.9.2 3D 自动摆动时卡片居中；右键平移只移动卡片整体，旋转轴始终是卡片中心 |
| H2 | docs | `b611cf6` | `b611cf6f0a2ad850ca6a894a522cfa8662a20bd8` | docs: v0.9.2 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（175 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-9-2.log`。

---

## v0.9.1 — 2D 自动摆动幅度加大

- **时间点**：2026-12-10 15:17 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-9-1.md`](version/v0-9-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户反馈，2D 自动摆动幅度由 yaw ±0.10 / pitch ±0.06 加大到 yaw ±0.25 / pitch ±0.10，环带会从左下角扫过卡面中间到右上角；
  中心仍是正视。版本 → v0.9.1（bugfix）。全量 291 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 交互 / 页面 | `js/app.js`、`index.html` |
| 测试 | `test/preview_angle.mjs`、`test/mobile.mjs`、`docs/analysis/test_v0-9-1.log` |
| 说明 | `README.md`、`docs/archive/version/v0-9-1.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `e84ff08` | `e84ff086a4d75e28be615fb62dc2f8472db5034e` | fix: v0.9.1 2D 自动摆动幅度加大（yaw ±0.25、pitch ±0.10） |
| H2 | docs | `f8c8fcd` | `f8c8fcd3726f3140f8847aa44cb12769260acd5a` | docs: v0.9.1 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（170 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-9-1.log`。

---

## v0.9.0 — 默认正视（环带在卡面中间）、固定视角下拖动并停在最后位置、3D 改自动摆动

- **时间点**：2026-12-10 15:02 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-9-0.md`](version/v0-9-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求：默认视角改回正视（镭射环带在卡面中间）；自动摆动锁定不能手动控制，只有「固定视角」下可以按住左键拖动，松手后停在最后的位置；
  全息卡片面板补上「视角」开关；3D 去掉自动旋转，改为「自动摆动」（与导出 GIF 的左右摆动同一个动作）。版本 → v0.9.0（中版本）。全量 291 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 | `index.html` |
| 交互 / 3D | `js/app.js`、`js/view3d.js` |
| 测试 | `test/preview_angle.mjs`、`test/mobile.mjs`、`test/capture_site.mjs`、`test/model_render.mjs`、`docs/analysis/test_v0-9-0.log` |
| 说明 | `README.md`、`docs/archive/version/v0-9-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `62a916e` | `62a916edf197cca56be950b35ede92e307a75421` | feat: v0.9.0 默认正视（环带在卡面中间）、固定视角下拖动并停在最后位置、3D 改自动摆动 |
| H2 | docs | `774f5f2` | `774f5f26cf3b2429c314b2a53daca100146c69f7` | docs: v0.9.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（170 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-9-0.log`。

---

## v0.8.1 — 素材缩略图顶部对齐，露出主体头部

- **时间点**：2026-12-10 14:45 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-8-1.md`](version/v0-8-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求（参考 HoloSticker），内置素材缩略图从居中裁切改为顶部对齐，竖幅卡面放进方形缩略图时保留主体头部；
  主体偏下的哈基米用 `thumbPos: "50% 65%"` 单独取景。版本 → v0.8.1（bugfix）。全量 290 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 / 样式 | `index.html`、`css/style.css` |
| 交互 | `js/app.js` |
| 测试 | `test/capture_site.mjs`、`docs/analysis/test_v0-8-1.log` |
| 说明 | `README.md`、`docs/archive/version/v0-8-1.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `9954f31` | `9954f31ff2c07f035634e939e431d56e9c20948b` | fix: v0.8.1 素材缩略图顶部对齐，露出主体头部（参考 HoloSticker） |
| H2 | docs | `727516b` | `727516be75e9d14eb8b856b4d4e7f8b8cc3a7313` | docs: v0.8.1 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（169 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-8-1.log`。

---

## v0.8.0 — 2D 视角改为两个选项，两种模式下都可以按住左键拖动

- **时间点**：2026-12-10 14:35 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-8-0.md`](version/v0-8-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：用户反馈「自动摆动」时鼠标一悬停卡片就跟着鼠标走。2D「视角」从三个选项改为两个（自动摆动 / 固定视角），
  悬停不再影响；两种模式下都可以在预览区按住左键（或手指）拖动，卡片跟着指针走，松手后回到该模式的基准。版本 → v0.8.0（中版本）。全量 289 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 / 样式 | `index.html`、`css/style.css` |
| 交互 | `js/app.js` |
| 测试 | `test/preview_angle.mjs`、`test/mobile.mjs`、`docs/analysis/test_v0-8-0.log` |
| 说明 | `README.md`、`docs/archive/version/v0-8-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `29358dc` | `29358dc8f73fface962a2042a0ec4d04d8a9199d` | feat: v0.8.0 2D 视角改为两个选项，两种模式下都可以按住左键拖动 |
| H2 | docs | `8529371` | `852937145b3a3b96fd3aa86de95b225e18c7d058` | docs: v0.8.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（168 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-8-0.log`。

---

## v0.7.1 — 双卡 / 单卡选的镭射效果不再影响全息卡片的显示

- **时间点**：2026-12-10 10:54 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-7-1.md`](version/v0-7-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：用户反馈双卡 / 单卡用的特效会影响全息卡片的显示。根因：最终合成那一步按「镭射效果」选视图变换（彩虹镭射 Standard、密集 / 玻璃碎片 AgX），
  全息卡片也走同一个函数。现在全息卡片固定走 Standard，与镭射大类里选了什么无关。版本 → v0.7.1（bugfix）。全量 287 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 渲染 | `js/render.js` |
| 页面 | `index.html`、`js/app.js`（版本号） |
| 测试 | `test/model_render.mjs`、`docs/analysis/test_v0-7-1.log` |
| 说明 | `README.md`、`docs/archive/version/v0-7-1.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `af1ab5d` | `af1ab5dde759e734b0a49c48506135204a53932d` | fix: v0.7.1 双卡 / 单卡选的镭射效果不再影响全息卡片的显示 |
| H2 | docs | `4ee77d1` | `4ee77d17fa25bd024cf5c44a28003c0917da5454` | docs: v0.7.1 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（166 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-7-1.log`。

---

## v0.7.0 — 「导出 GIF」移到「下载 PNG」旁边，弹窗实时预览

- **时间点**：2026-12-10 10:38 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-7-0.md`](version/v0-7-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求（参考 HoloSticker），「导出 GIF」从 3D 工具条移到输出区右上角、和「下载 PNG」并排同样式；
  弹窗改为居中模态：上方预览区实时循环播放所选动作，下方两列选项，导出时显示进度，完成后预览区换成成品并给出「保存 GIF」链接；
  导出不依赖 3D 视图（对话框里另起一份渲染器）。版本 → v0.7.0（中版本）。全量 285 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 / 样式 | `index.html`、`css/style.css` |
| 交互 / 编码器 / 3D | `js/app.js`、`js/gif.js`、`js/view3d.js` |
| 测试 | `test/gif_export.mjs`、`docs/analysis/test_v0-7-0.log` |
| 说明 | `README.md`、`docs/archive/version/v0-7-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `0c2c524` | `0c2c524dcc4c617c088ee2e9e077076fbcaa83aa` | feat: v0.7.0 「导出 GIF」移到「下载 PNG」旁边，弹窗实时预览（参考 HoloSticker） |
| H2 | docs | `1ca9f96` | `1ca9f9683abc0ff097040067f5c845467ab499b4` | docs: v0.7.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（164 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-7-0.log`。

---

## v0.6.0 — 3D 模式导出 GIF（左右摆动 / 自动旋转）

- **时间点**：2026-12-10 10:13 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-6-0.md`](version/v0-6-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求，3D 工具条加「导出 GIF」：对话框选动作（左右摆动 / 自动旋转）、背景（深灰 / 浅色 / 透明）、尺寸（360×640 / 540×960 / 720×1280）、
  帧率（12 / 15 / 20）、时长（2 / 3 / 4 秒），显示进度，导出循环播放的 GIF。编码器 `js/gif.js` 为本项目自写（GIF89a，中位切分调色板 + k-means 精修 + LZW + 有序抖动），零依赖。
  版本 → v0.6.0（中版本）。全量 281 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 编码器 / 3D | `js/gif.js`、`js/view3d.js` |
| 页面 / 交互 | `index.html`、`css/style.css`、`js/app.js` |
| 测试 | `test/gif.test.mjs`、`test/gif_export.mjs`、`test/giflib.mjs`、`docs/analysis/test_v0-6-0.log` |
| 说明 | `README.md`、`docs/archive/version/v0-6-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `4a72848` | `4a72848064c8607d8de41f4aa797ec8b327504d2` | feat: v0.6.0 3D 模式导出 GIF（左右摆动 / 自动旋转） |
| H2 | docs | `e666c13` | `e666c134e364420b93cde5e007dceebab4256958` | docs: v0.6.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；`node test/gif.test.mjs` → ALL PASS（8 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs test/gif_export.mjs` → 全部 ALL PASS（160 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-6-0.log`。

---

## v0.5.0 — 顶栏返回主页按钮 + 修复 3D 视图下全息卡片特效丢失

- **时间点**：2026-12-10 09:49 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-5-0.md`](version/v0-5-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求（README 上库之后），顶栏左上角加「返回主页」图标按钮（相对路径 `../`，回到工具导航页）；
  修复从 2D 切到 3D 时全息卡片特效消失的问题 —— 3D 渲染器是另起的一份，进 3D 与切回全息卡片时都同步当前特效参数。
  版本 → v0.5.0（中版本）。全量 262 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 / 样式 | `index.html`、`css/style.css` |
| 交互 | `js/app.js` |
| 测试 | `test/model_render.mjs`、`docs/analysis/test_v0-5-0.log` |
| 说明 | `README.md`、`docs/archive/version/v0-5-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `922b2e8` | `922b2e83d9cab60604a3dea70e91f7f357f0720d` | feat: v0.5.0 顶栏返回主页按钮 + 修复 3D 视图下全息卡片特效丢失 |
| H2 | docs | `8434b26` | `8434b2653a53aa4ef5fb469917cb7b8ae64f7117` | docs: v0.5.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs` → 全部 ALL PASS（149 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-5-0.log`。

---

## v0.4.1 — README 改写为「技术货架说明」（PerlerBeads 格式）

- **时间点**：2026-12-10 09:42 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-4-1.md`](version/v0-4-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求，参考 PerlerBeads 的技术货架说明，把 README 整篇改写为「一句话介绍 + 九节」（这是什么 / 在线体验 / 三步上手 / 动手任务 / 实现原理 / 设计工作流 / 常见问题 / 技术附录 / 后续规划）。
  原 README 的运行、使用、流水线、验证、目录、回溯、许可内容全部折进九节。只改文档，页面代码零改动，页面版本仍是 v0.4.0。版本 → v0.4.1（文档）。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 说明 | `README.md`、`docs/archive/version/v0-4-1.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | docs | `fe2379f` | `fe2379ffbe9b98238bc74cd3861dd9e16e3e1077` | docs: v0.4.1 README 改写为技术货架说明（PerlerBeads 格式） |
| H2 | docs | `8b6caba` | `8b6cabaae7b332661cd6d5d96470700876ceac49` | docs: v0.4.1 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：纯文档改动，测试未重跑；上一版 259 项全过的日志 `docs/analysis/test_v0-4-0.log` 仍然有效。

---

## v0.4.0 — 预览「露脸」角度、手机布局与全屏预览、GitHub Pages 部署

- **时间点**：2026-12-09 18:14 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-4-0.md`](version/v0-4-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求，双卡 / 单卡预览的默认角度改为「角色露出」的角度（正视时镭射环带正压在角色身上、双卡被切成 A/B 两半）；
  窄屏改单列、预览吸顶、触摸拖动倾斜、新增「全屏」预览；新增 GitHub Actions 工作流，push `main` 后发布到 GitHub Pages（escapeey.cn/HoloCard/），
  工具导航页源码副本加上「镭射卡生成器」入口。版本 → v0.4.0（中版本）。全量 259 项全过。部署需用户 push 并在仓库里启用 Pages 后才生效。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 / 样式 | `index.html`、`css/style.css` |
| 交互 / 3D | `js/app.js`、`js/view3d.js` |
| 部署 | `.github/workflows/pages.yml`、`docs/deploy/site-root-index.html` |
| 测试 | `test/preview_angle.mjs`、`test/mobile.mjs`、`test/with-browser.mjs`、`docs/analysis/test_v0-4-0.log`、`docs/analysis/shots/site_mobile*.png` |
| 说明 | `README.md`、`docs/archive/version/v0-4-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `a9f2fef` | `a9f2fef082964639496ad2416555192707179591` | feat: v0.4.0 预览「露脸」角度、手机布局与全屏预览、GitHub Pages 部署 |
| H2 | docs | `89d9b2f` | `89d9b2fd248301065cda92ed17aa48896a5db367` | docs: v0.4.0 变更文档 + 开发者日志（六回溯点齐全） |
| H4 | docs | 本条记录所在提交 | — | docs: v0.4.0 补充部署产物自检结果（按工作流的文件清单放到 `/HoloCard/` 子路径下实际加载通过） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs` → 全部 ALL PASS（146 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-4-0.log`。

---

## v0.3.0 — 全息卡片：改名、预装模型、叠加特效（描金边）与视差 / 特效滑杆

- **时间点**：2026-12-09 17:46 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-3-0.md`](version/v0-3-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求，「全息模型」改名「全息卡片」；新增预装模型（示例水晶 / 超级蒂安希，页面直接读 `model.json` + `card.glb` + 图层）；
  全息卡片可叠加特效 —— 经典镭射 / 粉钻 / 翡翠极光 / 古金（参数取自 holo-card-studio 的 `effect.json`）与自写的冰晶 / 星云；
  线描图只作特效输入，光带扫到主体时轮廓发亮（描金边）；新增特效与视差滑杆（默认描金边 1.8、扫光 1.2、主体深度 0.5）；
  3D 自动旋转改为按真实时间走、图层加 mipmap、没有内容时收起 3D 画布。版本 → v0.3.0（中版本）。全量 240 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 特效 / 渲染 | `js/modelfx.js`、`js/render.js`、`js/view3d.js`、`js/app.js`、`index.html`、`css/style.css` |
| 流水线 / 预装模型 | `pipeline/core.mjs`、`pipeline/build.mjs`、`pipeline/sample.mjs`、`tools/build-prebuilt.mjs`、`assets/models/`、`assets/model-sample/` |
| 测试 | `test/model_render.mjs`、`test/pipeline.test.mjs`、`test/ui_upload.mjs`、`test/with-browser.mjs`、`docs/analysis/test_v0-3-0.log`、`docs/analysis/shots/model_*.png` |
| 说明 | `README.md`、`docs/archive/version/v0-3-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `fe64045` | `fe640452b69eaab15a8671497dad6cff9e987089` | feat: v0.3.0 全息卡片：改名、预装模型、叠加特效（描金边）与视差 / 特效滑杆 |
| H2 | docs | `c9d037e` | `c9d037eceeffb3017a6e92834ad5ef8209d5ab37` | docs: v0.3.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（73 项）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs` → 全部 ALL PASS（127 项，真实 GPU）。
> 完整日志见 `docs/analysis/test_v0-3-0.log`。

---

## v0.2.0 — 全息模型：四张图 → 分层景深卡模型（独立流水线 + 第三大类页签）

- **时间点**：2026-12-09 15:55 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-2-0.md`](version/v0-2-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户「这个新的全息模型，和双卡切换，单卡镭射并列」及规格，借鉴 holo-card-studio「全息卡模型」的构建方案（只读参考），
  新增独立流水线：四张图（背景 / 文字 / 主体 / 线描图）+ 最小清单 → `card.glb` + `layers/*.png` + `model.json`。
  不含特效、演示页面、Blender 阶段。景深来自渲染时按视角的 UV 偏移（2.5D 视差），几何定义在卡空间，GLB 由代码直接写二进制。
  尺寸不一致 / 主体是假抠图 / 线描图不是白底墨线 → 构建报错，不产出坏卡。页面新增「全息模型」大类：浏览器内构建、最小渲染验证、下载模型。
  版本 → v0.2.0（中版本：新功能）。全量 217 项全过。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 流水线 | `pipeline/core.mjs`、`pipeline/build.mjs`、`pipeline/png.mjs`、`pipeline/sample.mjs`、`tools/make-model-sample.mjs`、`assets/model-sample/` |
| 页面 | `index.html`（大类切换、图层 / 模型面板、版本徽章 / 页脚）、`css/style.css` |
| 渲染 / 交互 | `js/render.js`、`js/app.js`、`js/view3d.js` |
| 测试 | `test/pipeline.test.mjs`、`test/model_render.mjs`、`docs/analysis/test_v0-2-0.log`、`docs/analysis/shots/model_*.png`、`docs/analysis/shots/site_model.png` |
| 说明 | `README.md`、`docs/archive/version/v0-2-0.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `66763e0` | `66763e0ac8c9ffa4cdc40416d58422b1a5b95380` | feat: v0.2.0 全息模型流水线（四张图 → card.glb + layers + model.json）与第三大类页签 |
| H2 | docs | `464263c` | `464263c422449c296e3ac428aa11f77424b77691` | docs: v0.2.0 变更文档 + 开发者日志（六回溯点齐全） |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/pipeline.test.mjs` → ALL PASS（68 项，含与参考仓库 mega-diancie 的只读对照）；
> `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs` → 全部 ALL PASS（109 项）。
> 完整日志见 `docs/analysis/test_v0-2-0.log`。

---

## v0.1.3 — 效果显示名「双面闪卡」改为「彩虹镭射」

- **时间点**：2026-12-09 14:45 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-1-3.md`](version/v0-1-3.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户「把镭射效果中的双面闪卡名称改为彩虹镭射」。效果下拉选项与统计胶囊的显示名改为「彩虹镭射」；
  内部 id `twin`、源工程 `双面闪卡.blend`、历史文档保持原样。着色器与渲染零改动。版本 → v0.1.3（bugfix：显示名）。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 | `index.html`（效果选项、版本徽章 / 页脚） |
| 算法/交互 | `js/core.js`（`EFFECTS.twin.name`）、`js/app.js`（`VERSION`） |
| 测试 | `test/capture_site.mjs`、`test/ui_upload.mjs`、`docs/analysis/test_v0-1-3.log` |
| 说明 | `README.md`、`docs/archive/version/v0-1-3.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `b7ee46c` | `b7ee46c98cebd4ec4b9072584eb02578716beaef` | fix: v0.1.3 效果显示名「双面闪卡」改为「彩虹镭射」 |
| H2 | docs | `3a4c77a` | `3a4c77a5bfb7b573297ecabf12638ac581a87a9e` | docs: v0.1.3 变更文档 + 开发者日志（六回溯点齐全） |
| H3 | bookkeeping | 本条记录所在提交 | — | chore: 在 CHANGELOG 回填 v0.1.3 的 H2 哈希，闭合回溯链 |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs` → 全部 ALL PASS（83 项），合计 123 项。完整日志见 `docs/analysis/test_v0-1-3.log`。
> 新断言：下拉选项文字「彩虹镭射」、统计胶囊「效果 彩虹镭射」、版本徽章 v0.1.3。

---

## v0.1.2 — 页脚署名 Veyr + 页面去掉 blend 字样与效果介绍

- **时间点**：2026-12-09 14:30 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-1-2.md`](version/v0-1-2.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户「改成 Veyr，还有，页面上不要出现blend字样，效果参数下不要介绍」。
  页脚 → 「开发者:Veyr」；效果选项只留名称、删除效果下拉下方的介绍（`#effectInfo`）、各参数提示改成面向用户的说法（页面可见文字里 `blend` / `Blender` 都不再出现）。
  渲染与算法零改动。版本 → v0.1.2（bugfix：文案）。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 | `index.html`（页脚、效果选项、提示文案、删除 `#effectInfo`、版本徽章） |
| 交互 | `js/app.js`（删除 `#effectInfo` 写入、发光强度提示、`VERSION`） |
| 测试 | `test/capture_site.mjs`（页脚 / 无 blend 字样 / 无效果介绍）、`docs/analysis/test_v0-1-2.log` |
| 留证 | `docs/analysis/shots/site_*.png` |
| 说明 | `README.md`、`docs/archive/version/v0-1-2.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `225a755` | `225a7552e22e5706c59d50b10aef99d835211982` | fix: v0.1.2 页脚署名 Veyr + 页面去掉 blend 字样与效果介绍 |
| H2 | docs | `9ef095c` | `9ef095c8149a6113679779cf8c5eed80ecf3fb37` | docs: v0.1.2 变更文档 + 开发者日志（六回溯点齐全） |
| H3 | bookkeeping | 本条记录所在提交 | — | chore: 在 CHANGELOG 回填 v0.1.2 的 H2 哈希，闭合回溯链 |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs` → 全部 ALL PASS（83 项），合计 123 项。完整日志见 `docs/analysis/test_v0-1-2.log`。
> 新断言：页脚「开发者:Veyr」；页面可见文字不含 blend；效果参数下没有介绍文字。

---

## v0.1.1 — 玻璃碎片底图提亮 + 「底图亮度」滑杆

- **时间点**：2026-12-09 14:25 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-1-1.md`](version/v0-1-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：针对用户「感觉玻璃碎片效果背景图有点太暗了」。根因是 .blend 里图片是金属底色（Metallic 1）配均匀暗世界，亮度只有约 0.04。
  给图片加一个直接的环境光项 `uBase`（默认 0.5，四档实拍对比后选定；拖到 0 即 .blend 原样），并在「发光强度」下方新增「底图亮度」滑杆（0–2）。
  完整管线对照用 `base=0` 保持与 Blender 参考图可比。版本 → v0.1.1（bugfix：观感修正）。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面 | `index.html`（「底图亮度」滑杆、版本徽章 / 页脚） |
| 算法 | `js/core.js`（`EFFECTS.glass.base`、`uBase`） |
| 渲染/交互 | `js/render.js`（`uBase`）、`js/app.js`（`state.base`、滑杆、URL 参数 `base`、版本号） |
| 测试 | `test/validate.mjs`、`test/capture_truth.mjs`、`test/ui_upload.mjs`、`test/capture_site.mjs`、`docs/analysis/test_v0-1-1.log` |
| 留证 | `docs/analysis/shots/site_2d_single_glass_light.png` |
| 说明 | `README.md`、`docs/archive/version/v0-1-1.md`、`docs/archive/CHANGELOG.md` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `a655e12` | `a655e121e03f74f6b255d4ff9f23b3eaff90b254` | fix: v0.1.1 玻璃碎片底图提亮 + 底图亮度滑杆 |
| H2 | docs | `5a18dee` | `5a18dee0e4bf2e6ab3ab0fe70e9346ccd48e3246` | docs: v0.1.1 变更文档 + 开发者日志（六回溯点齐全） |
| H3 | bookkeeping | 本条记录所在提交 | — | chore: 在 CHANGELOG 回填 v0.1.1 的 H2 哈希，闭合回溯链 |

> 验证结论：`node test/validate.mjs` → ALL PASS（40 项）；`node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs` → 全部 ALL PASS（81 项），合计 121 项。完整日志见 `docs/analysis/test_v0-1-1.log`。
> 玻璃碎片完整管线对照（`base=0`）4.474 / 1.151，与 v0.1.0 一致；底图亮度 0 → 0.5 画面均值 56.9 → 79.1。

---

## v0.1.0 — 效果大类切换（双卡 / 单卡）+ 玻璃碎片镭射 + 双卡环带驱动换图

- **时间点**：2026-12-09 13:30 (+0800)
- **变更文档（回溯点）**：[`docs/archive/version/v0-1-0.md`](version/v0-1-0.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户「分为两种大类：双卡切换 / 单卡的各种镭射效果……单卡效果也要包含之前的两个镭射效果，再加 `玻璃碎片镭射.blend`」
  与「让换图的分界线直接长在镭射环带上：环带扫到哪儿，图就在哪儿换」两条要求。
  左栏顶部新增大类开关与单卡工作区（单槽位、点击素材只载入图片、效果多出玻璃碎片）；逐节点移植 `玻璃碎片镭射.blend`
  （4D 沃罗诺伊碎片 + 迷幻纹理自发光 + 混合着色器 + Simple Star → Bloom + AgX）；双卡 A/B 遮罩改为与镭射色带共用相位（环带内从 A 过渡到 B），
  .blend 原版反射遮罩保留给真值/探针与 `mask=1`。顺带修复自动化机位 `yaw`/`pitch` 不生效。
  版本 → v0.1.0（中版本：新功能）。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面/样式 | `index.html`（大类开关、槽位 id、效果选项）、`css/style.css`（`.mode-switch`、`.slots.single`） |
| 算法 | `js/core.js`（`EFFECTS.glass`、4D 沃罗诺伊 / 迷幻纹理 / HSV / EnvBRDF、环带遮罩、`uMaskMode`） |
| 渲染/交互 | `js/render.js`（`uMaskMode`）、`js/app.js`（`mode`、`setMode`、效果选项、发光量程、`mask` 参数、fixed 机位修复） |
| 测试 | `test/validate.mjs`、`test/capture_truth.mjs`、`test/capture_probes.mjs`、`test/capture_bandflip.mjs`（新增）、`test/ui_upload.mjs`、`test/capture_site.mjs`、`docs/analysis/test_v0-1-0.log` |
| 分析/真值 | `docs/analysis/render_truth.py`、`dump_玻璃碎片镭射.txt`、`truth_玻璃碎片镭射*.png`、`reference_玻璃碎片镭射*.png`、`probe_玻璃碎片镭射*.json`、`shots/site_*single*.png`、`shots/bandflip_*.png` |
| 说明 | `README.md`、`docs/archive/version/v0-1-0.md`、`docs/archive/CHANGELOG.md` |
| 原始工程 | `玻璃碎片镭射.blend` |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `ba592b6` | `ba592b6af0be8aa940fd721873635d9084d41bb7` | feat: v0.1.0 效果大类切换（双卡 / 单卡）+ 玻璃碎片镭射 + 双卡环带驱动换图 |
| H2 | docs | `9c45eca` | `9c45eca5a7124beedfa24cdfc48539fa288e0fb8` | docs: v0.1.0 变更文档 + 开发者日志（六回溯点齐全） |
| H3 | bookkeeping | 本条记录所在提交 | — | chore: 在 CHANGELOG 回填 v0.1.0 的 H2 哈希，闭合回溯链 |

> 验证结论：`node test/validate.mjs` → ALL PASS（39 项）；`node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs` → 全部 ALL PASS（79 项），合计 118 项。完整日志见 `docs/analysis/test_v0-1-0.log`。
> 逐像素对照（正面正交 / 默认透视，mean|Δ| 每 255）：双面闪卡 真值 0.455 / 0.236、完整 1.215 / 0.909；密集镭射 真值 4.313 / 0.209、完整 5.693 / 0.509；玻璃碎片 真值 1.454 / 0.421、完整 4.474 / 1.151。
> 环带驱动换图：15 视角 × 69 万像素，过渡像素的相位全部落在环带区间内（违规 0）；单卡图不随视角换。

---

## v0.0.1 — 镭射卡生成器（双面闪卡 / 密集镭射：节点图 + 合成器 + 视图变换移植）

- **时间点**：2026-12-09 12:10 (+0800)（分析与骨架始于 2026-12-08 17:39，前一会话在拉取 Blender 源码时中断，本会话由「继续」接手）
- **变更文档（回溯点）**：[`docs/archive/version/v0-0-1.md`](version/v0-0-1.md)
  - 含：改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点
- **改动摘要**：按用户要求「做一个网页，参考 PerlerBeads 的做法，风格和页面结构保持一致（同一系列），生成镭射卡片；生成方法来自当前路径下两个 .blend，
  重点研究 shader graph 和合成器；图片两种来源（用户输入 + 内置 `assets/贴纸`）；遵循回溯纪律」。
  纯前端零依赖：WebGL2 逐节点移植两个材质（图片组遮罩 / 镭射环带 / 高光闪点 / 映射与渐变 / 沃罗诺伊 / 混合）与两个合成器（眩光 Simple Star → Bloom、Streaks），
  视图变换（Standard / Blender 5.2 AgX 查找表），2D 预览与 3D 自由视角共用一套渲染器；页面结构与奶油乳胶主题复制自 PerlerBeads。
  用 Blender 渲染的节点图真值 / 完整管线参考图做逐像素对照，并用节点探针做逐节点对照（88 项全过）。
  版本 → v0.0.1（首个版本）。

### 回溯点文件路径

| 类别 | 路径 |
|---|---|
| 页面/文案 | `index.html`（① 图片来源 / ② 参数 / 预览 / 页脚；引入 `js/agx_lut.js`） |
| 样式 | `css/style.css`（自 PerlerBeads 复制）+ 末尾「HoloCard 扩展」（素材角标 A/B、槽位内选择） |
| 算法/着色器 | `js/core.js`（节点图参数 + GLSL 生成 + Simple Star 冲激响应）、`js/agx_lut.js`（AgX 查找表，脚本导出） |
| 渲染 | `js/render.js`（WebGL2 渲染器）、`js/view3d.js`（3D 自由视角）、`js/app.js`（交互、URL 参数、测试钩子） |
| 工具 | `tools/serve.mjs`（自 PerlerBeads 复制）、`tools/pngcrop.mjs`（PNG 裁剪放大，分析用） |
| 测试 | `test/validate.mjs`、`test/smoke.mjs`、`test/capture_truth.mjs`、`test/capture_probes.mjs`、`test/ui_upload.mjs`、`test/capture_site.mjs`、`test/cdp.mjs`、`test/with-browser.mjs` |
| 分析/真值 | `docs/analysis/dump_blend.py`、`dump_voronoi.py`、`render_reference.py`、`render_truth.py`、`probe_blend.py`、`probe_voronoi_octaves.py`、`probe_voronoi_row.py`、`export_agx.py`、`agx_patches.py`；`dump_*.txt`、`probe_*.json`、`agx_patches_*.json`、`ocio_ref_agx.json`、`truth_*.png`、`reference_*.png`、`test_v0-0-1.log` |
| 留证 | `docs/analysis/shots/site_*.png`（页面截图）；网页对照图 `shots/{twin,dense}_{front,persp}_{truth,reference}.png` 可再生，已 gitignore |
| 说明 | `README.md`、`docs/archive/version/v0-0-1.md`、`docs/archive/CHANGELOG.md`、`.gitignore` |
| 原始工程 | `双面闪卡.blend`、`密集镭射.blend`、`textures/`（`密集镭射.blend` 的贴图）、`assets/presets/`（8 张内置素材） |
| 本地参考（未入库） | `docs/analysis/blender_src/`（Blender 5.2.3 源码副本，GPL，仅本地查阅）、`docs/analysis/crops/`（调试裁图） |

### git commit 信息（本版本 commit 位置总结）

| 序 | 类型 | 短哈希 | 完整哈希 | 说明 |
|---|---|---|---|---|
| H1 | code | `60b9c04` | `60b9c04f55bf7952630ab06a7f6cc5edb43b2c34` | feat: v0.0.1 镭射卡生成器（双面闪卡 / 密集镭射节点图 + 合成器 + 视图变换移植） |
| H2 | docs | `adefb8d` | `adefb8d6f33994d3ee1bdc802e28baeb94c94f98` | docs: v0.0.1 变更文档 + 开发者日志（六回溯点齐全） |
| H3 | bookkeeping | 本条记录所在提交 | — | chore: 在 CHANGELOG 回填 v0.0.1 的 H2 哈希，闭合回溯链 |

> 验证结论：`node test/validate.mjs` → ALL PASS（34 项）；`node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/ui_upload.mjs test/capture_site.mjs` → 全部 ALL PASS（54 项）。
> 完整日志见 `docs/analysis/test_v0-0-1.log`。逐像素对照：双面闪卡 节点图真值 0.455 / 0.236、完整管线 1.215 / 0.909（正面正交 / 默认透视，mean|Δ| 每 255）；
> 密集镭射 节点图真值 4.313 / 0.207、完整管线 5.693 / 0.510（正面正交的细纹理受 float32 插值噪声影响不可复现，只做上限守卫，整卡平均色差 2.885）。
