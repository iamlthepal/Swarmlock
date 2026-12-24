# Players (one look per squad) and zombies. blender -b --factory-startup -P make_people.py -- MODELS_DIR TEXTURES_DIR PREVIEW_DIR|- names... [nobake]
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sculptkit import *
A = sys.argv[sys.argv.index('--')+1:]; OUT, TEX, PRE = A[:3]; ONLY = [a for a in A[3:] if a != 'nobake']; BAKE = 'nobake' not in A
from anatomy import *
# ---------- zombies ----------
def zombie(name, skin='zskin', cloth='shirt', pants='jeans', W=1, B=1, H=1, hunch=.06, belly=0, thin=0, mus=0, top='torn', claw=0, seed=1, arms=((.1,-.17,.15,-.03,-.03,.25),(.07,-.2,.12,.0,-.1,.22)), wound=1, spikes=0, tris=1, hs=1, jaw=1., hair=1):
    lean = lambda y: hunch*1.25*sstep(y, .95, 1.55); R = random.Random(seed); hx = .098*W; t = lambda k: int(k*tris)
    # torso
    X = .24*W+.05; Zb, Zf = -.2*B-.02, .19*B+belly*1.6+.04; g = Grid((-X,.8,Zb), (X,1.6,Zf), .0045 if W < 1.4 else .006); f = torso(g, W, B, belly, thin, mus); f = rough(g, f, .004, 22, seed)
    wc = (.085*W, 1.16, .105*B+belly*1.2); hole = rough(g, ell(g, wc, (.075*W,.085,.06*B)), .016, 28, seed+2, 3, .06); bl = lambda p: np.exp(-(((p[0]-wc[0])/.12)**2+((p[1]-wc[1]+.05)/.2)**2+((p[2]-wc[2])/.12)**2))*.9+.55*np.exp(-((p[0]/.1)**2+((p[1]-1.42)/.13)**2+((p[2]-.1)/.09)**2))
    un = lean; hipcut = lambda p: 0
    if wound:
        inner = rough(g, f+.018, .008, 45, seed+3); fl = np.maximum(inner, hole-.012); f = cut(f, hole, .006); piece('Torso', (0,.92,0), g, fl, 'gore', t(260), lambda p: np.full(len(p[0]), .25), un); ribs = g.far()
        for i in range(4): y = 1.115+i*.034; ribs = np.minimum(ribs, np.abs(np.sqrt((g.x/W)**2+((g.z+.01)/B*1.32-belly*1.1)**2+1e-6)-.138)*.75+np.abs(g.y-y-.04*np.abs(g.x)/W)*0-.0)if False else np.minimum(ribs, np.sqrt((f*0+np.abs(inner-.004))**2+(g.y-y+.22*np.abs(g.x-.02))**2)-.0085)
        ribs = smax(ribs, hole-.004, .004); ribs = np.maximum(ribs, .012-g.x); piece('Torso', (0,.92,0), g, ribs, 'bone', t(300), lambda p: .32+.25*fbm(p, 30, 2), un)
    if top == 'none': piece('Torso', (0,.92,0), g, f, skin, t(2600), bl, un)
    else:
        sh = join(.06, torso(g, W, B, belly, 0, mus*.7), ell(g, (0,1.1,.0), (.158*W,.27,.112*B+belly)), cone(g, (-.1*W,1.0,0), (.1*W,1.0,0), .125*B))-.009; sh = folds(g, sh, .011, (8,17,8), seed+4); hem = torn(g, .9 if top != 'tank' else .93, .05, 15, seed); neck = ell(g, (0,1.5,.03), (.07*(1.5 if top == 'tank' else 1),.07,.1)); sh = np.maximum(sh, hem-g.y); sh = cut(sh, neck, .006); sh = cut(sh, rough(g, ell(g, wc, (.1*W,.115,.09*B)), .03, 24, seed+6, 3, .08), .002)
        for i in range(3): c = (R.uniform(-.15,.15)*W, R.uniform(1.05,1.38), R.choice((-1,1))*.12*B); sh = cut(sh, rough(g, ell(g, c, (.05,.018+.02*R.random(),.06), (0,0,R.uniform(-60,60))), .02, 30, seed+8+i, 3, .06), .001)
        if top == 'tank': sh = cut(sh, both(g, lambda s: ell(g, (s*.225*W,1.38,0), (.085*W,.16,.3))), .004)
        if top == 'open': sh = cut(sh, rough(g, rbox(g, (0,1.2,.2*B), (.1,.7,.26*B), .02), .012, 14, seed, 3, .06), .004); hd = cut(ell(g, (0,1.49,-.075), (.115,.075,.085)), ell(g, (0,1.53,-.03), (.085,.075,.085)), .012); sh = smin(sh, folds(g, hd, .008, (14,14,14), 8), .02)
        shell = np.maximum(sh, -(sh+.006)); sh = np.maximum(sh, -(f+.0)); piece('Torso', (0,.92,0), g, sh, cloth, t(2100), bl, un); piece('Torso', (0,.92,0), g, np.maximum(f, .97-g.y), skin, t(1300), bl, un)
    # hips of the trousers
    pt = join(.05, torso(g, W, B, belly*.3, 0, 0), both(g, lambda s: cone(g, (s*hx,.93,0), (s*hx,.8,0), .092*B)))-.012; pt = np.maximum(pt, g.y-.985); pt = folds(g, pt, .009, (9,15,9), seed+5); belt = np.maximum(np.maximum(pt-.006, -(pt+.004)), np.abs(g.y-.962)-.016); piece('Torso', (0,.92,0), g, pt, pants, t(700), bl, un)
    if top != 'none' or W < 1.3: piece('Torso', (0,.92,0), g, belt, 'shoe', t(260), None, un)
    if spikes:
        gs = Grid((-X-.1,1.0,Zb-.2), (X+.1,1.68,.12), .006); sp = gs.far()
        for i in range(6): y = 1.05+i*.075; sp = np.minimum(sp, chain(gs, [((0,y,-.13*B),.03),((.01,y+.05,-.13*B-.08),.018),((0,y+.11,-.13*B-.12),.003)], .01))
        for s in (-1,1):
            for i in range(3): x = s*(.12+.05*i)*W; sp = np.minimum(sp, chain(gs, [((x,1.42,-.03),.03),((x+s*.03,1.52,-.05),.017),((x+s*.045,1.59-.02*i,-.035),.003)], .01))
        piece('Torso', (0,.92,0), gs, rough(gs, sp, .004, 60, 3), 'bone', t(900), lambda p: .75-6*np.abs(p[2]+.13*B)*(np.abs(p[0]) < .05)-3*np.maximum(0,p[1]-1.46)*(np.abs(p[0]) > .05), un); bo = gs.far()
        for i in range(11): c = (R.uniform(-.2,.2)*W, R.uniform(1.12,1.4), 0); r = R.uniform(.022,.045); bo = np.minimum(bo, ell(gs, (c[0],c[1],-.115*B*math.sqrt(max(.1,1-(c[0]/(.2*W))**2))), (r,r,r*.8)))
        piece('Torso', (0,.92,0), gs, bo, 'bile', t(700), lambda p: .25+.2*fbm(p, 40, 4), un)
    # head
    hz = lean(1.6)+.035+.02*(B-1); hc = (0,1.645,hz); gh = Grid((-.12,-.2,-.14), (.12,.15,.14), .0022); fc, mo, te, ey, ir = head(gh, 1, jaw); hp = (0,1.5,lean(1.5))
    dk = lambda p: .95*sum(np.exp(-(((p[0]-q*.032)/.021)**2+((p[1]+.002)/.017)**2+((p[2]-.075)/.05)**2)) for q in (-1,1))+.55*sum(np.exp(-(((p[0]-q*.058)/.02)**2+((p[1]+.05)/.03)**2)) for q in (-1,1))+1.*np.exp(-((p[0]/.009)**2+((p[1]+.034)/.012)**2+((p[2]-.095)/.012)**2)); gb = lambda p: -dk(p)+.95*np.exp(-((p[0]/.045)**2+((p[1]+.105)/.05)**2+((p[2]-.08)/.05)**2))+.6*np.exp(-(((p[0]-.05)/.03)**2+((p[1]-.07)/.035)**2+((p[2]-.05)/.06)**2)); gash = rough(gh, cone(gh, (.03,.105,.055), (.066,.03,.06), .014, .01), .006, 70, seed, 3); fc = cut(fc, gash, .003); fc = np.maximum(fc, -.13-gh.y)
    if thin: fc = cut(fc, both(gh, lambda s: ell(gh, (s*.066,-.045,.055), (.02,.04,.03))), .02)
    n0 = len(PARTS.get('Head', [])); P = lambda f, m, k, gr=None: piece('Head', hp, gh, f, m, t(k), gr)
    P(fc, skin, 2300, gb); P(np.maximum(mo, fc-.0), 'gore', 160, lambda p: np.full(len(p[0]), .5)); P(te, 'teeth', 420, lambda p: .28+.3*fbm(p, 80, 3)); P(ey, 'eye', 160, lambda p: .12+.3*fbm(p, 120, 6)); P(ir, 'ZEye', 60); P(np.maximum(head(gh, 1, jaw)[0]+.006, gash-.002), 'gore', 120, lambda p: np.full(len(p[0]), .4))
    if hair:
        hr = ell(gh, (0,.032,-.02), (.0785,.0935,.099)); hr = near(gh, hr, lambda p: .009*(fbm((p[0],p[1],p[2]), (150,26,150), 4, 2)-.42)*2, .02); patch = fbm((gh.x, gh.y, gh.z), 17, seed+11, 2)-(.36 if hair == 1 else .5); line = join(.02, .035+.35*np.maximum(gh.z-.0,0)-gh.y, gh.z+.035-.3*np.maximum(gh.y,0)*0); hl = np.maximum(.052-gh.y+.0, 0)*0+smin(.062-gh.y, gh.z+.02+.5*np.minimum(gh.y+.05,0)*-1, .03); hr = np.maximum(hr, np.maximum(hl, -patch*.09)); hr = np.maximum(hr, -.075-gh.y); hr = np.maximum(hr, -(both(gh, lambda s: ell(gh, (s*.079,-.008,-.012), (.012,.036,.024))))); P(hr, 'hair', 700)
    if spikes: 
        ho = gh.far(); gg = Grid((-.2,-.02,-.2), (.2,.3,.12), .003); ho = gg.far()
        for s in (-1,1):
            for i in range(2): ho = np.minimum(ho, chain(gg, [((s*(.045+.022*i),.08-.03*i,.01-.05*i),.024),((s*(.1+.03*i),.14-.02*i,.0-.07*i),.017),((s*(.115+.04*i),.21-.04*i,.02-.08*i),.004)], .012))
        piece('Head', hp, gg, rough(gg, ho, .003, 70, 5), 'bone', t(600), lambda p: .7-9*np.maximum(0,np.abs(p[0])-.05))
    for o in PARTS['Head'][n0:]: o.data.transform(Matrix.Translation(b2(hc)) @ Matrix.Scale(hs, 4))
    # arms
    for s, n, (ex, ey_, ez, wx, wy, wz) in ((-1,'ArmL',arms[0]), (1,'ArmR',arms[1])):
        S = Vector((s*.178*W,1.41,lean(1.41)-.01)); kb = B**.85; E_ = S+Vector((s*ex*W**.5,ey_*1.35,ez)); Wr = E_+Vector((s*wx,wy,wz)); pts = [S, E_, Wr]; m = .12*kb+.03; lo = [min(p[i] for p in pts)-m for i in range(3)]; hi = [max(p[i] for p in pts)+m for i in range(3)]; hi[2] += .1+.1*claw+.03*B; lo[1] -= .07+.05*claw; ga = Grid(lo, hi, .004 if B < 1.3 else .005); th = 1-.2*thin; T = tuple
        fa = join(.03, ell(ga, T(S+Vector((s*.012,-.015,0))), (.062*kb,.072*kb,.062*kb)), cone(ga, T(S), T(E_), .05*kb*th, .04*kb*th), ell(ga, T(S.lerp(E_,.5)+Vector((0,.008,.012))), (.045*kb*th,.075,.05*kb*th)), cone(ga, T(E_), T(Wr), .042*kb*th, .027*kb*th), ell(ga, T(E_.lerp(Wr,.28)), (.045*kb*th,.044*kb*th,.075))); d = (Wr-E_).normalized(); hd, nl = zhand(ga, T(Wr), s, .98*B**.7, claw, (d.x*.6,d.y-.35,d.z)); fa = smin(fa, hd, .02); fa = near(ga, fa, lambda p: (fbm(p, 26, seed+s, 3)-.5)*.006+.004*thin*np.clip(1-np.abs(2*fbm(p, (40,40,12), 31, 2)-1)*3, 0, 1)*-1)
        bite = rough(ga, ell(ga, T(E_.lerp(Wr,.45)+Vector((s*.03*kb,.02*kb,0))), (.03*kb,.022*kb,.05)), .01, 45, seed+3, 3, .05) if s > 0 else None; wv = T(Wr+d*.09); ag = lambda p, wv=wv, w=1. if s > 0 else .75: w*np.exp(-(((p[0]-wv[0])**2+(p[1]-wv[1])**2+(p[2]-wv[2])**2)/.011)); P2 = lambda f, m, k, gr=None: piece(n, T(S), ga, f, m, t(k), gr)
        if bite is not None: P2(np.maximum(fa+.007, bite-.004), 'gore', 110, lambda p: np.full(len(p[0]), .4)); fa = cut(fa, bite, .003)
        if top in ('torn', 'open', 'shirt'):
            L = .42 if top == 'torn' and s > 0 else .5 if top == 'torn' else 1.45; q = along(ga, S, E_, Wr); arm0 = join(.03, ell(ga, T(S+Vector((s*.012,-.015,0))), (.064*kb,.074*kb,.064*kb)), cone(ga, T(S), T(E_), .054*kb, .046*kb), cone(ga, T(E_), T(Wr), .047*kb, .036*kb)); sl = folds(ga, arm0-.012, .012, (15,15,15), seed+7+s); end = (q-L+(fbm((ga.x,ga.y,ga.z), 24, seed+2, 2)-.5)*.35)*.22; sl = np.maximum(sl, end); P2(sl, cloth, 520 if L < 1 else 900, ag); fa = np.maximum(fa, -np.maximum(arm0-.004, end+.03))
        P2(fa, skin, 1250, ag); P2(nl, 'nail', 120 if not claw else 220, lambda p: np.full(len(p[0]), .35))
    # legs
    for s, n in ((-1,'LegL'), (1,'LegR')):
        x = s*hx; k = B**.75; m = .13*k; gl = Grid((x-m,0,-.13*k), (x+m,1.0,.2), .005); fl = leg(gl, s, x, k*(1-.12*thin)); xf = x*1.03; bare = s > 0
        if bare: ft = barefoot(gl, xf, s); fl = smin(fl, ft, .02)
        lg = lambda p: .5*np.exp(-(((p[1]-.5)/.07)**2+((p[2]-.06)/.05)**2))+.3*(p[1] < .05)*bare; tr = folds(gl, leg(gl, s, x, k)-.014-.012*(1-sstep(gl.y,.2,.5)), .013, (10,20,10), seed+9+s); hem = torn(gl, .09 if not bare else .3, .035 if not bare else .09, 17, seed+s); tr = np.maximum(tr, hem-gl.y); hole = rough(gl, ell(gl, (x*1.05,.5,.07*k), (.045,.055,.05)), .018, 30, seed+4, 3, .06); 
        if s > 0: tr = cut(tr, hole, .002)
        skinl = np.maximum(fl, -np.maximum(leg(gl, s, x, k)-.006, hem+.03-gl.y)) if s < 0 else smax(fl, -np.maximum(np.maximum(leg(gl, s, x, k)-.006, hem+.03-gl.y), .012-hole), .001)
        for q, (nm, pv, clip) in enumerate(((n, (x,.92,0), .49-gl.y), ('Shin'+n[-1], (xf,.5,.01), gl.y-.51))):
            kn = ell(gl, (xf,.5,.01), .062*k) if q == 0 else ell(gl, (xf,.5,.01), .06*k); lim = np.minimum(clip, kn); P3 = lambda f, m, k_, gr=None: piece(nm, pv, gl, np.maximum(f, lim), m, t(k_), gr)
            P3(tr, pants, 700 if q == 0 else 520, lg); P3(skinl, skin, 200 if q == 0 else 620 if bare else 160, lg)
            if q == 1 and not bare: up, so = shoe(gl, xf, .016, 1+.25*(k-1)); up = rough(gl, up, .003, 40, seed); P3(up, 'shoe', 420); P3(so, 'rubber', 160)
    if H != 1: stretch(H)
ZOMBIES = {
 'zombie_a': lambda: zombie('zombie_a', 'zskin', 'shirt', 'jeans', seed=1),
 'zombie_b': lambda: zombie('zombie_b', 'zskin3', 'hoodie', 'slacks', W=1.04, B=1.04, seed=5, hunch=.1, top='open', arms=((.07,-.2,.12,.0,-.08,.24),(.1,-.14,.18,-.05,.0,.24)), hair=2),
 'zombie_runner': lambda: zombie('zombie_runner', 'zskin2', 'shirt', 'slacks', W=.9, B=.86, H=.96, hunch=.2, thin=1, top='none', claw=1, seed=3, arms=((.12,-.13,.17,-.04,.02,.27),(.12,-.16,.15,-.03,-.03,.28)), hair=2),
 'zombie_brute': lambda: zombie('zombie_brute', 'zskin', 'tank', 'jeans', W=1.62, B=1.6, H=1.05, hunch=.13, belly=.05, mus=1, top='tank', seed=7, arms=((.12,-.18,.12,-.02,-.05,.27),(.12,-.19,.1,-.02,-.08,.26)), tris=1.35, hs=1.12, jaw=1.25, hair=0),
 'boss': lambda: zombie('boss', 'boss', 'shirt', 'slacks', W=1.75, B=1.75, H=1.08, hunch=.2, belly=.09, mus=1, top='none', claw=1, seed=11, arms=((.14,-.17,.13,-.02,-.03,.28),(.14,-.18,.12,-.02,-.06,.28)), spikes=1, tris=1.8, hs=1.2, jaw=1.3, hair=0),
}
CAST = dict(ZOMBIES)
try: from squad_looks import SQUADS; CAST.update(SQUADS)
except ImportError as e: print('no squads yet', e)
if __name__ == '__main__':
    gpu()
    for n, f in CAST.items():
        if ONLY and n not in ONLY: continue
        t0 = time.time(); wipe(); start(); f(); hi = high(); print('SCULPT', n, 'dense tris', sum(len(o.data.polygons)*2 for o in hi), f'{time.time()-t0:.0f}s', flush=True)
        if PRE != '-' and not BAKE: look(f'{PRE}/{n}')
        if BAKE:
            lows = lower(n); print('LIGHT', n, {k: sum(len(p.vertices)-2 for p in o.data.polygons) for k, o in lows.items()}, 'total', sum(len(p.vertices)-2 for o in lows.values() for p in o.data.polygons), flush=True); bake(n, lows, TEX, 2048); export(n, lows, OUT); print('DONE', n, f'{time.time()-t0:.0f}s', flush=True)
