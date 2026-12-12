# A big model made small for the game (the stupa's name stele, 尊勝和平滿願寶塔 on a dragon-turtle: models/stupa-stele.glb):
# decimated, unwrapped into a new atlas, and the full model's colour and carving (as a normal map) baked onto the small
# one; stood on its foot (origin at its foot's middle, its front toward glTF +Z), `height` m tall. Run in Blender (5.x):
#   blender -b --python scripts/bake-stele.py -- <in.glb> <out.raw.glb> <triangles> <atlas px> <height m> [tablet scale=4] [seal scale=3]
#   RDO=1 RDO_DATA=0.6 node scripts/ktx2-model.mjs <out.raw.glb> client/public/assets/models/stupa-stele.glb
# As built: Meshy AI's Dragon Guardian Peace Monument (1.75 M triangles, 4k textures); 20000; 2048; 5; tablet 4, seal 3
# (the inscription tablet and the small seal are each one flat front-projected island, drawn 4x / 3x larger than the rest).
# Welded before it is made small (imported with merge_vertices, then any doubles merged): glTF splits the vertices at every
# texture seam, and reduced as split each patch shrank on its own, the seams opened into cracks, and the bake's rays through
# them painted red and white slivers along the carving (re-baked so 2026-12-11; islands kept further apart too).
import bpy, bmesh, sys, math, os
from mathutils import Vector
args = sys.argv[sys.argv.index('--') + 1:]
src, out, TRIS, SIZE, HEIGHT = args[0], args[1], int(args[2]), int(args[3]), float(args[4])
TABLET_K = float(args[5]) if len(args) > 5 else 4.0
SEAL_K = float(args[6]) if len(args) > 6 else 3.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src, merge_vertices=True)
sc = bpy.context.scene
def only(*objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[-1]
high = next(o for o in sc.objects if o.type == 'MESH')
for o in list(sc.objects):
    if o is not high: bpy.data.objects.remove(o, do_unlink=True)
only(high); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
def tris(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)
# the small one
low = high.copy(); low.data = high.data.copy(); low.name = 'stele'; sc.collection.objects.link(low)
only(low)
bm = bmesh.new(); bm.from_mesh(low.data)
span = max(max(v.co[i] for v in bm.verts) - min(v.co[i] for v in bm.verts) for i in range(3))
n0 = len(bm.verts); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=span * 1e-5)
print('WELD', n0, '->', len(bm.verts)); bm.to_mesh(low.data); bm.free()
m = low.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, TRIS / tris(low)); m.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier='d')
while low.data.uv_layers: low.data.uv_layers.remove(low.data.uv_layers[0])
low.data.uv_layers.new(name='UVMap')
for p in low.data.polygons: p.use_smooth = True
print('LOW tris', tris(low))
def image(name, colour, srgb):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    im.generated_color = colour
    im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return im
col, nor = image('stele_col', (0.5, 0.5, 0.5, 1), True), image('stele_nor', (0.5, 0.5, 1, 1), False)
mat = bpy.data.materials.new('stele'); mat.use_nodes = True; mat.use_backface_culling = True
nt = mat.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
target = nt.nodes.new('ShaderNodeTexImage'); nt.nodes.active = target
low.data.materials.clear(); low.data.materials.append(mat)
# its atlas
only(low)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.008, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
try:
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
except Exception as e: print('SCALE', e)
# the inscription tablet and the seal (flat, facing the front = Blender -Y; model units of the Meshy source): each a single
# front-projected island, blown up about its old centre so the characters get several times the texels
bpy.ops.object.mode_set(mode='OBJECT')
me = low.data; uvd = me.uv_layers[0].data
def uv_of(p): return [uvd[l].uv for l in p.loop_indices]
def uv_area(p):
    a, b, c = uv_of(p)[:3]; return abs((b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1])) / 2
dens = math.sqrt(sum(uv_area(p) for p in me.polygons) / sum(p.area for p in me.polygons))  # uv units per metre after average_islands_scale
def plate(name, y0, y1, x0, x1, z0, z1, k):
    fs = [p for p in me.polygons if p.normal[1] < -0.9 and y0 <= p.center[1] <= y1 and x0 <= p.center[0] <= x1 and z0 <= p.center[2] <= z1]
    if not fs: print('PLATE', name, 'NONE'); return
    cen = sum((sum((Vector(u) for u in uv_of(p)), Vector((0, 0))) / 3 for p in fs), Vector((0, 0))) / len(fs)
    vs = [me.vertices[i].co for p in fs for i in p.vertices]
    mx, mz = (min(v.x for v in vs) + max(v.x for v in vs)) / 2, (min(v.z for v in vs) + max(v.z for v in vs)) / 2
    for p in fs:
        for l in p.loop_indices:
            c = me.vertices[me.loops[l].vertex_index].co
            uvd[l].uv = (cen.x + (c.x - mx) * dens * k, cen.y + (c.z - mz) * dens * k)
    print('PLATE', name, len(fs), 'faces; x', round(min(v.x for v in vs), 3), round(max(v.x for v in vs), 3), 'z', round(min(v.z for v in vs), 3), round(max(v.z for v in vs), 3), 'y', round(min(v.y for v in vs), 3), round(max(v.y for v in vs), 3), 'scale', k)
plate('tablet', -0.006, 0.006, -0.17, 0.17, -0.115, 0.585, TABLET_K)
plate('seal', -0.032, -0.022, -0.10, 0.08, 0.69, 0.86, SEAL_K)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
try:
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=0.007)
except Exception as e: print('PACK', e)
bpy.ops.object.mode_set(mode='OBJECT')
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
dim = Vector([max(v[i] for v in low.bound_box) - min(v[i] for v in low.bound_box) for i in range(3)])
reach = max(dim) * 0.012  # (how far the small one strays from the full one's surface, about)
def bake(kind, im, samples, **kw):
    target.image = im; sc.cycles.samples = samples
    only(high, low, active=low)
    bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=reach, max_ray_distance=reach * 3, margin=16, use_clear=False, **kw)
    print('BAKED', kind)
bake('DIFFUSE', col, 4, pass_filter={'COLOR'})
bake('NORMAL', nor, 4, normal_space='TANGENT')
d = os.path.dirname(out)
for im, name in ((col, 'stele_col.png'), (nor, 'stele_nor.png')):
    im.filepath_raw = os.path.join(d, name); im.file_format = 'PNG'; im.save()
nt.nodes.remove(target)
tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = col
tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nor
nm = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
bsdf.inputs['Roughness'].default_value = 0.85; bsdf.inputs['Metallic'].default_value = 0
bpy.data.objects.remove(high, do_unlink=True)
# on its foot, `HEIGHT` tall (Blender's Z up: glTF's Y)
vs = [v.co for v in low.data.vertices]
lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))); hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
k = HEIGHT / (hi.z - lo.z); o = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
for v in low.data.vertices: v.co = (v.co - o) * k
low.data.update()
print('STELE tris', tris(low), 'size', [round((hi[i] - lo[i]) * k, 2) for i in range(3)])
only(low)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
print('WROTE', out)
