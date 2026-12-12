"""Visuels du site et de la barre d'actions. Depuis la racine du dépôt :
blender -b art/NukeStrat.blend --python-exit-code 1 --python art/menu.py
"""
from math import cos, sin, tau
from pathlib import Path
from random import Random
import bpy
from mathutils import Vector

scene = bpy.context.scene
out = Path(__file__).resolve().parents[1] / 'src/ui/art'
out.mkdir(exist_ok=True)
camera = scene.camera
render = scene.render
render.film_transparent = True
render.image_settings.file_format = 'WEBP'
render.image_settings.color_mode = 'RGBA'
render.image_settings.quality = 97
scene.cycles.max_bounces = 3
scene.cycles.samples = 20
models = {o.name: o for o in scene.objects if 'size' in o}
for o in scene.objects:
    if o.type == 'MESH':
        o.hide_render = not o.parent

def shoot(name, width, height, span, target, elevation):
    camera.location = Vector(target) + Vector((0, -30, elevation))
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.ortho_scale = span
    render.resolution_x, render.resolution_y = width, height
    render.filepath = str(out / name)
    bpy.ops.render.render(write_still=True)

# Même ordre que BUILDING_TYPES. Un carré par bâtiment, fond transparent.
order = ['city', 'mine', 'oilwell', 'port', 'bastion', 'battery', 'amd', 'shelter', 'silo']
for i, key in enumerate(order):
    o = models[key]
    o.location = ((i - 4) * 4.3, 0, -.26 if key == 'city' else -.08 if key == 'oilwell' else 0)
    if key == 'city':
        o.scale = (.81,) * 3
    if key == 'oilwell':
        o.scale = (.94,) * 3

for o in scene.objects:
    if o.type == 'LIGHT':
        o.location.x *= 2.2
        o.location.z += 9
        o.data.energy *= 3
        o.data.size *= 1.7
shoot('structures.webp', 9 * 128, 128, 9 * 4.3, (0, 0, 1.02), 19)

# Archipel miniature. Une seule maille de facettes pour le paysage.
rand = Random(41921)
u = rand.uniform
vertices, faces, colors = [], [], []

def facet(rgb, *points):
    faces.append(range(len(vertices), len(vertices) + len(points)))
    vertices.extend(points)
    colors.append(rgb)

def band(a, b, palette):
    for i in range(len(a)):
        facet(rand.choice(palette), a[i-1], a[i], b[i], b[i-1])

def ring(x, y, z, rx, ry, radii):
    return [(x+cos(tau*i/len(radii))*rx*r, y+sin(tau*i/len(radii))*ry*r, z)
            for i, r in enumerate(radii)]

def cone(x, y, z, r, h, color, top=.01, n=7):
    a = ring(x, y, z, r, r, [1]*n)
    b = ring(x, y, z+h, top, top, [1]*n)
    band(a, b, [color])
    facet(color, *b)

def pine(x, y, z, h):
    cone(x, y, z, .045*h, .4*h, '503029', .035*h, 5)
    leaves = rand.choice([['103d37','125744','32814f'], ['14535a','207268','428753'],
                          ['12413a','316640','91a13b'], ['175449','2e7756','69a555']])
    for i, color in enumerate(leaves):
        cone(x, y, z+h*(.15+.19*i), (.27-.04*i)*h, .55*h, color)

rock = ['425263','495664','354758','5b6269','817772','455566']
grass = ['9ba937','93a83c','9bad43','a4af46','95ae44']

def island(x, y, rx, ry, h, count=0, size=1, n=32):
    radii = [u(.91, 1.09) for _ in range(n)]
    def edge(z, dr):
        return ring(x, y, z, rx+dr*size, ry+dr*size, radii)
    last = edge(.023, 1.46)
    for z, dr, palette in [(.031, .87, ['118798','138fa3']), (.043, .51, ['2ac8c2']),
                           (.055, .39, ['cefff3','95eee1']), (.096, .24, ['e4cd8a','fce5a4']),
                           (.16, .17, rock), (h-.13*size, .04, rock), (h, 0, grass)]:
        row = edge(z, dr)
        band(last, row, palette)
        last = row
    for i in range(n):
        facet(rand.choice(grass), last[i-1], last[i], (x, y, h))
    for _ in range(count):
        a, t = u(0,tau), u(.12,.86)
        pine(x+rx*cos(a)*t, y+ry*sin(a)*t, h, u(.46,1.58)*size)

def peak(x, y, z, r, h):
    last = ring(x, y, z, r, r*.8, [u(.72,1.3) for _ in range(10)])
    for height, width, palette in [(.47,.67,rock),(.68,.4,rock),(.75,.31,['e2e4da','c2d3d9']),
                                   (1,.05,['e0e5ec','fbf8e9','c3cfd5'])]:
        row = ring(x+height*.18*r, y, z+height*h, width*r, width*r*.8, [u(.7,1.2) for _ in last])
        band(last, row, palette)
        last = row
    facet('ffffff', *last)

# Mer et reflets du vent
for i in range(-19, 19):
    for j in range(-16, 17):
        def wave(x,y):
            return (x,y,.011*sin(9*x+2*y)+.006*cos(6*x-5*y))
        a,b,c,d = wave(i,j),wave(i+1,j),wave(i+1,j+1),wave(i,j+1)
        water = ['0c5279','10577d','10577d','155d80'] if j<6 else ['175779','1a5c7e','165479']
        facet(rand.choice(water),a,b,c)
        facet(rand.choice(water),a,c,d)
for _ in range(1050):
    x,y,l = u(-17,17),u(-12,14),u(.04,.57)
    facet(rand.choice(['357c99','70aeba','2c7596','34849f']), (x,y,.021),(x+l,y,.021),(x+l*.55,y+l*.15,.021))

island(6.6,-.65,6,4.27,.68)
island(8.9,.45,3.8,3,1.12)
island(5,1.04,3.11,2.4,1.46)
island(5.15,1.68,1.74,1.33,1.99)
for args in [(14.9,8.4,3.5,2.3,.77,42,.71), (-1,10,3.52,2.8,.93,28,.77),
             (-3,-6,2.9,2,.52,29,.7),(12.32,-5.7,1.32,1.09,.43,6,.68),
             (.49,3.65,1.62,1.1,.51,12,.54),(17,-1,1.66,1.44,.55,10,.81)]:
    island(*args)
for args in [(8.57,1.84,1.12,2.04,3.35),(10.05,1.42,1.12,1.31,2.5),
             (7.36,2.38,1.12,1.35,2.21),(14.31,9,.77,1.82,2.2),(-1,10,.93,1.91,2.45)]:
    peak(*args)
for x,y,z,d,n in [(3.3,1.36,1.46,.69,9),(8,-.4,1.12,.73,10),(10.75,.28,1.12,.97,14),
                  (11.4,-1.23,.68,.67,7),(2.3,-1.46,.68,.73,9),(6.51,-3.36,.68,.68,5),
                  (6.6,.59,1.46,.65,6),(4.09,.07,1.46,.62,5)]:
    for _ in range(n):
        pine(x+u(-d,d), y+u(-d,d), z, u(.68,1.65))
for x,y,r in [(1,-2.83,.41),(.42,-1.77,.35),(2.74,-4.71,.23),(11,-4.17,.4),
              (15.8,2,.6),(14.2,-4.67,.32),(5,-6,.21),(12.7,3.67,.34)]:
    island(x,y,r,r,.26,0,.24,7)

# Pavillon sur le promontoire
cone(5,1.6,1.99,.11,3.46,'223640',.06,12)
cone(5,1.6,5.45,.107,.18,'ffd064',.04)
def cloth(t,s,offset=0):
    return (5+2.17*t,1.6+.24*sin(t*8)+offset,5.34-1.28*s-.14*t+.1*sin(t*7))
for i in range(28):
    a, b = i/28, (i+1)/28
    facet('ff4720',cloth(a,1),cloth(b,1),cloth(b,0),cloth(a,0))
for i in range(4):
    def star(j,r):
        return cloth(.39+r*cos(j*tau/4),.48+r*1.65*sin(j*tau/4),-.13)
    facet('fff8d5',star(i,0),star(i-.5,.083),star(i,.224),star(i+.5,.083))

for key, model in models.items():
    for part in model.children:
        part.hide_render = True
for key,x,y,z,scale,angle in [('city',5.14,-1.69,.75,.99,-.48),('port',8.9,-4.48,.21,.97,-.43),
                              ('mine',10.19,-1.47,.74,.72,.44), ('bastion',2.24,-.31,.84,.59,-.34)]:
    obj = models[key]
    obj.location, obj.rotation_euler.z, obj.scale = (x,y,z),angle,(scale,)*3
    for part in obj.children:
        part.hide_render = False

def ship(x,y,a):
    def pt(d,w,z):
        return x+d*cos(a)-w*sin(a),y+d*sin(a)+w*cos(a),z
    def box(d,w,l,b,z,h,c):
        rows = [[pt(d+l*i,w+b*j,v) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]] for v in [z,z+h]]
        band(*rows,[c])
        facet(c,*rows[1])
    for side in (-1,1):
        for j in range(10):
            l = -j*.35
            w = side*(.28-l*.21)
            facet('95dcdf',pt(l,w,.065),pt(l-.42,w+.12*side,.065),pt(l-.12,w-.09*side,.065))
    hull = [(-1,-.28),(.72,-.28),(1.13,0),(.72,.28),(-1,.28)]
    rows = [[pt(i*f,j*f,z) for i,j in hull] for f,z in [(.93,.04),(1,.29)]]
    band(*rows,['a84026'])
    facet('2d4050',*rows[1])
    box(-.72,0,.18,.23,.29,.4,'f7ecd9')
    box(-.72,0,.2,.24,.53,.08,'163549')
    for i in range(3):
        for side in (-1,1):
            box(-.26+.4*i,.12*side,.18,.109,.29,.22,rand.choice(['f58823','f9c657','298399','ea5032']))

ship(2.44,-7.3,.24)
ship(13.71,.86,-1.89)
ship(-3.55,3.57,-.56)
mesh = bpy.data.meshes.new('Archipel')
mesh.from_pydata(vertices, [], faces)
palette = list(dict.fromkeys(colors))
for rgb in palette:
    m = bpy.data.materials.new('#'+rgb)
    m.diffuse_color = [pow(int(rgb[i:i+2],16)/255,2.2) for i in (0,2,4)] + [1]
    m.roughness = .83
    mesh.materials.append(m)
mesh.polygons.foreach_set('material_index', [palette.index(c) for c in colors])
scene.collection.objects.link(bpy.data.objects.new('Archipel', mesh))
for o in scene.objects:
    if o.type == 'LIGHT':
        o.hide_render = True
scene.world.color = (.39,.57,.85)
bpy.ops.object.light_add(type='SUN')
sun = bpy.context.object
sun.rotation_euler = Vector((.67,.18,-1)).to_track_quat('-Z','Y').to_euler()
sun.data.energy, sun.data.color, sun.data.angle = 6.1,(1,.79,.53),.14
scene.view_settings.look = 'AgX - High Contrast'
render.image_settings.quality = 89
render.image_settings.color_mode = 'RGB'
scene.cycles.samples = 28
shoot('archipel.webp', 2160, 756, 33, (0,0,1.05), 19)
