# First-person hands and sleeves, one set for each squad, posed on the guns.
# blender -b --factory-startup -P make_gloves.py -- MODELS_DIR TEXTURES_DIR PREVIEW_DIR|- [name ...] [nobake]
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sculptkit import *
FINE.update(ao=.02, edge=.0012, cage=.0022, ray=.007); PV = (0,0,0)
def Z(p, r): return list(zip(p, r))
def pose_right():
    F = []
    for i, y in enumerate((-.034,-.055,-.075)): b = -.004-.006*i-(-y-.034)*.12; s = .97-.05*i; F.append(Z([(.031,y+.005,-.014+b),(.0335,y,.018+b),(.019,y-.001,.0345+b),(-.012,y,.0365+b),(-.0275,y+.0005,.019+b),(-.0265,y+.001,.004+b)], [q*s for q in (.0128,.0118,.0113,.0108,.0100,.0092)]))
    F.insert(0, Z([(.031,-.012,-.012),(.0335,-.0095,.018),(.026,-.0085,.038),(.0105,-.0095,.0475),(-.004,-.0105,.0455)], [.0125,.0116,.0110,.0102,.0092]))
    T = Z([(.012,-.026,-.048),(-.004,-.006,-.045),(-.022,.004,-.024),(-.0275,.007,.004),(-.0265,.006,.024)], [.0165,.0145,.0125,.0116,.0100])
    P = [((.022,-.03,-.03),(.0165,.027,.021)),((.021,-.052,-.036),(.0165,.026,.022)),((.014,-.064,-.052),(.018,.024,.021)),((.016,-.075,-.078),(.0245,.024,.02)),((.020,-.086,-.1),(.0275,.0255,.02))]
    R = Z([(.030,-.016,-.012),(.031,-.036,-.02),(.030,-.057,-.026),(.027,-.076,-.032)], [.0135,.014,.0135,.013]); K = [(.0425,-.0085,-.007),(.0425,-.028,-.012),(.0420,-.049,-.019),(.0395,-.069,-.026)]
    return F, T, P, R, K, (1,.05,.1), (.022,-.090,-.108), (.085,-.215,-.375), (.35,1,0)
def pose_left():
    F = []
    for i, z in enumerate((.034,.0125,-.009,-.029)): s = (1,1.03,1,.9)[i]; F.append(Z([(-.006,-.0165,z-.004),(.020,-.0175,z),(.0375,-.004,z+.003),(.0385,.017,z+.004),(.0315,.031,z+.004)], [q*s for q in (.0135,.0122,.0114,.0106,.0094)]))
    T = Z([(-.022,-.03,-.038),(-.036,-.0175,-.022),(-.0405,.002,.0),(-.0385,.0175,.022),(-.0355,.022,.037)], [.0165,.0145,.0126,.0114,.0100])
    P = [((-.004,-.0205,.022),(.022,.013,.018)),((-.007,-.022,.0),(.025,.0145,.02)),((-.013,-.025,-.025),(.0265,.016,.02)),((-.021,-.032,-.052),(.0255,.018,.021)),((-.030,-.041,-.078),(.027,.0215,.021))]
    return F, T, P, None, [(.0135,-.031,z) for z in (.034,.0125,-.009,-.029)], (0,-1,0), (-.034,-.045,-.088), (-.150,-.165,-.335), (.0,1,.25)
def pose_leftp():
    F = []
    for i, y in enumerate((-.030,-.051,-.071,-.089)): b = -.002-.0065*i; s = (1,1,.97,.88)[i]; F.append(Z([(-.0405,y+.004,-.012+b),(-.043,y,.020+b),(-.031,y-.001,.0475+b),(-.002,y-.001,.0575+b),(.026,y,.0515+b),(.0405,y,.033+b)], [q*s for q in (.0132,.0122,.0117,.0112,.0106,.0096)]))
    T = Z([(-.036,-.028,-.045),(-.0415,-.010,-.024),(-.0405,.004,.004),(-.034,.0115,.032),(-.0275,.0125,.05)], [.0165,.0142,.0126,.0114,.0100])
    P = [((-.040,-.028,-.018),(.015,.022,.022)),((-.041,-.050,-.026),(.0155,.024,.022)),((-.041,-.066,-.042),(.017,.025,.021)),((-.043,-.078,-.066),(.022,.025,.021)),((-.050,-.090,-.09),(.0265,.0265,.021))]
    R = Z([(-.0405,-.030,-.012),(-.0415,-.050,-.018),(-.0405,-.070,-.025),(-.0385,-.087,-.032)], [.0138,.0142,.0136,.0125]); return F, T, P, R, [(-.0530,-.026,-.006),(-.0535,-.046,-.012),(-.0525,-.066,-.0185),(-.0500,-.083,-.025)], (-1,.05,.1), (-.053,-.094,-.098), (-.175,-.215,-.345), (-.25,1,0)
def finger(g, pts, thin=0):   # skin of one finger, and how far along it each point is (0 knuckle, 1 tip)
    P = [Vector(p) for p, _ in pts]; R = [r-thin for _, r in pts]; L = [(b-a).length for a, b in zip(P, P[1:])]; T = sum(L); f = None; u = None; best = None; q = 0
    for i, l in enumerate(L):
        a, b = P[i], P[i+1]; d = (b-a)/l; t = np.clip(((g.x-a.x)*d.x+(g.y-a.y)*d.y+(g.z-a.z)*d.z)/l, 0, 1); c = np.sqrt((g.x-a.x-d.x*t*l)**2+(g.y-a.y-d.y*t*l)**2+(g.z-a.z-d.z*t*l)**2)-(R[i]+(R[i+1]-R[i])*t)*(1-.05*np.sin(t*math.pi)); v = (q+t*l)/T
        if f is None: f, u, best = c, v, c
        else: u = np.where(c < best, v, u); best = np.minimum(best, c); f = smin(f, c, .0045)
        q += l
    for i in range(1, len(P)-1):   # creases across the joints
        d = (P[i+1]-P[i-1]).normalized(); t = (g.x-P[i].x)*d.x+(g.y-P[i].y)*d.y+(g.z-P[i].z)*d.z; far = np.sqrt((g.x-P[i].x)**2+(g.y-P[i].y)**2+(g.z-P[i].z)**2) < R[i]*1.7; f = f+far*(.0009*np.exp(-(t/.0011)**2)+.0006*np.exp(-((t-.0042)/.001)**2)+.0006*np.exp(-((t+.0042)/.001)**2))
    return f, u
def out(pts, i, C0): a, b = Vector(pts[i][0]), Vector(pts[i+1][0]); m = (a+b)/2; d = (b-a).normalized(); o = m-C0; o = (o-d*o.dot(d)); return m, d, o.normalized() if o.length > 1e-5 else Vector((0,1,0))
def shell(g, pts, i, C0, lift, w, sh=.62):   # armour plate on the back of one finger bone
    a, b = Vector(pts[i][0]), Vector(pts[i+1][0]); m, d, o = out(pts, i, C0); r = pts[i][1]; L = (b-a).length; q = cone(g, a+d*L*.2+o*lift, b-d*L*.2+o*lift, r*w); return np.maximum(q, r*sh-((g.x-m.x)*o.x+(g.y-m.y)*o.y+(g.z-m.z)*o.z))
def make(look, pose):
    Fs, T, P, R, K, KO, W, E, up = pose(); W, E = Vector(W), Vector(E); dirn = (E-W).normalized(); LEN = (E-W).length; upv = Vector(up); upv = (upv-dirn*upv.dot(dirn)).normalized(); sd = dirn.cross(upv)
    allp = [p for c in Fs+[T] for p, _ in c]+[p for p, _ in P]+K; g = Grid([min(p[i] for p in allp)-.03 for i in range(3)], [max(p[i] for p in allp)+.03 for i in range(3)], .0011); B = lambda f, m, k, gr=None, q=None: piece('Body', PV, q or g, f, m, k, gr)
    C0 = sum((Vector(p) for c in Fs for p, _ in c), Vector())/sum(len(c) for c in Fs); fr = [finger(g, c) for c in Fs]+[finger(g, T)]; palm = None
    for (a, ra), (b, rb) in zip(P, P[1:]): q = join(.012, ell(g, a, ra), ell(g, b, rb), cone(g, a, b, min(ra), min(rb))); palm = q if palm is None else smin(palm, q, .012)
    if R: palm = smin(palm, chain(g, R, .006), .012)
    palm = smin(palm, cone(g, P[-1][0], W+dirn*.03, .026, .027), .02); hand = palm
    for i, (f, u) in enumerate(fr): hand = smin(hand, f, .0065 if i < 4 else .011)   # webbing where fingers meet the palm
    fing = fr[0][0]; u = fr[0][1]
    for f, v in fr[1:]: u = np.where(f < fing, v, u); fing = np.minimum(fing, f)
    onf = np.clip((palm-fing)/.006, 0, 1); along = u*onf   # 0 on the palm
    # keep fingers apart instead of melting into each other
    gap = np.sort(np.stack([f for f, _ in fr]), 0); hand = hand+.0016*np.clip(1-np.abs(gap[1]-gap[0])/.0016, 0, 1)*onf; knu = lambda r, k=.006: chain(g, [(p, r) for p in K], k)
    lo = [min(W[i], E[i])-.075 for i in range(3)]; hi = [max(W[i], E[i])+.075 for i in range(3)]; a = Grid(lo, hi, .0019); X, Y, Zz = a.x-W.x, a.y-W.y, a.z-W.z; al = X*dirn.x+Y*dirn.y+Zz*dirn.z; U = X*upv.x+Y*upv.y+Zz*upv.z; V = X*sd.x+Y*sd.y+Zz*sd.z
    rr = np.sqrt(np.maximum(X*X+Y*Y+Zz*Zz-al*al, 0)); wide = np.sqrt((U/.92)**2+(V/1.05)**2); prof = lambda *ks: np.interp(al, [k for k, _ in ks], [r for _, r in ks]).astype(F); A = lambda f, m, k, gr=None: B(f, m, k, gr, a)
    tube = lambda p, x0, x1: smax(wide-p, np.maximum(x0-al, al-x1), .004); ring = lambda p, c, w, h: smax(wide-p-h, np.abs(al-c)-w/2, .0025)
    skinr = prof((0,.0285),(.05,.03),(.12,.038),(.25,.046),(.4,.048)); wr = lambda f, amp, seed, fq=34: folds(a, f, amp, (fq,fq,fq), seed, .02)
    if look == 'red':   # armoured gauntlets
        gl = near(g, hand-.0008, lambda p: .0011*(fbm(p, 120, 3)-.5)); B(gl, 'hglove', 9000); B(np.maximum(join(.004, knu(.0088), *[ell(g, p, (.0098,.0098,.0098)) for p in K]), -(hand-.0002)), 'hard', 1500)
        B(np.minimum.reduce([shell(g, c, i, C0, .0048, .84, .55) for c in Fs for i in (1, 2)]+[shell(g, T, 2, C0, .0048, .82, .55)]), 'hard', 2200)
        gp = prof((-.03,.0335),(.0,.034),(.05,.039),(.095,.047)); A(wr(tube(gp, -.028, .095), .003, 4), 'hglove', 1500); A(ring(gp, .012, .021, .0032), 'plate', 420); A(np.maximum(ring(gp, .012, .016, .0052), .5-U/np.maximum(rr, 1e-4)), 'hteam', 180); A(np.minimum(ring(gp, .092, .008, .0022), ring(gp, .078, .004, .0014)), 'plate', 420)
        sl = prof((.06,.036),(.1,.045),(.2,.052),(.4,.058)); A(wr(tube(sl, .066, LEN+.02), .009, 7, 26), 'hcoal', 2600)
        pr = prof((.03,.044),(.1,.056),(.24,.064),(.4,.068)); pl = np.maximum(np.maximum(np.abs(wide-pr)-.0028, np.maximum(.045-al, al-.25)), .28-U/np.maximum(rr, 1e-4)); pl = smax(pl, np.abs(V)-.036, .006); rib = np.maximum(np.maximum(wide-pr-.0062, pr-.002-wide), np.maximum(np.abs(np.abs(al-.147)-.075)-.007, np.maximum(np.abs(V)-.032, .3-U/np.maximum(rr, 1e-4)))); A(pl, 'hard', 900); A(rib-.0006, 'hard', 420)
        A(np.maximum(np.maximum(wide-pr-.0045, pr-.001-wide), np.maximum(np.abs(al-.147)-.022, np.maximum(np.abs(V)-.029, .3-U/np.maximum(rr, 1e-4))))-.0006, 'teamhard', 320); A(np.minimum(ring(sl, .085, .014, .0052), ring(sl, .215, .016, .0052)), 'rubber', 500)
    elif look == 'blue':   # slim tactical gloves, watch on the left wrist
        base = near(g, hand-.0002, lambda p: .0009*(fbm(p, 140, 5)-.5)); B(np.maximum(base, along-.62), 'hfabric', 7000); B(np.maximum(hand-.0009, .6-along), 'hgrip', 3200); B(np.maximum(np.minimum.reduce([ell(g, p, (.0085,.0088,.0088)) for p in K]+[shell(g, c, 1, C0, .0022, .8, .55) for c in Fs]), -(hand+.0004)), 'hgrip', 1700)
        gp = prof((-.03,.0322),(.03,.0325),(.06,.0345)); A(wr(tube(gp, -.028, .055), .0018, 4), 'hfabric', 1000); A(ring(gp, .018, .022, .0026), 'hgrip', 420); A(np.maximum(ring(gp, .018, .017, .0044), .55-U/np.maximum(rr, 1e-4)), 'hteam', 160)
        sl = prof((.04,.0365),(.07,.0385),(.2,.047),(.4,.054)); A(wr(tube(sl, .046, LEN+.02), .0085, 9, 28), 'hslate', 3000); A(ring(sl, .056, .02, .0018), 'hslate', 420); A(ring(sl, .175, .045, .0035), 'hteam', 620)
        if pose is not pose_right:
            c = W+dirn*.082+upv*.0405; A(ring(sl, .082, .022, .0036), 'rubber', 420); at = lambda h: c+upv*h; A(cyl(a, at(-.003), at(.0085), .0215, .002), 'hard', 420); A(cyl(a, at(.006), at(.0098), .0168, .0008), 'lens', 160); A(cyl(a, c+sd*.02+upv*.003, c+sd*.026+upv*.003, .0032, .001), 'metal', 60)
    else:   # worn fingerless leather, bare forearms
        sk = near(g, hand+.0012, lambda p: .0006*(fbm(p, 200, 8)-.5)); B(np.maximum(sk, .36-along), 'hskin', 5200, lambda p: 0*p[0]-.0); hem = .43+.03*(fbm((g.x,g.y,g.z), 90, 6, 2)-.5)
        B(np.maximum(near(g, hand-.0012, lambda p: .0013*(fbm(p, 110, 2)-.5)), along-hem), 'hleather', 7000); roll = np.maximum(hand-.0021, np.abs(along-hem+.03)-.018); B(roll, 'bootb', 1400); B(np.maximum(np.minimum.reduce([ell(g, p, (.0082,.0086,.0086)) for p in K]), -(hand+.0004)), 'bootb', 700)
        nails = []
        for c in Fs+[T]: m, d, o = out(c, len(c)-2, C0 if c is not T else Vector((0,-.03,0))); tip = Vector(c[-1][0]); r = c[-1][1]-.0012; n = cone(g, tip-d*.002+o*r*.32, tip+d*r*.72+o*r*.2, r*.74, r*.62); nails.append(np.maximum(n, (r*.72)-((g.x-tip.x)*o.x+(g.y-tip.y)*o.y+(g.z-tip.z)*o.z)))
        B(np.minimum.reduce(nails), 'hnail', 500)
        gp = prof((-.03,.0325),(.03,.0325),(.045,.034)); A(wr(tube(gp, -.028, .034), .002, 4), 'hleather', 900); A(ring(gp, .016, .018, .0028), 'bootb', 380); A(np.maximum(ring(gp, .016, .014, .0052), .86-U/np.maximum(rr, 1e-4)), 'metal', 80)
        fa = smin(tube(skinr, .02, LEN+.02), 9+0*al, .001); fa = near(a, fa, lambda p: .0035*(fbm(p, 22, 8, 2)-.5)); A(fa, 'hskin', 1700)
        wrap = np.minimum.reduce([smax(np.abs(wide-skinr-.0012-.0011*(i%2))-.0026, np.abs(al-c0-.16*V*((i%2)*2-1))-.0075, .002) for i, c0 in enumerate((.058,.069,.080,.091,.102))]); A(wr(wrap, .0009, 5, 70), 'hteam', 2000)
        ro = prof((.18,.053),(.4,.058)); A(wr(np.minimum(tube(ro, .2, LEN+.02), smax(np.abs(wide-ro-.002)-.0065, np.abs(al-.212)-.017, .005)), .006, 9, 30), 'hfield', 1700)
POSES = {'right': pose_right, 'left': pose_left, 'leftp': pose_leftp}
if __name__ == '__main__':
    A_ = sys.argv[sys.argv.index('--')+1:]; OUT, TEX, PRE = A_[:3]; ONLY = [q for q in A_[3:] if q != 'nobake']; BAKE = 'nobake' not in A_; gpu()
    for look in ('red','blue','green'):
        for pn, ps in POSES.items():
            n = f'hand_{pn}_{look}'
            if ONLY and n not in ONLY: continue
            t0 = time.time(); wipe(); start(); make(look, ps); hi = high(); print('SCULPT', n, sum(len(o.data.polygons)*2 for o in hi), f'{time.time()-t0:.0f}s', flush=True)
            if PRE != '-': shot(f'{PRE}/{n}.png', hi, (-.16,.24,-.34) if pn == 'right' else (.12,.24,-.34), (0,-.05,-.06), 42, (900,640), 24); shot(f'{PRE}/{n}_o.png', hi, (.36,.08,.16) if pn == 'right' else (-.36,.08,.16), (0,-.05,-.04), 42, (900,640), 24)
            if BAKE: lows = lower(n); print('LIGHT', n, sum(len(p.vertices)-2 for o in lows.values() for p in o.data.polygons), flush=True); bake(n, lows, TEX, 2048); export(n, lows, OUT); print('DONE', n, f'{time.time()-t0:.0f}s', flush=True)
