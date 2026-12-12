# 時輪金剛 (Kalachakra): the statue put together from its pieces as they were laid out in the mock (client/kalachakra-mock.html,
# its layout saved in client/public/mock/kalachakra/saved.json), each piece reduced to its share of the triangles and its
# picture to its size, and written as one .glb (then: node scripts/ktx2-model.mjs, for the game's KTX2 copy).
#   blender -b --python scripts/bake-kalachakra.py -- <pieces dir> <out.glb> <full|lod>
# The pieces must come from their originals welded first (imported with merge_vertices, then reduced): reduced as glTF
# splits them, at every texture seam, each patch shrank on its own and the lotus throne came out in torn shards.
# The mock's frame is three.js's (y up, z to the front); Blender's is z up, y to the back: every placement is turned from
# the one to the other. The garment is bent here as the mock bends it (shapeDrape), the feet's figures mirrored as there.
import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

a = sys.argv[sys.argv.index('--') + 1:]
DIR, OUT, KIND = a[0], a[1], a[2]
saved = json.load(open(os.path.join(DIR, 'saved.json')))
LAY = saved['layout']
# each piece's triangles and picture size: the whole near 190 000 triangles (the full copy) or 25 000 (the light one, for
# anything but close up), the figure the most of both
SHARE = {
    'full': {'figure': (110000, 2048), 'platform': (12000, 1024), 'red-corpse': (14000, 1024), 'white-corpse': (14000, 1024),
             # (the heads at their own pictures' full size and twice the triangles: at 512 px and 10 000 the faces lost their lips, asked 2026-12-11)
             'white-head': (20000, 1024), 'red-head': (20000, 1024), 'yellow-head': (20000, 1024), 'consort-head': (20000, 1024), 'drape': (4000, 512)},
    # (the throne's petals are thin shells: at 1500 the light copy's lotus broke into shards, seen from 20 m on; the heads, small that far off, give it theirs)
    # (the corpses' thin limbs broke into shards at 1400: the light copy is also what shows while the full one comes)
    'lod': {'figure': (14000, 512), 'platform': (6000, 256), 'red-corpse': (3000, 256), 'white-corpse': (3000, 256),
            'white-head': (700, 256), 'red-head': (700, 256), 'yellow-head': (700, 256), 'consort-head': (700, 256), 'drape': (400, 256)},
}[KIND]

bpy.ops.wm.read_factory_settings(use_empty=True)
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # three -> Blender


def only(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def outwardness(o):
    """How much the faces point away from the piece's middle (negative: turned inside out)."""
    me = o.data
    c = sum((v.co for v in me.vertices), Vector()) / max(1, len(me.vertices))
    return sum(p.normal.dot(p.center - c) * p.area for p in me.polygons)


pieces = []
for name, p in LAY.items():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(DIR, f'{name}.glb'), merge_vertices=True)  # (glTF splits vertices at every UV seam)
    ms = [x for x in bpy.data.objects if x not in before and x.type == 'MESH']
    only(ms[0])
    for m in ms: m.select_set(True)
    if len(ms) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.parent = None
    only(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for x in [x for x in bpy.data.objects if x not in before and x != o]: bpy.data.objects.remove(x)
    # one surface again where the file split it (seams, joined parts): decimated apart, each side of a seam shrank on its
    # own and the statue showed cracks
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data); bm.free(); o.data.update()
    if name == 'drape':  # the mock's shapeDrape: bulged out down its length, then wrapped onto a cylinder behind it
        bend, bulge = p.get('bend', 0), p.get('bulge', 0)
        for v in o.data.vertices:
            x, y, z = v.co.x, v.co.z, -v.co.y  # (to three's frame)
            t = min(1, max(0, -y / 0.617))
            z += bulge * 0.12 * math.sin(math.pi * t)
            if abs(bend) >= 1e-4:
                R, th = 1 / bend, x * bend
                x, z = (R + z) * math.sin(th), (R + z) * math.cos(th) - R
            v.co = Vector((x, -z, y))
        o.data.update()
    flip0 = outwardness(o) > 0
    s = p['scale']
    M = (Matrix.Translation(Vector(p['pos'])) @ Matrix.Rotation(math.radians(p.get('rotY', 0)), 4, 'Y') @ Matrix.Rotation(math.radians(p.get('rotX', 0)), 4, 'X')
         @ Matrix.Rotation(math.radians(p.get('rotZ', 0)), 4, 'Z') @ Matrix.Diagonal(Vector((-s if p.get('mirror') else s, s, s, 1))))
    o.matrix_world = C @ M @ C.inverted()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if (outwardness(o) > 0) != flip0:  # (a mirror turns the faces inside out, unless Blender already put them right)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.flip_normals(); bpy.ops.object.mode_set(mode='OBJECT')
    n0, (want, px) = tris(o), SHARE[name]
    if n0 > want:
        m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = want / n0; bpy.ops.object.modifier_apply(modifier=m.name)
    try: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception: pass
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(60), keep_sharp_edges=False)
    for mat in o.data.materials:
        if mat and mat.use_nodes:
            mat.name = f'{name}'
            bsdf = next((nd for nd in mat.node_tree.nodes if nd.type == 'BSDF_PRINCIPLED'), None)
            colour = {l.from_node for l in bsdf.inputs['Base Color'].links} if bsdf else set()
            for nd in mat.node_tree.nodes:
                if nd.type == 'TEX_IMAGE' and nd.image:
                    im, cap = nd.image, px if nd in colour else px // 2  # (its relief and shine at half the colour's size)
                    if max(im.size) > cap: k = cap / max(im.size); im.scale(max(1, int(im.size[0] * k)), max(1, int(im.size[1] * k)))
                    im.name = f'{name}-{im.name}'
    print(f'PIECE {name}: {n0} -> {tris(o)} triangles, pictures {px}')
    pieces.append(o)

bpy.ops.object.select_all(action='DESELECT')
for o in pieces: o.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
lo = min(min((o.matrix_world @ Vector(c)).z for c in o.bound_box) for o in pieces)
top = max(max((o.matrix_world @ Vector(c)).z for c in o.bound_box) for o in pieces)
print(f'STATUE {sum(tris(o) for o in pieces)} triangles; {top - lo:.3f} tall in the layout\'s units (the game scales it to its height)')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='JPEG', export_jpeg_quality=90, export_yup=True)
