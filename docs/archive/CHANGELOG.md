# 开发者日志 · CHANGELOG

按版本号记录每次改动的时间点、回溯点文件路径、git commit 信息。
回溯纪律：版本号 + git commit + 开发者日志 + 变更文档（详见各版本 `docs/archive/version/vX-Y-Z.md`）。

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
