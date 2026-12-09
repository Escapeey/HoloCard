"""Render a grid of emission patches through Blender's view transforms (Standard / AgX) and dump the PNG values.

Used to validate the web port of the view transform (js/core.js + js/agx_lut.js) against Blender itself.
Usage: blender -b --python-exit-code 1 --python docs/analysis/agx_patches.py -- <out.json> [AgX|Standard]
"""
import bpy
import sys
import os
import json
import math
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_path = argv[0] if argv else "agx_patches.json"
view = argv[1] if len(argv) > 1 else "AgX"

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.view_settings.view_transform = view
sc.view_settings.look = 'None'
sc.view_settings.exposure = 0.0
sc.view_settings.gamma = 1.0
sc.eevee.taa_render_samples = 1
if hasattr(sc.render, "filter_size"):
    sc.render.filter_size = 0.01
sc.render.resolution_x = 256
sc.render.resolution_y = 256
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGB'
sc.render.image_settings.color_depth = '8'

N = 16
tests = []
for b in np.geomspace(0.002, 6.0, N):
    for g in np.geomspace(0.002, 6.0, N):
        r = 0.05087608844041824
        tests.append([r, g, b])
tests = np.array(tests, dtype=np.float32)
img = bpy.data.images.new("patches", N, N, alpha=False, float_buffer=True)
img.colorspace_settings.name = 'Non-Color'
px = np.ones((N, N, 4), dtype=np.float32)
px[..., :3] = tests.reshape(N, N, 3)
img.pixels.foreach_set(px.ravel())

me = bpy.data.meshes.new("plane")
me.from_pydata([(-N, -N, 0), (N, -N, 0), (N, N, 0), (-N, N, 0)], [], [(0, 1, 2, 3)])
uv = me.uv_layers.new(name="UV")
for i, co in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
    uv.data[i].uv = co
obj = bpy.data.objects.new("plane", me)
sc.collection.objects.link(obj)
mat = bpy.data.materials.new("emit")
nt = mat.node_tree
out_node = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
tex = nt.nodes.new('ShaderNodeTexImage')
tex.image = img
tex.interpolation = 'Closest'
tex.extension = 'EXTEND'
em = nt.nodes.new('ShaderNodeEmission')
em.inputs['Strength'].default_value = 1.0
nt.links.new(tex.outputs['Color'], em.inputs['Color'])
nt.links.new(em.outputs['Emission'], out_node.inputs['Surface'])
me.materials.append(mat)

world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
sc.world = world

cam_data = bpy.data.cameras.new("cam")
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 2 * N
cam = bpy.data.objects.new("cam", cam_data)
cam.location = (0, 0, 10)
sc.collection.objects.link(cam)
sc.camera = cam

png = os.path.join(os.path.dirname(out_path), "_agx_patches_tmp.png")
sc.render.filepath = png
bpy.ops.render.render(write_still=True)
res = bpy.data.images.load(png)
rp = np.array(res.pixels[:], dtype=np.float32).reshape(256, 256, 4)
rows = []
for i, t in enumerate(tests):
    cx = i % N
    cy = i // N  # image row 0 = bottom
    x = int((cx + 0.5) * 256 / N)
    y = int((cy + 0.5) * 256 / N)
    rows.append({"in": [float(v) for v in t], "out8": [int(round(float(v) * 255)) for v in rp[y, x, :3]]})
with open(out_path, "w", encoding="utf-8") as f:
    json.dump({"view": view, "display": sc.display_settings.display_device, "patches": rows}, f)
print("WROTE", out_path, "sample", rows[0], rows[120])
