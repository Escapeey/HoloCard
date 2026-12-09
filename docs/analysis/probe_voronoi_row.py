"""Dump a full pixel row of the fractal Voronoi Distance (front ortho camera) for several Detail values.
Usage: blender -b <file.blend> --python probe_voronoi_row.py -- <out.json> <voronoi node name> <row_y_from_top>
"""
import bpy, sys, json, math
import numpy as np
argv = sys.argv[sys.argv.index("--") + 1:]
out_path, node_name, row_y = argv[0], argv[1], int(argv[2])
sc = bpy.context.scene
sc.render.use_compositing = False
sc.view_settings.view_transform = 'Standard'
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
cam_data = bpy.data.cameras.new("FrontOrtho"); cam_data.type = 'ORTHO'; cam_data.ortho_scale = 4.4
cam_obj = bpy.data.objects.new("FrontOrtho", cam_data); sc.collection.objects.link(cam_obj)
cam_obj.location = (0.0, -10.0, 0.0); cam_obj.rotation_euler = (math.pi / 2, 0.0, 0.0)
sc.camera = cam_obj
mat = next(m for m in bpy.data.materials if m.node_tree and any(n.name == node_name for n in m.node_tree.nodes))
nt = mat.node_tree
vor = nt.nodes[node_name]
out_node = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Strength'].default_value = 1.0
nt.links.new(vor.outputs['Distance'], em.inputs['Color'])
nt.links.new(em.outputs['Emission'], out_node.inputs['Surface'])
orig = vor.inputs['Detail'].default_value
res = {"px_per_unit": 1920 / 4.4, "row_y": row_y, "rows": {}}
for d in [0.0, 1.0, 2.0, 3.0, 4.0, 5.0]:
    vor.inputs['Detail'].default_value = d
    path = bpy.path.abspath("//docs/analysis/_probe_tmp.exr")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(1920, 1080, 4)
    bpy.data.images.remove(img)
    res["rows"][str(d)] = [round(float(v), 6) for v in px[1920 - 1 - row_y, :, 0]]
vor.inputs['Detail'].default_value = orig
json.dump(res, open(out_path, "w"))
print("WROTE", out_path)
