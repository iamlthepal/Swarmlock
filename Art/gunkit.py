# Tools for building detailed models. Inputs use Unity's axes (x right, y up, z forward), in metres.
import bpy, bmesh, math, random, os, numpy as np
from mathutils import Vector, Matrix
def b2(v): return Vector((-v[0], -v[2], v[1]))
C = bpy.context
PARTS = {}; PIV = {}; CUR = ['Body']
def start(): PARTS.clear(); PIV.clear(); part('Body')
def part(n, pivot=(0,0,0)): CUR[0] = n; PARTS.setdefault(n, []); PIV.setdefault(n, pivot)
def _obj(bm, m, reg=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('p', me); C.collection.objects.link(o); o['m'] = m; o['bev'] = 0.0
    if reg: PARTS[CUR[0]].append(o)
    return o
def arc(pts, seg=5):   # corners given as (z, y, radius) become round
    out = []; n = len(pts)
    for i, p in enumerate(pts):
        r = p[2] if len(p) > 2 else 0; q = Vector(p[:2])
        if not r: out.append(q); continue
        a, b = Vector(pts[i-1][:2])-q, Vector(pts[(i+1) % n][:2])-q; la, lb = a.length, b.length; a.normalize(); b.normalize()
        t = min(r, la*.48, lb*.48); s, e = q+a*t, q+b*t
        for k in range(seg+1): u = k/seg; out.append(s*(1-u)**2 + q*2*u*(1-u) + e*u*u)
    return out
def prof(m, pts, w, bev=.0015, x=0, reg=True, taper=None):   # side outline (z, y) pushed out to width w
    P = arc(pts); bm = bmesh.new(); L = []
    for s in (-1, 1): L.append([bm.verts.new(b2((x+s*w/2*(taper(p[0], p[1]) if taper else 1), p[1], p[0]))) for p in P])
    bm.faces.new(L[0]); bm.faces.new(L[1][::-1]); n = len(P)
    for i in range(n): j = (i+1) % n; bm.faces.new((L[0][i], L[0][j], L[1][j], L[1][i]))
    o = _obj(bm, m, reg); o['bev'] = bev; return o
def box(m, c, s, bev=.0015, reg=True, rx=0):
    o = prof(m, [(-s[2]/2,-s[1]/2), (s[2]/2,-s[1]/2), (s[2]/2,s[1]/2), (-s[2]/2,s[1]/2)], s[0], bev, 0, reg)
    R = Matrix.Rotation(math.radians(rx), 4, 'X'); o.data.transform(Matrix.Translation(b2(c)) @ R); return o
def strip(m, pts, t, w, bev=.0006, x=0, closed=False):   # a bent flat bar along a side-view path
    P = arc(pts, 6); L, R = [], []
    for i, p in enumerate(P):
        a = P[i]-P[i-1] if i else P[1]-P[0]; b = P[i+1]-P[i] if i < len(P)-1 else P[-1]-P[-2]; d = (a.normalized()+b.normalized()); d = d.normalized() if d.length > 1e-6 else a.normalized(); n = Vector((-d.y, d.x))*t/2; L.append(p+n); R.append(p-n)
    return prof(m, [tuple(q) for q in L+R[::-1]], w, bev, x)
def lathe(m, pr, x=0, y=0, seg=28, bev=0, reg=True, axis='z', c=(0,0,0)):   # rings of (z, radius) spun round the barrel line
    bm = bmesh.new(); rings = []
    def V(z, r, a):
        u, v = math.cos(a)*r, math.sin(a)*r
        p = (x+u, y+v, z) if axis == 'z' else (z, y+u, c[2]+v) if axis == 'x' else (x+u, z, c[2]+v); return bm.verts.new(b2(p))
    for z, r in pr: rings.append([V(z, max(r, .0002), k*2*math.pi/seg) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg): j = (k+1) % seg; bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1]); o = _obj(bm, m, reg); o['bev'] = bev; return o
def tube(m, r0, r1, z0, z1, x=0, y=0, seg=28): return lathe(m, [(z0+.02,r0*.98),(z1-.0002,r0),(z1,r0+.0004),(z1,r1-.0008),(z1-.0008,r1),(z0+.0008,r1),(z0,r1-.0008)], x, y, seg)
def rod(m, p0, p1, r, r1=None, seg=12, reg=True):
    a, b = b2(p0), b2(p1); d = b-a; bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r1 is None else max(r1, .0002), depth=d.length)
    bm.transform(Matrix.Translation((a+b)/2) @ d.to_track_quat('Z','Y').to_matrix().to_4x4()); o = _obj(bm, m, reg); o['bev'] = min(.0008, r*.15); return o
def ball(m, c, r, seg=16, reg=True):
    r = r if isinstance(r, tuple) else (r,)*3; bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg*2//3), radius=1); k = b2(c)
    for v in bm.verts: v.co = Vector((v.co.x*r[0], v.co.y*r[2], v.co.z*r[1]))+k
    return _obj(bm, m, reg)
def hose(m, pts, r, seg=10, res=8):
    cu = bpy.data.curves.new('h', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = max(1, seg//4); cu.use_fill_caps = True; s = cu.splines.new('NURBS'); s.points.add(len(pts)-1); s.use_endpoint_u = True; s.order_u = min(4, len(pts)); s.resolution_u = res
    for q, p in zip(s.points, pts): q.co = (*b2(p), 1)
    t = bpy.data.objects.new('h', cu); C.collection.objects.link(t); C.view_layer.update(); me = bpy.data.meshes.new_from_object(t.evaluated_get(C.evaluated_depsgraph_get())); bpy.data.objects.remove(t)
    o = bpy.data.objects.new('p', me); C.collection.objects.link(o); o['m'] = m; o['bev'] = 0.0; PARTS[CUR[0]].append(o); return o
def cut(o, *cs):
    for c in cs:
        md = o.modifiers.new('b', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = c; md.solver = 'EXACT'
    C.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = me
    for c in cs: bpy.data.objects.remove(c)
    return o
def cbox(c, s, rx=0): return box('x', c, s, 0, False, rx)
def crod(p0, p1, r, seg=16): return rod('x', p0, p1, r, None, seg, False)
def pins(m, r, w, *at):
    for z, y in at:
        for s in (-1, 1): o = lathe(m, [(0,r),(.0009,r),(.0013,r*.8)], y=y, seg=12, axis='x', c=(0,0,z)); o.data.transform(Matrix.Translation((-s*w/2,0,0)) @ Matrix.Diagonal((s,1,1,1))); fixn(o)
def fixn(o): bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(o.data); bm.free()
def rail(m, z0, z1, y, w=.0205, x=0, h=.0055, step=.01):
    box(m, (x,y+h*.3,(z0+z1)/2), (w*.75,h*.6,z1-z0), .0004); n = int((z1-z0)/step)
    for i in range(n): prof(m, [(z0+i*step+.0012,y+h*.45), (z0+i*step+step*.62,y+h*.45), (z0+i*step+step*.62,y+h), (z0+i*step+.0012,y+h)], w, .0006, x)
def text(m, s, size, at, side=-1):   # raised lettering on the left (-1) or right side
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.extrude = .00022; cu.align_x = 'CENTER'; cu.resolution_u = 2; t = bpy.data.objects.new('t', cu); C.collection.objects.link(t); C.view_layer.update()
    me = bpy.data.meshes.new_from_object(t.evaluated_get(C.evaluated_depsgraph_get())); bpy.data.objects.remove(t); o = bpy.data.objects.new('p', me); C.collection.objects.link(o)
    # letters lie in Blender XY; stand them up along the barrel, readable from that side
    M = Matrix(((0,0,-side,0),(-side,0,0,0),(0,1,0,0),(0,0,0,1))); me.transform(Matrix.Translation(b2(at)) @ M); fixn(o); o['m'] = m; o['bev'] = 0.0; PARTS[CUR[0]].append(o); return o

# ---------- surfaces ----------
#            colour     rough metal wear-colour  wear  bump    grime
SURF = {
 'steel':  ('#33373c', .36, .92, '#a9aeb3', .9, 'fine',  .5), 'bright': ('#7b8086', .28, 1., '#c3c7ca', .5, 'brush', .6),
 'black':  ('#232528', .5, .55, '#8c9198', .9, 'cast',   .45), 'poly':  ('#262729', .62, 0., '#67686a', .6, 'poly',  .5),
 'grip':   ('#1f1f20', .72, 0., '#3a3a39', .5, 'check',  .5), 'rubber': ('#131313', .82, 0., '#2c2c2b', .3, 'poly', .5),
 'wood':   ('#5b3218', .42, 0., '#a9794a', .5, 'wood',   .7), 'olive':  ('#454a30', .5, .25, '#8b8f8d', .8, 'cast',  .7),
 'tan':    ('#7a6647', .55, .1, '#a29a86', .6, 'poly',   .7), 'brass':  ('#a87a2c', .27, 1., '#e0b868', .5, 'fine',   .5),
 'copper': ('#94502c', .3, 1., '#d98f62', .5, 'fine',    .5), 'red':    ('#8f1a14', .42, .1, '#8b8f93', .7, 'cast',  .7),
 'paint':  ('#c8c4b4', .6, 0., '#6b6a64', .5, 'poly',    .3), 'yellow': ('#b98a14', .5, 0., '#6b6a64', .7, 'poly',   .6), 'white':  ('#a9aba7', .5, 0., '#d5d6d2', .4, 'poly', .8),
 'bore':   ('#050505', .8, .2, '#050505', 0, 'poly', 0), 'string': ('#b9b09a', .8, 0., '#e0d8c2', .2, 'fine', .5), 'lens': ('#0c1a22', .04, .3, '#0c1a22', 0, 'none', 0),
 'leather':('#4b2e1c', .5, 0., '#9a6f47', .8, 'leather', .7), 'pad':   ('#2c2019', .58, 0., '#5f4a38', .7, 'leather', .6), 'cloth':  ('#3d3f2e', .88, 0., '#6a6b52', .45, 'cloth', .6), 'thread': ('#b08a58', .8, 0., '#c9a878', .3, 'fine', .4) }
def lin(h): return tuple(((c/255)/12.92 if c/255 <= .04045 else ((c/255+.055)/1.055)**2.4) for c in (int(h[i:i+2],16) for i in (1,3,5)))+(1,)
MAT = {}
def surf(n):
    if n in MAT: return MAT[n]
    col, ro, me, wc, wear, bump, grime = SURF[n]; m = bpy.data.materials.new('S_'+n); m.use_nodes = True; T = m.node_tree; T.nodes.clear(); N = T.nodes.new; K = T.links.new
    def math_(op, a, b=0., c=0., clamp=False):
        x = N('ShaderNodeMath'); x.operation = op; x.use_clamp = clamp
        for i, v in enumerate((a, b, c)):
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: K(v, x.inputs[i])
        return x.outputs[0]
    co = N('ShaderNodeTexCoord').outputs['Object']
    def scaled(s): x = N('ShaderNodeVectorMath'); x.operation = 'MULTIPLY'; K(co, x.inputs[0]); x.inputs[1].default_value = s if isinstance(s, tuple) else (s,)*3; return x.outputs[0]
    def noise(s, d=5, r=.6): x = N('ShaderNodeTexNoise'); K(scaled(s), x.inputs['Vector']); x.inputs['Scale'].default_value = 1; x.inputs['Detail'].default_value = d; x.inputs['Roughness'].default_value = r; return x.outputs[0]
    def ramp(v, a, b): x = N('ShaderNodeMapRange'); K(v, x.inputs['Value']); x.inputs['From Min'].default_value = a; x.inputs['From Max'].default_value = b; x.interpolation_type = 'SMOOTHSTEP'; return x.outputs[0]
    def mixc(f, a, b):
        x = N('ShaderNodeMix'); x.data_type = 'RGBA'; K(f, x.inputs[0]) if not isinstance(f, float) else setattr(x.inputs[0], 'default_value', f)
        for i, v in ((6, a), (7, b)): (setattr(x.inputs[i], 'default_value', v) if isinstance(v, tuple) else K(v, x.inputs[i]))
        return x.outputs[2]
    soft_ = n in ('leather','pad','cloth')
    bv = N('ShaderNodeBevel'); bv.samples = 8; bv.inputs['Radius'].default_value = .004 if soft_ else .0032; ge = N('ShaderNodeNewGeometry'); dt = N('ShaderNodeVectorMath'); dt.operation = 'DOT_PRODUCT'; K(bv.outputs[0], dt.inputs[0]); K(ge.outputs['Normal'], dt.inputs[1])
    ao = N('ShaderNodeAmbientOcclusion'); ao.samples = 12; ao.inputs['Distance'].default_value = .03; aov = ao.outputs['AO']
    big, mid, fin = noise(28), noise(120), noise(900, 3)
    edge = math_('MULTIPLY', math_('SUBTRACT', 1., dt.outputs['Value']), 6. if soft_ else 24.); edge = math_('MULTIPLY', edge, math_('SUBTRACT', ao.outputs['AO'], .25), clamp=True)
    chips = ramp(math_('ADD', edge, math_('MULTIPLY', math_('SUBTRACT', mid, .5), 1.1)), .42, .62)
    scr = math_('ADD', ramp(noise((90,1500,260), 2, .5), .69, .73), ramp(noise((1200,60,300), 2, .5), .70, .74)); scr = math_('MULTIPLY', scr, ramp(big, .42, .62), clamp=True)
    mask = math_('MULTIPLY', math_('MAXIMUM', chips, math_('MULTIPLY', scr, .0 if soft_ else .45)), wear, clamp=True)
    base = lin(col); dark = tuple(c*.72 for c in base[:3])+(1,); lite = tuple(min(1, c*1.25) for c in base[:3])+(1,)
    c1 = mixc(ramp(big, .3, .7), dark, lite)
    if bump == 'wood':
        gr = N('ShaderNodeTexWave'); gr.wave_type = 'BANDS'; gr.bands_direction = 'Z'; K(scaled((30,9,75)), gr.inputs['Vector']); gr.inputs['Scale'].default_value = .5; gr.inputs['Distortion'].default_value = 11; gr.inputs['Detail'].default_value = 4; gr.inputs['Detail Scale'].default_value = 1.2
        pore = noise((900,40,900), 3); c1 = mixc(ramp(gr.outputs[1], .1, .9), tuple(c*.62 for c in base[:3])+(1,), tuple(min(1,c*1.35) for c in base[:3])+(1,)); c1 = mixc(math_('MULTIPLY', ramp(pore, .55, .7), .6), c1, tuple(c*.25 for c in base[:3])+(1,))
    c2 = mixc(mask, c1, lin(wc))
    gm = math_('MULTIPLY', math_('SUBTRACT', 1., ramp(aov, .35, .95)), grime, clamp=True); c3 = mixc(gm, c2, (.018,.013,.009,1)); dust = math_('MULTIPLY', math_('MULTIPLY', ramp(noise(45), .5, .8), ramp(fin, .35, .7)), grime*.22); c4 = mixc(dust, c3, (.2,.165,.12,1))
    rough = math_('ADD', math_('ADD', ro, math_('MULTIPLY', math_('SUBTRACT', mid, .5), .3)), math_('MULTIPLY', gm, .3)); rough = math_('ADD', rough, math_('MULTIPLY', dust, .8)); rough = math_('SUBTRACT', rough, math_('MULTIPLY', mask, .1), clamp=True)
    isMetal = me > .2; mt = math_('MULTIPLY', math_('MAXIMUM', me, math_('MULTIPLY', mask, 1. if isMetal else 0.)), math_('SUBTRACT', 1., math_('ADD', math_('MULTIPLY', gm, .7), dust)), clamp=True)
    # fine relief
    h = None; dist = .0002
    if bump == 'fine': h = fin; dist = .00006
    elif bump == 'brush': h = noise((1600,1600,40), 2); dist = .00007
    elif bump == 'cast': h = math_('ADD', fin, mid); dist = .00022
    elif bump == 'poly': h = noise(1500, 2); dist = .00016
    elif bump == 'wood': h = math_('SUBTRACT', 1., ramp(pore, .5, .7)); dist = .00015
    elif bump == 'check':
        sp = N('ShaderNodeSeparateXYZ'); K(co, sp.inputs[0]); u = math_('ADD', sp.outputs[1], sp.outputs[2]); v = math_('SUBTRACT', sp.outputs[1], sp.outputs[2]); f = lambda q: math_('ABSOLUTE', math_('SUBTRACT', math_('FRACT', math_('MULTIPLY', q, 330.)), .5)); h = math_('MINIMUM', f(u), f(v)); dist = .0009
    elif bump in ('leather',):
        vo = N('ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; K(scaled(1500), vo.inputs['Vector']); vo.inputs['Scale'].default_value = 1; h = math_('ADD', math_('MULTIPLY', ramp(vo.outputs[0], 0, .3), .16), math_('MULTIPLY', noise((95,95,95), 7, .62), 2.6)); dist = .0011
    elif bump == 'cloth':
        sp = N('ShaderNodeSeparateXYZ'); K(co, sp.inputs[0]); w1 = math_('SINE', math_('MULTIPLY', math_('ADD', sp.outputs[0], sp.outputs[1]), 5200.)); w2 = math_('SINE', math_('MULTIPLY', math_('ADD', sp.outputs[2], sp.outputs[1]), 5200.)); h = math_('ADD', math_('MULTIPLY', math_('ADD', w1, w2), .16), math_('MULTIPLY', noise(70, 6), 2.)); dist = .0011
    h = math_('SUBTRACT', h, math_('MULTIPLY', mask, .4 if not soft_ else 0.)) if h is not None else None
    bs = N('ShaderNodeBsdfPrincipled'); K(c4, bs.inputs['Base Color']); K(rough, bs.inputs['Roughness']); K(mt, bs.inputs['Metallic'])
    if h is not None: bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1; bp.inputs['Distance'].default_value = dist; K(h, bp.inputs['Height']); b2_ = N('ShaderNodeBevel'); b2_.samples = 6; b2_.inputs['Radius'].default_value = .0007; K(b2_.outputs[0], bp.inputs['Normal']); K(bp.outputs[0], bs.inputs['Normal'])
    out = N('ShaderNodeOutputMaterial'); K(bs.outputs[0], out.inputs[0])
    ea, em = N('ShaderNodeEmission'), N('ShaderNodeEmission'); K(c4, ea.inputs[0]); cb = N('ShaderNodeCombineColor'); K(mt, cb.inputs[0]); K(aov, cb.inputs[1]); K(math_('SUBTRACT', 1., rough), cb.inputs[2]); K(cb.outputs[0], em.inputs[0])
    m['out'] = out.name; m['bs'] = bs.name; m['ea'] = ea.name; m['em'] = em.name; MAT[n] = m; return m
def route(which):
    for m in MAT.values(): T = m.node_tree; T.links.new(T.nodes[m[which]].outputs[0], T.nodes[m['out']].inputs[0])
GLOW = {'GlowBlue':'#46c8ff','GlowRed':'#ff2a1a','GlowWarm':'#ffce7a','GlowGreen':'#48ff7a'}
def glow(n):
    m = bpy.data.materials.get(n)
    if not m:
        m = bpy.data.materials.new(n); m.use_nodes = True; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = lin(GLOW[n]); b.inputs['Emission Color'].default_value = lin(GLOW[n]); b.inputs['Emission Strength'].default_value = 2.5
    return m

# ---------- put together, unwrap, bake, export ----------
def gpu():
    sc = C.scene; sc.render.engine = 'CYCLES'
    try:
        p = C.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA'):
            try: p.compute_device_type = t; p.get_devices(); break
            except Exception: pass
        for d in p.devices: d.use = d.type != 'CPU'
        sc.cycles.device = 'GPU'
    except Exception as e: print('no gpu', e)
def finish(smooth=38):
    obs = []
    for n, ps in PARTS.items():
        for o in ps:
            if o['bev'] > 0: md = o.modifiers.new('v', 'BEVEL'); md.width = o['bev']; md.segments = 2; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(32); md.use_clamp_overlap = True
            C.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = me; me.materials.clear(); me.materials.append(glow(o['m']) if o['m'] in GLOW else surf(o['m']))
            for f in me.polygons: f.material_index = 0; f.use_smooth = True
            me.set_sharp_from_angle(angle=math.radians(smooth))
        if not ps: continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in ps: o.select_set(True)
        C.view_layer.objects.active = ps[0]
        if len(ps) > 1: bpy.ops.object.join()
        o = C.view_layer.objects.active; o.name = n; p = b2(PIV[n]); o.data.transform(Matrix.Translation(-p)); o.location = p; obs.append(o)
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges[:]); bm.to_mesh(o.data); bm.free()
    return obs
def bake(name, obs, texdir, size=2048):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True); o.data.uv_layers.new(name='uv') if not o.data.uv_layers else None
    C.view_layer.objects.active = obs[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0015, area_weight=.3); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.0025, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
    sc = C.scene; sc.cycles.samples = 8; sc.render.bake.margin = 6; sc.render.bake.use_clear = False; img = {}
    for k, cs in (('a','sRGB'), ('m','Non-Color'), ('n','Non-Color')):
        i = bpy.data.images.new(name+k, size, size, alpha=False, float_buffer=False); i.colorspace_settings.name = cs; img[k] = i
        if k == 'n': i.generated_color = (.5,.5,1,1)
    mats = {s.material for o in obs for s in o.material_slots}
    for k, r, ty in (('a','ea','EMIT'), ('m','em','EMIT'), ('n','bs','NORMAL')):
        route(r)
        for m in mats:
            T = m.node_tree; x = T.nodes.get('BK') or T.nodes.new('ShaderNodeTexImage'); x.name = 'BK'; x.image = img[k]; T.nodes.active = x
        bpy.ops.object.bake(type=ty, use_clear=False)
    route('bs')
    for k, i in img.items():
        px = np.empty(size*size*4, np.float32); i.pixels.foreach_get(px); px = px.reshape(-1, 4)
        if k == 'm': px[:,3] = px[:,2]; j = bpy.data.images.new(name+'_o', size, size, alpha=True); j.colorspace_settings.name = 'Non-Color'; j.alpha_mode = 'CHANNEL_PACKED'; px[:,2] = 0; j.pixels.foreach_set(px.ravel()); i = j
        i.filepath_raw = f'{texdir}/{name}_{k}.png'; i.file_format = 'PNG'; i.save()
def export(name, obs, out):
    one = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    for o in obs:
        for s in o.material_slots:
            if s.material.name.startswith('S_'): s.material = one
    # one material slot each, so a gun is a single draw per part
    for o in obs:
        o.select_set(True); C.view_layer.objects.active = o; names = []; idx = []
        for s in o.material_slots:
            if s.material.name not in names: names.append(s.material.name)
            idx.append(names.index(s.material.name))
        fi = [idx[f.material_index] for f in o.data.polygons]; o.data.materials.clear()
        for q in names: o.data.materials.append(bpy.data.materials[q])
        for f, q in zip(o.data.polygons, fi): f.material_index = q
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.ops.export_scene.fbx(filepath=f'{out}/{name}.fbx', use_selection=True, object_types={'MESH'}, apply_scale_options='FBX_SCALE_ALL', axis_forward='-Z', axis_up='Y', bake_space_transform=True, mesh_smooth_type='OFF', use_tspace=False, add_leaf_bones=False, bake_anim=False)
def shot(path, obs, frm, to, lens=60, res=(1500,850), samples=48):
    sc = C.scene; w = bpy.data.worlds.get('W') or bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.18,.2,.23,1)
    ls = []
    for p, e, s, c in (((-.5,.9,.1),14,.5,(1,.93,.82)), ((.8,.3,.7),7,.4,(.7,.82,1)), ((0,.6,-.8),6,.5,(1,1,1))):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; l.color = c; o = bpy.data.objects.new('l', l); o.location = b2(p); o.rotation_euler = (b2(to)-b2(p)).to_track_quat('-Z','Y').to_euler(); C.collection.objects.link(o); ls.append(o)
    cd = bpy.data.cameras.new('c'); cd.lens = lens; cd.clip_start = .01; c = bpy.data.objects.new('c', cd); C.collection.objects.link(c); c.location = b2(frm); c.rotation_euler = (b2(to)-b2(frm)).to_track_quat('-Z','Y').to_euler(); sc.camera = c
    sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = path; sc.view_settings.view_transform = 'AgX'; bpy.ops.render.render(write_still=True)
    for o in ls+[c]: bpy.data.objects.remove(o)
def wipe():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
