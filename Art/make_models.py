# Builds every Swarmlock 3D model. Run:  blender -b --factory-startup -P make_models.py -- <outdir> [preview.png]
# Coordinates here are Unity's (x right, y up, z forward), in metres. 40 game pixels = 1 m.
import bpy, bmesh, sys, math, random
from mathutils import Vector, Matrix, Euler
A = sys.argv[sys.argv.index('--')+1:]; OUT = A[0]; PREV = A[1] if len(A) > 1 else None

PAL = {}
def pal(name, hexc, rough=.8, metal=0, glow=0): PAL[name] = (hexc, rough, metal, glow)
for n, h, *r in [
 ('Team','#4fc3f7'),('Skin','#c98f6b'),('Cloth','#3b4250'),('ClothDark','#23272f'),('Vest','#4a4f3a'),('Boot','#1b1917'),('Hair','#2b1d14'),('Strap','#15161a'),
 ('ZSkin','#7d9468'),('ZSkinDark','#54693f'),('ZCloth','#5a4a3d'),('ZCloth2','#3e4a57'),('ZPants','#33312f'),('Gore','#6e1414',.35),('Bone','#cfc5a4'),('Bile','#9fc22b',.3,0,.8),
 ('GunMetal','#2b2e33',.4,.8),('GunLight','#6b7078',.4,.8),('Wood','#6b4526'),('WoodLight','#8f6c42'),('Grip','#1a1a1c'),('Olive','#4c5a35'),('Brass','#b08a3a',.35,.8),
 ('Paint','#7d3a31',.35,.3),('Glass','#1a2a36',.1,.2),('Tire','#141414'),('Chrome','#9aa2aa',.25,.9),('Rust','#6b3a22'),
 ('Bark','#3f2c1c'),('Leaf','#24472a'),('LeafLight','#35633a'),('Rock','#5b605e'),('RockDark','#454a48'),('Moss','#4a6a36'),('Cut','#a17a4a'),
 ('Concrete','#6d7078'),('ConcreteDark','#4b4e55'),('Brick','#5f463e'),('Steel','#8d9aa4',.45,.5),('SteelDark','#565f68',.5,.5),('White','#cdd4d2'),('Sheet','#c9d3d0'),('Pillow','#9fb9c9'),
 ('Yellow','#c9a21c'),('Red','#b3261e'),('Green','#3f8a4a'),('Blue','#2a5f97'),('Paper','#d8d6c8'),('Black','#101214'),('Goods1','#b5493c'),('Goods2','#c9a23a'),('Goods3','#4a7fa5'),('Goods4','#5f9150'),
]: pal(n, h, *r)
pal('GlowWarm','#ffce7a',.5,0,2.5); pal('GlowRed','#ff2a1a',.5,0,3); pal('GlowGreen','#48ff7a',.5,0,3); pal('GlowBlue','#46c8ff',.5,0,3); pal('GlowYellow','#ffe04a',.5,0,2.5); pal('ZEye','#ffd23a',.5,0,1.8)

def lin(h): return [((c/255)/12.92 if c/255 <= .04045 else ((c/255+.055)/1.055)**2.4) for c in (int(h[i:i+2],16) for i in (1,3,5))]
MATS = {}
def mat(n):
    if n in MATS: return MATS[n]
    h, ro, me, gl = PAL[n]; m = bpy.data.materials.new(n); c = lin(h); m.diffuse_color = (*c, 1); m.roughness = ro; m.metallic = me
    m.use_nodes = True; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = ro; b.inputs['Metallic'].default_value = me
    if gl: b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = gl
    MATS[n] = m; return m

MODELS = {}; cur = None; part = None
def model(n): global cur; cur = MODELS[n] = {}; P('Body')
def P(n, pivot=(0,0,0)):
    global part
    part = cur.setdefault(n, {'pivot': Vector(pivot), 'pieces': []})
def b2(v): return Vector((-v.x, -v.z, v.y))
def add(bm, m, smooth=False):
    for f in bm.faces: f.smooth = smooth
    part['pieces'].append((bm, m))
def xf(bm, M): bm.transform(M)
def rot(r): return Euler([math.radians(a) for a in r], 'YXZ').to_matrix().to_4x4()
def box(m, c, s, bev=.015, r=(0,0,0), taper=1):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.y > 0 else 1
        v.co = Vector((v.co.x*s[0]*k, v.co.y*s[1], v.co.z*s[2]*k))
    if bev: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bev, min(s)*.3), segments=2, profile=.6, affect='EDGES')
    xf(bm, Matrix.Translation(c) @ rot(r)); add(bm, m)
def cyl(m, p0, p1, r0, r1=None, seg=12, smooth=True, ball=False):
    p0, p1 = Vector(p0), Vector(p1); r1 = r0 if r1 is None else r1; d = p1-p0
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=max(r1, .0005), depth=d.length)
    xf(bm, Matrix.Translation((p0+p1)/2) @ d.to_track_quat('Z','Y').to_matrix().to_4x4()); add(bm, m, smooth)
    if ball: ell(m, p0, (r0,)*3, seg); ell(m, p1, (r1,)*3, seg)
def limb(m, p0, p1, r0, r1, seg=10): cyl(m, p0, p1, r0, r1, seg, True, True)
def ell(m, c, r, seg=14, noise=0, seed=0, ro=(0,0,0)):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg*2//3), radius=1)
    rnd = random.Random(seed)
    for v in bm.verts:
        k = 1 + (rnd.random()-.5)*noise; v.co = Vector((v.co.x*r[0]*k, v.co.y*r[1]*k, v.co.z*r[2]*k))
    xf(bm, Matrix.Translation(c) @ rot(ro)); add(bm, m, noise == 0)
def ico(m, c, r, noise=.25, seed=0, sub=2):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1); rnd = random.Random(seed)
    for v in bm.verts:
        k = 1 + (rnd.random()-.5)*noise; v.co = Vector((v.co.x*r[0]*k, v.co.y*r[1]*k, v.co.z*r[2]*k))
    xf(bm, Matrix.Translation(c)); add(bm, m)

# ---------- people ----------
def hand(m, c, r=.05): ell(m, c, (r, r*.9, r*1.25), 8)
model('survivor')
for s, n in ((-1,'LegL'),(1,'LegR')):
    P(n, (s*.11,.92,0)); limb('Cloth', (s*.11,.9,0), (s*.12,.5,.02), .1, .075); limb('Cloth', (s*.12,.5,.02), (s*.12,.13,-.01), .075, .055)
    box('Vest', (s*.12,.5,.075), (.11,.14,.05), .02); box('Boot', (s*.12,.06,.05), (.12,.12,.29), .035); box('Boot', (s*.12,.16,-.01), (.13,.14,.14), .03)
P('Torso', (0,.92,0)); box('Cloth', (0,1.02,0), (.36,.24,.22), .06); box('Cloth', (0,1.27,0), (.42,.36,.25), .08)
box('Vest', (0,1.27,.02), (.38,.36,.29), .05); box('Team', (0,1.43,.0), (.44,.07,.27), .025)
for i in (-1,0,1): box('ClothDark', (i*.115,1.16,.18), (.095,.13,.06), .015)
box('Strap', (0,.93,0), (.39,.06,.26), .015); box('ClothDark', (.21,.88,.02), (.06,.18,.13), .02)
box('ClothDark', (0,1.27,-.23), (.31,.42,.2), .06); box('Team', (0,1.36,-.335), (.2,.09,.02), .008); cyl('Olive', (-.2,1.52,-.23), (.2,1.52,-.23), .07)
for s in (-1,1): box('Strap', (s*.13,1.36,.16), (.045,.22,.03), .008)
P('Head', (0,1.48,0)); cyl('Skin', (0,1.46,0), (0,1.58,0), .06); ell('Skin', (0,1.68,.01), (.105,.135,.12)); box('Skin', (0,1.665,.125), (.028,.045,.035), .01)
for s in (-1,1): ell('Black', (s*.042,1.695,.112), (.014,.012,.012), 8); ell('Skin', (s*.105,1.68,0), (.02,.035,.025), 8)
ell('Hair', (0,1.66,-.03), (.112,.12,.11)); ell('Team', (0,1.735,0), (.125,.09,.135)); box('Team', (0,1.735,.15), (.17,.02,.13), .008); box('Black', (.0,1.77,.125), (.06,.04,.03), .01); ell('GlowWarm', (0,1.77,.145), (.018,.018,.01), 8)
# both hands on a gun held in front, gun mount at (.1,1.24,.38)
P('ArmR', (.23,1.4,0)); limb('Cloth', (.23,1.39,0), (.31,1.17,.04), .07, .055); limb('Skin', (.31,1.17,.04), (.13,1.2,.33), .045, .036); hand('ClothDark', (.12,1.2,.36))
P('ArmL', (-.23,1.4,0)); limb('Cloth', (-.23,1.39,0), (-.26,1.2,.18), .07, .055); limb('Skin', (-.26,1.2,.18), (.06,1.22,.56), .045, .036); hand('ClothDark', (.07,1.21,.58))

model('fp_arms')   # what you see of yourself in first person: forearms, sleeves and gloves
limb('Skin', (.27,.98,.02), (.13,1.19,.32), .05, .036); limb('Cloth', (.33,.88,-.1), (.24,1.03,.09), .066, .058); hand('ClothDark', (.12,1.2,.35), .048)
limb('Skin', (-.17,.98,.2), (.05,1.19,.53), .05, .036); limb('Cloth', (-.25,.9,.06), (-.14,1.02,.25), .066, .058); hand('ClothDark', (.06,1.2,.56), .048)
def zombie(name, skin, cloth, pants, W=1, hunch=0, bulk=1, belly=0, seed=1, H=1, shirt=True, claws=False, horns=0):
    model(name); R = random.Random(seed)
    for s, n in ((-1,'LegL'),(1,'LegR')):
        x = s*.12*W; P(n, (x,.9*H,0)); b = bulk
        limb(pants, (x,.88*H,0), (x*1.15,.48*H,.05), .1*b, .072*b); limb(skin if s > 0 else pants, (x*1.15,.48*H,.05), (x*1.1,.1,-.02), .062*b, .045*b)
        ell(skin, (x*1.1,.06,.06), (.055*b,.05,.13*b), 10)
        if s > 0: ell('Gore', (x*1.18,.4*H,.07), (.05*b,.09,.03), 8)
    P('Torso', (0,.9*H,0)); hz = hunch
    m = cloth if shirt else skin
    ell(pants, (0,.94*H,0), (.19*W,.12,.14*bulk)); ell(m, (0,1.12*H,.02+hz*.3), (.19*W+belly*.6,.2*H,.13*bulk+belly)); ell(m, (0,1.32*H,hz*.7), (.235*W,.2*H,.15*bulk))
    ell(skin, (0,1.46*H,hz), (.12*W,.07,.09*bulk))
    ell('Gore', (.08*W,1.18*H,.12*bulk+belly+hz*.45), (.08*W,.11,.045), 9, .3, seed)
    for i in range(3): cyl('Bone', (.02*W,1.13*H+i*.045,.145*bulk+belly+hz*.45), (.14*W,1.12*H+i*.045,.115*bulk+belly+hz*.45), .011, seg=6)
    for i in range(3): box(cloth if shirt else 'Gore', ((i-1)*.12*W,.9*H,.1*bulk), (.09*W,.16+R.random()*.08,.02), .005, (R.uniform(-8,12),0,R.uniform(-12,12)))
    P('Head', (0,1.5*H,hz)); hy = 1.66*H; hh = hz+.05
    cyl(skin, (0,1.46*H,hz), (0,1.58*H,hh), .055*bulk); ell(skin, (0,hy+.02,hh), (.105,.125,.12)); ell(skin, (0,hy-.075,hh+.045), (.075,.05,.085), 10)
    ell('Black', (0,hy-.045,hh+.105), (.052,.024,.03), 10)
    for i in range(5): box('Bone', ((i-2)*.02,hy-.03,hh+.125), (.013,.022,.01), .002); 
    for s in (-1,1): ell('ZSkinDark', (s*.042,hy+.03,hh+.1), (.032,.026,.02), 8); ell('ZEye', (s*.042,hy+.03,hh+.116), (.014,.012,.009), 8); ell(skin, (s*.105,hy,hh-.01), (.018,.035,.025), 6)
    ell('Gore', (.05,hy+.11,hh-.02), (.055,.035,.07), 8, .3, seed)
    for i in range(9): a = i*.7; cyl('Hair', (math.cos(a)*.06,hy+.1,hh-.03+math.sin(a)*.06), (math.cos(a)*.11,hy+.03-R.random()*.1,hh-.05+math.sin(a)*.1), .012, .003, 5)
    for i in range(horns): s = -1 if i % 2 else 1; k = i//2; cyl('Bone', (s*(.05+k*.04),hy+.1,hh-.02-k*.04), (s*(.12+k*.08),hy+.33-k*.06,hh-.06-k*.05), .028, .003, 7)
    for s, n in ((-1,'ArmL'),(1,'ArmR')):
        x = s*.25*W; P(n, (x,1.4*H,hz*.8)); dr = R.uniform(-.06,.06); b = bulk
        limb(m, (x,1.39*H,hz*.8), (x*1.12,1.26*H+dr,.26+hz), .066*b, .05*b); limb(skin, (x*1.12,1.26*H+dr,.26+hz), (x*.8,1.24*H+dr*2,.56+hz), .046*b, .034*b)
        ell(skin, (x*.8,1.24*H+dr*2,.61+hz), (.04*b,.025*b,.055*b), 8)
        for i in range(4): cyl('Bone' if claws else skin, (x*.8+(i-1.5)*.022*b,1.235*H+dr*2,.64+hz), (x*.8+(i-1.5)*.03*b,1.19*H+dr*2,.72+hz+(.08 if claws else 0)), .011*b, .004, 5)
zombie('zombie_a', 'ZSkin', 'ZCloth', 'ZPants', seed=1, hunch=.05)
zombie('zombie_b', 'ZSkin', 'ZCloth2', 'ZPants', W=1.05, seed=5, hunch=.09)
zombie('zombie_runner', 'ZSkinDark', 'ZCloth2', 'ZPants', W=.86, bulk=.85, hunch=.2, seed=3, shirt=False, claws=True, H=.95)
zombie('zombie_brute', 'ZSkin', 'ZCloth', 'ZPants', W=1.75, bulk=1.75, hunch=.12, belly=.05, seed=7, H=1.05, shirt=False)
zombie('boss', 'ZSkinDark', 'ZCloth', 'ZPants', W=1.9, bulk=1.9, hunch=.18, belly=.14, seed=11, H=1.08, shirt=False, claws=True, horns=4)
P('Torso')
for i in range(5): ell('Bile', (R_x := (-.28+i*.14), 1.25+.12*(i%2), -.12), (.06,.06,.05), 9)
for i in range(6): cyl('Bone', (0,1.05+i*.09,-.2+i*.02), (0,1.1+i*.1,-.42+i*.03), .035, .004, 6)

# ---------- guns: origin at the grip, barrel along +z ----------
def grip(z=0): box('Grip', (0,-.05,z), (.035,.12,.05), .01, (-15,0,0))
def stock(m='Grip'): box(m, (0,.01,-.16), (.035,.07,.2), .012); box(m, (0,-.015,-.27), (.04,.13,.04), .012)
model('gun_pistol'); grip(); box('GunMetal', (0,.03,.07), (.035,.05,.22), .008); cyl('GunLight', (0,.035,.17), (0,.035,.2), .012)
model('gun_magnum'); grip(); box('GunLight', (0,.03,.04), (.035,.06,.13), .01); cyl('GunLight', (0,.035,.02), (0,.035,.1), .036, seg=8); cyl('GunLight', (0,.045,.1), (0,.045,.32), .016); box('GunLight', (0,.015,.2), (.015,.03,.2), .004)
model('gun_smg'); grip(); box('GunMetal', (0,.035,.08), (.05,.08,.3), .012); box('Grip', (0,-.07,.12), (.03,.18,.045), .006); cyl('GunLight', (0,.04,.22), (0,.04,.34), .014); box('GunMetal', (0,.035,-.13), (.03,.03,.16), .006); box('Grip', (0,.0,-.2), (.035,.1,.025), .006)
model('gun_shotgun'); grip(); stock('Wood'); box('GunMetal', (0,.03,.05), (.045,.07,.24), .01); cyl('GunMetal', (0,.05,.15), (0,.05,.68), .018); cyl('GunLight', (0,.015,.15), (0,.015,.6), .016); box('Wood', (0,.012,.38), (.05,.045,.18), .015)
model('gun_rifle'); grip(); stock('Wood'); box('Wood', (0,.015,.2), (.045,.05,.42), .015); box('GunMetal', (0,.045,.1), (.04,.05,.28), .008); cyl('GunMetal', (0,.05,.2), (0,.05,.85), .014); cyl('Black', (0,.11,.0), (0,.11,.22), .024); cyl('GlowBlue', (0,.11,.215), (0,.11,.223), .018)
model('gun_lmg'); grip(); stock(); box('GunMetal', (0,.035,.12), (.07,.1,.42), .012); cyl('GunLight', (0,.05,.3), (0,.05,.78), .018); box('Olive', (0,-.08,.14), (.12,.14,.15), .015); cyl('GunLight', (0,.02,.62), (-.09,-.14,.68), .008); cyl('GunLight', (0,.02,.62), (.09,-.14,.68), .008)
for i in range(4): cyl('Brass', (-.05-i*.012,.0-i*.018,.12), (-.05-i*.012,-i*.018,.18), .008, seg=6)
model('gun_crossbow'); grip(); stock('Wood'); box('Wood', (0,.02,.18), (.045,.05,.5), .012)
for s in (-1,1): cyl('GunMetal', (0,.035,.4), (s*.3,.035,.3), .014, .008); cyl('Paper', (s*.3,.035,.3), (0,.045,.1), .003, seg=4)
cyl('GunLight', (0,.055,.1), (0,.055,.5), .006); cyl('GlowRed', (0,.055,.49), (0,.055,.53), .009, .001)
model('gun_flamer'); grip(); box('GunMetal', (0,.03,.1), (.05,.07,.35), .012); cyl('GunLight', (0,.04,.25), (0,.04,.62), .022, .03); cyl('Red', (0,-.07,.05), (0,-.07,.36), .055); cyl('GlowWarm', (0,-.005,.6), (0,.0,.64), .012, .002); stock()
model('gun_launcher'); grip(); stock(); cyl('Olive', (0,.05,-.05), (0,.05,.55), .045); cyl('Black', (0,.05,.54), (0,.05,.556), .036); cyl('GunMetal', (0,.03,.06), (0,.03,.2), .085, seg=6)
model('gun_tesla'); grip(); stock(); box('GunMetal', (0,.03,.08), (.07,.09,.28), .015)
for i in range(5): cyl('GlowBlue' if i % 2 else 'Brass', (0,.035,.22+i*.06), (0,.035,.25+i*.06), .055-i*.005)
cyl('GunLight', (0,.035,.2), (0,.035,.56), .02); ell('GlowBlue', (0,.035,.58), (.035,)*3, 10)
model('gun_minigun'); grip(); box('GunMetal', (0,.0,.02), (.13,.15,.3), .02); box('Olive', (.12,-.06,.04), (.12,.18,.2), .015)
for i in range(6): a = i*math.pi/3; cyl('GunLight', (math.cos(a)*.04,math.sin(a)*.04,.15), (math.cos(a)*.04,math.sin(a)*.04,.75), .013, seg=8)
cyl('GunMetal', (0,0,.68), (0,0,.71), .062); cyl('GunMetal', (0,0,.32), (0,0,.35), .062)
# the guns, the shoulder cannon and the first-person hands are in make_guns.py and make_hands.py
if 0: box('GunMetal', (0,0,0), (.1,.08,.18), .015); cyl('GunLight', (0,.03,.05), (0,.03,.32), .022); ell('GlowRed', (.04,.05,.08), (.016,)*3, 8)

# ---------- props: footprint centred, long side along x ----------
model('car')   # 2.4 x 1.7
box('Paint', (0,.48,0), (2.4,.4,1.6), .12); box('Paint', (-.92,.7,0), (.5,.12,1.45), .05); box('Paint', (.8,.7,0), (.75,.1,1.45), .05)
box('Glass', (-.12,.9,0), (1.3,.42,1.36), .1, taper=.8); box('Paint', (-.12,1.12,0), (1.0,.05,1.12), .025)
for x in (-.5,.28): 
    for s in (-1,1): box('Paint', (x,.9,s*.62), (.07,.42,.04), .01, (s*-14,0,0))
for x in (-.75,.75):
    for s in (-1,1): cyl('Tire', (x,.3,s*.6), (x,.3,s*.82), .3, seg=18); cyl('Chrome', (x,.3,s*.8), (x,.3,s*.835), .16, seg=10)
for s in (-1,1): box('GlowWarm', (1.2,.55,s*.55), (.04,.13,.28), .02); box('Red', (-1.2,.58,s*.6), (.04,.12,.25), .02)
box('Chrome', (1.2,.36,0), (.08,.1,1.5), .03); box('Chrome', (-1.2,.36,0), (.08,.1,1.5), .03); box('Black', (1.2,.53,0), (.03,.12,.7), .01)
def tree(n, sd):
    model(n); r = random.Random(sd); cyl('Bark', (0,0,0), (.08,1.5,.04), .24, .13, 9); 
    for i in range(5): a = i*1.26+sd; cyl('Bark', (0,.1,0), (math.cos(a)*.5,-.02,math.sin(a)*.5), .12, .02, 6); cyl('Bark', (.05,1.2,.03), (math.cos(a)*.6,2.0,math.sin(a)*.6), .06, .02, 5)
    for i in range(7): a = i*.9; ico('Leaf' if i % 3 else 'LeafLight', (math.cos(a)*.55,1.9+r.random()*.5,math.sin(a)*.55), (.55,.42,.55), .35, sd*10+i)
    ico('LeafLight', (0,2.5,0), (.6,.5,.6), .35, sd)
tree('tree_a', 1); tree('tree_b', 2)
model('rock'); ico('Rock', (0,.35,0), (1,.6,.7), .28, 3, 3); ico('RockDark', (.55,.15,.3), (.45,.35,.4), .3, 4); ico('Moss', (-.2,.8,0), (.5,.15,.35), .3, 5)
model('log'); cyl('Bark', (-2.4,.38,0), (2.4,.38,0), .4, .36, 12)
for s in (-1,1): cyl('Cut', (s*2.4,.38,0), (s*2.43,.38,0), .35, seg=12); cyl('WoodLight', (s*2.43,.38,0), (s*2.435,.38,0), .2, seg=12)
cyl('Bark', (.8,.6,0), (1.1,1.0,.2), .09, .05, 7); ico('Moss', (-.7,.72,0), (.8,.08,.25), .4, 6); ico('Moss', (1.6,.7,.05), (.4,.07,.2), .4, 7)
model('crate'); box('Wood', (0,.5,0), (.92,.92,.92), .01)
for a in (-1,1):
    for b in (-1,1): box('WoodLight', (a*.46,.5,b*.46), (.12,1,.12), .015); box('WoodLight', (0,.5+a*.45,b*.47), (.86,.12,.07), .012); box('WoodLight', (b*.47,.5+a*.45,0), (.07,.12,.86), .012)
for b in (-1,1): box('WoodLight', (0,.5,b*.47), (1.08,.1,.05), .01, (0,0,40)); box('WoodLight', (0,.975,b*.25), (.9,.05,.2), .01)
model('lootcrate'); box('Olive', (0,.25,0), (1.0,.42,.62), .03); box('Olive', (0,.5,0), (1.04,.12,.66), .04)
for x in (-.32,.32): box('GunMetal', (x,.32,0), (.07,.5,.68), .012); box('Brass', (x,.42,.345), (.09,.09,.03), .01)
box('GlowYellow', (0,.44,.33), (.3,.03,.02), .005); box('GlowYellow', (0,.565,0), (.4,.012,.06), .003)
model('bed')
for x in (-1.05,1.05):
    for z in (-.55,.55): cyl('Chrome', (x,0,z), (x,.35 if x > 0 else .5,z), .035)
box('Steel', (0,.33,0), (2.3,.07,1.25), .02); box('Sheet', (0,.46,0), (2.2,.2,1.18), .07); box('Pillow', (-.8,.6,0), (.42,.12,.8), .05); box('Green', (.45,.52,.0), (1.2,.13,1.22), .05); cyl('Chrome', (-1.12,.85,-.55), (-1.12,.85,.55), .03)
for z in (-.55,0,.55): cyl('Chrome', (-1.12,.3,z), (-1.12,.85,z), .025)
ell('Gore', (.0,.585,.15), (.35,.012,.25), 12, .3, 2)
model('cabinet'); box('Steel', (0,.7,0), (1,1.4,.8), .02)
for i in range(3): box('SteelDark', (0,.28+i*.43,.405), (.9,.38,.02), .008); box('Chrome', (0,.38+i*.43,.43), (.25,.03,.03), .008)
model('locker'); box('Blue', (0,.95,0), (3.0,1.9,.9), .015)
for i in range(5):
    x = -1.2+i*.6
    for s in (-1,1):
        box('Blue', (x,.95,s*.46), (.55,1.78,.03), .008); box('Chrome', (x+.18,.95,s*.485), (.03,.16,.03), .006)
        for k in range(3): box('Black', (x,1.55+k*.07,s*.478), (.3,.022,.01), 0)
model('shelf')
for x in (-2.3,0,2.3):
    for z in (-.42,.42): box('SteelDark', (x,.8,z), (.06,1.6,.06), .006)
rr = random.Random(9)
for f in range(4):
    box('Steel', (0,.1+f*.48,0), (4.7,.04,.95), .008)
    for i in range(12):
        if rr.random() < .22: continue
        h = .14+rr.random()*.2; x = -2.1+i*.38
        for z in (-.24,.24): box(rr.choice(['Goods1','Goods2','Goods3','Goods4','Paper']), (x,.12+f*.48+h/2,z), (.24+rr.random()*.1,h,.3), .015)
model('desk'); box('WoodLight', (0,.72,0), (2.2,.06,1.1), .015); box('Wood', (-.8,.36,0), (.5,.68,.95), .012); box('Wood', (1.03,.36,0), (.06,.68,.95), .01)
box('Black', (0,1.02,-.2), (.6,.38,.05), .012); box('GlowBlue', (0,1.02,-.17), (.54,.32,.005), 0); box('Black', (0,.8,-.2), (.08,.12,.08), .01); box('Black', (0,.765,.15), (.5,.025,.18), .008); box('Paper', (.6,.757,.15), (.25,.012,.33), 0, (0,14,0))
model('table'); box('WoodLight', (0,.72,0), (4.4,.07,1.6), .02)
for x in (-2,2):
    for z in (-.62,.62): box('SteelDark', (x,.35,z), (.08,.7,.08), .01)
for x in (-1.2,.3,1.4): box('Paper', (x,.765,.1), (.4,.02,.3), .004, (0,x*20,0)); ell('Red', (x+.35,.8,-.2), (.06,.06,.06), 8)
model('counter'); box('Wood', (0,.42,0), (5.2,.84,.85), .02); box('White', (0,.87,0), (5.4,.07,1.0), .02); box('Black', (-1.2,1.0,0), (.5,.2,.4), .03); box('GlowGreen', (-1.2,1.05,.2), (.3,.07,.01), 0)
for i in range(6): box('WoodLight', (-2.1+i*.84,.42,.43), (.72,.62,.02), .008)
model('bench'); 
for z in (-.22,0,.22): box('WoodLight', (0,.45,z), (2.5,.06,.17), .015)
for x in (-1,1): box('GunMetal', (x,.22,0), (.08,.44,.6), .015)
model('turnstile'); box('Steel', (0,.5,0), (1.6,1.0,.4), .05); box('GlowRed', (.5,1.01,0), (.2,.02,.15), .004)
for i in range(3): a = i*2.09; cyl('Chrome', (0,.75,.2), (math.cos(a)*.38,.75+math.sin(a)*.38,.42), .025)
model('pillar'); box('Concrete', (0,1.45,0), (.9,2.9,.9), .03); box('ConcreteDark', (0,.12,0), (1.08,.24,1.08), .03); box('ConcreteDark', (0,2.82,0), (1.1,.18,1.1), .03); box('Yellow', (0,.95,0), (.915,.13,.915), .005); box('Yellow', (0,.68,0), (.915,.13,.915), .005); box('Black', (0,.815,0), (.912,.13,.912), .005)
model('boiler'); cyl('Rust', (0,.12,0), (0,1.8,0), 1.0, seg=22); ell('Rust', (0,1.8,0), (1,.35,1), 20); 
for y in (.35,1.0,1.65): cyl('SteelDark', (0,y-.04,0), (0,y+.04,0), 1.03, seg=22)
cyl('SteelDark', (0,2,0), (0,2.6,0), .16); cyl('Brass', (0,1.25,1.0), (0,1.25,1.08), .14); box('GlowWarm', (0,.6,1.0), (.45,.22,.06), .02); cyl('Steel', (.95,1.4,0), (1.2,1.4,0), .08); cyl('Steel', (1.2,1.4,0), (1.2,0,0), .08)
model('train')  # 10 x 1.9
box('Steel', (0,1.35,0), (10,2.1,1.9), .12); box('SteelDark', (0,2.45,0), (9.7,.16,1.5), .06); box('Black', (0,.2,0), (9.6,.34,1.5), .03); box('Blue', (0,.8,0), (10.03,.18,1.93), .01)
for i in range(8):
    x = -4.35+i*1.243; d = i % 3 == 1
    for s in (-1,1):
        if d: box('SteelDark', (x,1.25,s*.955), (.95,1.75,.03), .01); box('Glass', (x-.22,1.6,s*.975), (.32,.7,.01), 0); box('Glass', (x+.22,1.6,s*.975), (.32,.7,.01), 0)
        else: box('GlowWarm' if i == 3 else 'Glass', (x,1.65,s*.955), (.95,.68,.02), .01)
for x in (-3.4,0,3.4): box('Steel', (x,2.6,0), (1.2,.2,.9), .04)
for s in (-1,1): box('Glass', (s*5,1.65,0), (.04,.8,1.3), .02); box('GlowRed', (s*5.01,.85,.6), (.03,.1,.16), .01); box('GlowRed', (s*5.01,.85,-.6), (.03,.1,.16), .01)
# building pieces, 2 m wide / 3 m high, face towards +z, centred on x, back at z=0
def wall(n, kind):
    model(n); box('Brick' if kind != 'door' else 'Concrete', (0,1.5,-.05), (2.0,3.0,.1), 0); box('ConcreteDark', (0,.15,.03), (2.0,.3,.08), 0); box('Concrete', (0,2.92,.05), (2.0,.16,.14), 0)
    if kind == 'door': box('SteelDark', (0,1.1,.03), (1.1,2.1,.08), .015); box('Chrome', (.4,1.05,.09), (.05,.2,.04), .01); box('GlowRed', (0,2.4,.08), (.5,.14,.05), .015)
    else:
        box('Concrete', (0,1.65,.02), (1.2,1.4,.08), .012); box('GlowWarm' if kind == 'lit' else 'Glass', (0,1.65,.055), (1.0,1.2,.03), 0); box('Concrete', (0,.93,.09), (1.35,.09,.2), .012)
        for x in (0,): box('Concrete', (x,1.65,.08), (.05,1.2,.04), 0)
        box('Concrete', (0,1.65,.08), (1.0,.05,.04), 0)
        if kind == 'board':
            for i in range(3): box('WoodLight', (0,1.3+i*.36,.13), (1.45,.2,.04), .008, (0,0,(-8,5,-3)[i]))
wall('wall_dark','dark'); wall('wall_lit','lit'); wall('wall_board','board'); wall('wall_door','door')
model('roofunit'); box('Steel', (0,.3,0), (1.2,.6,.9), .03); cyl('Black', (0,.6,0), (0,.63,0), .33, seg=16); 
for i in range(4): a = i*math.pi/4; cyl('Chrome', (math.cos(a)*.32,.64,math.sin(a)*.32), (-math.cos(a)*.32,.64,-math.sin(a)*.32), .01, seg=4)
model('gate'); 
for i in range(9): cyl('SteelDark', (-2.0+i*.5,0,0), (-2.0+i*.5,2.6,0), .05)
for y in (.3,1.4,2.5): box('SteelDark', (0,y,0), (4.5,.12,.14), .02)
box('Yellow', (0,1.4,.09), (1.2,.5,.03), .01); box('Black', (0,1.4,.11), (.9,.12,.01), 0)
model('keypad'); box('SteelDark', (0,.6,0), (.18,1.2,.14), .02); box('GunMetal', (0,1.25,.03), (.42,.5,.16), .03, (-25,0,0)); box('GlowGreen', (0,1.4,.13), (.3,.1,.02), .005, (-25,0,0))
for i in range(9): box('Paper', (-.1+(i%3)*.1,1.29-(i//3)*.075,.115+(i//3)*.036), (.07,.055,.03), .006, (-25,0,0))
model('switch'); box('SteelDark', (0,.75,0), (.75,1.5,.4), .03); box('Yellow', (0,1.0,.21), (.6,.7,.03), .01); box('Black', (0,1.0,.23), (.12,.5,.02), .005); cyl('Red', (0,1.0,.24), (0,1.22,.45), .035); ell('Red', (0,1.22,.45), (.06,)*3, 10); box('GlowRed', (.2,1.4,.21), (.1,.06,.03), .008)
model('totem'); cyl('ConcreteDark', (0,0,0), (0,.25,0), .5, .42, 8, False); cyl('GunMetal', (0,.25,0), (0,1.9,0), .16, .1, 8, False); 
for i in range(3): cyl('GunLight', (0,.55+i*.45,0), (0,.62+i*.45,0), .22, seg=8, smooth=False)
ell('GlowGreen', (0,2.1,0), (.2,.26,.2), 12)
model('lamp'); cyl('SteelDark', (0,0,0), (0,4.2,0), .09, .06); cyl('SteelDark', (0,4.15,0), (0,4.3,1.0), .045); box('SteelDark', (0,4.28,1.15), (.25,.1,.5), .03); box('GlowWarm', (0,4.225,1.15), (.18,.02,.4), 0)
# pickups
model('pk_med'); box('White', (0,.17,0), (.5,.34,.36), .04); box('Red', (0,.345,0), (.24,.012,.08), 0); box('Red', (0,.345,0), (.08,.013,.24), 0); box('Red', (0,.18,.183), (.2,.06,.01), 0); box('Red', (0,.18,.184), (.06,.2,.01), 0)
model('pk_ammo'); box('Olive', (0,.17,0), (.55,.34,.3), .02); box('GunMetal', (0,.36,0), (.5,.05,.26), .01); box('Yellow', (0,.18,.152), (.35,.08,.01), 0)
for i in range(4): cyl('Brass', (-.15+i*.1,.38,0), (-.15+i*.1,.52,0), .03, .02, 8)
model('pk_battery'); cyl('GunMetal', (0,0,0), (0,.38,0), .11); cyl('GlowYellow', (0,.1,0), (0,.24,0), .115); cyl('Chrome', (0,.38,0), (0,.43,0), .05)
model('pk_carbatt'); box('Black', (0,.18,0), (.5,.36,.32), .02); box('Red', (0,.375,0), (.51,.04,.33), .01); cyl('Chrome', (-.16,.39,0), (-.16,.46,0), .04); cyl('Chrome', (.16,.39,0), (.16,.46,0), .04)
model('pk_fuse'); cyl('GlowWarm', (-.16,.2,0), (.16,.2,0), .07); cyl('Brass', (-.26,.2,0), (-.15,.2,0), .085); cyl('Brass', (.15,.2,0), (.26,.2,0), .085)
model('pk_key'); box('Team', (0,.3,0), (.42,.28,.03), .012); box('Black', (0,.35,.017), (.42,.05,.004), 0); box('GlowYellow', (-.12,.25,.018), (.09,.07,.006), .002); box('Paper', (.08,.25,.018), (.16,.05,.004), 0)
model('pk_over'); ell('GlowBlue', (0,.35,0), (.14,.2,.14)); 
for i in range(3): a = i*2.09; cyl('Chrome', (math.cos(a)*.2,.05,math.sin(a)*.2), (math.cos(a)*.16,.65,math.sin(a)*.16), .02)
model('pk_armor'); box('Olive', (0,.36,0), (.42,.5,.2), .05); box('ClothDark', (0,.4,.1), (.32,.3,.05), .02)
for s in (-1,1): box('Strap', (s*.14,.64,0), (.09,.12,.2), .02); box('ClothDark', (s*.1,.2,.11), (.14,.14,.05), .015)
model('pk_beam'); cyl('GunMetal', (0,.14,-.25), (0,.14,.1), .055); cyl('GunMetal', (0,.14,.1), (0,.14,.24), .06, .11); cyl('GlowWarm', (0,.14,.235), (0,.14,.245), .095)
model('pk_dome'); cyl('SteelDark', (0,0,0), (0,.12,0), .24, .2); ell('GlowBlue', (0,.14,0), (.14,.13,.14))
model('pk_frag'); ell('Olive', (0,.16,0), (.12,.15,.12), 10); cyl('Steel', (0,.28,0), (0,.37,0), .04); box('Steel', (.05,.3,0), (.03,.16,.04), .006)
model('pk_fire'); cyl('Green', (0,0,0), (0,.26,0), .09); cyl('Green', (0,.26,0), (0,.4,0), .09, .035); cyl('Paper', (0,.4,0), (.03,.5,0), .03, .04); ell('GlowWarm', (.03,.54,0), (.04,.07,.04), 8)

# ---------- write ----------
bpy.ops.wm.read_factory_settings(use_empty=True); MATS.clear()
def build(parts, at=(0,0,0)):
    obs = []
    for n, p in parts.items():
        if not p['pieces']: continue
        names = []; me = bpy.data.meshes.new(n); full = bmesh.new()
        for bm, m in p['pieces']:
            if m not in names: names.append(m)
            idx = names.index(m); t = bm.copy()
            for v in t.verts: v.co = b2(v.co - p['pivot'])
            # every piece is convex, so a face must point away from the middle
            mid = sum((v.co for v in t.verts), Vector()) / len(t.verts); t.normal_update()
            bad = [f for f in t.faces if f.normal.dot(f.calc_center_median() - mid) < 0]; FLIP[0] += len(bad); FLIP[1] += len(t.faces)
            for f in bad: f.normal_flip()
            uv = t.loops.layers.uv.new('uv'); off = (len(names)*.37+len(full.faces)*.0131) % 1   # surface textures are laid on in metres, from the side each face looks at
            for f in t.faces:
                f.material_index = idx; ax = max(range(3), key=lambda k: abs(f.normal[k]))
                for l in f.loops: c = l.vert.co; l[uv].uv = ((c.x, c.y) if ax == 2 else (c.y, c.z) if ax == 0 else (c.x, c.z)); l[uv].uv.x += off
            tmp = bpy.data.meshes.new('t'); t.to_mesh(tmp); full.from_mesh(tmp); bpy.data.meshes.remove(tmp); t.free()
        full.to_mesh(me); full.free()
        for m in names: me.materials.append(mat(m))
        o = bpy.data.objects.new(n, me); o.location = b2(p['pivot']) + Vector(at); bpy.context.collection.objects.link(o); obs.append(o)
    return obs
import json; json.dump({'mats':[{'name':n,'color':v[0],'rough':v[1],'metal':v[2],'glow':v[3]} for n,v in PAL.items()]}, open(OUT+'/../palette.json','w'))
FLIP = [0, 0]; tris = 0
for name in [n for n in MODELS if n.startswith(('gun_','zombie_')) or n in ('fp_arms','cannon','survivor','boss')]: del MODELS[name]
for name, parts in MODELS.items():
    obs = build(parts); bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True); tris += sum(len(f.vertices)-2 for f in o.data.polygons)
    bpy.ops.export_scene.fbx(filepath=f'{OUT}/{name}.fbx', use_selection=True, object_types={'MESH'}, apply_scale_options='FBX_SCALE_ALL', axis_forward='-Z', axis_up='Y', bake_space_transform=True, mesh_smooth_type='FACE', add_leaf_bones=False, bake_anim=False)
    for o in obs: bpy.data.objects.remove(o)
print('MODELS', len(MODELS), 'TRIS', tris, 'FLIPPED', FLIP)
if PREV:
    x = y = 0; col = 0; rowh = 0
    for name, parts in MODELS.items():
        ps = [v.co for p in parts.values() for bm, _ in p['pieces'] for v in bm.verts]; w = max(v.x for v in ps)-min(v.x for v in ps); d = max(v.z for v in ps)-min(v.z for v in ps)
        k = 3 if name.startswith(('gun','pk_','cannon')) else 1.5 if name in ('survivor','boss') or name.startswith('zombie') else .8 if w > 3 else 1
        w *= k
        if x + w > 26: x = 0; y -= 3.6
        obs = build(parts)
        e = bpy.data.objects.new('e', None); bpy.context.collection.objects.link(e)
        for o in obs: o.parent = e
        e.scale = (k,)*3; e.rotation_euler = (0,0,math.radians(75 if name.startswith('gun') else 28)); e.location = (x+w/2, 0 - y*0, y); x += w + .7
    sc = bpy.context.scene; cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 29; H = -y+4.6; cam.data.clip_end = 200
    cam.rotation_euler = (math.radians(74),0,0); cam.location = (13,-60,y/2+1.2+60*math.tan(math.radians(16)))
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_cavity = True; sc.display.shading.show_shadows = True
    sc.render.resolution_x = 1900; sc.render.resolution_y = int(1900*H/29); sc.render.filepath = PREV; sc.view_settings.view_transform = 'Standard'; bpy.ops.render.render(write_still=True)
