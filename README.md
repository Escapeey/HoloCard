# 技术货架说明 · 镭射卡生成器（HoloCard）

> 一句话介绍：一个纯前端的镭射卡生成器——上传图片，浏览器里按 Blender 工程的着色器节点图与合成器实时生成随视角变化的镭射卡；双卡切换、单卡镭射、全息卡片三种模式，还能把四张图构建成与渲染器无关的分层景深卡片模型。

## 1. 这是什么

### 功能

- **输入**：点 9 个内置预设一键载入（最后一个「空白」是纯黑底图，图片对画面贡献为零，只看特效本身），或上传自己的图（双卡两张、单卡一张）；全息卡片用预装模型，或四张图（背景 / 主体 / 文字 / 线描图）。
- **三个大类**：
  - 双卡切换：图片 A / B 随视角换图，分界线直接长在镭射环带上。
  - 单卡镭射：一张图 + 镭射效果（彩虹镭射 / 密集镭射 / 玻璃碎片镭射），图本身不随视角变。
  - 全息卡片：预装模型（示例水晶 / 超级蒂安希）或四张图 → 分层景深卡模型；可叠加特效（无 / 经典镭射 / 粉钻 / 翡翠极光 / 古金 / 冰晶 / 星云），可调视差与特效参数。
- **参数**：背景、视角（自动摆动：锁定，不能手动控制 / 固定视角：可以在预览区按住左键拖动，松手后停在最后的位置）；全息卡片的面板里也有同一个「视角」开关、图片适配、发光强度、辉光强度、底图亮度（玻璃碎片）、曝光；全息卡片另有特效强度 / 描金边 / 扫光 / 闪点 / 辉光、主体深度 / 背景深度 / 主体缩放 / 主体位置。
- **2D 预览 / 3D 视图**：3D 下拖拽旋转、滚轮缩放、右键平移（卡片连同特效整体在页面上移动，旋转轴始终是卡片中心）、「自动摆动」（左右摆动，与导出 GIF 的动作相同）。
- **导出**：PNG（2D 成品 1620×2880 / 3D 当前视角）；循环 GIF（按钮与「下载 PNG」并排；弹窗里实时预览所选动作，可选动作、背景、尺寸、帧率、时长，导出后预览成品并保存）；全息卡片模型 ZIP（`card.glb` + `layers/*.png` + `model.json`），或命令行一条命令产出模型目录。
- **全屏预览**：输出区「全屏」按钮，预览铺满屏幕、右上角退出；手机可用（没有全屏 API 的浏览器退化为页面内铺满）。
- **手机**：窄屏单列，预览吸在顶部、控件在下面滚动；「固定视角」下手指在预览上拖动让卡片倾斜，3D 下单指旋转、双指缩放。
- **其他**：深色模式（右上角按钮或 `D` 键）、左上角返回主页按钮（工具导航页）。

### 目的

把三个 Blender 工程（`双面闪卡.blend` / `密集镭射.blend` / `玻璃碎片镭射.blend`）的着色器节点图与合成器原样搬到浏览器：同一套节点图，网页里实时出结果，并用 Blender 渲染的真值逐像素、逐节点比对过；再把「分层景深的全息卡片」做成与渲染器无关的模型（几何 + 图层 + 参数），特效只在渲染端叠加。零后端、纯静态部署，所有计算都在客户端完成。

### 架构

原生 JavaScript（无框架、无构建）+ WebGL2 + three.js r160（本地化到 `js/vendor/`，经 importmap 解析；只负责 3D 相机与轨道控制，卡片本身由 `render.js` 绘制）。

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `js/core.js` | 961 | 三个效果的节点图参数 + GLSL 生成（材质 / 眩光 / 视图变换），纯函数，浏览器 / Node 双用 |
| `js/render.js` | 642 | `HoloRenderer`：材质 → 眩光合成器 → 视图变换；全息卡片（角色 / 图层绑定 + 2.5D 视差 + 特效 + Bloom） |
| `js/modelfx.js` | 389 | 全息卡片特效：七个预置与 GLSL 生成（箔面场 / 色带 / 混合 / 扫光 / 描金边 / 闪星 / 箔闪点） |
| `js/view3d.js` | 282 | `CardViewer`：three.js 相机 + OrbitControls，按视角生成 `view` 交给 `HoloRenderer`；导出用的定机位渲染 |
| `js/gif.js` | 205 | GIF 编码（GIF89a，中位切分调色板 + LZW，零依赖），3D 导出用 |
| `js/app.js` | 1002 | 状态、三大类、预设与上传、参数绑定、2D / 3D / 全屏、导出、主题 |
| `pipeline/core.mjs` | 654 | 全息卡片流水线（纯函数，Node 与浏览器共用）：清单、图层登记、校验、卡空间几何、GLB 读写、视差、打包 |
| `pipeline/build.mjs` / `png.mjs` / `sample.mjs` | 67 / 90 / 127 | 一条命令、零依赖 PNG 读写、合成示例图层 |
| `css/style.css` | 476 | 奶油乳胶拟物主题（浅色 / 深色两套 token）+ 窄屏单列布局 |
| `index.html` | 339 | 页面结构：顶栏、大类切换、参数面板、预览区、页脚 |

数据流：

- 镭射卡：图片 → `loadImage()`（最长边缩到 4096）→ `HoloRenderer.setImage()` → 每帧 `render(view)`（节点图 → 眩光 → 视图变换）→ 画布 → 下载 PNG。
- 全息卡片：四张图 + 清单 → `buildModel()` → `card.glb` + `layers/*.png` + `model.json` → `setModel()`（解析 GLB、按角色建顶点数组、按图层名上传纹理）→ 每帧按视角对每层做 UV 偏移。

测试：`node test/validate.mjs`、`node test/pipeline.test.mjs`、`node test/gif.test.mjs` 纯 Node；`node test/with-browser.mjs <测试…>` 起静态服务（8767 端口）+ 无头 Chrome 跑 `smoke` / `capture_truth` / `capture_probes` / `capture_bandflip` / `ui_upload` / `capture_site` / `model_render` / `preview_angle` / `mobile` / `gif_export`，共 299 项。逐像素对照只在真实 GPU 上有意义，runner 启动时会先确认。

部署：push `main` → GitHub Actions（`.github/workflows/pages.yml`）→ GitHub Pages（子路径 `/HoloCard/`）。

开发规范：版本号 + git commit + 开发者日志 + 变更文档，开发者日志见 [docs/archive/CHANGELOG.md](docs/archive/CHANGELOG.md)，各版本变更文档见 `docs/archive/version/`。

## 2. 在线体验

- 地址：https://escapeey.cn/HoloCard/ （工具导航页：https://escapeey.cn/ ）
- 建议依次试：
  1. 点一个内置预设，看右侧的卡。默认正视，镭射环带在卡面中间。
  2. 把「视角」改成「固定视角」，在预览区按住左键慢慢拖动：环带扫过整张卡，双卡时扫到哪儿图就在哪儿换；松手后停在最后的位置。
  3. 切到「单卡镭射」，依次换彩虹镭射 / 密集镭射 / 玻璃碎片镭射；玻璃碎片拖一下「底图亮度」。再点内置素材里的「空白」换一遍：黑底上只剩特效本身。
  4. 切到「3D 视图」，拖拽旋转、滚轮缩放，再勾上「自动摆动」。
  5. 切到「全息卡片」，点「超级蒂安希」；换特效，拖「主体深度」「描金边」，找一个角度让光带扫到主体。
  6. 点「全屏」；再点「下载模型」，解压看 `card.glb` / `layers/` / `model.json`。
  7. 点「下载 PNG」旁边的「导出 GIF」，在弹窗里换动作看实时预览，选尺寸和时长，导出后点「保存 GIF」。

## 3. 三步上手

1. **打开**：访问在线地址；或本地运行（Node）：

   ```sh
   node tools/serve.mjs 8765     # 零依赖静态服务器，然后打开 http://localhost:8765
   ```
2. **给图**：点内置预设或上传图片（双卡两张、单卡一张）；全息卡片点预装模型，或上传背景 / 主体 / 文字（线描图可不传）。
3. **调参与导出**：换效果、拖滑杆，参数一改就重画；满意后「下载 PNG」，全息卡片「下载模型」。命令行：`node pipeline/build.mjs <素材目录>` 产出 `models/<id>/`。

## 4. 动手任务（建议按顺序）

### a. 任务 A：环带与换图——弄清"分界线为什么长在环带上"

- 步骤：双卡模式载入预设，「视角」选「固定视角」，在预览区按住左键横向拖动；再切到 3D 视图拖拽。
- 观察点：
  - 换图分界线与镭射环带是同一条线：环带扫到哪儿，图就在哪儿换；环带一侧是图片 A，另一侧是图片 B。
  - 正视时环带在卡面中间，卡被切成 A / B 两半；往左偏约 17° 环带退到左下角，整张都是图片 A。
  - 视角每转一点，环带就移动一点 —— 驱动它的是反射向量，不是时间。
- 产出：三个视角的截图 + 一句话结论。

### b. 任务 B：三种镭射——同一张图，三套节点图

- 步骤：单卡模式载入预设，依次换彩虹镭射 / 密集镭射 / 玻璃碎片镭射；玻璃碎片再拖「底图亮度」和「发光强度」。然后把图片换成内置素材「空白」（纯黑底图）再看一遍。
- 观察点：
  - 彩虹镭射是点阵彩虹环带 + 视角驱动的高光闪点，金色边框，合成器是星芒 → 辉光；
  - 密集镭射是细密织纹，合成器是条纹；玻璃碎片是 4D 沃罗诺伊碎片，视角扫过时点亮并发出迷幻色彩；
  - 玻璃碎片的底图在原工程里只有约 0.04 亮度，所以页面多给了「底图亮度」，拖到 0 就是原样。
- 产出：三种效果的对比图。

### c. 任务 C：做一张全息卡片——四张图 → 模型 → 特效

- 步骤：准备同尺寸的背景、主体（带透明通道的抠图）、文字三张图 → 「全息卡片」里分别上传 → 换特效、拖「主体深度」→ 找一个角度让光带扫到主体 → 「下载模型」。
- 观察点：
  - 转动视角时主体相对背景平移、文字不动；主体在前、背景在后，方向相反；
  - 线描图不是独立一层：光带扫到主体时轮廓才亮（描金边）；
  - 四张图尺寸不一致、主体是假抠图时，构建直接报错，不会产出坏卡；
  - 解压 ZIP：`card.glb` 是几何（卡体 + 两道环），`layers/` 是登记后的图层，`model.json` 是尺寸、图层名、视差参数 —— 没有任何「怎么闪」的信息。
- 产出：一个模型目录 + 一张带特效的截图。

## 5. 实现原理

### 镭射卡 = 反射向量驱动的节点图

- 视线：片元内 `reflect(-V, N)`（Blender 的 Reflection 纹理坐标），卡片空间 → Blender 世界 `(x, -z, y)`；正交相机时处处相同，取相机方向。
- 映射：`euler_xyz(rot)·(v⊙scale) + loc`（Blender 的 XYZ 欧拉 = 先 X 后 Y 后 Z）。
- 沃罗诺伊：3D / 4D F1，PCG 哈希 + int32 回绕语义；分形倍频程；Normalize 按节点开关。
- 颜色渐变：LINEAR / B_SPLINE（Blender `colorband.cc` 的首尾补点）+ EEVEE 的 257 宽查找表。
- 原理化 BSDF：均匀世界反射 × 菲涅耳 + 清漆 + 发光；玻璃碎片的粗糙金属用 EnvBRDF 近似。

### 双卡换图 = 遮罩与色带共用一个相位

原工程用反射向量映射出 A / B 遮罩，换图分界线与镭射环带是两套几何。网页让遮罩与色带共用同一个相位：相位低于环带起点 → 图片 A；环带内 → 从 A 过渡到 B；高于环带终点 → 图片 B。分界线与环带同源，环带扫到哪儿图就在哪儿换。

### 合成器 = 眩光

高光提取（半分辨率）→ Simple Star（递归滤波的冲激响应，两向之和）/ Streaks / Bloom（13 点下采样 + 帐篷上采样）→ `input + glare·tint`。视图变换：Standard（clamp）或 Blender 5.2 的 AgX（57³ 查找表 + 四面体插值）。

### 全息卡片 = 一块平板 + 按视角的 UV 偏移

- 景深不是几何做出来的：卡是一块平板，深度来自渲染时按视角对每层做 UV 偏移（2.5D 视差）。

  ```
  parallax(p, s, d) = (p - .5) * s + .5 + view.xy / max(abs(view.z), .35) * d * .14
  su = parallax(uv, subjectScale, subjectDepth) * safeScale + safeOffset   // 主体、线描图共用
  bu = parallax(uv, 1, backgroundDepth)                                    // 背景
  col = mix(背景(bu), 主体(su).rgb, 主体(su).a * inside(su))              // 主体压在背景上
  ```

  文字用原始 uv，钉在卡面上不动；`inside(su)` 是主体采样坐标出界就裁掉；除以 `max(|view.z|, .35)` 是限制掠射角下的位移。
- 几何定义在卡空间（x 向右、y 向上、z 朝观众，原点在正面中心，正面 z = 0）：`card`（圆角薄板，正面 / 侧边 / 背面三种角色）、`frame`（贴正面外沿的窄环）、`gold`（内缩的细环）；每个角色一个 primitive，平面法线，材质名 `web_<角色>`。GLB 由 `pipeline/core.mjs` 直接写二进制，不依赖 Blender。
- 渲染端按「表面角色」和「图层名」绑定，所以模型与渲染器无关。

### 特效 = 数据驱动的箔面场

`js/modelfx.js` 把预置（箔面场 wave / ripple / noise / voronoi、色带、混合模式、扫光 / 描金边 / 闪星 / 箔闪点）编译成 GLSL，同样只按角色和图层名绑定。合成在显示空间做（箔面混合模式定义在显示值上），最后转回线性交给视图变换；特效强度为 0 时画面与无特效逐像素相同。

描金边：`col += color · line · inside(su) · 主体.a · 扫光 · 强度`，`line = 1 − smoothstep(range, 线描图)` —— 光带随视角移动，扫到主体时轮廓才亮。

### 与 Blender 的对应

| Blender | 网页 |
| --- | --- |
| 纹理坐标 · Reflection | 片元内 `reflect(-V, N)`；正交相机取相机方向 |
| 映射（POINT） | `euler_xyz(rot)·(v⊙scale) + loc` |
| 矢量 → 浮点 / 颜色 → 浮点（隐式） | 三通道平均 / 亮度 |
| 颜色渐变 LINEAR / B_SPLINE | `genRampLinear` / `genRampBSpline` + 257 宽查找表 |
| 沃罗诺伊 3D / 4D F1（分形 + Normalize） | `voronoi_f1_3d` / `voronoi_f1_4d`（PCG3D / PCG4D 哈希） |
| 迷幻纹理 → 色相 / 饱和度 / 明度 | `magic_texture`（层数 3）+ `hsv_saturation` |
| 混合 MULTIPLY / MIX / SCREEN / ADD / 混合着色器 | 逐字对应 |
| 数学 PINGPONG / MapRange / RGB to BW | `pingpong` / `map_range` / `LUMA` |
| 原理化 BSDF | 均匀世界反射 × 菲涅耳 + 清漆 + 发光 |
| 合成器 · 眩光 | Simple Star / Streaks / Bloom → `input + glare·tint` |
| 视图变换 Standard / AgX | `clamp` / AgX 57³ 查找表（`js/agx_lut.js`） |

验证（`docs/analysis/test_v0-4-0.log`）：节点图真值逐像素 mean|Δ| 每 255 —— 彩虹镭射 0.455 / 0.236、玻璃碎片 1.454 / 0.421（正面正交 / 原工程默认透视相机）；密集镭射的细纹理受 float32 插值噪声影响不可复现，只做上限守卫（整卡平均色差 2.9）。

## 6. 设计工作流（3 步）

1. **先把节点图抄出来并验真**：逐节点对照 Blender 着色器链路，参数与 GLSL 生成放进不依赖 DOM 的 `core.js`，再和 Blender 导出的真值、节点探针逐项比对。节点图对了，后面的合成器与交互才有意义。
2. **一份渲染器，两个视图；模型与特效分开**：2D 预览和 3D 视图共用 `HoloRenderer`，区别只在传入的视点与投影矩阵。全息卡片把「模型」（几何、图层、视差参数）与「怎么闪」（特效预置）彻底分开，模型文件里没有特效信息。
3. **交互与外观分层**：`app.js` 只管状态和事件；外观用奶油乳胶拟物主题，与渲染内容互不影响；窄屏布局只改 CSS。

## 7. 常见问题

| 问题 | 原因与处理 |
| --- | --- |
| 环带盖住了角色 / 双卡被切成两半 | 正视时环带就在卡面中间，这是效果本身的样子。把「视角」改成「固定视角」后按住左键拖动，环带会移开；松手后停在最后的位置。 |
| 自动摆动时能不能手动拖动 | 不能，自动摆动是锁定的。改成「固定视角」后可以按住左键拖动。 |
| 镭射效果看起来和原工程不一样 | 页面是逐节点移植并与真值比对过的。密集镭射的细纹理在任何实现里都不可逐像素复现；玻璃碎片默认把底图提亮到 0.5（拖到 0 是原样）。 |
| 玻璃碎片画面太暗 / 太亮 | 拖「底图亮度」；「发光强度」默认是原工程的值 10。 |
| 上传的图片比例不对 | 「图片适配」选「居中裁切」保持比例；默认「铺满卡面」是原工程的做法。 |
| 全息卡片构建失败 | 四张图尺寸必须一致（背景决定成品尺寸，不自动缩放）；主体必须是真带 alpha 的抠图；文字要能识别出读法（带 alpha / 黑底亮字 / 白底深字），否则在清单里指定；线描图必须是白底墨线。 |
| 全息卡片里主体被裁掉 | 主体图按 `subjectScale × safeArea.scale` 缩放后摆在卡面上，四周要自带留白；拖「主体缩放」「主体位置」调整。 |
| 描金边不亮 | 线描图是特效输入：只有光带扫到主体时才亮。转动视角找光带，或把「描金边」「扫光」调大。 |
| 3D 视图里镭射卡不闪 | 3D 视图和 2D 预览是同一个渲染器，视角不同环带位置不同；换一下角度。 |
| 3D 视图黑屏 | 需要 WebGL2 与浮点渲染目标（`EXT_color_buffer_float`）。 |
| 手机上在预览区滑动，页面不滚动 | 预览区把触摸留给了拖动卡片（固定视角下）；在预览以外的区域滑动来滚动页面，或点「全屏」。 |
| 点全屏后地址栏还在 | iPhone Safari 这类浏览器对非视频元素没有全屏 API，此时是页面内铺满：预览占满可见区域，但地址栏不会隐藏。 |
| 直接双击 `index.html` 打不开 | 页面用 ES 模块加载脚本，浏览器在 `file://` 下会拦截；用 `node tools/serve.mjs` 起服务访问。 |
| 下载的模型怎么用 | `card.glb` 可在 Blender 或任何 glTF 查看器打开；`model.json` 给出图层名与视差参数，渲染端按表面角色（`web_front` 等）和图层名绑定。 |
| GIF 导出慢、文件大 | 帧数 = 帧率 × 时长，每帧都要单独量化成 256 色。720×1280、20 fps、4 秒是 80 帧，约十几秒、十几 MB；先用小尺寸试。 |
| GIF 背景选透明后边缘有锯齿 | GIF 只有 1 位透明，没有半透明；卡边和抗锯齿边缘会被硬切。 |
| 3D 自动摆动时卡片看着偏右 / 偏左 | 透视下靠近镜头的一侧显得更大，轮廓中心会偏向镜头一侧（原来最多偏 14 像素）。摆动机位已把轮廓校正到画面正中（偏差 ≤ 1 像素）。 |
| 右键平移后再旋转，旋转轴变了 / 平移时特效跟着变 | 平移只把整张卡片（连同特效）在屏幕上平移，不移动相机：旋转轴始终是卡片中心，特效也不随平移变化。 |
| 素材缩略图把头裁掉了 | 缩略图默认顶部对齐，保留主体头部；主体偏下的素材在 `js/app.js` 的 `PRESETS` 里加 `thumbPos`（如 `"50% 65%"`，哈基米就是这样设的）。 |

## 8. 技术附录

### a. 实现形态

- 纯前端静态站点，原生 JavaScript，无框架、无构建、无后端。
- 状态：`app.js` 里的一个 `state` 对象；持久化只有主题（`localStorage` 的 `holocard-theme`）。
- 渲染：WebGL2（`alpha` + `premultipliedAlpha` + `preserveDrawingBuffer`），浮点渲染目标 RGBA16F；2D 预览与 3D 视图共用 `HoloRenderer`。
- 全息卡片流水线：`pipeline/core.mjs` 是纯函数，命令行（Node）和页面（浏览器）共用同一份。
- 导出：全部在客户端 —— `canvas.toDataURL`；模型 ZIP 用 `CompressionStream` 压缩 PNG、ZIP 只存储不压缩；GIF 用自写的编码器 `js/gif.js`（每帧一张 256 色调色板）。
- 部署：GitHub Actions → GitHub Pages（子路径 `/HoloCard/`，站点约 38 MB）。

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| three | r160 | 3D 相机（`js/vendor/three.module.js`） |
| OrbitControls | r160 | 轨道相机 |
| Geist Variable | — | 拉丁字体（`css/fonts/`，中文回退系统字体） |

许可：`js/core.js`、`js/render.js`、`js/agx_lut.js` 派生自 Blender 5.2.3 源码与数据文件，按 GPL-2.0-or-later 授权；`js/vendor/`（three.js，MIT）、`css/fonts/`（Geist，OFL-1.1）、`css/style.css` 与页面结构（自 PerlerBeads 复制）保持各自原许可；`pipeline/`、`js/modelfx.js` 为本项目自写。`assets/models/mega-diancie/` 的图层来自 holo-card-studio（宝可梦角色的同人美术），公开分发前请自行确认权利。

### b. 渲染管线

```
图片（内置预设或上传）                     四张图 + card.json（上传 / 预装模型 / 命令行）
 └─ loadImage()        最长边缩到 4096      └─ buildModel()               pipeline/core.mjs
    └─ setImage()      sRGB 纹理 + mipmap      ├─ prepareLayers()         统一尺寸、文字三种读法、线描图
       └─ render(view)                          ├─ validateLayers()       尺寸 / 真透明 / 白底墨线
          ├─ _scene()      节点图材质           ├─ buildShapes()          卡体 + 两道环（卡空间）
          │   └─ 反射向量 → 映射 → 沃罗诺伊     ├─ encodeGlb()            纯代码写二进制
          │      → 渐变 → 混合 → BSDF           └─ model.json             尺寸 / 图层名 / 视差参数
          ├─ 眩光          高光提取 → Star / Streaks / Bloom
          └─ _combine()    input + glare·tint → Standard / AgX → sRGB
                                           └─ setModel()                解析 GLB、按角色建数组、按图层名传纹理
                                              └─ render(view)
                                                 ├─ _sceneModel()         视差 UV 偏移 + 特效（显示空间合成）
                                                 ├─ Bloom                 特效的辉光
                                                 └─ _combine()            Standard → sRGB
```

参数一改，2D 和 3D 都会用新的 `view` 重画；3D 保留当前的轨道视角。

### c. 参数与 uniform

`state`（`js/app.js`）—— 镭射卡：

| 参数 | 默认 | 范围 | 作用 | 落到哪里 |
| --- | --- | --- | --- | --- |
| `mode` | dual | dual / single / model | 大类 | 遮罩模式、面板切换 |
| `effect` | twin | twin / dense / glass | 镭射效果 | 材质着色器、合成器链、视图变换 |
| `background` | dark | dark / light / transparent | 背景 | 清屏色 |
| `sway` | auto | auto / fixed | 视角 | 2D 预览的 yaw / pitch（固定视角下按住左键拖动，停在最后的位置） |
| `fit` | stretch | stretch / cover | 图片适配 | `uUvA` / `uUvB` |
| `emission` | 4.5 / 2.0 / 10 | 0 – 原值 × 2 | 发光强度 | `uEmission` |
| `base` | 0.5（玻璃碎片） | 0 – 2 | 底图亮度 | `uBase` |
| `glare` | 1 | 0 – 2 | 辉光强度 | 合成器 tint |
| `exposure` | 0 | −2 – 2 EV | 曝光 | 视图变换 |
| `viewMode` | 2d | 2d / 3d | 预览模式 | 切换取景 |

`state.model.params` —— 全息卡片：

| 参数 | 默认 | 范围 | 作用 | 落到哪里 |
| --- | --- | --- | --- | --- |
| `effect` | classic-holo | none / classic-holo / pink-diamond / emerald-aurora / antique-gold / ice-crystal / nebula | 特效预置 | 编译两套着色器（正面 / 其余角色） |
| `foil` | 0.65 | 0 – 1.2 | 特效强度 | `uFoil` |
| `line` | 1.8 | 0 – 3 | 描金边 | `uLineGain` |
| `sweep` | 1.2 | 0 – 3 | 扫光 | `uSweepGain` |
| `spark` | 1 | 0 – 3 | 闪点 | `uSparkGain` |
| `bloom` | 1 | 0 – 3 | 辉光 | Bloom tint |
| `parallax.subjectDepth` | 0.5 | −1 – 1 | 主体深度 | `uParallax.y` |
| `parallax.backgroundDepth` | −0.1 | −1 – 1 | 背景深度 | `uParallax.z` |
| `parallax.subjectScale` | 1.25 | 1 – 2 | 主体缩放 | `uParallax.x` |
| `safeArea.offset` | [−0.06, −0.085] | −0.4 – 0.4 | 主体位置 X / Y | `uSafe.yz` |

URL 参数：`mode`、`preset`、`b`、`effect`、`background`、`sway`、`fit`、`emission`、`glare`、`exposure`、`view`、`auto`；全息卡片 `model`、`fx`；自动化机位 `fix`、`yaw`、`pitch`、`dist`、`scale`、`w`、`h`、`ortho`、`truth`、`probe`、`mask`、`base`、`debug`。

着色器 uniform：

| 着色器 | uniform |
| --- | --- |
| 镭射材质 | `uViewProj` `uEye` `uOrtho` `uViewDir` `uTexA` `uTexB` `uUvA` `uUvB` `uEmission` `uBase` `uWorld` `uPixel` `uTruth` `uMaskMode` |
| 全息卡片 · 正面 | `uViewProj` `uEye` `uOrtho` `uViewDir` `uParallax` `uSafe` `uTime` `uFoil` `uLineGain` `uSweepGain` `uSparkGain` `uDebug` `tBackground` `tSubject` `tText` `tLine` |
| 全息卡片 · 其余角色 | 同上（无采样器）+ `uRole` |
| 后处理 | `uInput` `uGlare` `uAgxLut` `uTint` `uInSize` `uFinal` `uView` `uExposure` |

固定常量：

| 常量 | 值 | 位置 |
| --- | --- | --- |
| `MAX_SAMPLE_SIDE` | 4096 | `app.js`，贴图最长边上限 |
| `MAX_DPR` | 2 | `app.js` / `view3d.js` |
| `EXPORT` | 1620 × 2880 | `app.js`，下载 PNG 的画幅 |
| `VIEW_HOME` / `VIEW_SWAY` | yaw 0 / pitch 0；±0.25 / ±0.10 | `app.js`，默认正视与自动摆动幅度 |
| 效果发光 / 视图变换 | 4.5 Standard；2.0 AgX；10 AgX | `core.js` |
| `MIN_SIZE` | 256 | `pipeline/core.mjs`，图层短边下限 |
| 卡几何 | 6.3 × 9.45 × 0.045，圆角 0.2 | `pipeline/core.mjs` |
| 外圈压边 / 金线 | 带宽 0.06 抬高 0.025；外框内缩 0.17 带宽 0.018 抬高 0.026 | `pipeline/core.mjs` |
| 视差 / 安全区默认值 | {1.25, 0.5, −0.1}；{1.12, [−0.06, −0.085]} | `pipeline/core.mjs` |

导出规格：

| 格式 | 尺寸 | 备注 |
| --- | --- | --- |
| PNG（2D） | 1620 × 2880 | 文件名带预设名、效果、背景 |
| PNG（3D） | 画布尺寸 × 设备像素比（上限 2） | 当前视角 |
| GIF（3D） | 360×640 / 540×960 / 720×1280 | 循环播放；12 / 15 / 20 fps × 2 / 3 / 4 秒；每帧 256 色；背景可选深灰 / 浅色 / 透明 |
| 模型 ZIP | — | `card.glb` + `layers/{subject,background,text,lineart}.png` + `model.json` |

### d. 素材规范与适配方法

| 项目 | 规范 |
| --- | --- |
| 格式 | 浏览器能解码的图片：JPG、PNG、WebP 等 |
| 尺寸 | 最长边超过 4096 像素会先缩小 |
| 双卡 | 图片 A / B 两张；B 可清除（= 同 A） |
| 全息卡片 · 背景 | 不透明；决定成品尺寸，四张图必须同尺寸（不一致就报错，不自动缩放） |
| 全息卡片 · 主体 | 真带 alpha 的抠图（画出来的棋盘格不算）；四周自带留白 |
| 全息卡片 · 文字 | 三种读法：带 alpha；黑底亮字；白底深字（自动识别，识别不出来时在清单里指定 `convert`） |
| 全息卡片 · 线描图 | 白底墨线（暗底亮线会反相）；可不传，由主体的轮廓 + 内部边缘推导 |
| 颜色 | 按 sRGB 读入；全息卡片在显示空间合成，最后转回线性 |
| 导出 | PNG 为成品；模型 ZIP 保留几何、图层与视差参数 |

新增一个内置预设：把图片放进 `assets/presets/`，在 `js/app.js` 的 `PRESETS` 里加一条 `{ id, name, file }`（可选 `thumbPos` 缩略图取景、`pair` 指定双卡里 B 的搭档，默认是列表里的下一张）。「空白」是 `node tools/make-blank.mjs` 生成的纯黑图。

新增一个特效预置：在 `js/modelfx.js` 的 `EFFECTS` 里加一条（箔面场、色带、混合、不透明度、闪光列表、卡边颜色、辉光）。

新增一个预装模型：素材目录里放 `card.json` 和输入图，运行 `node pipeline/build.mjs <素材目录> --out assets/models`，再在 `assets/models/index.json` 里加一条。

## 9. 后续规划

以下是建议清单，不是承诺：

- **手机上的全息卡片**：大图层 + mipmap 对低端机偏重，需要实测并考虑降分辨率。
- **页面端构建放进 Web Worker**：大图构建目前会阻塞界面零点几秒。
- **模型 3D 抗锯齿**：模型在 3D 视图里边缘有锯齿。
- **预设的描金边微调**：按卡面颜色给每个特效配更合适的描金边颜色与强度。
