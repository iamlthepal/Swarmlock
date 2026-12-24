# Sculpts bodies from volumes: anatomy, cloth and gear are melted together as distance fields, turned into a dense mesh,
# then simplified, and the lost detail is baked into textures. Unity axes (x right, y up, z forward), metres.
import bpy, bmesh, math, random, numpy as np, openvdb as vdb, time
from mathutils import Vector, Matrix
from gunkit import b2, lin, gpu, shot, wipe
C = bpy.context; F = np.float32
FINE = {'ao': .05, 'edge': .006, 'cage': .007, 'ray': .022}   # sizes for whole bodies; hands use smaller ones
class Grid:
    def __init__(g, lo, hi, h, warp=None):
        g.lo, g.h = lo, h; n = [int(math.ceil((b-a)/h))+1 for a, b in zip(lo, hi)]; ax = [np.arange(k, dtype=F)*h+a for k, a in zip(n, lo)]
        g.x, g.y, g.z = np.meshgrid(*ax, indexing='ij', copy=True); g.n = n
        if warp: g.z = g.z-warp(g.y)
    def far(g): return np.full(g.n, 9, F)
# ---- shapes ----
def rx(v, a): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); return v[0], v[1]*c-v[2]*s, v[1]*s+v[2]*c
def turn(X, Y, Z, r):   # undo a rotation (degrees about x, y, z)
    a, b, c = (math.radians(-q) for q in r)
    if r[1]: X, Z = X*math.cos(b)+Z*math.sin(b), Z*math.cos(b)-X*math.sin(b)
    if r[0]: Y, Z = Y*math.cos(a)-Z*math.sin(a), Y*math.sin(a)+Z*math.cos(a)
    if r[2]: X, Y = X*math.cos(c)-Y*math.sin(c), X*math.sin(c)+Y*math.cos(c)
    return X, Y, Z
def ell(g, c, r, ro=None):
    X, Y, Z = g.x-c[0], g.y-c[1], g.z-c[2]
    if ro: X, Y, Z = turn(X, Y, Z, ro)
    r = r if isinstance(r, tuple) else (r,)*3; k0 = np.sqrt((X/r[0])**2+(Y/r[1])**2+(Z/r[2])**2); k1 = np.sqrt((X/r[0]**2)**2+(Y/r[1]**2)**2+(Z/r[2]**2)**2)+1e-6; return k0*(k0-1)/k1
def cone(g, a, b, ra, rb=None):
    rb = ra if rb is None else rb; d = [q-p for p, q in zip(a, b)]; L = sum(q*q for q in d); X, Y, Z = g.x-a[0], g.y-a[1], g.z-a[2]; t = np.clip((X*d[0]+Y*d[1]+Z*d[2])/L, 0, 1); return np.sqrt((X-t*d[0])**2+(Y-t*d[1])**2+(Z-t*d[2])**2)-(ra+(rb-ra)*t)
def chain(g, pts, k=.01):
    f = None
    for (a, ra), (b, rb) in zip(pts, pts[1:]): q = cone(g, a, b, ra, rb); f = q if f is None else smin(f, q, k)
    return f
def rbox(g, c, s, r=.01, ro=None):
    X, Y, Z = g.x-c[0], g.y-c[1], g.z-c[2]
    if ro: X, Y, Z = turn(X, Y, Z, ro)
    qx, qy, qz = np.abs(X)-s[0]/2+r, np.abs(Y)-s[1]/2+r, np.abs(Z)-s[2]/2+r; return np.sqrt(np.maximum(qx,0)**2+np.maximum(qy,0)**2+np.maximum(qz,0)**2)+np.minimum(np.maximum(qx, np.maximum(qy, qz)), 0)-r
def cyl(g, a, b, r, e=.003):
    d = [q-p for p, q in zip(a, b)]; L = math.sqrt(sum(q*q for q in d)); d = [q/L for q in d]; X, Y, Z = g.x-a[0], g.y-a[1], g.z-a[2]; t = X*d[0]+Y*d[1]+Z*d[2]; rr = np.sqrt(np.maximum(X*X+Y*Y+Z*Z-t*t, 0)); u, w = rr-r+e, np.abs(t-L/2)-L/2+e; return np.minimum(np.maximum(u, w), 0)+np.sqrt(np.maximum(u,0)**2+np.maximum(w,0)**2)-e
def smin(a, b, k): h = np.maximum(k-np.abs(a-b), 0)/k; return np.minimum(a, b)-h*h*k*.25
def smax(a, b, k): return -smin(-a, -b, k)
def cut(a, b, k=.004): return smax(a, -b, k)
def join(k, *fs):
    f = fs[0]
    for q in fs[1:]: f = smin(f, q, k)
    return f
def both(g, fn): return np.minimum(fn(-1), fn(1))
# ---- noise ----
_T = {}
def vn(x, y, z, seed):
    if seed not in _T: _T[seed] = np.random.RandomState(seed).rand(64**3).astype(F)
    T = _T[seed]; xi, yi, zi = (np.floor(q).astype(np.int32) for q in (x, y, z)); u, v, w = x-xi, y-yi, z-zi; u, v, w = (q*q*(3-2*q) for q in (u, v, w)); at = lambda i, j, k: T[((xi+i)&63)*4096+((yi+j)&63)*64+((zi+k)&63)]
    return ((at(0,0,0)*(1-u)+at(1,0,0)*u)*(1-v)+(at(0,1,0)*(1-u)+at(1,1,0)*u)*v)*(1-w)+((at(0,0,1)*(1-u)+at(1,0,1)*u)*(1-v)+(at(0,1,1)*(1-u)+at(1,1,1)*u)*v)*w
def fbm(p, f, seed=0, o=3):
    f = f if isinstance(f, tuple) else (f,)*3; s = 0; a = .5; t = 0
    for i in range(o): s = s+a*vn(p[0]*f[0]+7.3*i, p[1]*f[1]+3.1*i, p[2]*f[2]+9.7*i, seed+i); t += a; a *= .5; f = tuple(q*2.03 for q in f)
    return s/t
def near(g, f, fn, w=.03):   # push the surface in or out, only worked out close to it
    i = np.abs(f) < w; o = f.copy(); o[i] += fn((g.x[i], g.y[i], g.z[i])).astype(F); return o
def folds(g, f, amp=.008, fr=(9,26,9), seed=3, w=.03):   # cloth creases: sharp ridges running round the limb
    def q(p): n = fbm(tuple(a+.02*b for a, b in zip(p, p[1:]+p[:1])), fr, seed, 3); r = 1-np.abs(2*n-1)*1.9; return -amp*np.clip(r, 0, 1)**2.2+amp*.35
    return near(g, f, q, w)
def rough(g, f, amp, fr, seed=1, o=3, w=.03): return near(g, f, lambda p: (fbm(p, fr, seed, o)-.5)*2*amp, w)
def torn(g, y, amp=.05, fr=16, seed=9): return y+(fbm((g.x, g.y*.3, g.z), fr, seed, 2)-.5)*2*amp   # ragged hem height
# ---- parts ----
PARTS = {}; PIV = {}
def start(): PARTS.clear(); PIV.clear()
def piece(name, piv, g, f, mat, tris, gore=None, unwarp=None):
    f = np.clip(f, -4*g.h, 4*g.h).astype(F); f[0]=f[-1]=4*g.h; f[:,0]=f[:,-1]=4*g.h; f[:,:,0]=f[:,:,-1]=4*g.h
    vg = vdb.FloatGrid(4*g.h); vg.copyFromArray(f); p, q = vg.convertToQuads(0.0)
    if len(p) < 20: print('  empty', name, mat); return
    p = p.astype(F)*g.h+np.array(g.lo, F); G = gore((p[:,0], p[:,1], p[:,2])) if gore else np.zeros(len(p), F)
    if unwarp: p[:,2] += unwarp(p[:,1])
    v = np.stack([-p[:,0], -p[:,2], p[:,1]], 1); me = bpy.data.meshes.new('h'); me.from_pydata(v.tolist(), [], q.tolist()); bm = bmesh.new(); bm.from_mesh(me); lay = bm.verts.layers.float.new('gore')
    # drop crumbs
    seen = set(); keep = []
    for v0 in bm.verts:
        if v0.index in seen: continue
        st = [v0]; seen.add(v0.index); isl = [v0]
        while st:
            for e in st.pop().link_edges:
                for w in e.verts:
                    if w.index not in seen: seen.add(w.index); st.append(w); isl.append(w)
        keep.append(isl)
    big = max(len(i) for i in keep); dead = [w for i in keep if len(i) < min(60, big*.5) for w in i]
    for w, k in zip(bm.verts, G): w[lay] = float(k)
    if dead: bmesh.ops.delete(bm, geom=dead, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('h', me); C.collection.objects.link(o)
    for fc in me.polygons: fc.use_smooth = True
    md = o.modifiers.new('s', 'SMOOTH'); md.factor = .5; md.iterations = 2; o['m'] = mat; o['tris'] = tris; PARTS.setdefault(name, []).append(o); PIV[name] = piv
def stretch(H):
    for ps in PARTS.values():
        for o in ps: o.data.transform(Matrix.Diagonal((1,1,H,1)))
    for k, p in PIV.items(): PIV[k] = (p[0], p[1]*H, p[2])
# ---- materials: colour a mottled with b, blotches c, roughness, metal, kind ----
CH = {
 'zskin': ('#6b6455', '#8b8371', '#46343a', .56, 0, 'skin'), 'zskin2': ('#575649', '#77715f', '#3a2c3a', .5, 0, 'skin'), 'zskin3': ('#7c6f60', '#94836c', '#5a2f33', .55, 0, 'skin'), 'boss': ('#8a8577', '#a59c88', '#5e4348', .45, 0, 'skin'),
 'skin': ('#a8765a', '#b98568', '#8f5743', .5, 0, 'skin0'), 'gore': ('#4a0b0a', '#7a1a14', '#1d0504', .22, 0, 'flesh'), 'bone': ('#b3a480', '#cabd9c', '#5e4a30', .55, 0, 'bone'), 'teeth': ('#a89a6c', '#c0b48a', '#4a3a20', .35, 0, 'bone'),
 'eye': ('#8c8263', '#9c8f68', '#5a2018', .3, 0, 'none'), 'iris': ('#14100c', '#1c1610', '#000000', .1, 0, 'none'), 'hair': ('#1a1512', '#2a211a', '#0c0a08', .6, 0, 'hair'), 'nail': ('#3d3423', '#5c5036', '#1c160e', .4, 0, 'bone'),
 'shirt': ('#4b4034', '#5d5142', '#2c241c', .9, 0, 'cloth'), 'hoodie': ('#2f3842', '#3d4853', '#1c2026', .9, 0, 'cloth'), 'jeans': ('#262b33', '#363d48', '#1a1d24', .88, 0, 'cloth'), 'slacks': ('#322d27', '#423b33', '#1d1916', .9, 0, 'cloth'), 'tank': ('#3b3a38', '#4c4a46', '#231f1b', .9, 0, 'cloth'),
 'shoe': ('#231e1a', '#30281f', '#14100d', .6, 0, 'leather'), 'bile': ('#7d8a22', '#a3a62c', '#5a4a16', .15, 0, 'flesh'),
 'team': ('#b9b9b9', '#cfcfcf', '#7d7d7d', .8, 0, 'cloth'), 'teamhard': ('#bdbdbd', '#d0d0d0', '#8a8a8a', .45, 0, 'hard'),
 'charcoal': ('#2a2b2d', '#37383a', '#1a1a1b', .88, 0, 'cloth'), 'slate': ('#333a42', '#414a54', '#22262c', .88, 0, 'cloth'), 'field': ('#4b4a34', '#5e5b42', '#2f2f21', .9, 0, 'cloth'), 'khaki': ('#6a5f46', '#7c7054', '#463d2c', .9, 0, 'cloth'),
 'plate': ('#26282b', '#303336', '#151617', .8, 0, 'web'), 'olive': ('#3a3d2a', '#4a4d36', '#26281b', .82, 0, 'web'), 'navy': ('#262d36', '#323b46', '#181c22', .82, 0, 'web'), 'rubber': ('#17181a', '#222325', '#0e0f10', .55, 0, 'leather'), 'boot': ('#1f1b18', '#2c2621', '#100e0c', .55, 0, 'leather'), 'bootb': ('#4a3524', '#5b4330', '#281c13', .55, 0, 'leather'),
 'glove': ('#26241f', '#343129', '#161512', .7, 0, 'leather'), 'hard': ('#2b2d30', '#36393c', '#1a1b1d', .45, .1, 'hard'), 'metal': ('#4d5155', '#62666a', '#2c2e30', .35, .9, 'hard'), 'lens': ('#0d1418', '#101a20', '#05080a', .05, .3, 'none'),
}
CH.update({   # seen close up in first person: finer grain
 'hglove': ('#1d1e20', '#2b2c2f', '#121314', .72, 0, 'fine'), 'hfabric': ('#262e38', '#36414e', '#191e25', .85, 0, 'knit'), 'hgrip': ('#141517', '#1f2022', '#0c0d0e', .6, 0, 'fine'), 'hleather': ('#4a3320', '#64462c', '#2a1b10', .62, 0, 'fine'), 'hskin': ('#7d5038', '#8f6146', '#5c3526', .58, 0, 'skin0'), 'hnail': ('#8a6450', '#9a745c', '#4a3226', .35, 0, 'none'),
 'hcoal': ('#2a2b2d', '#3a3b3d', '#1a1a1b', .9, 0, 'knit'), 'hslate': ('#333a42', '#434d58', '#22262c', .9, 0, 'knit'), 'hfield': ('#4b4a34', '#615e44', '#2f2f21', .92, 0, 'knit'), 'hteam': ('#b9b9b9', '#cfcfcf', '#7d7d7d', .8, 0, 'knit'),
})
MAT = {}; GLOWS = {'ZEye': ('#d8a43a', 1.6)}
def surf(n):
    if n in MAT: return MAT[n]
    a, b, c, ro, me, kind = CH[n]; m = bpy.data.materials.new('S_'+n); m.use_nodes = True; T = m.node_tree; T.nodes.clear(); N = T.nodes.new; K = T.links.new
    def M(op, p, q=0., r=0., clamp=False):
        x = N('ShaderNodeMath'); x.operation = op; x.use_clamp = clamp
        for i, v in enumerate((p, q, r)):
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: K(v, x.inputs[i])
        return x.outputs[0]
    co = N('ShaderNodeTexCoord').outputs['Object']
    def noise(s, d=5, r=.6, dis=0):
        v = N('ShaderNodeVectorMath'); v.operation = 'MULTIPLY'; K(co, v.inputs[0]); v.inputs[1].default_value = s if isinstance(s, tuple) else (s,)*3; x = N('ShaderNodeTexNoise'); K(v.outputs[0], x.inputs['Vector']); x.inputs['Scale'].default_value = 1; x.inputs['Detail'].default_value = d; x.inputs['Roughness'].default_value = r; x.inputs['Distortion'].default_value = dis; return x.outputs[0]
    def ramp(v, p, q): x = N('ShaderNodeMapRange'); K(v, x.inputs['Value']); x.inputs['From Min'].default_value = p; x.inputs['From Max'].default_value = q; x.interpolation_type = 'SMOOTHSTEP'; return x.outputs[0]
    def mix(f, p, q):
        x = N('ShaderNodeMix'); x.data_type = 'RGBA'; K(f, x.inputs[0])
        for i, v in ((6, p), (7, q)): (setattr(x.inputs[i], 'default_value', v) if isinstance(v, tuple) else K(v, x.inputs[i]))
        return x.outputs[2]
    ao = N('ShaderNodeAmbientOcclusion'); ao.samples = 12; ao.inputs['Distance'].default_value = FINE['ao']; aov = ao.outputs['AO']; big, mid, fin = noise(9), noise(38), noise(260, 4)
    at = N('ShaderNodeAttribute'); at.attribute_name = 'gore'; gore = at.outputs['Fac']; col = mix(ramp(M('ADD', M('MULTIPLY', mid, .6), M('MULTIPLY', fin, .4)), .35, .65), lin(a), lin(b)); h = None; dist = .001; rgh = M('ADD', ro, M('MULTIPLY', M('SUBTRACT', fin, .5), .35)); metal = me
    if kind in ('skin', 'skin0'):
        col = mix(M('MULTIPLY', ramp(noise(13, 4, .55, .6), .5, .72), .75 if kind == 'skin' else .3), col, lin(c)); h = M('ADD', M('MULTIPLY', noise(420, 3), .5), M('MULTIPLY', noise(95, 5, .65), 1.)); dist = .0016 if kind == 'skin' else .0006
        if kind == 'skin':
            vo = N('ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; v = N('ShaderNodeVectorMath'); v.operation = 'ADD'; K(co, v.inputs[0]); nn = N('ShaderNodeTexNoise'); K(co, nn.inputs['Vector']); nn.inputs['Scale'].default_value = 14; s = N('ShaderNodeVectorMath'); s.operation = 'SCALE'; K(nn.outputs[1], s.inputs[0]); s.inputs[3].default_value = .09; K(s.outputs[0], v.inputs[1]); K(v.outputs[0], vo.inputs['Vector']); vo.inputs['Scale'].default_value = 13
            vein = M('MULTIPLY', M('SUBTRACT', 1., ramp(vo.outputs[0], .0, .05)), ramp(noise(6, 2), .45, .62)); col = mix(M('MULTIPLY', vein, .55), col, lin('#2c2430')); h = M('ADD', h, M('MULTIPLY', vein, .7)); sore = ramp(noise(30, 3, .5), .66, .74); col = mix(M('MULTIPLY', sore, .8), col, lin('#4d1512')); h = M('SUBTRACT', h, M('MULTIPLY', sore, .9)); rgh = M('SUBTRACT', rgh, M('MULTIPLY', sore, .25))
    elif kind == 'flesh': col = mix(ramp(noise(55, 4), .5, .65), col, lin(c)); h = noise((70,160,70), 6, .7); dist = .006
    elif kind == 'bone': col = mix(ramp(noise(45, 5), .5, .75), col, lin(c)); h = noise((160,40,160), 4); dist = .0012
    elif kind == 'hair': h = noise((600,30,600), 4); dist = .004; col = mix(ramp(h, .35, .7), lin(c), lin(b))
    elif kind in ('cloth', 'web'):
        col = mix(M('MULTIPLY', ramp(big, .42, .7), .55), col, lin(c)); weave = noise((900,500,900), 2); h = M('ADD', M('ADD', M('MULTIPLY', noise((30,75,30), 5, .55, .7), 1.6), M('MULTIPLY', fin, .35)), M('MULTIPLY', weave, .25)); dist = .0045 if kind == 'cloth' else .0018
    elif kind == 'leather': col = mix(ramp(noise(60, 6), .52, .7), col, lin(c)); h = noise(110, 6, .65); dist = .0022
    elif kind == 'fine': col = mix(ramp(noise(70, 6), .5, .72), col, lin(c)); h = M('ADD', noise(650, 3), M('MULTIPLY', noise(170, 5, .65), 1.2)); dist = .0006
    elif kind == 'knit': col = mix(M('MULTIPLY', ramp(noise(24), .45, .7), .5), col, lin(c)); h = M('ADD', noise((1500,1500,1500), 1), M('MULTIPLY', noise(110, 5, .6), 1.3)); dist = .0011
    elif kind == 'hard': h = fin; dist = .0004
    if kind in ('hard', 'leather', 'web', 'cloth', 'fine', 'knit'):   # worn edges
        bv = N('ShaderNodeBevel'); bv.samples = 6; bv.inputs['Radius'].default_value = FINE['edge']; ge = N('ShaderNodeNewGeometry'); dt = N('ShaderNodeVectorMath'); dt.operation = 'DOT_PRODUCT'; K(bv.outputs[0], dt.inputs[0]); K(ge.outputs['Normal'], dt.inputs[1]); ed = M('MULTIPLY', M('MULTIPLY', M('SUBTRACT', 1., dt.outputs['Value']), 9.), M('SUBTRACT', aov, .4), clamp=True); w = M('MULTIPLY', ramp(M('ADD', ed, M('MULTIPLY', M('SUBTRACT', mid, .5), 1.2)), .3, .6), .7 if kind == 'hard' else .35)
        l = lin(b); col = mix(w, col, tuple(min(1, q*2.1+.02) for q in l[:3])+(1,))
    if kind not in ('none',):
        dirt = M('MULTIPLY', M('SUBTRACT', 1., ramp(aov, .3, .95)), .85, clamp=True); col = mix(dirt, col, (.012,.009,.007,1)); mud = M('MULTIPLY', M('MULTIPLY', ramp(noise(18, 6), .5, .75), ramp(fin, .35, .6)), .4); col = mix(mud, col, (.05,.036,.024,1)); rgh = M('ADD', rgh, M('MULTIPLY', mud, .4))
    nec = M('MULTIPLY', M('SUBTRACT', 0., gore), M('ADD', .55, M('MULTIPLY', mid, .7)), clamp=True); col = mix(M('MULTIPLY', nec, .85, clamp=True), col, (.022,.013,.014,1))
    g2 = ramp(M('ADD', M('MAXIMUM', gore, 0.), M('MULTIPLY', M('SUBTRACT', M('ADD', M('MULTIPLY', mid, .6), M('MULTIPLY', big, .4)), .5), 1.5)), .42, .62); blood = mix(ramp(noise(70, 4), .4, .65), (.022,.003,.002,1), (.075,.007,.005,1)); col = mix(M('MULTIPLY', g2, .93), col, blood); rgh = M('ADD', M('MULTIPLY', rgh, M('SUBTRACT', 1., M('MULTIPLY', g2, .75))), M('MULTIPLY', g2, .2), clamp=True)
    bs = N('ShaderNodeBsdfPrincipled'); K(col, bs.inputs['Base Color']); K(rgh, bs.inputs['Roughness']); bs.inputs['Metallic'].default_value = me
    if h is not None: bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1; bp.inputs['Distance'].default_value = dist; K(h, bp.inputs['Height']); K(bp.outputs[0], bs.inputs['Normal'])
    out = N('ShaderNodeOutputMaterial'); K(bs.outputs[0], out.inputs[0]); ea, em = N('ShaderNodeEmission'), N('ShaderNodeEmission'); K(col, ea.inputs[0]); cb = N('ShaderNodeCombineColor'); cb.inputs[0].default_value = me; K(aov, cb.inputs[1]); K(M('SUBTRACT', 1., rgh, clamp=True), cb.inputs[2]); K(cb.outputs[0], em.inputs[0])
    m['out'] = out.name; m['bs'] = bs.name; m['ea'] = ea.name; m['em'] = em.name; MAT[n] = m; return m
def route(w):
    for m in MAT.values(): T = m.node_tree; T.links.new(T.nodes[m[w]].outputs[0], T.nodes[m['out']].inputs[0])
def plain(n):
    m = bpy.data.materials.get(n)
    if not m:
        m = bpy.data.materials.new(n); m.use_nodes = True; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
        if n in GLOWS: c = lin(GLOWS[n][0]); b.inputs['Base Color'].default_value = c; b.inputs['Emission Color'].default_value = c; b.inputs['Emission Strength'].default_value = GLOWS[n][1]
    return m
def apply(o): C.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = me
def high():
    obs = []
    for ps in PARTS.values():
        for o in ps: apply(o); o.data.materials.clear(); o.data.materials.append(plain(o['m']) if o['m'] in GLOWS else surf(o['m'])); obs.append(o)
    return obs
def lower(name):   # the light mesh the game draws
    lows = {}
    for n, ps in PARTS.items():
        ls = []
        for h in ps:
            o = bpy.data.objects.new('l', h.data.copy()); C.collection.objects.link(o); k = sum(len(f.vertices)-2 for f in o.data.polygons)
            if k > h['tris']: md = o.modifiers.new('d', 'DECIMATE'); md.ratio = h['tris']/k; md.use_collapse_triangulate = True; apply(o)
            o.data.materials.clear(); o.data.materials.append(plain('Team') if h['m'].startswith(('team','hteam')) else plain(h['m']) if h['m'] in GLOWS else plain(name)); ls.append(o)
        bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in ls]; C.view_layer.objects.active = ls[0]
        if len(ls) > 1: bpy.ops.object.join()
        o = C.view_layer.objects.active; o.name = n; [setattr(f, 'use_smooth', True) for f in o.data.polygons]; o.data.set_sharp_from_angle(angle=math.radians(80)); lows[n] = o
    return lows
def bake(name, lows, tex, size):
    obs = list(lows.values()); bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
        if not o.data.uv_layers: o.data.uv_layers.new(name='uv')
    C.view_layer.objects.active = obs[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=.002, area_weight=.5); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.003, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
    sc = C.scene; sc.cycles.samples = 6; bk = sc.render.bake; bk.margin = 6; bk.use_selected_to_active = True; bk.cage_extrusion = FINE['cage']; bk.max_ray_distance = FINE['ray']; img = {}
    for k, cs in (('a','sRGB'), ('m','Non-Color'), ('n','Non-Color')):
        i = bpy.data.images.new(name+k, size, size, alpha=False); i.colorspace_settings.name = cs; i.generated_color = (.5,.5,1,1) if k == 'n' else (.1,.08,.07,1); img[k] = i
    low_m = {s.material for o in obs for s in o.material_slots}
    for k, r, ty in (('a','ea','EMIT'), ('m','em','EMIT'), ('n','bs','NORMAL')):
        route(r)
        for m in low_m: T = m.node_tree; x = T.nodes.get('BK') or T.nodes.new('ShaderNodeTexImage'); x.name = 'BK'; x.image = img[k]; T.nodes.active = x
        for n, o in lows.items():
            for q in bpy.data.objects: q.hide_render = q.name != o.name and q not in PARTS[n]
            bpy.ops.object.select_all(action='DESELECT'); [h.select_set(True) for h in PARTS[n]]; o.select_set(True); C.view_layer.objects.active = o; bpy.ops.object.bake(type=ty, use_clear=False)
    route('bs')
    for k, i in img.items():
        px = np.empty(size*size*4, F); i.pixels.foreach_get(px); px = px.reshape(-1, 4)
        if k == 'm': px[:,3] = px[:,2]; j = bpy.data.images.new(name+'_o', size, size, alpha=True); j.colorspace_settings.name = 'Non-Color'; j.alpha_mode = 'CHANNEL_PACKED'; px[:,2] = 0; j.pixels.foreach_set(px.ravel()); i = j
        i.filepath_raw = f'{tex}/{name}_{k}.png'; i.file_format = 'PNG'; i.save()
def export(name, lows, out):
    bpy.ops.object.select_all(action='DESELECT')
    for n, o in lows.items(): p = b2(PIV[n]); o.data.transform(Matrix.Translation(-p)); o.location = p; o.select_set(True)
    bpy.ops.export_scene.fbx(filepath=f'{out}/{name}.fbx', use_selection=True, object_types={'MESH'}, apply_scale_options='FBX_SCALE_ALL', axis_forward='-Z', axis_up='Y', bake_space_transform=True, mesh_smooth_type='OFF', use_tspace=False, add_leaf_bones=False, bake_anim=False)
def look(path, top=1.0):
    sc = C.scene; w = bpy.data.worlds.get('W') or bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.05,.055,.065,1); ls = []
    for p, e, s, c in (((-2,2.6,3),170,1.2,(1,.93,.82)), ((2.4,1.6,1.2),60,1.,(.6,.75,1)), ((.5,2.8,-2.6),120,.8,(.8,.9,1))):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; l.color = c; o = bpy.data.objects.new('l', l); o.location = b2(p); o.rotation_euler = (b2((0,1.1,0))-b2(p)).to_track_quat('-Z','Y').to_euler(); C.collection.objects.link(o); ls.append(o)
    for tag, frm, to, lens in (('f',(-1.5,1.75,3.6),(0,.93,.1),62), ('b',(1.9,2.6,-3.),(0,.95,.05),62), ('h',(-.42,1.78,1.15),(0,1.58,.05),70)):
        cd = bpy.data.cameras.new('c'); cd.lens = lens; c = bpy.data.objects.new('c', cd); C.collection.objects.link(c); c.location = b2(frm); c.rotation_euler = (b2(to)-b2(frm)).to_track_quat('-Z','Y').to_euler(); sc.camera = c; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 560, 820; sc.render.filepath = f'{path}_{tag}.png'; sc.view_settings.view_transform = 'AgX'; bpy.ops.render.render(write_still=True); bpy.data.objects.remove(c)
    for o in ls: bpy.data.objects.remove(o)
