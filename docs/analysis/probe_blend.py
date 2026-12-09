"""Probe node-graph sockets of a HoloCard .blend: render each requested socket as a pure emission colour
(front ortho camera, no compositor, Standard view, float EXR) and dump pixel values as JSON.

Usage:
  blender -b <file.blend> --python probe_blend.py -- <out.json> [--vec] "节点.输出" ...

  --vec  : the listed sockets are vectors -> encode as 0.5 * v + 0.5 (decoded back in the output)
Sockets named "REFLECTION" probe the Texture Coordinate node's Reflection output.
"""
import bpy
import sys
import json
import math
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_path = argv[0]
vec_mode = "--vec" in argv
probes = [a for a in argv[1:] if a != "--vec"]

sc = bpy.context.scene
sc.render.use_compositing = False
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
sc.eevee.taa_render_samples = 1
if hasattr(sc.render, "filter_size"):
    sc.render.filter_size = 0.01
sc.render.image_settings.file_format = 'OPEN_EXR'
sc.render.image_settings.color_depth = '32'
sc.render.resolution_x = 1080
sc.render.resolution_y = 1920

world = sc.world
if world and world.node_tree:
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.0, 0.0, 0.0, 1.0)

cam_data = bpy.data.cameras.new("FrontOrtho")
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 4.4
cam_obj = bpy.data.objects.new("FrontOrtho", cam_data)
sc.collection.objects.link(cam_obj)
cam_obj.location = (0.0, -10.0, 0.0)
cam_obj.rotation_euler = (math.pi / 2, 0.0, 0.0)
sc.camera = cam_obj

mat = next(m for m in bpy.data.materials if m.node_tree and any(n.type == 'BSDF_PRINCIPLED' and n.inputs['Base Color'].is_linked for n in m.node_tree.nodes))
nt = mat.node_tree
out_node = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
em = nt.nodes.new('ShaderNodeEmission')
em.inputs['Strength'].default_value = 1.0
nt.links.new(em.outputs['Emission'], out_node.inputs['Surface'])
if vec_mode:
    # v -> 0.5 * v + 0.5
    mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY_ADD'
    mul.inputs[1].default_value = (0.5, 0.5, 0.5); mul.inputs[2].default_value = (0.5, 0.5, 0.5)
    nt.links.new(mul.outputs['Vector'], em.inputs['Color'])

W, H = 1080, 1920
S = H / 4.4  # px per world unit
result = {"material": mat.name, "px_per_unit": S, "probes": {}}

def find_socket(spec):
    if spec == "REFLECTION":
        node = next(n for n in nt.nodes if n.type == 'TEX_COORD' and n.outputs['Reflection'].is_linked)
        return node.outputs['Reflection']
    name, sock = spec.rsplit('.', 1)
    node = nt.nodes[name]
    return node.outputs[sock]

for spec in probes:
    src = find_socket(spec)
    nt.links.new(src, mul.inputs[0] if vec_mode else em.inputs['Color'])
    path = bpy.path.abspath("//docs/analysis/_probe_tmp.exr")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    bpy.data.images.remove(img)
    if vec_mode:
        px = (px - 0.5) * 2.0

    def at(x, y_top):  # y_top: 0 = top row
        v = px[H - 1 - y_top, x, :3]
        return [round(float(c), 6) for c in v]

    # 采样：卡片上一条横线（点阵中心附近）+ 若干网格点
    samples = {}
    for x in range(300, 360, 2):
        samples[f"{x},930"] = at(x, 930)
    for gy in range(-750, 751, 250):
        for gx in range(-450, 451, 150):
            x = int(round(W / 2 + gx)); y = int(round(H / 2 - gy))
            samples[f"card({gx},{gy})"] = at(x, y)
    result["probes"][spec] = samples
    print("PROBED", spec, at(330, 930))

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False, indent=1)
print("DONE", out_path)
