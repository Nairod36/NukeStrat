"""Export du fichier .blend ouvert vers le jeu. Conserver les objets parents
et les propriétés part / size lors de l'édition. Les pivots sont les origines.
"""
import json
from pathlib import Path
from math import cos, sin, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import bpy

DEST = Path(__file__).resolve().parents[1] / 'src/render/assets/buildings.json'
# Un échantillonnage déterministe de la sphère, sans lancer de rendu au chargement du jeu.
def sample(i):
    z = (i+.5)/16-1
    r = sqrt(1-z*z)
    return Vector((r*cos(i*2.399963), r*sin(i*2.399963), z))

RAYS = [sample(i) for i in range(32)]

def occluders(objects):
    vertices, faces = [], []
    for obj in objects:
        start = len(vertices)
        vertices.extend(obj.matrix_local @ v.co for v in obj.data.vertices)
        faces.extend([start+i for i in f.vertices] for f in obj.data.polygons)
    return BVHTree.FromPolygons(vertices, faces)

def occlusion(tree, point, normal):
    origin = point + normal*.006
    weight = blocked = 0
    for ray in RAYS:
        dot = normal.dot(ray)
        if dot <= 0:
            continue
        weight += dot
        distance = tree.ray_cast(origin,ray,.46)[3]
        if distance is not None:
            blocked += dot * (1-distance/.46)
    return 1-.72*blocked/max(.001, weight)

def srgb(c):
    return round(255*min(1,12.92*c if c<=.0031308 else 1.055*c**(1/2.4)-.055))

def game(v):
    return [v.x,v.z,-v.y]

def export(obj, tree):
    mesh = obj.data
    mesh.calc_loop_triangles()
    part = obj['part']
    pivot = obj.matrix_local.translation
    normals = obj.matrix_local.to_3x3().inverted().transposed()
    vertices, indices, lookup = [], [], {}
    for tri in mesh.loop_triangles:
        mat = mesh.materials[tri.material_index]
        for i in tri.vertices:
            key = i, tri.material_index
            if key not in lookup:
                v = mesh.vertices[i]
                pos = obj.matrix_local @ v.co
                ao = occlusion(tree, pos, (normals @ v.normal).normalized())
                # Les pièces de nation sont teintées par instance.
                rgb = (1,1,1) if mat.name == 'Nation' else mat.diffuse_color[:3]
                r,g,b = [srgb(k*ao) for k in rgb]
                lookup[key] = len(vertices)//4
                vertices.extend(round(x*1000) for x in game(pos-pivot))
                vertices.append((r<<16) | (g<<8) | b)
            indices.append(lookup[key])
    assert len(lookup)<65536
    return dict(name=part,pivot=[round(v,5) or 0 for v in game(pivot)],vertices=vertices,indices=indices)

def level(obj):
    return int(obj['part'][5:]) if obj['part'].startswith('level') else 1

data={}
for root in sorted(bpy.context.scene.objects, key=lambda o:o.name):
    if 'size' not in root:
        continue
    objects=sorted(root.children,key=lambda o:(level(o),o.name))
    parts=[]
    for tier in sorted(set(map(level, objects))):
        # Exclure les extensions encore absentes, les pièces mobiles ne projettent pas d'ombre fixe.
        tree=occluders([o for o in objects if o['part'] in ('body','team') or 1 < level(o) <= tier])
        parts.extend(export(o,tree) for o in objects if level(o)==tier)
    data[root.name]=dict(size=root['size'],parts=parts)
    print(root.name, sum(len(p['indices'])//3 for p in parts), "triangles")
assert len(data)==9
DEST.write_text(json.dumps(data,separators=(',',':'))+'\n')
