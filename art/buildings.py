"""NukeStrat • génération de la scène de travail, Blender 4.3.
Les coordonnées de dessin sont (droite, avant, hauteur). Une unité vaut une case.
Chaque pièce mobile possède sa propre origine et chaque niveau sa géométrie.
"""
from math import sin, cos, pi, tau
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

HERE = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "NukeStrat | Architecture"
bpy.context.preferences.filepaths.save_version = 0

# Couleurs d'émail, arêtes claires, acier bleui, balisage chaud.
ink, iron, steel, zinc = "142338", "2a4057", "516c82", "93abb7"
stone, bone, white = "b9c9c7", "f0e2bf", "f3f6eb"
glass, sea, ice = "176080", "29bdbc", "87f2eb"
gold, amber, lemon, copper = "f4a32b", "fc692e", "ffe078", "a53c24"
red, darkred, blue = "e5403b", "8f2932", "306bc4"
pine, mint, lawn, rock = "13614d", "55b661", "9cca55", "735953"
TEAM = "369aff"
sides = (-1, 1)
mats = {}

def material(rgb):
    if rgb not in mats:
        m = bpy.data.materials.new("Nation" if rgb == TEAM else "#" + rgb)
        c = [int(rgb[i:i+2], 16) / 255 for i in (0, 2, 4)]
        m.diffuse_color = [v / 12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in c] + [1]
        m.metallic = .18 if rgb in (iron, steel, gold, zinc) else .05
        m.roughness = .28 if rgb in (glass, sea, ice) else .58
        mats[rgb] = m
    return mats[rgb]

def xyz(p):
    return Vector((p[0], -p[1], p[2]))

class Piece:
    def __init__(self, name, pivot):
        self.name, self.origin = name, xyz(pivot)
        self.vertices, self.faces, self.colors = [], [], []

    def solid(self, rows, color):
        """Relie des sections de même taille. Les indices restent partagés dans Blender."""
        base = len(self.vertices)
        n = len(rows[0])
        for row in rows:
            self.vertices.extend(xyz(v)-self.origin for v in row)
        end = base + (len(rows)-1)*n
        self.faces.append(tuple(range(base, base+n)))
        for start in range(base, end, n):
            for i in range(n):
                a, b = start+i, start+(i+1)%n
                self.faces.append((a, b, b+n, a+n))
        self.faces.append(tuple(range(end, end+n)))
        self.colors.extend([color] * (2+n*(len(rows)-1)))

    def link(self, p, q, width, color, n=4, end=None):
        p, q = Vector(p), Vector(q)
        d = (q-p).normalized()
        u = d.cross(Vector((0,0,1)) if abs(d.z)<.99 else Vector((1,0,0))).normalized()
        v = d.cross(u)
        angles = [(i+.5)*tau/n for i in range(n)]
        self.solid([[center + (u*cos(a)+v*sin(a)) * (w*.5/cos(pi/n)) for a in angles]
                    for center,w in ((p,width),(q,end or width))], color)

    def box(self, x, y, z, w, d, h, color, cut=0, bevel=0, yaw=0, top=1):
        """Volume à base rectangulaire, pans coupés et chanfrein de toiture."""
        def section(dz, k, inset):
            a, b = w*k/2-inset, d*k/2-inset
            c = min(cut*k, a*.9, b*.9)
            pts = [(a-c,b),(-a+c,b),(-a,b-c),(-a,-b+c),(-a+c,-b),(a-c,-b),(a,-b+c),(a,b-c)] if cut else [(a,b),(-a,b),(-a,-b),(a,-b)]
            return [(x+u*cos(yaw)-v*sin(yaw), y+u*sin(yaw)+v*cos(yaw), z+dz) for u,v in pts]
        rows = [section(0,1,0)]
        if bevel:
            rows.append(section(h-bevel,top,0))
        self.solid(rows+[section(h,top,bevel)],color)

    def lathe(self, x, y, profile, color, n=12, phase=0):
        self.solid([[(x+r*cos(a*tau/n+phase),y+r*sin(a*tau/n+phase),z)
                     for a in range(n)] for z,r in profile],color)

    def cyl(self, x, y, z, r, h, color, n=12, top=None):
        self.lathe(x,y,[(z,r),(z+h,r if top is None else top)],color,n)

    def arc(self, x, y, z, r1, r2, a1, a2, h, color, n=6):
        self.solid([[(x+r*cos(a),y+r*sin(a),z+v) for r,v in ((r1,0),(r2,0),(r2,h),(r1,h))]
                    for a in [a1+(a2-a1)*i/n for i in range(n+1)]],color)

    def finish(self, root, collection):
        mesh = bpy.data.meshes.new(root.name+"."+self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        colors = list(dict.fromkeys(self.colors))
        for rgb in colors:
            mesh.materials.append(material(rgb))
        mesh.polygons.foreach_set('material_index', [colors.index(c) for c in self.colors])
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        assert not mesh.validate(), mesh.name
        mesh.update()
        obj = bpy.data.objects.new(mesh.name, mesh)
        obj.parent, obj.location = root, self.origin
        obj['part'] = self.name
        collection.objects.link(obj)

class Model:
    def __init__(self, name, size=2.5):
        self.name, self.size = name, size
        self.parts = []
        self.body = self.part("body")
        self.team = self.part("team")
        self.two = self.part("level2")
        self.three = self.part("level3")

    def part(self, name, pivot=(0,0,0)):
        p = Piece(name, pivot)
        self.parts.append(p)
        return p

    def finish(self, index):
        c = bpy.data.collections.new(self.name)
        scene.collection.children.link(c)
        root = bpy.data.objects.new(self.name, None)
        root.empty_display_size = .08
        c.objects.link(root)
        root.location = ((index%3-1)*4.3,(1-index//3)*4.8,0)
        root['size'] = self.size
        for p in self.parts:
            p.finish(root,c)

    def foundation(self, color=steel, w=2.46, d=2.46, y=0, cut=.23):
        b = self.body
        # Le jeu prolonge le soubassement dans le relief.
        b.box(0,y,-.10,w-.12,d-.12,.21,iron,cut)
        b.box(0,y,.045,w,d,.155,color,cut,.033)
        for s in sides:
            for i in sides:
                b.box(.34*w*i,y+s*(d/2-.055),.16,.22,.102,.049,ink)
                self.team.box(.34*w*i,y+s*(d/2-.055),.185,.14,.109,.035,TEAM)

    def flag(self,x,y,z,h=.95):
        b = self.body
        b.cyl(x,y,z,.06,.12,iron,6,.044)
        b.cyl(x,y,z+.1,.023,h-.10,white,6,.016)
        b.cyl(x,y,z+h,.046,.069,gold,6,.01)
        # Fanion en deux plis.
        self.team.solid([[(x+dx,y+dy+off,z+h+dz-dip) for off,dz in ((0,-.045),(.032,-.045),(.032,-.334),(0,-.334))]
                         for dx,dy,dip in ((0,0,0),(.21,-.098,.069),(.4,-.012,.011),(.58,-.115,.046))], TEAM)

def beacon(p,x,y,z,h=.38):
    p.cyl(x,y,z,.046,h,iron,6,.018)
    p.cyl(x,y,z+h,.045,.086,red,8,.031)
    p.cyl(x,y,z+h+.086,.031,.018,lemon,6)

def roof(p,x,y,z,w,d,color):
    p.box(x,y,z,w,d,.075,ink,.055)
    p.box(x,y,z+.064,w+.025,d+.025,.081,color,.052,.025)

def tank(p,x,y,z,r,h,color,trim):
    p.lathe(x,y,[(z,r*1.04),(z+.10,r),(z+h-.10,r),(z+h,r*.72)],color)
    for dz in (.08,h-.18):
        p.cyl(x,y,z+dz,r*1.04,.066,trim)
    p.cyl(x,y,z+h,r*.4,.043,iron,8)

def steps(p,x,y,z,w,n):
    for i in range(n):
        p.box(x,y-i*.085,z,w,.09,.055*(i+1),stone if i%2 else zinc)

def city(m):
    m.foundation(iron)
    b = m.body
    # Parc suspendu, allées et façades à bandes alternées.
    b.box(0,0,.2,2.25,2.25,.04,stone,.15)
    for s in sides:
        b.box(.70*s,.81,.24,.70,.41,.068,pine,.08)
        for i in range(3):
            x = .70*s + (i-1)*.21
            b.lathe(x,.82,[(.291,.07),(.4,.13),(.55+.085*(i%2),.04)], [lawn,mint,pine][i],7)
    steps(b,0,1.15,.202,.52,3)
    for i in range(4):
        b.box(.96,-.72+i*.24,.24,.231,.204,.031,iron,.018)
        b.box(.96,-.72+i*.24,.27,.12,.064,.014,ice)
    def tower(p,x,y,z,w,d,floors,trim):
        h = floors*.217
        p.box(x,y,z,w,d,h,glass,.068)
        for i in range(floors):
            H = z+i*.217
            p.box(x,y,H,w+.028,d+.028,.056,trim if i%3==0 else zinc,.061)
            for s in sides:
                p.box(x+s*w*.19,y+d*.5+.002,H+.092,w*.21,.014,.078,
                      lemon if (i+s)%5==1 else sea)
                # Reflets latéraux et fenêtres arrière, visibles en faisant pivoter la carte.
                p.box(x+s*(w/2+.002),y,H+.092,.014,d*.59,.076,
                      "4198b1" if (i+s)%3 else "2c819c")
            p.box(x,y-d*.5-.002,H+.092,w*.59,.014,.078,sea if i%4 else lemon)
        for i in sides:
            for j in sides:
                p.box(x+i*(w/2-.043),y+j*(d/2-.043),z,.082,.082,h,bone,.014)
        roof(p,x,y,z+h,w+.046,d+.046,trim)
        p.box(x,y,z+h+.14,w*.69,d*.64,.055,iron,.06)
        return z+h+.195
    h1 = tower(b,-.59,-.48,.24,.74,.81,6,white)
    h2 = tower(b,.37,-.24,.24,.84,.83,8,white)
    tower(b,-.67,.29,.24,.56,.47,3,gold)
    tower(b,.85,.39,.24,.43,.37,2,bone)
    b.box(-.11,.48,.245,.6,.51,.5,iron,.085)
    roof(b,-.11,.48,.74,.63,.54,white)
    for i in range(3):
        b.box(-.32+i*.202,.748,.336,.14,.028,.33,ice)
    for x,y,z,w,d in [(-.59,-.48,h1,.76,.83),(.37,-.24,h2,.86,.85)]:
        m.team.box(x,y,z-.123,w+.051,d+.049,.066,TEAM,.055)
    m.flag(-.28,.49,.87,.82)
    # Passerelle vitrée et deux couronnements indépendants.
    a = tower(m.two,-.59,-.48,h1,.59,.65,4,sea)
    m.two.link((-.6,-.48,1.51),(.36,-.24,1.51),.235,iron)
    m.two.link((-.6,-.48,1.64),(.36,-.24,1.64),.19,ice)
    beacon(m.two,-.59,-.48,a,.25)
    top = tower(m.three,.37,-.24,h2,.66,.68,4,gold)
    m.three.lathe(.37,-.24,[(top,.26),(top+.22,.15),(top+.3,.15)],steel,8)
    m.three.cyl(.37,-.24,top+.15,.214,.06,lemon,8)
    beacon(m.three,.37,-.24,top+.3,.44)

    # La ville se densifie côté parc avant de relier ses tours par une galerie lumineuse.
    district = m.part("level4")
    h4 = tower(district,-.67,.29,.24+3*.217+.195,.54,.45,6,sea)
    district.box(-.67,.29,h4,.38,.32,.045,pine,.06)
    plaza = m.part("level5")
    h5 = tower(plaza,.85,.39,.24+2*.217+.195,.42,.36,9,gold)
    for r in (.19,.13):
        plaza.cyl(.85,.39,h5,r,.082,ice,8)
        h5 += .082
    crown = m.part("level6")
    for h, shade, thick in [(1.98,iron,.149),(2.07,ice,.113),(2.14,gold,.148)]:
        crown.link((-.67,.29,h),(.85,.39,h),thick,shade)
    crown.lathe(-.59,-.48,[(a,.3),(a+.24,.29),(a+.53,.18),(a+.63,.16)],glass,8)
    for i in range(4):
        crown.cyl(-.59,-.48,a+.094+i*.134,.316-i*.036,.06,lemon if i==3 else ice,8)
    beacon(crown,-.59,-.48,a+.63,.6)

def mine(m):
    m.foundation(rock)
    b=m.body
    b.box(0,0,.195,2.11,1.11,.06,ink,.2)
    b.box(-.51,-.42,.2,1.03,1.07,.59,copper,.08,.04)
    b.box(-.51,-.42,.53,1.07,1.10,.14,glass,.06)
    roof(b,-.51,-.42,.77,1.15,1.17,gold)
    for s in sides:
        for i in sides:
            b.link((.34+.5*s,-.16+.42*i,.23),(.34+.22*s,-.16+.16*i,1.91),.112,gold)
        b.link((.34-.46*s,-.16+.38*s,.42),(.34+.29*s,-.16+.225*s,1.37),.066,iron)
    for z,w in [(.53,1.02),(1.39,.82),(1.86,.72)]:
        b.box(.34,-.16,z,w,w*.9,.098,iron,.05,.02)
        b.box(.34,-.16,z+.09,w,w*.9,.043,gold)
    for s in sides:
        b.link((.34+s*.275,-.16,1.96),(.34+s*.17,-.16,2.29),.105,copper)
    wheel=m.part("wheel",(.34,.04,2.24))
    for k in range(10):
        a,beta=k*tau/10,(k+1)*tau/10
        def spoke(t):
            return (.34+.404*cos(t),.04,2.24+.404*sin(t))
        wheel.link(spoke(a),spoke(beta),.1,amber)
        if k%2==0:
            wheel.link((.34,.04,2.24),spoke(a),.055,iron)
    wheel.link((.34,-.3,2.24),(.34,.16,2.24),.186,lemon,8)
    for x in [-.96,-.66,-.36,-.06,.24,.54,.84]:
        b.box(x,.758,.20,.126,.59,.047,rock)
    for y in (.60,.90):
        b.box(0,y,.232,2.14,.058,.078,steel)
    cart=m.part("cart",(0,.75,.32))
    for x in (-.185,.185):
        cart.link((x,.532,.35),(x,.967,.35),.184,ink,8)
    cart.box(0,.75,.38,.48,.4,.32,amber,.034,top=1.27)
    cart.box(0,.75,.656,.65,.56,.063,iron,.045)
    for i in range(5):
        cart.cyl(.155*cos(i*2),.75+.13*sin(i*2),.699,.13,.09+.05*(i%2),[ice,sea,lemon][i%3],5,.056)
    m.flag(-.95,-.22,.91)
    m.team.box(-.51,-.42,.71,1.076,1.11,.071,TEAM,.05)
    for i in range(2):
        tank(m.two,-.74+.44*i,-.56,.92,.208,.74+i*.3,steel,sea)
    for i in range(2):
        x=.54+i*.42
        tank(m.three,x,-.827,.21,.198,1.59-i*.34,stone,gold)
        m.three.link((x,-.827,1.77-i*.34),(x,-.827,2.15-i*.34),.13,copper,8)

def oilwell(m):
    m.foundation(iron)
    b=m.body
    for s in sides:
        for i in sides:
            b.link((.34*s,.52*i,.2),(.155*s,0,1.66),.116,amber)
        b.link((.30*s,-.41,.7),(.30*s,.42,.7),.09,copper)
        b.box(0,.94*s,.204,.48,.29,.45,steel,.052)
        m.team.box(0,.94*s,.51,.5,.31,.095,TEAM,.052)
    b.box(0,0,1.51,.59,.36,.15,iron,.05,.024)
    b.link((-.37,0,1.67),(.37,0,1.67),.21,lemon,8)
    arm=m.part("beam",(0,0,1.67))
    arm.box(0,0,1.59,.257,1.81,.171,amber)
    for z in (1.55,1.758):
        arm.box(0,0,z,.34,1.88,.059,iron)
    # Tête galbée et contrepoids du balancier.
    arm.solid([[(x,y,z) for y,z in ((.73,1.81),(.92,1.94),(1.095,1.77),(1.10,1.49),(.95,1.15),(.8,1.21))]
               for x in (-.193,.193)],gold)
    arm.box(0,-.8,1.26,.49,.33,.51,red,.04,.05)
    rod=m.part("rod",(0,.935,1.67))
    rod.cyl(0,.935,.294,.037,1.335,white,6)
    b.cyl(0,.935,.61,.154,.34,iron,10,.095)
    b.cyl(0,.935,.921,.135,.078,amber,10)
    for i in range(2):
        tank(b,-.81,.31+i*.495,.203,.24,.715,stone,copper)
        b.cyl(-.81,.31+i*.495,.488,.244,.092,amber)
    b.box(.81,.496,.20,.551,.827,.469,steel,.065)
    roof(b,.81,.496,.64,.587,.864,white)
    for i in range(4):
        b.box(.79,.22+i*.147,.782,.39,.066,.029,ink)
    m.flag(-.941,.06,.22,1.34)
    # Tour de forage treillissée en deux tons.
    for s in sides:
        for i in sides:
            m.two.link((-.774+s*.33,-.699+i*.339,.203),(-.774+s*.156,-.699+i*.153,2.52),.084,red)
        for j in range(4):
            w=.315-.038*j
            sign=(-1)**j
            m.two.link((-.774+s*w,-.699+sign*w,.27+j*.53),
                       (-.774+s*(w-.038),-.699-sign*(w-.038),.8+j*.53),.048,bone)
    for j in range(5):
        w=.73-.071*j
        m.two.box(-.774,-.699,.33+j*.54,w,w,.075,white if j%2 else red)
    beacon(m.two,-.774,-.699,2.56,.31)
    for i in range(2):
        y=-.87+i*.493
        tank(m.three,.795,y,.20,.238,1.81-i*.42,steel,gold)
        m.three.link((.795,y,1.99-i*.42),(.795,y,2.2-i*.42),.134,bone,8)
        m.three.link((.795,y,2.2-i*.42),(.49,y,2.2-i*.42),.125,amber,8)
        m.three.link((.49,y,2.2-i*.42),(.49,y,.22),.084,amber,6)

def port(m):
    m.foundation(zinc,d=1.79,y=-.32,cut=.12)
    b=m.body
    for s in sides:
        x=.782*s
        b.box(x,1.04,-.102,.57,1.27,.303,steel,.045)
        for i in range(9):
            b.box(x,.57+i*.123,.2,.554,.113,.055,bone if i%2 else stone)
        for y in (.63,1.063,1.52):
            b.cyl(x+.26*s,y,-.09,.076,.4,iron,8)
            b.cyl(x+.26*s,y,.30,.081,.065,lemon,8)
    for i in range(6):
        b.box(-.96+.38*i,.555,.20,.207,.055,.083,ink)
    # Conteneurs nervurés et capitainerie.
    def container(p,x,y,z,c):
        p.box(x,y,z,.671,.35,.331,c,.026,.015)
        for i in range(5):
            p.box(x-.258+i*.13,y+.177,z+.041,.031,.023,.24,iron if i in (0,4) else zinc)
        p.box(x,y,z+.326,.55,.051,.013,bone)
    for i,c in enumerate([blue,red,sea]):
        container(b,-.788+i*.778,-.886,.20,c)
    container(b,-.788,-.886,.537,gold)
    container(b,.733,-.886,.537,amber)
    b.box(-.676,-.132,.20,.782,.733,.636,white,.069)
    b.box(-.676,-.132,.64,.796,.75,.19,glass,.07)
    m.team.box(-.676,-.132,.54,.814,.766,.1,TEAM,.063)
    roof(b,-.676,-.132,.83,.893,.815,red)
    m.flag(-.908,-.306,.965)
    x,y=.49,-.048
    b.cyl(x,y,.2,.36,.23,ink,10,.32)
    b.cyl(x,y,.43,.28,.84,gold,8,.192)
    b.cyl(x,y,1.24,.317,.15,iron)
    crane=m.part("crane",(x,y,1.39))
    crane.box(x,y,1.39,.41,.511,.354,glass,.045,.02)
    crane.box(x,y,1.713,.45,.57,.082,gold)
    crane.box(x,y+.28,1.82,.208,2.14,.176,gold)
    crane.box(x,y-.61,1.52,.411,.351,.48,steel,.048)
    for s in sides:
        crane.link((x+.145*s,y,1.93),(x+.07*s,y-.11,2.63),.072,amber)
        crane.link((x+.07*s,y-.11,2.63),(x+.09*s,y+1.31,1.98),.029,iron)
        crane.link((x+.07*s,y-.11,2.63),(x+.09*s,y-.707,1.98),.029,iron)
    crane.box(x,y-.11,2.6,.234,.14,.088,white)
    hook=m.part("hook",(x,y,1.39))
    for s in sides:
        hook.link((x+s*.083,y+1.201,1.88),(x+s*.194,y+1.201,1.19),.021,ink)
    container(hook,x,y+1.201,.88,red)
    container(m.two,.002,-.886,.537,sea)
    container(m.two,-.35,-.886,.872,blue)
    for x in (-1.025,.992):
        m.two.box(x,-.97,.2,.084,.144,1.31,iron)
    m.two.box(0,-.97,1.465,2.16,.22,.141,gold)
    m.two.box(0,-.97,1.61,2.09,.18,.052,lemon)
    x,y=-.764,1.28
    m.three.cyl(x,y,.257,.268,1.27,white,12,.181)
    for i in range(2):
        m.three.cyl(x,y,.56+i*.528,.26-i*.037,.222,red,12,.245-i*.037)
    m.three.cyl(x,y,1.49,.283,.108,ink)
    m.three.cyl(x,y,1.59,.164,.243,lemon)
    m.three.cyl(x,y,1.83,.24,.189,red,12,.047)

def bastion(m):
    m.foundation(steel,cut=.33)
    b=m.body
    for i in sides:
        for j in sides:
            x,y=i*.827,j*.827
            b.box(x,y,.19,.622,.62,.94,stone,.102,.049,top=.83)
            b.box(x,y,.86,.55,.55,.171,ink,.097)
            roof(b,x,y,1.074,.607,.596,bone)
            m.team.box(x,y,.52,.603,.606,.107,TEAM,.105)
            for s in sides:
                b.box(x+s*.202,y,1.22,.16,.51,.181,zinc,.022,.02)
        b.box(.934*i,0,.2,.313,1.39,.724,zinc,.05,top=.83)
        b.box(0,i*.934,.2,1.39,.313,.724,zinc,.05,top=.83)
        for j in range(4):
            v=(j-1.5)*.291
            b.box(.934*i,v,.922,.275,.161,.152,bone,.022,.02)
            b.box(v,.934*i,.922,.161,.275,.152,bone,.022,.02)
    b.box(0,1.077,.201,.592,.22,.65,iron,.04,.033)
    for i in range(5):
        b.box((i-2)*.089,1.19,.205,.048,.03,.515,gold)
    b.box(0,1.164,.743,.551,.095,.104,bone,.019)
    b.box(0,0,.2,1.26,1.26,1.21,iron,.188,.053,top=.88)
    b.box(0,0,1.186,1.19,1.19,.165,glass,.138)
    roof(b,0,0,1.394,1.285,1.285,bone)
    m.flag(-.86,.831,1.227,1.234)
    for i in sides:
        x,y=i*.827,-.827
        m.two.cyl(x,y,1.21,.281,.62,steel,8)
        m.two.cyl(x,y,1.68,.301,.104,ice,8)
        m.two.cyl(x,y,1.81,.398,.504,sea,8,.054)
        m.two.cyl(x,y,2.31,.062,.105,bone,6)
    m.three.box(0,0,1.539,.981,.981,.646,stone,.173,.035)
    m.three.box(0,0,1.87,1.028,1.028,.168,iron,.183)
    m.three.box(0,0,2.065,1.142,1.142,.109,gold,.215)
    m.three.lathe(0,0,[(2.174,.76),(2.36,.592),(2.82,.158),(2.977,.057)],copper,8,pi/8)
    beacon(m.three,0,0,2.975,.167)

def outpost(p,x,y,h,trim):
    p.box(x,y,.2,.509,.489,h,steel,.067,.034,top=.88)
    p.box(x,y,h-.084,.495,.478,.217,glass,.062)
    for s in sides:
        p.box(x+s*.15,y+.237,h-.079,.036,.031,.22,ice)
    roof(p,x,y,h+.161,.552,.528,trim)

def battery(m):
    m.foundation(zinc,cut=.44)
    b=m.body
    b.lathe(0,0,[(.193,1.091),(.336,.996),(.47,.996),(.54,.89)],iron,16)
    for i in range(12):
        a=tau*i/12
        b.arc(0,0,.465,.776,.987,a+.021,a+.478,.107,stone if i%3 else gold,3)
    b.cyl(0,0,.527,.782,.179,ink,16)
    m.team.cyl(0,0,.602,.8,.083,TEAM,16)
    pivot=(0,0,.717)
    t=m.part('turret',pivot)
    t.box(0,-.045,.697,1.398,1.321,.67,steel,.258,.086,top=.84)
    t.box(0,-.042,1.344,1.138,1.064,.165,bone,.22,.036)
    t.box(0,.485,.843,.919,.286,.406,ink,.071)
    t.cyl(0,-.24,1.512,.289,.118,iron,10)
    t.cyl(0,-.24,1.63,.233,.035,zinc,10)
    team=m.part('turretTeam',pivot)
    team.box(0,-.045,1.19,1.304,1.23,.119,TEAM,.25)
    for s in sides:
        t.box(.61*s,-.08,.88,.134,.64,.325,zinc,.045,.037)
        for i in range(4):
            t.box(.681*s,-.257+i*.117,.934,.017,.065,.187,iron)
    p=m.part('barrel',pivot)
    for s in sides:
        x=.241*s
        def segment(a,c,w,color):
            p.link((x,a,.899+a*.316),(x,c,.899+c*.316),w,color,8)
        segment(.36,.978,.286,zinc)
        segment(.93,1.623,.156,iron)
        segment(.89,1.029,.294,gold)
        segment(1.47,1.775,.235,steel)
        segment(1.581,1.693,.242,white)
        segment(1.769,1.79,.138,ink)
    m.flag(-.984,.629,.204,1.381)
    outpost(m.two,-.811,-.836,.986,sea)
    outpost(m.three,.811,-.836,1.396,gold)
    beacon(m.three,.811,-.836,1.711,.648)

def amd(m):
    m.foundation(iron)
    b=m.body
    b.box(0,-.173,.2,1.827,1.747,.497,stone,.215,.041,top=.904)
    for s in sides:
        b.box(.92*s,-.19,.204,.31,1.48,.315,steel,.068,.042)
        for i in range(4):
            b.box(.95*s,-.69+.294*i,.486,.212,.133,.066,ink)
        m.team.box(.79*s,-.22,.517,.181,1.291,.146,TEAM,.048)
    b.box(0,.622,.232,.827,.42,.49,zinc,.066,.048)
    b.box(0,.837,.24,.493,.034,.374,ink)
    steps(b,0,1.144,.2,.662,4)
    b.cyl(0,-.121,.693,.72,.28,iron,12,.572)
    b.cyl(0,-.121,.97,.56,.127,sea,12)
    b.cyl(0,-.121,1.102,.457,.294,steel,12,.324)
    b.cyl(0,-.121,1.366,.459,.114,bone,12)
    p=m.part('radar',(0,-.121,1.475))
    # Plateforme mobile. Les deux nacelles et le noyau turquoise se lisent de loin.
    p.cyl(0,-.121,1.42,.51,.168,ink,12)
    p.cyl(0,-.121,1.56,.445,.087,gold,12)
    p.box(0,-.121,1.636,.39,.66,.617,iron,.075,.05)
    p.box(0,-.121,2.24,.29,.45,.087,ice,.052,.022)
    p.link((-.83,-.121,1.946),(.83,-.121,1.946),.26,zinc,8)
    axis=Vector((0,.63,.777)).normalized()
    up=Vector((0,-axis.z,axis.y))
    for sign in sides:
        mid=Vector((.617*sign,-.121,2.074))
        def pt(along,x=0,y=0):
            return mid+axis*along+Vector((x,0,0))+up*y
        for a,z,width,color in [(-.82,.64,.768,iron),(-.725,.451,.816,white),
                                (-.67,-.543,.842,blue),(.293,.447,.835,sea),
                                (.5,.672,.807,ink),(.61,.676,.749,zinc)]:
            p.link(pt(a),pt(z),width,color)
        for x in (-.18,.18):
            for y in (-.18,.18):
                p.link(pt(.659,x,y),pt(.726,x,y),.336,ink,8)
                p.link(pt(.704,x,y),pt(.78,x,y),.241,ice,8)
                p.link(pt(.778,x,y),pt(.876,x,y),.203,glass,8,.084)
        # Chevrons lumineux sur le dessus, verrou orange de chaque côté.
        for x in (-.214,.214):
            p.link(pt(.043,x,.422),pt(.194,0,.422),.073,blue,4)
        p.link(pt(-.12,sign*.385,0),pt(-.12,sign*.47,0),.31,iron,8)
        p.link(pt(-.12,sign*.465,0),pt(-.12,sign*.495,0),.185,gold,8)
        b.box(sign*.916,-.24,.629,.153,1.134,.136,ink,.046)
        for i in range(3):
            b.box(sign*.916,-.551+.316*i,.758,.126,.218,.048,ice,.021)
    m.flag(-.989,-.871,.227,1.34)
    for p,s,h,trim in [(m.two,-1,.904,sea),(m.three,1,1.295,gold)]:
        x=s*.86
        outpost(p,x,.854,h,trim)
        p.lathe(x,.854,[(h+.293,.225),(h+.443,.227),(h+.561,.179),(h+.656,.071)],white,10)

def shelter(m):
    m.foundation(pine,cut=.43)
    b=m.body
    b.lathe(0,-.142,[(.19,1.112),(.52,1.034),(.742,.945)],steel,16)
    b.cyl(0,-.142,.568,1.036,.14,lawn,16,.984)
    m.team.cyl(0,-.142,.721,.972,.091,TEAM,16)
    b.lathe(0,-.142,[(.786,.953),(1.032,.878),(1.245,.677),(1.368,.461)],mint,16)
    for k in range(8):
        a=k*tau/8
        def at(r,h):
            return (cos(a)*r,-.142+sin(a)*r,h)
        b.link(at(.964,.79),at(.885,1.041),.07,stone)
        b.link(at(.885,1.041),at(.475,1.36),.07,stone)
        b.link(at(1.116,.2),at(1.017,.622),.123,iron)
    b.cyl(0,-.142,1.358,.488,.077,iron)
    b.cyl(0,-.142,1.432,.421,.041,gold)
    b.box(0,.742,.191,1.243,.671,.735,stone,.107,.049,top=.88)
    b.box(0,.911,.777,1.175,.467,.15,iron,.052,.044)
    b.box(0,1.086,.199,.836,.132,.583,ink,.062)
    for s in sides:
        b.box(s*.173,1.157,.204,.305,.04,.502,steel)
        b.box(s*.475,1.066,.413,.085,.115,.232,lemon)
    b.box(0,1.19,.407,.335,.021,.092,white)
    b.box(0,1.194,.281,.092,.03,.349,white)
    m.flag(-.961,-.75,.2,1.324)
    for s in sides:
        x=s*.791
        m.two.cyl(x,-.721,.224,.266,.944,iron,10)
        m.two.cyl(x,-.721,1.143,.238,.174,ice,10)
        m.two.cyl(x,-.721,1.312,.297,.129,sea,10,.207)
    m.three.cyl(0,-.142,1.464,.439,.333,glass,16,.482)
    m.three.cyl(0,-.142,1.752,.528,.116,gold,16)
    m.three.lathe(0,-.142,[(1.861,.433),(2.073,.386),(2.225,.25),(2.301,.102)],ice,12)
    for i in range(6):
        a=tau*i/6
        m.three.link((.439*cos(a),-.142+.439*sin(a),1.469),(.49*cos(a),-.142+.49*sin(a),1.814),.056,white)

def silo(m):
    m.foundation(iron,w=2.57,d=2.57,cut=.27)
    b=m.body
    b.cyl(0,0,.202,1.136,.128,steel,20,1.051)
    b.cyl(0,0,.318,1.025,.087,ink,24)
    for i in range(24):
        a=i*tau/24
        b.arc(0,0,.401,.774,.996,a+.013,a+.247,.068,gold if i%2 else iron,2)
    b.cyl(0,0,.408,.745,.021,"080f1c",24)
    for s in sides:
        # Deux demi-disques articulés, nervures de la trappe et tirets de marquage.
        hatch=m.part('hatchL' if s<0 else 'hatchR',(s*.739,0,.489))
        hatch.solid([[(.012*s+.722*s*cos(a),.721*sin(a),h)
                      for a in [-pi/2+i*pi/14 for i in range(15)]] for h in (.442,.53)],zinc)
        for i in [-1,0,1]:
            hatch.box(.293*s,.31*i,.527,.451,.08,.037,steel)
        hatch.box(.063*s,0,.529,.099,1.273,.041,iron)
        hatch.box(.065*s,0,.562,.058,.803,.025,amber)
        b.box(1.054*s,0,.191,.229,.736,.315,stone,.066,.04)
        for i in range(4):
            b.box(1.059*s,-.212+i*.143,.495,.145,.068,.038,ink)
        for j in sides:
            b.box(.932*s,.932*j,.2,.521,.528,.225,steel,.106,.045)
            b.cyl(.932*s,.932*j,.422,.121,.081,ink,8)
            b.cyl(.932*s,.932*j,.503,.085,.099,red,8,.066)
        m.team.box(1.197*s,0,.194,.095,1.253,.101,TEAM)
    for x in (-.279,0,.279):
        b.box(x,1.122,.204,.207,.149,.079,lemon,.024)
    m.flag(-1.046,.675,.25,1.625)
    for p,x,h,trim in [(m.two,-.916,.947,sea),(m.three,.916,1.486,gold)]:
        outpost(p,x,-.916,h,trim)
        beacon(p,x,-.916,h+.296,.385)
        for i in range(2):
            p.cyl(x+(.137 if x<0 else -.137),-.774-i*.202,h+.28,.068,.24,iron,6)

for index, draw in enumerate((city,mine,oilwell,port,bastion,battery,amd,shelter,silo)):
    model=Model(draw.__name__,2.65 if draw==port else 2.5)
    draw(model)
    model.finish(index)

# Plateau de présentation pour un rendu F12. La collection est indépendante de l’export.
studio = bpy.data.collections.new("Studio")
scene.collection.children.link(studio)
def place(obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    studio.objects.link(obj)
    return obj

def disc(x,y,z,r,h,color,name):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=r, depth=h, location=(x,y,z))
    o=place(bpy.context.object)
    o.name=name
    o.data.materials.append(material(color))
    bevel=o.modifiers.new("Bord satiné",'BEVEL')
    bevel.width=min(.032,h*.33)
    bevel.segments=2
    return o

for o in list(scene.objects):
    if 'size' not in o:
        continue
    o.location.y *= 1.43
    o.rotation_euler.z = -.55 if o.name not in ('port','bastion','silo') else -.38
    x,y,_=o.location
    disc(x,y,-.294,1.832,.213,"132438","Socle")
    disc(x,y,-.175,1.906,.067,"eead49","Filet laiton")
    disc(x,y,-.078,1.912,.154,"315269","Plateau")
    disc(x,y,.002,1.819,.035,"477487" if o.name!='port' else "1a9eb2","Émail")
    disc(x,y,.026,1.637,.044,"263d53" if o.name!='port' else "188ba7","Assise")
bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,-.401))
place(bpy.context.object).data.materials.append(material("0d2031"))
bpy.ops.object.camera_add(location=(0,-24,20.7))
cam=place(bpy.context.object)
cam.data.type='ORTHO'
cam.data.ortho_scale=14.85
cam.rotation_euler=(Vector((0,0,1.08))-cam.location).to_track_quat('-Z','Y').to_euler()
scene.camera=cam

for loc, power, size, rgb in [
        ((-6,-6,16), 3350, 9, (1,.84,.68)),
        ((8,0,10), 1950, 8, (.62,.85,1)),
        ((0,11,9), 2600, 7, (.53,.82,1))]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    light=place(bpy.context.object)
    light.data.energy=power
    light.data.size=size
    light.data.color=rgb
    light.rotation_euler=(-light.location).to_track_quat('-Z','Y').to_euler()
scene.world=bpy.data.worlds.new("Ciel")
scene.world.color=(.42,.51,.62)
scene.render.engine='CYCLES'
scene.cycles.samples=144
scene.cycles.max_bounces=4
scene.cycles.use_denoising=False
scene.render.resolution_x=scene.render.resolution_y=1800
scene.render.resolution_percentage=100
scene.render.filepath="//Architecture.png"
scene.view_settings.view_transform="AgX"
scene.view_settings.look="AgX - Medium High Contrast"
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active=None

# Ouvrir directement la collection en vue matière, sans objets techniques superposés.
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space=area.spaces.active
            space.shading.color_type='MATERIAL'
            space.shading.show_cavity=True
            space.shading.cavity_type='BOTH'
            space.overlay.show_overlays=False
            space.region_3d.view_distance=23
            space.region_3d.view_location=(0,0,1)
            space.region_3d.view_rotation=Vector((0,1,-.83)).to_track_quat('-Z','Y')
            space.region_3d.view_perspective='ORTHO'
bpy.ops.wm.save_as_mainfile(filepath=str(HERE/'NukeStrat.blend'),compress=True)
