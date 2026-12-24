# Gloved hands and jacket sleeves for first person, each posed on a gun.
# blender -b --factory-startup -P make_hands.py -- MODELS_DIR TEXTURES_DIR PREVIEW_DIR|- [name ...] [nobake]
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gunkit import *
A = sys.argv[sys.argv.index('--')+1:]; OUT, TEX, PRE = A[:3]; ONLY = [a for a in A[3:] if a != 'nobake']; BAKE = 'nobake' not in A
def creased(ch):
    if len(ch) < 4 or any(isinstance(r, tuple) for _, r in ch): return ch
    out = [ch[0]]
    for i in range(1, len(ch)):
        (a, ra), (b, rb) = ch[i-1], ch[i]; a, b = Vector(a), Vector(b)
        for t, k in ((.22,.955),(.5,1.0),(.78,.955)): out.append((tuple(a.lerp(b, t)), (ra+(rb-ra)*t)*k))
        out.append((ch[i][0], rb*(1.035 if i < len(ch)-1 else 1)))
    return out
HAND = [None]
def blob(m, chains, vox=.0016, sm=5, tris=16000):   # chains of (point, radius) melted into one skin
    bm = bmesh.new()
    for ch in chains:
        ch = creased(ch)
        for i, (p, r) in enumerate(ch):
            r3 = r if isinstance(r, tuple) else (r,)*3; t = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=1); c = b2(p)
            for v in t['verts']: v.co = Vector((v.co.x*r3[0], v.co.y*r3[2], v.co.z*r3[1]))+c
            if i:
                a, b = b2(ch[i-1][0]), c; ra = ch[i-1][1]; ra = min(ra) if isinstance(ra, tuple) else ra; rb = min(r3); d = b-a
                if d.length > 1e-5: t = bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=ra, radius2=rb, depth=d.length); bmesh.ops.transform(bm, matrix=Matrix.Translation((a+b)/2) @ d.to_track_quat('Z','Y').to_matrix().to_4x4(), verts=t['verts'])
    o = _new(bm, m); md = o.modifiers.new('r', 'REMESH'); md.mode = 'VOXEL'; md.voxel_size = vox; md = o.modifiers.new('s', 'SMOOTH'); md.factor = .5; md.iterations = sm; return o
def _new(bm, m): me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('p', me); C.collection.objects.link(o); o['m'] = m; o['bev'] = 0.0; PARTS[CUR[0]].append(o); return o
def settle(o, tris):
    C.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = me; n = sum(len(f.vertices)-2 for f in me.polygons)
    if n > tris: md = o.modifiers.new('d', 'DECIMATE'); md.ratio = tris/n; C.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = me
def frame(p0, p1, up=(0,1,0)):
    d = (Vector(p1)-Vector(p0)).normalized(); u = (Vector(up)-d*Vector(up).dot(d)).normalized(); return d, u, d.cross(u)
def sleeve(m, p0, p1, rs, seed, folds=.006, seg=72, n=90, flat=.86):   # cloth tube from p0 to p1 with creases; rs = [(t, radius)]
    d, u, s = frame(p0, p1); rnd = random.Random(seed); L = (Vector(p1)-Vector(p0)).length; bm = bmesh.new(); rings = []
    waves = [(rnd.uniform(18,34), rnd.uniform(-2.2,2.2), rnd.uniform(0,6.28), rnd.uniform(.5,1)) for _ in range(5)]
    def rad(t):
        for (a, ra), (b, rb) in zip(rs, rs[1:]):
            if t <= b: k = (t-a)/max(b-a, 1e-6); k = k*k*(3-2*k); return ra+(rb-ra)*k
        return rs[-1][1]
    for i in range(n+1):
        t = i/n; c = Vector(p0)+d*(L*t); r0 = rad(t); ring = []
        for k in range(seg):
            a = k/seg*2*math.pi; f = 0
            for fr, tw, ph, am in waves: w = math.sin(t*fr+tw*math.sin(a+ph)+ph); f += am*max(0, w)**2*(0.55+.45*math.sin(a*2+ph*3))
            r = r0+folds*(f/2.2-.35)*min(1, t*7+.15); ring.append(bm.verts.new(b2(c+u*math.sin(a)*r*flat+s*math.cos(a)*r)))
        rings.append(ring)
    for x, y in zip(rings, rings[1:]):
        for k in range(seg): j = (k+1) % seg; bm.faces.new((x[k], x[j], y[j], y[k]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); return _new(bm, m)
def band(m, c, d, up, rx, ry, w, t=.003, seg=56, bump=0):   # strap round the wrist
    d, u, s = frame(c, Vector(c)+Vector(d), up); bm = bmesh.new(); prs = [(-w/2,0),(-w/2,t*.7),(-w/2+t*.5,t),(w/2-t*.5,t),(w/2,t*.7),(w/2,0)]; rings = []
    for z, h in prs: rings.append([bm.verts.new(b2(Vector(c)+d*z+u*math.sin(k/seg*6.28318)*(ry+h)+s*math.cos(k/seg*6.28318)*(rx+h))) for k in range(seg)])
    for x, y in zip(rings, rings[1:]):
        for k in range(seg): j = (k+1) % seg; bm.faces.new((x[k], x[j], y[j], y[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); o = _new(bm, m); return o
def stitches(c, d, up, rx, ry, n=46, l=.0024, r=.00055):
    d, u, s = frame(c, Vector(c)+Vector(d), up)
    for k in range(n):
        a, b = (k+.18)/n*6.28318, (k+.78)/n*6.28318; f = lambda q: Vector(c)+u*math.sin(q)*ry+s*math.cos(q)*rx; rod('thread', f(a), f(b), r, None, 6)['bev'] = 0.0
def seam(pts, n, lift=(0,0,0)):   # each stitch is pulled onto the leather
    o = HAND[0]
    def on(p): ok, q, nn, _ = o.closest_point_on_mesh(b2(p)); q = q+nn*.0003; return (-q.x, q.z, -q.y)   # a row of stitches along a path on the back of the hand
    P = [Vector(p) for p in pts]; L = [(b-a).length for a, b in zip(P, P[1:])]; T = sum(L)
    def at(t):
        q = t*T
        for a, b, l in zip(P, P[1:], L):
            if q <= l: return a+(b-a)*(q/l)
            q -= l
        return P[-1]
    for i in range(n):
        a, b = on(at((i+.15)/n)), on(at((i+.7)/n)); l = (Vector(a)-Vector(b)).length
        if .3*T/n < l < .85*T/n: rod('thread', a, b, .0005, None, 6)['bev'] = 0.0
def arm(wrist, elbow, up, seed, ry=.031, rx=.036):   # gauntlet, strap, sleeve
    W, E = Vector(wrist), Vector(elbow); d = (E-W).normalized()
    sleeve('leather', W-d*.022, W+d*.085, [(0,rx*.80),(.12,rx*.88),(.35,rx*.93),(.6,rx*1.04),(.93,rx*1.2),(1,rx*1.17)], seed, .0016, 64, 44, ry/rx); c = W+d*.022; band('pad', c, d, up, rx*.97, ry*.97, .019, .0032)
    dd, u, s = frame(c, c+d, up); q = c+u*(ry*.97+.003); o = rod('steel', q-s*.012-dd*.0125, q-s*.012+dd*.0125, .0016, None, 8); rod('steel', q+s*.008-dd*.0125, q+s*.008+dd*.0125, .0016, None, 8); [rod('steel', q-s*.012+dd*e, q+s*.008+dd*e, .0016, None, 8) for e in (-.0125,.0125)]; rod('steel', q-s*.012, q+s*.009+u*.001, .0011, None, 8)
    stitches(W+d*.078, d, up, rx*1.212, ry*1.212); stitches(W+d*.0735, d, up, rx*1.198, ry*1.198)
    S = W+d*.066; sleeve('cloth', S, E, [(0,rx*1.0),(.04,rx*1.02),(.35,rx*1.42),(1,rx*1.75)], seed+5, .0085, 80, 110, .92)
def fingers(F): return [[(p, r) for p, r in zip(pts, rs)] for pts, rs in F]
R4 = (.0118,.0112,.0104,.0094)

def right():   # firing hand: palm on the right of the grip, fingers round the front, first finger on the trigger
    part('Body'); ch = []
    ys = (-.034,-.055,-.075)
    for i, y in enumerate(ys):
        b = -.004-.006*i-(-y-.034)*.12; sh = .97-.05*i; ch.append(list(zip([(.031,y+.005,-.014+b),(.0335,y,.018+b),(.019,y-.001,.0345+b),(-.012,y,.0365+b),(-.0275,y+.0005,.019+b),(-.0265,y+.001,.004+b)], [.0128*sh,.0118*sh,.0113*sh,.0108*sh,.0100*sh,.0092*sh])))
    ch.append(list(zip([(.031,-.012,-.012),(.0335,-.0095,.018),(.026,-.0085,.038),(.0105,-.0095,.0475),(-.004,-.0105,.0455)], [.0125,.0116,.0110,.0102,.0092])))
    ch.append(list(zip([(.012,-.026,-.048),(-.004,-.006,-.045),(-.022,.004,-.024),(-.0275,.007,.004),(-.0265,.006,.024)], [.0165,.0145,.0125,.0116,.0100])))
    ch.append([((.022,-.03,-.03),(.0165,.027,.021)),((.021,-.052,-.036),(.0165,.026,.022)),((.014,-.064,-.052),(.018,.024,.021)),((.016,-.075,-.078),(.0245,.024,.02)),((.020,-.086,-.1),(.0275,.0255,.02))])
    ch.append([((.030,-.016,-.012),.0135),((.031,-.036,-.02),.014),((.030,-.057,-.026),.0135),((.027,-.076,-.032),.013)])
    HAND[0] = blob('leather', ch); settle(HAND[0], 17000)
    for i, (y, z) in enumerate(((-.011,-.004),(-.031,-.008),(-.052,-.015),(-.072,-.023))): settle(blob('pad', [[((.0402,y+.003,z-.001),(.0052,.0088,.0135))]], .0009, 4), 500)
    [seam([(.05,y,.012),(.045,y,.035),(.02,y-.001,.056)], 13) for y in (-.0215,-.0445,-.065)]; seam([(.05,-.02,-.03),(.05,-.045,-.055),(.05,-.075,-.08)], 20); seam([(-.02,.03,-.03),(-.04,.02,.0),(-.04,.018,.02)], 15); arm((.022,-.090,-.108), (.085,-.215,-.375), (.35,1,0), 3)
def left():   # support hand under a fore-end whose underside sits at y = 0
    part('Body'); ch = []; hw = .0265
    for i, z in enumerate((.034,.0125,-.009,-.029)):
        s = (1,1.03,1,.9)[i]; ch.append(list(zip([(-.006,-.0165,z-.004),(.020,-.0175,z),(.0375,-.004,z+.003),(.0385,.017,z+.004),(.0315,.031,z+.004)], [.0135*s,.0122*s,.0114*s,.0106*s,.0094*s])))
    ch.append(list(zip([(-.022,-.03,-.038),(-.036,-.0175,-.022),(-.0405,.002,.0),(-.0385,.0175,.022),(-.0355,.022,.037)], [.0165,.0145,.0126,.0114,.0100])))
    ch.append([((-.004,-.0205,.022),(.022,.013,.018)),((-.007,-.022,.0),(.025,.0145,.02)),((-.013,-.025,-.025),(.0265,.016,.02)),((-.021,-.032,-.052),(.0255,.018,.021)),((-.030,-.041,-.078),(.027,.0215,.021))])
    HAND[0] = blob('leather', ch); settle(HAND[0], 17000)
    for z in (.034,.0125,-.009,-.029): settle(blob('pad', [[((.0135,-.0292,z),(.0125,.0052,.0088))]], .0009, 4), 500)
    [seam([(.02,-.04,z),(.055,-.01,z),(.055,.02,z)], 15) for z in (.023,.002,-.019)]; seam([(-.045,-.005,-.045),(-.055,.01,-.01),(-.05,.03,.025)], 20); seam([(-.03,-.0,-.045),(-.035,-.01,-.065),(-.045,-.015,-.08)], 12); arm((-.034,-.045,-.088), (-.150,-.165,-.335), (.0,1,.25), 9)
def leftp():   # support hand wrapped over the firing hand on a pistol
    part('Body'); ch = []
    for i, y in enumerate((-.030,-.051,-.071,-.089)):
        b = -.002-.0065*i; s = (1,1,.97,.88)[i]; ch.append(list(zip([(-.0405,y+.004,-.012+b),(-.043,y,.020+b),(-.031,y-.001,.0475+b),(-.002,y-.001,.0575+b),(.026,y,.0515+b),(.0405,y,.033+b)], [.0132*s,.0122*s,.0117*s,.0112*s,.0106*s,.0096*s])))
    ch.append(list(zip([(-.036,-.028,-.045),(-.0415,-.010,-.024),(-.0405,.004,.004),(-.034,.0115,.032),(-.0275,.0125,.05)], [.0165,.0142,.0126,.0114,.0100])))
    ch.append([((-.040,-.028,-.018),(.015,.022,.022)),((-.041,-.050,-.026),(.0155,.024,.022)),((-.041,-.066,-.042),(.017,.025,.021)),((-.043,-.078,-.066),(.022,.025,.021)),((-.050,-.090,-.09),(.0265,.0265,.021))])
    ch.append([((-.0405,-.030,-.012),.0138),((-.0415,-.050,-.018),.0142),((-.0405,-.070,-.025),.0136),((-.0385,-.087,-.032),.0125)])
    HAND[0] = blob('leather', ch); settle(HAND[0], 17000)
    for i, (y, z) in enumerate(((-.029,-.004),(-.049,-.01),(-.069,-.0165),(-.086,-.023))): settle(blob('pad', [[((-.0512,y+.003,z),(.0052,.0088,.0135))]], .0009, 4), 500)
    [seam([(-.06,y,.012),(-.055,y,.045),(-.02,y-.001,.075)], 17) for y in (-.0405,-.061,-.08)]; seam([(-.055,.005,-.03),(-.055,.02,.005),(-.045,.03,.04)], 18); seam([(-.065,-.02,-.035),(-.065,-.04,-.06),(-.075,-.055,-.085)], 17); arm((-.053,-.094,-.098), (-.175,-.215,-.345), (-.25,1,0), 14)
DEF = {'hand_right': right, 'hand_left': left, 'hand_leftp': leftp}
gpu()
for n, f in DEF.items():
    if ONLY and n not in ONLY: continue
    wipe(); start(); f(); obs = finish(50); print('HAND', n, 'tris', sum(len(p.vertices)-2 for o in obs for p in o.data.polygons), flush=True)
    if BAKE: bake(n, obs, TEX, 2048)
    if PRE != '-': shot(f'{PRE}/{n}.png', obs, (-.32,.22,-.22), (0,-.05,-.03), 60); shot(f'{PRE}/{n}_b.png', obs, (.3,.12,.3), (0,-.04,-.02), 60)
    if BAKE: export(n, obs, OUT)
