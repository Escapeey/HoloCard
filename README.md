# HoloCard · 镭射卡生成器

输入图片（内置素材或用户上传），选择**大类**（双卡切换 / 单卡镭射 / 全息卡片），在浏览器里实时生成随视角变化的镭射卡片；或载入 / 构建分层景深的全息卡片模型并叠加特效。
着色器节点图与合成器（眩光）忠实移植自 Blender 5.2 工程 `双面闪卡.blend` / `密集镭射.blend` / `玻璃碎片镭射.blend`，并用 Blender 渲染真值做逐像素、逐节点的交叉验证。

当前版本：**v0.4.0**（v0.1.0：效果大类切换（双卡切换 / 单卡镭射）、新增单卡效果「玻璃碎片镭射」、双卡换图改为由镭射环带驱动 —— 环带扫到哪儿，图就在哪儿换；v0.1.1：玻璃碎片底图提亮 + 「底图亮度」滑杆；v0.1.2：页脚署名 Veyr、页面不再出现 blend 字样、去掉效果介绍；v0.1.3：「双面闪卡」显示名改为「彩虹镭射」；v0.2.0：新增第三大类「全息模型」—— 四张图 → `card.glb` + `layers/*.png` + `model.json` 的独立流水线与最小渲染验证；v0.3.0：改名「全息卡片」、预装模型（示例水晶 / 超级蒂安希）、叠加特效（经典镭射 / 粉钻 / 翡翠极光 / 古金 + 自写的冰晶 / 星云）、描金边、视差与特效滑杆（默认描金边 1.8 / 扫光 1.2 / 主体深度 0.5）；v0.4.0：双卡 / 单卡预览改到「露脸」角度、手机单列布局与全屏预览、GitHub Pages 部署（escapeey.cn/HoloCard/）；全量 259 项全过）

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

1. **大类**（左栏顶部切换）：
   - **双卡切换**：两张图（图片 A / 图片 B）随视角换图。
   - **单卡镭射**：一张图 + 镭射效果，图本身不随视角变化。
   - **全息卡片**：预装模型（示例水晶 / 超级蒂安希）或四张图（背景 / 主体 / 文字 / 线描图）→ 分层景深卡模型，可叠加特效（见下文「全息卡片」）。
2. **图片来源**（两种）：
   - 内置素材：点击缩略图一键载入（双卡：图片 A + 图片 B，B 取下一张，Claude → DeepSeek 与 .blend 的默认配对一致；单卡：只载入图片）。`assets/presets/`，8 张。
   - 用户输入：为槽位上传本地图片；也可以在槽位里直接选择内置素材；双卡下图片 B 可清除（= 同图片 A）。
3. **镭射效果**：
   - **彩虹镭射**（`双面闪卡.blend`，双卡 / 单卡）：点阵彩虹环带 + 视角驱动的高光闪点，金色边框；合成器 Simple Star → Bloom。
   - **密集镭射**（`密集镭射.blend`，双卡 / 单卡）：细密织纹镭射；合成器 Streaks。
   - **玻璃碎片镭射**（`玻璃碎片镭射.blend`，单卡）：4D 沃罗诺伊玻璃碎片，视角扫过时点亮并发出迷幻色彩；合成器 Simple Star → Bloom。
4. **参数**：背景（深灰 = Blender 世界灰 / 浅色 / 透明）、视角（自动摆动：在角色露出的角度小幅摆动 / 跟随鼠标：扫过整张卡，双卡换图 / 固定角度）、发光强度（默认取 .blend 原值：4.5 / 2.0 / 10）、辉光强度（合成器眩光 Strength 倍率）、底图亮度（仅玻璃碎片：.blend 原样的金属底色只有约 0.04，默认 0.5，拖到 0 即原样）、图片适配（铺满卡面 = .blend 原样 / 居中裁切）；高级：曝光 EV。
5. 右侧实时预览；「下载 PNG」导出 1620×2880 成品。
6. **3D 视图**：右上角切换「2D 预览 / 3D 视图」。3D 下**拖拽旋转 · 滚轮缩放 · 右键平移**；反射向量按 Blender 的 Reflection 纹理坐标逐像素计算，
   所以拖拽视角会真实地扫过镭射环带、翻转 A/B 图、点亮高光闪点与玻璃碎片。可「重置视角 / 自动旋转」，「下载 PNG」截取当前视角。
7. **主题**：右上角图标按钮切换浅色 / 深色，或按 **D** 键（焦点在输入控件上时不拦截）；选择记忆到 localStorage。
8. **手机**：窄屏自动变单列，预览吸在顶部、控件在下面滚动；「全屏」把预览铺满屏幕；手指在预览上拖动让卡片倾斜，3D 下单指旋转、双指缩放。

URL 参数（分享 / 自动化）：`?mode=dual|single|model&preset=Claude&b=DeepSeek&effect=twin|dense|glass&background=dark|light|transparent&sway=auto|pointer|fixed&fit=stretch|cover&emission=4.5&glare=1&exposure=0&view=3d&auto=1`
自动化机位：`&fix=1&yaw=0.1&pitch=0.04&dist=6&scale=436.36&w=1080&h=1920&ortho=1`（`ortho=1` = 正交相机反射；`truth=1` 只输出节点图颜色；`probe=2..7` 输出单个节点值；`mask=0|1|2` 遮罩模式：环带驱动 / Blender 原版反射遮罩 / 单卡；`base=0..2` 玻璃碎片底图亮度，0 = .blend 原样）
全息卡片：`?mode=model&model=mega-diancie|model-sample&fx=classic-holo`（预装模型 + 特效）；调试输出 `&debug=1..7`（主体遮罩 / 文字遮罩 / 背景 / 线描墨线 / 主体采样坐标 / 描金边 / 扫光）

## 全息卡片

借鉴 holo-card-studio（HoloForge）「全息卡模型」的构建方案：**四张图 + 一份最小清单 → 模型目录**（`card.glb` + `layers/*.png` + `model.json`），
再在页面上按「表面角色」和「图层名」绑定渲染并叠加特效。流水线这一段没有特效、演示页面、Blender 阶段 —— 特效只在渲染端。

```bash
node pipeline/build.mjs assets/model-sample            # → models/model-sample/
node pipeline/build.mjs <素材目录> --out <模型根目录>   # 默认产出到 ./models/<id>/
node tools/build-prebuilt.mjs                           # 重新生成页面用的预装模型 assets/models/
```

素材目录里放 `card.json` 和输入图（`source/` 子目录或素材目录本身）：

```json
{
  "id": "my-card",
  "source": {
    "background": "背景.png",
    "subject": "主体.png",
    "text": { "file": "文字.png", "convert": "luminanceAlpha" },
    "lineart": { "from": "subject", "mode": "edges" }
  }
}
```

- **产物三件**：`card.glb`（几何）、`layers/{subject,background,text,lineart}.png`（登记后的图层）、`model.json`（尺寸、图层名、视差参数）。
  模型里不含任何「怎么闪」的信息；渲染端按**表面角色**（`web_front` / `web_edge` / `web_back` / `web_gold`）和**图层名**绑定，与渲染器无关。
- **景深不是几何做出来的**：卡是一块平板，深度来自渲染时按视角对每层做 UV 偏移（2.5D 视差）
  `parallax(p, s, d) = (p - .5) * s + .5 + view.xy / max(abs(view.z), .35) * d * .14`；
  主体 / 线描图共用 `su = parallax(uv, subjectScale, subjectDepth) * safeScale + safeOffset`，背景 `bu = parallax(uv, 1, backgroundDepth)`，
  `col = mix(背景(bu), 主体(su).rgb, 主体(su).a * inside(su))`；文字用原始 uv，钉在卡面上不动。
  默认值：`parallax {1.25, 0.5, -0.1}`（主体深度按用户要求由参考仓库的 0.4 改为 0.5）、`safeArea {1.12, [-0.06, -0.085]}`，可用清单里的 `parallax` / `safeArea` 覆盖。
  坐标约定：GLB 的 TEXCOORD_0 是 glTF 的「v=0 在顶边」；视差与特效在「y 向上」的卡面 uv 里计算（与卡空间、视线一致），采样纹理时再翻回去。
- **几何（卡空间：x 向右、y 向上、z 朝观众，原点在正面中心，正面 z=0，背面 z=-thickness）**：默认 6.3 × 9.45 × 0.045、圆角 0.2。
  三个节点：`card`（圆角矩形薄板，正面 / 侧边 / 背面三种角色）、`frame`（贴正面外沿的窄环，带宽 0.06、抬高 0.025，角色同侧边）、`gold`（外框内缩 0.17 的细环，带宽 0.018、抬高 0.026，角色 gold）。
  每个角色一个 primitive，平面法线，材质名 `web_<角色>`，UV 是整卡的平面投影（v=0 在图的顶边）。GLB 由 `pipeline/core.mjs` 直接写二进制，不依赖 Blender。
- **图层契约**：背景决定成品尺寸，四张图尺寸必须一致（**不一致就报错，不自动缩放**）。主体必须是真带 alpha 的抠图（画出来的棋盘格不算）。
  文字三种读法：alpha；黑底亮字（亮度转不透明度，保留原色）；白底深字（反相亮度转不透明度）。线描图是白底墨线（暗底亮线会反相），
  也可以从主体的 alpha 轮廓加内部边缘推导（清单里写 `{"from":"subject","mode":"edges"}` 或省略）。线描图不是直接盖在卡面上的一层：它用主体的 su 采样，并被主体 alpha 遮住。
- **校验**拦住：尺寸不一致、主体没有真透明像素、线描图不是白底墨线、图太小（短边 < 256）。构建失败时退出码为 1，不产出目录（先写暂存目录，成功后才换名）。
- 页面「全息卡片」页签用同一份 `pipeline/core.mjs` 在浏览器里构建并渲染（2D / 3D），「下载模型」得到同样内容的 ZIP。示例素材由 `node tools/make-model-sample.mjs` 生成（合成图形）。

### 预装模型

`assets/models/` 下有两个预装模型，页面上点一下即可载入（直接读 `model.json` + `card.glb` + 图层，不重新构建）：
「示例水晶」（由 `assets/model-sample/` 的合成图形构建，可再生）与「超级蒂安希」（由 `../holo-card-studio/assets/mega-diancie` 构建，1248×1744）。
「下载模型」得到的 ZIP 与仓库里的文件逐字节一致；拖过滑杆后，`model.json` 里的视差 / 安全区随当前参数一起带走。开始上传自己的图时，预装模型自动卸掉。

### 特效与滑杆

`js/modelfx.js`：数据驱动的箔面场（wave / ripple / noise / voronoi）、色带、混合（overlay / softLight / screen）、闪光（扫光、描金边、闪星、箔闪点），编译成 GLSL；
特效同样只按「表面角色」和「图层名」绑定。七个预置：无特效、经典镭射、粉钻、翡翠极光、古金（参数取自参考仓库的 `effect.json`），以及自写的冰晶、星云。

- **描金边**：线描图不是直接盖在卡面上的一层 —— 它用主体的 su 采样、被主体 alpha 遮住，只作为特效输入。
  光带（扫光）随视角在卡面上移动，扫到主体时轮廓才亮：`col += color * line * inside(su) * 主体.a * 扫光 * 强度`，`line = 1 - smoothstep(range, 线描图)`。
  预置里的描金边增益比参考仓库调高（参考值 0.12–0.22 只是很淡的一层亮色），古金原本没有描金边，这里补了一道。
- 特效强度为 0 时画面与无特效逐像素相同；辉光走合成器 Bloom。
- 滑杆：特效强度 / 描金边（默认 1.8）/ 扫光（默认 1.2）/ 闪点 / 辉光；主体深度（默认 0.5）/ 背景深度 / 主体缩放 / 主体位置 X·Y。「重置参数」回到默认值。
- 3D：图层带 mipmap 与各向异性过滤（旋转时不闪）；自动旋转按真实时间走（帧率波动时转速不变）。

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

## 验证（`docs/analysis/test_v0-4-0.log`，259 项全过）

- `node test/validate.mjs`（40 项，纯 Node）：节点图参数逐项能在 `dump_*.txt` 里找到、Simple Star 冲激响应、AgX 查找表、GLSL 生成。
- `node test/pipeline.test.mjs`（73 项，纯 Node）：清单、图层登记（文字三种读法 / 线描图三种输入 / 从主体推导）、校验报错、几何与 GLB 结构、视差公式、一条命令（好输入产出模型目录，坏输入退出码 1 且不产出）、预装模型（两个模型的 `model.json` / `card.glb` / 图层校验；示例水晶与重新构建逐像素一致）、PNG / ZIP。
  旁边有 `../holo-card-studio` 时（只读）再与它的 `assets/mega-diancie` → `models/mega-diancie` 对照 6 项：主体 / 背景 / 文字图层逐像素一致，线描图 mean 0.42 / max 10，`card.glb` 的节点、角色、位置、法线、索引逐值一致（只有金线环的 UV 不同：参考按环自身外框投影，这里按整卡投影），`model.json` 的几何 / 角色 / 尺寸 / 视差 / 安全区一致；没有该目录则跳过这 6 项。
- `node test/with-browser.mjs test/smoke.mjs test/capture_truth.mjs test/capture_probes.mjs test/capture_bandflip.mjs test/ui_upload.mjs test/capture_site.mjs test/model_render.mjs test/preview_angle.mjs test/mobile.mjs`（146 项，无头 Chrome；启动时先确认是真实 GPU，掉到软件渲染就直接报错）：
  - `preview_angle.mjs`（7 项）：自动摆动的 yaw 始终在露脸区间；固定角度停在 yaw −0.30；摆动两端中央被环带烧白的比例 ≈ 0（正视时 34–39%），双卡两端都显示图片 A；跟随鼠标仍能换到图片 B。
  - `mobile.mjs`（12 项，390×844 触屏模拟）：无横向溢出、单列、预览吸顶、滚到底最后一个按钮可见、触摸拖动倾斜、全屏预览与退出、全息卡片预装模型可载入、3D 单指旋转。
  - `model_render.mjs`（44 项，全息卡片的渲染验证）：预装模型载入与下载（ZIP 与仓库文件逐字节一致）；6 个视角下，主体遮罩 / 文字遮罩 / 背景 / 线描图逐像素等于「按契约在 JS 里重算的期望值」（max|Δ| ≤ 0.0067）；
    主体重心位移与视差公式最大偏差 0.00002 uv，背景特征位移最大偏差 0.00015 uv，两者方向相反；文字重心在各视角下不动；卡面边缘一圈没有主体像素、没有像素被裁掉；
    七个预置都能编译渲染；特效强度 0 与无特效逐像素一致；描金边逐像素等于「线描墨线 × 主体 alpha × 扫光」，光带扫到主体时轮廓发亮（848 个亮像素）、带外为 0，主体之外不漏；
    滑杆改主体深度 / 背景深度 / 主体缩放后的位移与面积符合公式；超级蒂安希按它自己的视差参数平移；3D 下的双卡直接切到全息卡片时 3D 画布收起、不留残影；自动旋转按真实时间走；
    尺寸不一致 / 主体是假抠图时页面报错且不产出模型。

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

| 全息卡片（`model_render.mjs`，画布 uv 位移，v 向下） | yaw −0.5 | yaw +0.5 | pitch +0.25 | yaw 0.35 / pitch −0.2 |
|---|---|---|---|---|
| 主体重心位移（实测 / 公式） | +0.0306 / +0.0306 | −0.0306 / −0.0306 | +0.0143 / +0.0143 | −0.0205, −0.0121 / −0.0204, −0.0121 |
| 背景特征位移（实测 / 公式） | −0.0077 / −0.0076 | +0.0077 / +0.0076 | −0.0035 / −0.0036 | +0.0050, +0.0031 / +0.0051, +0.0030 |

## 目录

```text
index.html            页面（结构与 PerlerBeads 一致：大类切换 / ① 图片来源 / ② 参数 / 预览 / 页脚）
css/style.css         奶油乳胶拟物主题（自 PerlerBeads 复制）+ HoloCard 扩展（素材角标 A/B、槽位选择、大类切换）
js/core.js            节点图参数 + GLSL 生成（材质 / 眩光 / 视图变换），纯函数
js/render.js          WebGL2 渲染器：材质 → 眩光 → 视图变换；2D / 3D 共用；全息卡片（角色 / 图层绑定 + 2.5D 视差 + 特效）
js/modelfx.js         全息卡片的特效预置与 GLSL 生成（箔面场 / 色带 / 混合 / 扫光 / 描金边 / 闪星 / 箔闪点）
js/view3d.js          3D 自由视角（Three.js 相机 + OrbitControls）
js/app.js             页面交互（大类、双卡 / 单卡 / 全息卡片工作区、参数、导出）
js/agx_lut.js         Blender 5.2 AgX 查找表（由 docs/analysis/export_agx.py 导出）
js/vendor/            three.js r160（自 PerlerBeads 复制）
pipeline/core.mjs     全息卡片流水线（纯函数，Node 与浏览器共用）：清单、图层登记、校验、几何、GLB 读写、视差、打包
pipeline/png.mjs      零依赖 PNG 读写（Node）；pipeline/build.mjs 一条命令；pipeline/sample.mjs 示例图层
assets/presets/       内置素材（8 张）；assets/model-sample/ 全息卡片示例素材（card.json + 三张图，可再生）
assets/models/        预装模型（示例水晶 / 超级蒂安希）：card.glb + layers/*.png + model.json + index.json
tools/serve.mjs       零依赖静态服务器；tools/pngcrop.mjs 分析用 PNG 裁剪；tools/make-model-sample.mjs 重新生成示例素材；tools/build-prebuilt.mjs 重新生成预装模型
test/                 validate / pipeline.test / smoke / capture_truth / capture_probes / capture_bandflip / ui_upload / capture_site / model_render + with-browser
docs/analysis/        .blend 解析与真值脚本、dump、Blender 真值/参考渲染、网页对照图（shots/）、测试日志
docs/archive/         变更文档（version/）与开发者日志（CHANGELOG.md）
docs/deploy/          工具导航页（escapeey.cn 根页）的源码副本
.github/workflows/    pages.yml：push main → GitHub Pages
双面闪卡.blend / 密集镭射.blend / 玻璃碎片镭射.blend / textures/   原始 Blender 工程与贴图
```

## 部署

push `main` → GitHub Actions（`.github/workflows/pages.yml`）→ GitHub Pages，地址 **https://escapeey.cn/HoloCard/**（与 HoloSticker 同一套：自定义域名下的项目子路径）。

- 首次：仓库 Settings → Pages → Source 选 **GitHub Actions**。
- 站点是纯静态、零依赖，页面全部用相对路径；工作流只把 `index.html` / `css` / `js` / `assets` / `pipeline/core.mjs` 放进 `_site`（不带 `.blend`、`docs`、测试），约 38 MB（内置素材 27 MB、预装模型 7 MB）。
- 工具导航页（https://escapeey.cn/ ）的源码副本在 `docs/deploy/site-root-index.html`，已加上「镭射卡生成器」入口；改完后需要把导航页发布出去。

## 回溯纪律

每次改动可回溯：**版本号 + git commit + 开发者日志 + 变更文档**。

- 版本号 `vX.Y.Z`：大版本（产品方向级改动）/ 中版本（新功能或内容集变化）/ bugfix（修正）。
- 变更文档：`docs/archive/version/vX-Y-Z.md`，含六个回溯点（改动原因 / 改动方案 / 最终改动方案 / 改动结果 / 遗留事项 / 风险点）。
- 开发者日志：`docs/archive/CHANGELOG.md`，按版本记录时间点、回溯点文件路径、git commit 位置。
- git：每个版本三个提交 —— H1 代码（`feat: vX.Y.Z …`）、H2 文档（`docs: vX.Y.Z 变更文档 + 开发者日志`）、H3 回填 H2 哈希（`chore: …`）。

## 许可

- `js/core.js`、`js/render.js`、`js/agx_lut.js` 派生自 Blender 5.2.3（e13b728c6880）源码与数据文件，按 **GPL-2.0-or-later** 授权（Voronoi 部分 MIT AND GPL-2.0-or-later）。
- `pipeline/`、`js/modelfx.js`（全息卡片流水线与特效）与 `assets/model-sample/`（合成图形示例）为本项目自写；方案借鉴自 holo-card-studio 的「全息卡模型」与 `effect.json` 特效包（只读参考，未拷贝其代码）。
- `assets/models/mega-diancie/` 的图层来自 holo-card-studio 的 `assets/mega-diancie`（宝可梦角色的同人美术），按用户要求作为预装模型入库；公开分发前请自行确认权利，不需要时删掉该目录即可（`assets/models/index.json` 里同步去掉）。
- `js/vendor/`（three.js r160，MIT）、`css/fonts/`（Geist，OFL-1.1）、`css/style.css` 与页面结构（自 PerlerBeads 复制）保持各自原许可。
- 项目整体对外许可由项目所有者决定；若要闭源分发，需要先替换上述派生文件（例如改用自写的 AgX 近似、去掉 Blender 派生的着色器代码）。
