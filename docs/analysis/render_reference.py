"""Render reference images from a HoloCard .blend (default camera + front ortho camera),
and dump card mesh details (verts / UVs / normals / material slots).
Usage: blender -b <file.blend> --python render_reference.py -- <out_prefix>
"""
import bpy
import sys
import math

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
prefix = argv[0] if argv else "reference"

print("\n### MESH DETAILS ###")
for obj in bpy.data.objects:
    if obj.type != 'MESH':
        continue
    me = obj.data
    print(f"\nMESH {obj.name} ({me.name}) verts={len(me.vertices)} polys={len(me.polygons)}")
    print(f"  matrix_world:\n{obj.matrix_world}")
    uv_layer = me.uv_layers.active.data if me.uv_layers.active else None
    for i, v in enumerate(me.vertices):
        uv = uv_layer[i].uv if uv_layer else None
        print(f"  V{i}: co={list(v.co)} normal={list(v.normal)} uv={list(uv) if uv else None}")
    for p in me.polygons:
        print(f"  POLY {p.index}: verts={list(p.vertices)} mat={p.material_index} normal={list(p.normal)}")

sc = bpy.context.scene
out = bpy.path.abspath("//docs/analysis/")

# 1) default camera render (as saved in blend)
sc.render.filepath = out + prefix + ".png"
bpy.ops.render.render(write_still=True)
print("WROTE", sc.render.filepath)

# 2) front ortho camera (card faces -Y; camera at -Y looking +Y)
cam_data = bpy.data.cameras.new("FrontOrtho")
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 4.4
cam_obj = bpy.data.objects.new("FrontOrtho", cam_data)
sc.collection.objects.link(cam_obj)
cam_obj.location = (0.0, -10.0, 0.0)
cam_obj.rotation_euler = (math.pi / 2, 0.0, 0.0)
old_cam = sc.camera
sc.camera = cam_obj
old_res = (sc.render.resolution_x, sc.render.resolution_y)
sc.render.resolution_x = 1080
sc.render.resolution_y = 1920
sc.render.filepath = out + prefix + "_front.png"
bpy.ops.render.render(write_still=True)
print("WROTE", sc.render.filepath)
sc.camera = old_cam
sc.render.resolution_x, sc.render.resolution_y = old_res
print("DONE")