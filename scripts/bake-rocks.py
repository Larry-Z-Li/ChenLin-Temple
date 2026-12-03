# Scanned rocks made small for the game (the waterfall garden's boulders, models/garden-rocks.glb): each chosen rock
# decimated, all of them unwrapped into one new atlas, and the scan's colour, surface detail (as a normal map) and
# crevice shading baked from the full scan onto the small one. Run in Blender (5.x), then pack the textures:
#   blender -b --python scripts/bake-rocks.py -- <in.gltf> <out.raw.glb> <rock names, comma> <triangles> <small triangles> <atlas px>
#   RDO=3 RDO_DATA=0.6 node scripts/ktx2-model.mjs <out.raw.glb> client/public/assets/models/garden-rocks.glb
# As built: Poly Haven's rock_moss_set_01 (CC0), its 1k glTF; rock03,rock04,rock05,rock06; 300; 110; 1024.
import bpy, sys, math, os
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, out, names, TRIS, SMALL, SIZE = args[0], args[1], args[2].split(','), int(args[3]), int(args[4]), int(args[5])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene

def only(*objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[-1]

highs = []
for o in list(sc.objects):
    if o.type == 'MESH' and any(o.name.endswith(n) for n in names): highs.append(o)
    else: bpy.data.objects.remove(o, do_unlink=True)
highs.sort(key=lambda o: o.name)
for o in highs:
    only(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def tris(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)

def decimated(o, target, name):
    c = o.copy(); c.data = o.data.copy(); c.name = name; sc.collection.objects.link(c)
    only(c)
    m = c.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, target / tris(c)); m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    return c

lows = []
for i, h in enumerate(highs):
    c = decimated(h, TRIS, f'rock{i}')
    while c.data.uv_layers: c.data.uv_layers.remove(c.data.uv_layers[0])
    for p in c.data.polygons: p.use_smooth = True
    lows.append(c)

# one material for the small ones, with the images to bake into
def image(name, colour, srgb):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    im.generated_color = colour
    im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return im
col, nor, ao = image('rock_col', (0.2, 0.2, 0.18, 1), True), image('rock_nor', (0.5, 0.5, 1, 1), False), image('rock_ao', (1, 1, 1, 1), False)
mat = bpy.data.materials.new('garden_rock'); mat.use_nodes = True; mat.use_backface_culling = True
nt = mat.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
target = nt.nodes.new('ShaderNodeTexImage'); nt.nodes.active = target
for c in lows:
    c.data.materials.clear(); c.data.materials.append(mat)

# one atlas: every small rock unwrapped together
only(*lows)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.012, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
try:
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=0.008)
except Exception as e: print('PACK', e)
bpy.ops.object.mode_set(mode='OBJECT')

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
# the crevices' shade first, on the scans themselves (the small ones out of the way: they would shade the scan), then
# multiplied into the scan's colour, so the colour bake carries it over
for l in lows: l.hide_render = True
hm = highs[0].data.materials[0]; ht = hm.node_tree
hb = next(n for n in ht.nodes if n.type == 'BSDF_PRINCIPLED')
base = hb.inputs['Base Color'].links[0].from_socket
an = ht.nodes.new('ShaderNodeTexImage'); an.image = ao; ht.nodes.active = an
sc.cycles.samples = 96
for h in highs:
    only(h)
    bpy.ops.object.bake(type='AO', margin=8, use_clear=False, use_selected_to_active=False)
print('BAKED AO')
mix = ht.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 0.8
ht.links.new(base, mix.inputs[6]); ht.links.new(an.outputs['Color'], mix.inputs[7]); ht.links.new(mix.outputs[2], hb.inputs['Base Color'])
for l in lows: l.hide_render = False
def bake(kind, im, samples, **kw):
    target.image = im; sc.cycles.samples = samples
    for h, l in zip(highs, lows):
        only(h, l, active=l)
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.12, max_ray_distance=0.4, margin=10, use_clear=False, **kw)
    print('BAKED', kind)
bake('DIFFUSE', col, 8, pass_filter={'COLOR'})
bake('NORMAL', nor, 8, normal_space='TANGENT')

# the scan's brown brought half way to the grey of the game's own rocks (its moss left greener than its stone), and a little lighter
n = SIZE * SIZE * 4
a = np.empty(n, np.float32)
col.pixels.foreach_get(a)
a = a.reshape(-1, 4)
lum = (a[:, :3] * np.array([0.3, 0.59, 0.11], np.float32)).sum(1, keepdims=True)
green = np.clip((a[:, 1:2] - a[:, 0:1]) * 8 + 0.15, 0, 1)
a[:, :3] = a[:, :3] + (lum - a[:, :3]) * (0.55 - 0.4 * green)
# (the scan is dark stone with pale veins: in the game's light it read black and white. Its contrast eased, and lifted to the mid grey of garden boulders)
m = a[:, :3].mean()
a[:, :3] = np.clip(m + (a[:, :3] - m) * 0.62, 0.02, 1) ** 0.6
print('COLOUR mean', a[:, :3].mean(0))
col.pixels.foreach_set(a.ravel()); col.update()
d = os.path.dirname(out)
for im, name in ((col, 'rock_col.png'), (nor, 'rock_nor.png')):
    im.filepath_raw = os.path.join(d, name); im.file_format = 'PNG'; im.save()

# the finished material
nt.nodes.remove(target)
tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = col
tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nor
nm = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
bsdf.inputs['Roughness'].default_value = 0.92; bsdf.inputs['Metallic'].default_value = 0

for h in highs: bpy.data.objects.remove(h, do_unlink=True)
# each about a unit boulder's bulk (as wide as the game's own, 2 m by 2 by 1.2), its origin two fifths up from its foot; and a smaller cut of each for the little ones
for i, c in enumerate(list(lows)):
    vs = [v.co for v in c.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))); hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    dim = hi - lo; k = 1.69 / (dim.x * dim.y * dim.z) ** (1 / 3)
    o = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z + 0.4 * dim.z))
    for v in c.data.vertices: v.co = (v.co - o) * k
    c.data.update()
    s = decimated(c, SMALL, f'rock{i}s')
    print('ROCK', c.name, 'tris', tris(c), 'small', tris(s), 'verts', len(c.data.vertices), 'size', [round(x * k, 2) for x in dim])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_tangents=True, export_yup=True, export_image_format='AUTO')
print('EXPORTED', out, os.path.getsize(out))
