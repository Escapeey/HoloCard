"""Render node-graph truth images from a HoloCard .blend.

The card material is replaced by a pure Emission shader fed by the node-graph colour
(the socket that feeds Principled Base Color / Emission Color), with strength 1;
compositor off, black world, Standard view transform, pixel filter off.
Cameras are identical to render_reference.py (scene camera + front ortho at y=-10).

Usage: blender -b <file.blend> --python render_truth.py -- <out_prefix>
"""
import bpy
import sys
import math

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
prefix = argv[0] if argv else "truth"

sc = bpy.context.scene
sc.render.use_compositing = False
sc.view_settings.view_transform = 'Standard'
sc.view_settings.look = 'None'
sc.view_settings.exposure = 0.0
sc.view_settings.gamma = 1.0
sc.eevee.taa_render_samples = 16
# 关闭像素滤波，便于逐像素对照（4.2+ 在 RenderSettings.filter_size）
if hasattr(sc.render, "filter_size"):
    sc.render.filter_size = 0.01
elif hasattr(sc.eevee, "filter_size"):
    sc.eevee.filter_size = 0.01

world = sc.world
if world and world.node_tree:
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.0, 0.0, 0.0, 1.0)

patched = []


def emission_from_base(nt, bsdf, tag):
    """把原理化 BSDF 换成纯发光：Base Color 的来源原样接过来，Strength = 1"""
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    if bsdf.inputs['Base Color'].is_linked:
        src = bsdf.inputs['Base Color'].links[0].from_socket
        nt.links.new(src, em.inputs['Color'])
        patched.append(f"{tag} <- {src.node.name}.{src.name}")
    else:
        # 边框材质：Base Color 是常数（金色），同样换成纯发光
        em.inputs['Color'].default_value = bsdf.inputs['Base Color'].default_value
        patched.append(f"{tag} <- constant Base Color")
    return em


for mat in bpy.data.materials:
    nt = mat.node_tree
    if not nt:
        continue
    out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not out or not out.inputs['Surface'].is_linked:
        continue
    surf = out.inputs['Surface'].links[0].from_node
    if surf.type == 'BSDF_PRINCIPLED':
        em = emission_from_base(nt, surf, mat.name)
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    elif surf.type == 'MIX_SHADER':
        # 混合着色器（玻璃碎片）：其中的原理化 BSDF 换成纯发光，自发光节点原样保留
        for inp in surf.inputs:
            if inp.type != 'SHADER' or not inp.is_linked:
                continue
            node = inp.links[0].from_node
            if node.type == 'BSDF_PRINCIPLED':
                em = emission_from_base(nt, node, f"{mat.name}/{node.name}")
                nt.links.new(em.outputs['Emission'], inp)
print("PATCHED", patched)

out = bpy.path.abspath("//docs/analysis/")

# 1) default perspective camera (as saved in the blend)
sc.render.filepath = out + prefix + ".png"
bpy.ops.render.render(write_still=True)
print("WROTE", sc.render.filepath)

# 2) front ortho camera (card faces -Y; camera at y=-10 looking +Y; ortho_scale 4.4 -> 1080x1920)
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
