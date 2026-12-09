"""Print Voronoi node options that the generic dump does not show (Normalize). Usage: blender -b <file.blend> --python dump_voronoi.py"""
import bpy
for mat in bpy.data.materials:
    if not mat.node_tree:
        continue
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_VORONOI':
            props = {p.identifier: getattr(n, p.identifier) for p in n.bl_rna.properties if not p.is_readonly and p.identifier in ("normalize", "voronoi_dimensions", "feature", "distance")}
            print("VORONOI", mat.name, n.name, props, "inputs:", [s.name for s in n.inputs if not s.is_linked and s.name not in ("Vector", "W")])
