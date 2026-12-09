# HoloCard · 镭射卡生成器

输入图片（内置素材或用户上传），选择**效果大类**（双卡切换 / 单卡镭射）与**镭射效果**，在浏览器里实时生成随视角变化的镭射卡片。
着色器节点图与合成器（眩光）忠实移植自 Blender 5.2 工程 `双面闪卡.blend` / `密集镭射.blend` / `玻璃碎片镭射.blend`，并用 Blender 渲染真值做逐像素、逐节点的交叉验证。

当前版本：**v0.1.3**（v0.1.0：效果大类切换（双卡切换 / 单卡镭射）、新增单卡效果「玻璃碎片镭射」、双卡换图改为由镭射环带驱动 —— 环带扫到哪儿，图就在哪儿换；v0.1.1：玻璃碎片底图提亮 + 「底图亮度」滑杆；v0.1.2：页脚署名 Veyr、页面不再出现 blend 字样、去掉效果介绍；v0.1.3：「双面闪卡」显示名改为「彩虹镭射」；与 Blender 真值对照 123 项全过）

## 运行

零依赖、纯前端。任选其一：

```bash
# 方式 A：自带静态服务器（推荐）
node tools/serve.mjs 8765
# 打开 http://localhost:8765

# 方式 B：任意静态服务器（内置素材与查找表需经 http 加载）
```

需要支持 WebGL2 与浮点渲染目标（`EXT_color_buffer_float`）的浏览器。

## 使用

1. **效果大类**（左栏顶部切换）：
   - **双卡切换**：两张图（图片 A / 图片 B）随视角换图。
   - **单卡镭射**：一张图 + 镭射效果，图本身不随视角变化。
2. **图片来源**（两种）：
   - 内置素材：点击缩略图一键载入（双卡：图片 A + 图片 B，B 取下一张，Claude → DeepSeek 与 .blend 的默认配对一致；单卡：只载入图片）。`assets/presets/`，8 张。
   - 用户输入：为槽位上传本地图片；也可以在槽位里直接选择内置素材；双卡下图片 B 可清除（= 同图片 A）。
3. **镭射效果**：
   - **彩虹镭射**（`双面闪卡.blend`，双卡 / 单卡）：点阵彩虹环带 + 视角驱动的高光闪点，金色边框；合成器 Simple Star → Bloom。
   - **密集镭射**（`密集镭射.blend`，双卡 / 单卡）：细密织纹镭射；合成器 Streaks。
   - **玻璃碎片镭射**（`玻璃碎片镭射.blend`，单卡）：4D 沃罗诺伊玻璃碎片，视角扫过时点亮并发出迷幻色彩；合成器 Simple Star → Bloom。
4. **参数**：背景（深灰 = Blender 世界灰 / 浅色 / 透明）、视角（自动摆动 / 跟随鼠标 / 固定正视）、发光强度（默认取 .blend 原值：4.5 / 2.0 / 10）、辉光强度（合成器眩光 Strength 倍率）、底图亮度（仅玻璃碎片：.blend 原样的金属底色只有约 0.04，默认 0.5，拖到 0 即原样）、图片适配（铺满卡面 = .blend 原样 / 居中裁切）；高级：曝光 EV。
5. 右侧实时预览；「下载 PNG」导出 1620×2880 成品。
6. **3D 视图**：右上角切换「2D 预览 / 3D 视图」。3D 下**拖拽旋转 · 滚轮缩放 · 右键平移**；反射向量按 Blender 的 Reflection 纹理坐标逐像素计算，
   所以拖拽视角会真实地扫过镭射环带、翻转 A/B 图、点亮高光闪点与玻璃碎片。可「重置视角 / 自动旋转」，「下载 PNG」截取当前视角。
7. **主题**：右上角图标按钮切换浅色 / 深色，或按 **D** 键（焦点在输入控件上时不拦截）；选择记忆到 localStorage。

URL 参数（分享 / 自动化）：`?mode=dual|single&preset=Claude&b=DeepSeek&effect=twin|dense|glass&background=dark|light|transparent&sway=auto|pointer|fixed&fit=stretch|cover&emission=4.5&glare=1&exposure=0&view=3d&auto=1`
自动化机位：`&fix=1&yaw=0.1&pitch=0.04&dist=6&scale=436.36&w=1080&h=1920&ortho=1`（`ortho=1` = 正交相机反射；`truth=1` 只输出节点图颜色；`probe=2..7` 输出单个节点值；`mask=0|1|2` 遮罩模式：环带驱动 / Blender 原版反射遮罩 / 单卡；`base=0..2` 玻璃碎片底图亮度，0 = .blend 原样）

## 移植对照（Blender → 网页）

| Blender | 位置 | 网页（`js/core.js` 生成 GLSL） |
|---|---|---|
| 纹理坐标 · Reflection | 材质 | 片元内 `reflect(-V, N)`，卡片空间 → Blender 世界 `(x, -z, y)`；正交相机取相机方向（处处相同） |
| 映射（POINT） | 材质 | `mapping_point` = `euler_xyz(rot)·(v⊙scale) + loc`（Blender 的 XYZ 欧拉 = 先 X 后 Y 后 Z） |
| 矢量 → 浮点 / 颜色 → 浮点（隐式） | 材质 | 三通道平均 / 亮度（Rec.709） |
| 颜色渐变 LINEAR / B_SPLINE | 材质 | `genRampLinear` / `genRampBSpline`（`colorband.cc` 的首尾补点规则）+ EEVEE 的 257 宽查找表线性插值 |
| 沃罗诺伊 3D F1（分形 + Normalize） | 材质 | `voronoi_f1_3d`（PCG3D 哈希，int32 回绕语义）+ `fractal_voronoi_f1_3d`；随机度 0 用 `lattice_distance`（截断取整，≥2²⁴ 视为整数） |
| 沃罗诺伊 4D F1 | 玻璃碎片 | `voronoi_f1_4d`（PCG4D）+ `fractal_voronoi_color_4d`（Color 输出，81 邻域） |
| 迷幻纹理 → 色相/饱和度/明度 | 玻璃碎片 | `magic_texture`（Blender `svm_magic`，层数 3）+ `hsv_saturation`（饱和度 ×2） |
| 混合 MULTIPLY / MIX / SCREEN / ADD / 混合着色器 | 材质 | 逐字对应（SCREEN 0.5 = `mix(F, 1-(1-F)(1-I), 0.5)`；混合着色器 = `mix(BSDF, Emission, f)`） |
| 数学 PINGPONG / MapRange / RGB to BW | 材质 | `pingpong` / `map_range` / `LUMA` |
| 原理化 BSDF | 材质 | 均匀世界反射 × 菲涅耳 + 清漆层 + 发光（玻璃碎片的粗糙金属用 EnvBRDF 近似）；.blend 的点光在卡片背后，正面无贡献 |
| 合成器 · 眩光 | 合成器 | 高光提取（半分辨率）→ Simple Star（递归滤波的冲激响应 FIR，两向之和）/ Streaks / Bloom（13 点下采样 + 帐篷上采样）→ `input + glare·tint` |
| 视图变换 Standard / AgX | 场景 | `clamp` / Blender 5.2 的 AgX Base Rec.1886（57³ 查找表 + 四面体插值，`js/agx_lut.js`） |

**双卡换图（v0.1.0 起）**：.blend 原版用反射向量映射出 A/B 遮罩，换图分界线与镭射环带是两套几何。网页改为**遮罩与镭射色带共用同一个相位**：
相位低于环带起点 → 图片 A；环带内 → 从 A 过渡到 B；高于环带终点 → 图片 B。分界线与环带同源，环带扫到哪儿图就在哪儿换。
（真值对照与 `mask=1` 仍走 .blend 原版反射遮罩。）

## 验证（`docs/analysis/test_v0-1-3.log`，123 项全过）

- `node test/validate.mjs`（40 项，纯 Node）：节点图参数逐项能在 `dump_*.txt` 里找到、Simple Star 冲激响应、AgX 查找表、GLSL 生成。
- `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs`（83 项，无头 Chrome）：

| 对照（mean\|Δ\|/255） | 彩虹镭射 | 密集镭射 | 玻璃碎片镭射 |
|---|---|---|---|
| 节点图真值 · 正面正交 | 0.455 | 4.313（细纹理不可复现，见下） | 1.454 |
| 节点图真值 · .blend 默认透视相机 | 0.236 | 0.209 | 0.421 |
| 完整管线 · 正面正交 | 1.215 | 5.693 | 4.474 |
| 完整管线 · .blend 默认透视相机 | 0.909 | 0.509 | 1.151 |
| 节点级探针（max\|Δ\|） | ≤ 0.005 | 遮罩 0；前三倍频程 ≤ 0.003；总距离 ≤ 0.062 | ≤ 0.007 |

  密集镭射的分形沃罗诺伊第 3、4 倍频程坐标达 10⁶~4×10⁷，float32 的插值/舍入误差被放大后，细纹理的逐像素实现不可复现（任何实现都只能统计一致）；
  因此该机位只做上限守卫，环带位置与整体颜色（整卡平均色差 2.9/255）一致。
- `capture_bandflip.mjs`：双卡 15 个视角 × 69 万像素，过渡像素的相位全部落在环带区间内（违规 0）；环带重心随 yaw 从 x=88px 扫到 469px，A 占比 0% → 94%。
  单卡：遮罩 B 恒为 0，镭射为 0 的像素在两个视角下颜色一致。

## 目录

```text
index.html            页面（结构与 PerlerBeads 一致：效果大类切换 / ① 图片来源 / ② 参数 / 预览 / 页脚）
css/style.css         奶油乳胶拟物主题（自 PerlerBeads 复制）+ HoloCard 扩展（素材角标 A/B、槽位选择、大类切换）
js/core.js            节点图参数 + GLSL 生成（材质 / 眩光 / 视图变换），纯函数
js/render.js          WebGL2 渲染器：材质 → 眩光 → 视图变换；2D / 3D 共用
js/view3d.js          3D 自由视角（Three.js 相机 + OrbitControls）
js/app.js             页面交互（效果大类、双卡 / 单卡工作区、参数、导出）
js/agx_lut.js         Blender 5.2 AgX 查找表（由 docs/analysis/export_agx.py 导出）
js/vendor/            three.js r160（自 PerlerBeads 复制）
assets/presets/       内置素材（8 张）
tools/serve.mjs       零依赖静态服务器；tools/pngcrop.mjs 分析用 PNG 裁剪
test/                 validate / smoke / capture_truth / capture_probes / capture_bandflip / ui_upload / capture_site + with-browser
docs/analysis/        .blend 解析与真值脚本、dump、Blender 真值/参考渲染、网页对照图（shots/）、测试日志
docs/archive/         变更文档（version/）与开发者日志（CHANGELOG.md）
双面闪卡.blend / 密集镭射.blend / 玻璃碎片镭射.blend / textures/   原始 Blender 工程与贴图
```

## 回溯纪律

每次改动可回溯：**版本号 + git commit + 开发者日志 + 变更文档**。

- 版本号 `vX.Y.Z`：大版本（产品方向级改动）/ 中版本（新功能或内容集变化）/ bugfix（修正）。
- 变更文档：`docs/archive/version/vX-Y-Z.md`，含六个回溯点（改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点）。
- 开发者日志：`docs/archive/CHANGELOG.md`，按版本记录时间点、回溯点文件路径、git commit 位置。
- git：每个版本三个提交 —— H1 代码（`feat: vX.Y.Z …`）、H2 文档（`docs: vX.Y.Z 变更文档 + 开发者日志`）、H3 回填 H2 哈希（`chore: …`）。

## 许可

- `js/core.js`、`js/render.js`、`js/agx_lut.js` 派生自 Blender 5.2.3（e13b728c6880）源码与数据文件，按 **GPL-2.0-or-later** 授权（Voronoi 部分 MIT AND GPL-2.0-or-later）。
- `js/vendor/`（three.js r160，MIT）、`css/fonts/`（Geist，OFL-1.1）、`css/style.css` 与页面结构（自 PerlerBeads 复制）保持各自原许可。
- 项目整体对外许可由项目所有者决定；若要闭源分发，需要先替换上述派生文件（例如改用自写的 AgX 近似、去掉 Blender 派生的着色器代码）。
