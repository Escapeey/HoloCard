"""Dump shader node trees, compositor, objects, images, render settings of a .blend.
Usage: blender -b <file.blend> --python dump_blend.py > blend_dump.txt
"""
import bpy


def dump_node_tree(nt, indent=0):
    pad = "  " * indent
    print(f"{pad}NODE TREE: {nt.name} ({nt.bl_idname})")
    if hasattr(nt, "interface"):
        for item in nt.interface.items_tree:
            if item.item_type == 'SOCKET':
                extra = ""
                if hasattr(item, "default_value"):
                    try:
                        extra = f" default={list(item.default_value) if hasattr(item.default_value,'__len__') else item.default_value}"
                    except Exception:
                        pass
                print(f"{pad}  {item.in_out}: {item.name} ({item.socket_type}){extra}")
    for node in nt.nodes:
        print(f"{pad}  NODE: {node.name} type={node.bl_idname} label='{node.label}' mute={node.mute}")
        if node.bl_idname in ('ShaderNodeGroup', 'CompositorNodeGroup', 'GeometryNodeGroup') and node.node_tree:
            print(f"{pad}    -> group: {node.node_tree.name}")
        for attr in ("operation", "data_type", "mode", "domain", "blend_type",
                     "interpolation", "distribution_method", "projection",
                     "transform_space", "filter_type", "use_premultiply"):
            if hasattr(node, attr):
                print(f"{pad}    {attr}={getattr(node, attr)}")
        if node.bl_idname == 'ShaderNodeValToRGB':
            cr = node.color_ramp
            print(f"{pad}    ramp interpolation={cr.interpolation} hue={cr.hue_interpolation}")
            for el in cr.elements:
                print(f"{pad}    stop pos={el.position} color={list(el.color)}")
        if node.bl_idname == 'ShaderNodeVectorMath' and hasattr(node, 'operation'):
            pass
        if hasattr(node, "image") and node.image:
            print(f"{pad}    image={node.image.name} path={node.image.filepath} colorspace={node.image.colorspace_settings.name}")
        if hasattr(node, "texture") and node.texture:
            tex = node.texture
            print(f"{pad}    texture={tex.name} type={tex.type}")
            for tattr in ("noise_scale", "noise_depth", "noise_basis", "musgrave_type", "voronoi_distance", "wave_type", "noise_intensity"):
                if hasattr(tex, tattr):
                    print(f"{pad}      tex.{tattr}={getattr(tex, tattr)}")
        if node.bl_idname == 'ShaderNodeTexNoise':
            print(f"{pad}    noise_dimensions={node.noise_dimensions} normalize={node.normalize}")
        if node.bl_idname == 'ShaderNodeTexVoronoi':
            print(f"{pad}    voronoi_dimensions={node.voronoi_dimensions} feature={node.feature} distance={node.distance}")
        if node.bl_idname == 'ShaderNodeTexWave':
            print(f"{pad}    wave_type={node.wave_type} bands_direction={getattr(node,'bands_direction',None)} rings_direction={getattr(node,'rings_direction',None)} wave_profile={node.wave_profile}")
        if node.bl_idname == 'ShaderNodeMapping':
            print(f"{pad}    vector_type={node.vector_type}")
        if node.bl_idname == 'ShaderNodeBsdfPrincipled':
            print(f"{pad}    distribution={node.distribution} subsurface_method={getattr(node,'subsurface_method',None)}")
        if node.bl_idname == 'ShaderNodeUVMap':
            print(f"{pad}    uv_map={node.uv_map}")
        if node.bl_idname == 'ShaderNodeTexCoord':
            print(f"{pad}    object={node.object} from_instancer={node.from_instancer}")
        if node.bl_idname == 'CompositorNodeMixRGB':
            print(f"{pad}    use_clamp={node.use_clamp} use_alpha={node.use_alpha}")
        if node.bl_idname == 'ShaderNodeMix':
            print(f"{pad}    clamp_factor={node.clamp_factor} clamp_result={node.clamp_result}")
        for inp in node.inputs:
            val = ""
            if not inp.links and hasattr(inp, "default_value"):
                try:
                    v = inp.default_value
                    val = f" = {list(v) if hasattr(v, '__len__') else v}"
                except Exception:
                    pass
            linked = ""
            if inp.links:
                linked = " <- " + ",".join(f"{l.from_node.name}.{l.from_socket.name}" for l in inp.links)
            print(f"{pad}    IN  {inp.name} ({inp.type}){val}{linked}")
        for out in node.outputs:
            if out.links:
                targets = ",".join(f"{l.to_node.name}.{l.to_socket.name}" for l in out.links)
                print(f"{pad}    OUT {out.name} -> {targets}")


print("=" * 70)
print("FILE:", bpy.data.filepath)
print("SCENE:", bpy.context.scene.name)
print("=" * 70)

print("\n### IMAGES ###")
for img in bpy.data.images:
    print(f"IMAGE: {img.name} size={img.size[:]} path={img.filepath} source={img.source} packed={bool(img.packed_file)} colorspace={img.colorspace_settings.name}")

print("\n### OBJECTS ###")
for obj in bpy.data.objects:
    print(f"\nOBJECT: {obj.name} type={obj.type} location={list(obj.location)} rotation={list(obj.rotation_euler)} scale={list(obj.scale)}")
    if obj.type == 'MESH':
        print(f"  mesh: {obj.data.name} verts={len(obj.data.vertices)} dims={list(obj.dimensions)}")
        xs = [v.co.x for v in obj.data.vertices]; ys = [v.co.y for v in obj.data.vertices]; zs = [v.co.z for v in obj.data.vertices]
        if xs:
            print(f"  local bbox: x[{min(xs):.4f},{max(xs):.4f}] y[{min(ys):.4f},{max(ys):.4f}] z[{min(zs):.4f},{max(zs):.4f}]")
        print(f"  uv_layers: {[uv.name for uv in obj.data.uv_layers]}")
        print(f"  materials: {[m.name if m else None for m in obj.data.materials]}")
        for m in obj.modifiers:
            print(f"  MODIFIER: {m.name} type={m.type}")
            if m.type == 'NODES' and m.node_group:
                dump_node_tree(m.node_group, indent=2)
    if obj.type == 'CAMERA':
        print(f"  camera: type={obj.data.type} lens={obj.data.lens} ortho_scale={obj.data.ortho_scale} clip={obj.data.clip_start}-{obj.data.clip_end}")
    if obj.type == 'LIGHT':
        print(f"  light: type={obj.data.type} energy={obj.data.energy} color={list(obj.data.color)} size={getattr(obj.data, 'size', None)}")

print("\n### MATERIALS ###")
for mat in bpy.data.materials:
    print(f"\nMATERIAL: {mat.name} use_nodes={mat.use_nodes} blend_method={getattr(mat,'blend_method',None)}")
    if mat.use_nodes:
        dump_node_tree(mat.node_tree, indent=1)

print("\n### ALL NODE GROUPS ###")
for ng in bpy.data.node_groups:
    dump_node_tree(ng)

print("\n### COMPOSITOR ###")
sc = bpy.context.scene
print(f"use_nodes={sc.use_nodes}")
comp = getattr(sc, "compositing_node_group", None) or getattr(sc, "node_tree", None)
if sc.use_nodes and comp:
    dump_node_tree(comp, indent=1)

print("\n### WORLD ###")
w = sc.world
if w and w.use_nodes:
    dump_node_tree(w.node_tree, indent=1)

print("\n### RENDER SETTINGS ###")
r = sc.render
print(f"engine={r.engine} res={r.resolution_x}x{r.resolution_y} pct={r.resolution_percentage} film_transparent={r.film_transparent}")
print(f"view_transform={sc.view_settings.view_transform} look={sc.view_settings.look} exposure={sc.view_settings.exposure} gamma={sc.view_settings.gamma}")
if hasattr(sc, "eevee"):
    e = sc.eevee
    for attr in ("use_bloom", "bloom_intensity", "bloom_threshold", "bloom_radius", "use_gtao", "gtao_distance", "gtao_factor", "use_ssr", "use_ssr_refraction", "use_motion_blur", "taa_render_samples", "use_raytracing"):
        if hasattr(e, attr):
            print(f"eevee.{attr}={getattr(e, attr)}")
if hasattr(sc, "cycles"):
    c = sc.cycles
    print(f"cycles.samples={c.samples} device={c.device}")
print("\nDONE")