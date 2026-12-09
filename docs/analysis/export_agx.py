"""Export Blender 5.2's AgX view transform (sRGB display) for the web port and validate the port formula.

Blender 5.2 config.ocio: view "AgX" on display sRGB = view transform "AgX Base Rec.1886":
    scene linear Rec.709 -> ACES2065-1 -> Linear FilmLight E-Gamut      (two 3x3 matrices)
    -> AllocationTransform lg2 [-12.47393, 12.5260688117]               (log2 shaper -> [0,1])
    -> FileTransform AgX_Base_sRGB.cube (57^3, tetrahedral)             (-> Rec.1886 encoded)
    -> Rec.1886 EOTF (^2.4) -> sRGB OETF (display)

Outputs js/agx_lut.js  (M1 = Rec.709 -> E-Gamut matrix, LUT as base64 of little-endian uint16 RGB)
and prints the error of the ported formula against OCIO / against a Blender patch render.

Usage: blender -b --python-exit-code 1 --python docs/analysis/export_agx.py
"""
import bpy
import os
import sys
import json
import base64
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATAFILES = bpy.utils.system_resource('DATAFILES')
CFG = os.path.join(DATAFILES, "colormanagement", "config.ocio")
CUBE = os.path.join(DATAFILES, "colormanagement", "luts", "AgX_Base_sRGB.cube")
ALLOC_MIN, ALLOC_MAX = -12.47393, 12.5260688117

import PyOpenColorIO as ocio

cfg = ocio.Config.CreateFromFile(CFG)

# ---- 1) M1: scene linear Rec.709 -> Linear FilmLight E-Gamut ----
proc = cfg.getProcessor("Linear Rec.709", "Linear FilmLight E-Gamut").getDefaultCPUProcessor()
basis = np.eye(3, dtype=np.float32)
proc.applyRGB(basis)
M1 = basis.T.copy()  # columns = images of the basis vectors
print("M1", json.dumps([[round(float(v), 10) for v in row] for row in M1]))

# ---- 2) LUT ----
size = None
rows = []
with open(CUBE, "r", encoding="utf-8") as f:
    for line in f:
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("LUT_3D_SIZE"):
            size = int(s.split()[1])
            continue
        if s[0].isalpha() or s.startswith('"'):
            continue
        rows.append([float(v) for v in s.split()])
lut = np.array(rows, dtype=np.float64).reshape(size, size, size, 3)  # [b][g][r] (R varies fastest)
print("LUT", size, lut.shape, "min", lut.min(), "max", lut.max())

# ---- 3) ported formula (numpy, float64) ----
def srgb_oetf(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055)

def tetrahedral(lut, p):
    """p: (n,3) in [0,1]; OCIO TetrahedralLut3DRenderer::apply"""
    n = lut.shape[0]
    x = np.clip(p, 0.0, 1.0) * (n - 1)
    i0 = np.minimum(np.floor(x).astype(int), n - 2)
    f = x - i0
    def at(dx, dy, dz):
        return lut[i0[:, 2] + dz, i0[:, 1] + dy, i0[:, 0] + dx]
    c000, c111 = at(0, 0, 0), at(1, 1, 1)
    fx, fy, fz = f[:, 0:1], f[:, 1:2], f[:, 2:3]
    out = np.empty_like(c000)
    m = (fx > fy)[:, 0]
    a = m & (fy > fz)[:, 0]
    out[a] = (1 - fx[a]) * c000[a] + (fx[a] - fy[a]) * at(1, 0, 0)[a] + (fy[a] - fz[a]) * at(1, 1, 0)[a] + fz[a] * c111[a]
    a = m & ~(fy > fz)[:, 0] & (fx > fz)[:, 0]
    out[a] = (1 - fx[a]) * c000[a] + (fx[a] - fz[a]) * at(1, 0, 0)[a] + (fz[a] - fy[a]) * at(1, 0, 1)[a] + fy[a] * c111[a]
    a = m & ~(fy > fz)[:, 0] & ~(fx > fz)[:, 0]
    out[a] = (1 - fz[a]) * c000[a] + (fz[a] - fx[a]) * at(0, 0, 1)[a] + (fx[a] - fy[a]) * at(1, 0, 1)[a] + fy[a] * c111[a]
    a = ~m & (fz > fy)[:, 0]
    out[a] = (1 - fz[a]) * c000[a] + (fz[a] - fy[a]) * at(0, 0, 1)[a] + (fy[a] - fx[a]) * at(0, 1, 1)[a] + fx[a] * c111[a]
    a = ~m & ~(fz > fy)[:, 0] & (fz > fx)[:, 0]
    out[a] = (1 - fy[a]) * c000[a] + (fy[a] - fz[a]) * at(0, 1, 0)[a] + (fz[a] - fx[a]) * at(0, 1, 1)[a] + fx[a] * c111[a]
    a = ~m & ~(fz > fy)[:, 0] & ~(fz > fx)[:, 0]
    # fy >= fx >= fz：四面体 000-010-110-111
    out[a] = (1 - fy[a]) * c000[a] + (fy[a] - fx[a]) * at(0, 1, 0)[a] + (fx[a] - fz[a]) * at(1, 1, 0)[a] + fz[a] * c111[a]
    return out

def trilinear(lut, p):
    n = lut.shape[0]
    x = np.clip(p, 0.0, 1.0) * (n - 1)
    i0 = np.minimum(np.floor(x).astype(int), n - 2)
    f = x - i0
    out = np.zeros((len(p), 3))
    for dz in (0, 1):
        for dy in (0, 1):
            for dx in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out += w[:, None] * lut[i0[:, 2] + dz, i0[:, 1] + dy, i0[:, 0] + dx]
    return out

def port(rgb, lut, interp=tetrahedral, shaper_min=ALLOC_MIN, shaper_max=ALLOC_MAX):
    c = rgb @ M1.T
    t = (np.log2(np.maximum(c, 1e-10)) - shaper_min) / (shaper_max - shaper_min)
    v = interp(lut, t)
    return srgb_oetf(np.power(np.clip(v, 0.0, 1.0), 2.4))

# ---- 4) reference: OCIO view transform (AgX on sRGB display) ----
tests = []
for g in np.geomspace(1e-4, 16.0, 60):
    tests.append([g, g, g])
for r in np.geomspace(1e-3, 8.0, 12):
    for g in np.geomspace(1e-3, 8.0, 12):
        for b in np.geomspace(1e-3, 8.0, 12):
            tests.append([r, g, b])
tests = np.array(tests, dtype=np.float64)
ref = None
try:
    # 场景线性 → 显示 sRGB，视图 AgX（display / view / look / direction 五参重载）
    p = cfg.getProcessor("Linear Rec.709", "sRGB", "AgX", ocio.TRANSFORM_DIR_FORWARD)  # (src, display, view, direction)
    cpu = p.getDefaultCPUProcessor()
    ref = tests.astype(np.float32).copy()
    cpu.applyRGB(ref)
    ref = ref.astype(np.float64)
    print("OCIO reference OK (display sRGB / view AgX), n =", len(tests))
except Exception as e:
    print("OCIO view processor unavailable:", e)

if ref is not None:
    for name, interp in (("tetrahedral", tetrahedral), ("trilinear", trilinear)):
        err = np.abs(port(tests, lut, interp) - ref) * 255.0
        print(f"port[{name}] vs OCIO: mean {err.mean():.4f}  max {err.max():.4f} /255")
    for name, q in (("uint16", 65535.0), ("uint8", 255.0)):
        qlut = np.round(lut * q) / q
        err = np.abs(port(tests, qlut) - ref) * 255.0
        print(f"port[tetrahedral, {name}] vs OCIO: mean {err.mean():.4f}  max {err.max():.4f} /255")
    # 灰阶关键点
    for g in (0.05087608844041824, 0.18, 1.0):
        v = np.array([[g, g, g]])
        g32 = np.array([[g, g, g]], dtype=np.float32).copy()
        cpu.applyRGB(g32)
        print(f"gray {g}: ocio {np.round(g32[0]*255, 2)} port {np.round(port(v, lut)[0]*255, 2)}")
    # 备选 shaper 区间（cube 注释写的是 -10..+15）
    err = np.abs(port(tests, lut, tetrahedral, -10.0, 15.0) - ref) * 255.0
    print(f"port[tetrahedral, shaper -10..15] vs OCIO: mean {err.mean():.4f}  max {err.max():.4f} /255")

# ---- 5) export ----
q = np.round(np.clip(lut, 0.0, 1.0) * 65535.0).astype("<u2")
b64 = base64.b64encode(q.tobytes()).decode("ascii")
out_js = os.path.join(ROOT, "js", "agx_lut.js")
with open(out_js, "w", encoding="utf-8", newline="\n") as f:
    f.write("/*\n * agx_lut.js — Blender 5.2 AgX 视图变换（sRGB 显示）的查找表与矩阵，由 docs/analysis/export_agx.py 生成，请勿手改。\n")
    f.write(" * 来源：Blender 5.2 datafiles/colormanagement/config.ocio（view transform \"AgX Base Rec.1886\"）\n")
    f.write(" *       + luts/AgX_Base_sRGB.cube（57³，Rec.1886 编码输出）。许可见 README「许可」一节。\n */\n")
    f.write("(function (root) {\n  \"use strict\";\n")
    f.write(f"  root.HoloAgx = {{\n    size: {size},\n    alloc: [{ALLOC_MIN}, {ALLOC_MAX}],\n")
    f.write("    m1: [" + ", ".join(json.dumps(round(float(v), 10)) for v in M1.reshape(-1)) + "],\n")
    f.write(f"    data: \"{b64}\"\n  }};\n")
    f.write("})(typeof self !== \"undefined\" ? self : this);\n")
print("WROTE", out_js, os.path.getsize(out_js), "bytes")
