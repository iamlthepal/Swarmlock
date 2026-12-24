# The three squad looks. Parts painted 'team' take the player's own colour in the game.
from anatomy import *
RP = (.2,1.41,0)
def body(cloth, tris=1700, drape=.0, seed=2, collar=1):
    g = Grid((-.3,.82,-.2), (.3,1.6,.2), .004); f = join(.05, torso(g), ell(g, (0,1.12,0), (.165,.25,.115)))-.012-drape; f = folds(g, f, .009, (9,17,9), seed); f = np.maximum(f, g.y-1.53)
    f = cut(f, ell(g, (0,1.55,.02), (.066,.07,.075)), .006)
    if collar: c = np.abs(ell(g, (0,1.5,-.005), (.083,.1,.088)))-.006; f = smin(f, np.maximum(c, np.abs(g.y-1.5)-.03), .012)
    piece('Torso', (0,.92,0), g, f, cloth, tris); hp = join(.05, torso(g), both(g, lambda s: cone(g, (s*.098,.93,0), (s*.098,.84,0), .094)))-.013; hp = folds(g, np.maximum(hp, g.y-.98), .008, (9,15,9), seed+1); piece('Torso', (0,.92,0), g, hp, cloth, 600); return g
def T(g, f, m, k, gore=None): piece('Torso', (0,.92,0), g, f, m, k, gore)
def belt(g, m, pouch):
    f = np.maximum(join(.05, torso(g), both(g, lambda s: cone(g, (s*.098,.93,0), (s*.098,.84,0), .094)))-.027, np.abs(g.y-.965)-.024); f = np.maximum(f, -(torso(g)-.008)); T(g, f, m, 300); T(g, rbox(g, (0,.965,.148), (.055,.04,.014), .005), 'metal', 40); q = g.far()
    for x, z, a in ((-.17,.07,-55),(-.188,-.03,-85),(.186,-.04,85),(.12,-.125,150)): q = np.minimum(q, box_flap(g, (x,.935,z), (.075,.1,.04), a))
    T(g, q, pouch, 420)
def box_flap(g, c, s, yaw=0): return np.minimum(rbox(g, c, s, .012, (0,yaw,0)), rbox(g, (c[0],c[1]+s[1]*.33,c[2]), (s[0]*1.07,s[1]*.42,s[2]*1.16), .01, (0,yaw,0)))
def carrier(g, m, w=.29, front=.122, thick=.045):   # plate carrier with rows of webbing
    bend = lambda f: f
    fr = rbox(g, (0,1.265,front), (w,.33,thick), .02); fr = cut(fr, both(g, lambda s: ell(g, (s*(w*.62),1.44,front), (.075,.09,.1))), .01); bk = rbox(g, (0,1.27,-front-.006), (w+.01,.35,thick), .02); bk = cut(bk, both(g, lambda s: ell(g, (s*(w*.66),1.46,-front), (.07,.09,.1))), .01)
    side = np.maximum(torso(g)-.03, np.abs(g.y-1.17)-.062); st = both(g, lambda s: chain(g, [((s*.098,1.4,front-.005),.02),((s*.105,1.478,.045),.02),((s*.105,1.482,-.05),.02),((s*.098,1.41,-front),.02)], .02)); f = join(.008, fr, bk, side, st); f = np.maximum(f, -(torso(g)-.006))
    for y in (1.13,1.165,1.2,1.235,1.27): web = np.maximum(np.abs(g.y-y)-.0105, -(np.abs(g.z)-front*.6)); f = np.where((np.abs(g.x) < w*.44) & (np.abs(g.y-y) < .0105), f-.003, f)
    T(g, f, m, 1500)
def mags(g, m, z=.165, y=1.13, n=3, w=.078):
    q = g.far(); mg = g.far()
    for i in range(n): x = (i-(n-1)/2)*(w+.008); q = np.minimum(q, box_flap(g, (x,y,z), (w,.125,.04))); mg = np.minimum(mg, rbox(g, (x,y+.075,z-.002), (w*.8,.03,.024), .005))
    T(g, q, m, 700); T(g, mg, 'hard', 120)
def legs(cloth, boot, pad=None, shin=None, hol=1, blouse=1, seed=5):
    for s, n in ((-1,'LegL'), (1,'LegR')):
        x = s*.098; xf = x*1.03; g = Grid((x-.16,0,-.15), (x+.16,1.0,.2), .0045); base = leg(g, s, x)-.016-.014*(1-sstep(g.y,.25,.55)); f = folds(g, base, .012, (10,21,10), seed+s); f = np.maximum(f, .19-g.y); f = smin(f, np.maximum(ell(g, (xf,.23,-.02), (.075,.05,.078)), .185-g.y), .03) if blouse else f
        cg = box_flap(g, (x+s*.085,.68,.0), (.13,.16,.045), 90); f1 = smin(f, cg, .006)
        for q, (nm, pv, clip) in enumerate(((n, (x,.92,0), .49-g.y), ('Shin'+n[-1], (xf,.5,.01), g.y-.51))):
            lim = np.minimum(clip, ell(g, (xf,.5,.005), .067)); L = lambda f_, m, k: piece(nm, pv, g, f_, m, k); L(np.maximum(f1 if q == 0 else f, lim), cloth, 950 if q == 0 else 650)
            if q == 0 and s > 0 and hol: h = join(.006, rbox(g, (x+.108,.72,.03), (.045,.17,.075), .012), rbox(g, (x+.108,.8,.035), (.05,.05,.09), .012)); L(h, 'rubber', 220); L(join(.004, rbox(g, (x+.108,.84,.045), (.03,.075,.045), .008, (18,0,0)), rbox(g, (x+.108,.815,.02), (.028,.03,.12), .006)), 'hard', 140); st = np.maximum(leg(g, s, x)-.03, np.abs(g.y-.69)-.014); L(st, 'rubber', 140)
            if q == 0 and s < 0: L(np.maximum(leg(g, s, x)-.029, np.abs(g.y-.78)-.012), 'rubber', 120)
            if q == 1:
                up, so = shoe(g, xf, .02, 1.12, 1); sh = join(.02, up, cone(g, (xf,.09,-.022), (xf,.25,-.024), .054, .06)); sh = np.maximum(sh, g.y-.245); lace = np.minimum(np.maximum(sh-.0035, np.maximum(np.abs(np.mod(g.y+g.z*.5,.024)-.012)-.0035, np.maximum(np.abs(g.x-xf)-.024, .0-g.z))), 9); L(np.minimum(sh, lace), boot, 560); L(so, 'rubber', 260)
                if pad: k = join(.012, ell(g, (xf,.505,.062), (.06,.075,.035)), rbox(g, (xf,.44,.062), (.09,.05,.03), .012)); k = np.maximum(k, -(leg(g, s, x)-.012)); L(k, pad, 260); L(np.maximum(leg(g, s, x)-.032, np.abs(g.y-.475)-.011), 'rubber', 120)
                if shin: k = np.maximum(np.abs(leg(g, s, x)-.034)-.008, np.maximum(np.maximum(g.y-.44, .2-g.y), .012-g.z)); L(k-.002, shin, 340)
def fist(g, c, s):
    x, y, z = c; f = join(.02, ell(g, (x+s*.012,y,z-.005), (.03,.045,.042)), cone(g, (x+s*.02,y-.005,z-.075), (x+s*.014,y,z-.03), .031, .036))
    for i in range(4): yy = y+.034-.0225*i; f = smin(f, chain(g, [((x+s*.03,yy,z+.012),.0132),((x+s*.02,yy-.002,z+.045),.0128),((x-s*.012,yy-.002,z+.05),.0122),((x-s*.03,yy,z+.03),.011)], .005), .007)
    return smin(f, chain(g, [((x+s*.01,y+.045,z-.03),.0145),((x-s*.022,y+.05,z-.005),.0128),((x-s*.034,y+.044,z+.025),.011)], .006), .012)
def cup(g, c):   # left hand under the barrel
    x, y, z = c; f = join(.02, ell(g, (x-.012,y-.018,z-.015), (.04,.026,.048)), cone(g, (x-.05,y-.045,z-.085), (x-.02,y-.022,z-.03), .031, .034))
    for i in range(4): zz = z-.033+.0225*i; f = smin(f, chain(g, [((x-.008,y-.024,zz),.0132),((x+.024,y-.02,zz+.003),.0126),((x+.038,y+.004,zz+.004),.0116),((x+.032,y+.022,zz+.003),.0102)], .005), .007)
    return smin(f, chain(g, [((x-.035,y-.01,z-.03),.0145),((x-.046,y+.012,z-.008),.0128),((x-.042,y+.028,z+.018),.011)], .006), .012)
def arms(cloth, glove, rolled=0, pad=None, band=None, seed=4, elbow=None):
    for s, n, E, W, H in ((1,'ArmR',(.295,1.165,-.015),(.15,1.185,.29),(.115,1.2,.365)), (-1,'ArmL',(-.225,1.185,.2),(-.02,1.165,.48),(.055,1.215,.565))):
        S = (s*.19,1.41,-.008); pts = [S,E,W,H]; lo = [min(p[i] for p in pts)-.11 for i in range(3)]; hi = [max(p[i] for p in pts)+.11 for i in range(3)]; g = Grid(lo, hi, .0038); P = lambda f, m, k: piece(n, (s*.19,1.41,-.008), g, f, m, k)
        Sv, Ev, Wv = Vector(S), Vector(E), Vector(W); arm = join(.03, ell(g, (s*.198,1.395,-.008), (.062,.07,.062)), cone(g, S, E, .051, .043), cone(g, E, W, .044, .03)); q = lambda A, B: np.clip(((g.x-A.x)*(B-A).x+(g.y-A.y)*(B-A).y+(g.z-A.z)*(B-A).z)/(B-A).length_squared, 0, 1); al = along(g, S, E, W)
        ha = fist(g, H, s) if s > 0 else cup(g, H); sl = folds(g, arm-.013, .011, (15,15,15), seed+s); end = 1.12 if rolled else 1.9
        if rolled: sk = np.maximum(near(g, arm+.002, lambda p: (fbm(p, 30, 3)-.5)*.004), (end-.12-al)*.2); P(sk, 'skin', 420); ro = np.maximum(arm-.02, np.abs(al-end+.06)*.24-.018); sl = smin(sl, ro, .006)
        sl = np.maximum(sl, (al-end)*.22); P(sl, cloth, 1050); cu = np.maximum(arm-.02+.004, np.abs(al-1.9)*.24-.014); P(np.minimum(ha, cu), glove, 1150)
        kn = g.far()
        for i in range(4): c = (H[0]+.047,H[1]+.034-.0225*i,H[2]+.014) if s > 0 else (H[0]-.005,H[1]-.042,H[2]-.033+.0225*i); kn = np.minimum(kn, ell(g, c, (.007,.0095,.013) if s > 0 else (.013,.007,.0095)))
        P(kn, 'hard', 120)
        if pad: p = join(.01, ell(g, (s*.214,1.4,-.006), (.088,.092,.098)), ); p = np.maximum(np.maximum(p, -(ell(g, (s*.206,1.39,-.006), (.078,.083,.088)))), 1.345-g.y); p = np.maximum(p, .115-s*g.x); r = np.maximum(np.abs(ell(g, (s*.214,1.4,-.006), (.091,.095,.101)))-.004, np.abs(g.y-1.352)-.008); p2 = join(.004, p, np.maximum(r, .115-s*g.x)); P(p2, pad, 420); lo2 = np.maximum(np.maximum(np.abs(arm-.03)-.007, (al-.62)*.2), (.42-al)*.2); P(np.maximum(lo2, .0-s*(g.x-S[0])-.01), 'hard', 240)
        if band: P(np.maximum(np.maximum(arm-.021, -(arm-.004)), np.abs(al-band)*.24-.026), 'team', 260)
        if elbow: e = np.maximum(ell(g, (E[0]+s*.012,E[1]-.012,E[2]-.012), (.058,.058,.058)), -(arm-.012)); P(np.maximum(e, (np.abs(al-1)-.3)*.24), elbow, 180)
HP = (0,1.5,0); HC = (0,1.645,.014)
def headgrid(m=.0025, r=.17): return Grid((-r,-.2,-r), (r,.2,r), m)
def Hd(g, f, m, k, gore=None): piece('Head', HP, g, f, m, k, gore); o = PARTS['Head'][-1]; o.data.transform(Matrix.Translation(b2(HC)))
def cranium(g, k): return ell(g, (0,.03,-.018), (.077+k,.092+k,.098+k))
def red():
    g = body('charcoal', 1300, .004); carrier(g, 'plate', .33, .132, .055); mags(g, 'plate', .182, 1.12, 3, .085); belt(g, 'plate', 'plate')
    T(g, rbox(g, (0,1.345,.164), (.2,.062,.012), .005), 'team', 90); T(g, rbox(g, (0,1.36,-.172), (.26,.12,.016), .006), 'team', 120)
    col = np.abs(ell(g, (0,1.5,-.012), (.125,.11,.12)))-.011; T(g, np.maximum(np.maximum(col, np.abs(g.y-1.49)-.045), (g.z-.07)), 'plate', 420)
    gb = Grid((-.2,.95,-.36), (.2,1.5,-.1), .0045); tk = both(gb, lambda s: cyl(gb, (s*.062,1.02,-.2), (s*.062,1.27,-.2), .052, .02)); piece('Torso', (0,.92,0), gb, tk, 'teamhard', 420); piece('Torso', (0,.92,0), gb, join(.004, rbox(gb, (0,1.09,-.2), (.24,.03,.115), .008), rbox(gb, (0,1.22,-.2), (.24,.03,.115), .008), both(gb, lambda s: cyl(gb, (s*.062,1.26,-.2), (s*.062,1.315,-.2), .018)), cone(gb, (-.062,1.305,-.2), (.062,1.305,-.2), .011)), 'hard', 420)
    legs('charcoal', 'boot', 'hard', 'hard'); arms('charcoal', 'glove', pad='teamhard', elbow='hard')
    h = headgrid(); f = head(h)[0]; he = cranium(h, .03); he = np.maximum(he, -(cranium(h, .018))); line = .012+.0*h.z-.55*np.maximum(-h.z-.01, 0)-h.y; line = np.maximum(line, -9); he = smax(he, line, .006); rim = np.maximum(np.abs(cranium(h, .03))-.0055, np.abs(line)-.006); he = join(.005, he, rim); Hd(h, he, 'hard', 900)
    cr = np.maximum(np.maximum(cranium(h, .0345), np.abs(h.x)-.03), .03-h.y); Hd(h, np.maximum(cr, -(cranium(h, .026))), 'teamhard', 320)
    hood = np.maximum(join(.03, cranium(h, .012), cone(h, (0,-.04,0), (0,-.19,-.01), .082, .088)), -.19-h.y); hood = folds(h, hood, .005, (25,40,25), 7); Hd(h, np.maximum(hood, h.y-.05), 'charcoal', 520)
    mk = join(.02, ell(h, (0,-.02,.045), (.074,.075,.062)), ell(h, (0,-.055,.085), (.045,.042,.038)), cone(h, (-.03,.012,.075), (.03,.012,.075), .03)); mk = join(.008, mk, both(h, lambda s: cyl(h, (s*.034,.0,.075), (s*.044,.0,.118), .033, .004)), cyl(h, (0,-.062,.09), (0,-.07,.14), .027, .004)); mk = cut(mk, both(h, lambda s: cyl(h, (s*.041,.0,.109), (s*.05,.0,.14), .0265, .002)), .002); Hd(h, mk, 'rubber', 900)
    Hd(h, both(h, lambda s: cyl(h, (s*.034,.0,.08), (s*.0423,.0,.111), .0268, .004)), 'lens', 120); ca = both(h, lambda s: cyl(h, (s*.045,-.065,.075), (s*.092,-.085,.108), .034, .005)); ca = near(h, ca, lambda p: .0018*(np.sin((np.abs(p[0])*.8+p[2]*.5)*2*math.pi/.012) > 0)); Hd(h, ca, 'hard', 420); Hd(h, np.maximum(np.maximum(np.abs(cranium(h, .016))-.004, np.minimum(np.abs(h.y+.01+h.z*.15)-.009, np.abs(h.y+.065)-.009)), h.z-.05), 'rubber', 200)
def blue():
    g = body('slate', 1500); carrier(g, 'navy', .285, .12, .042); mags(g, 'navy', .16, 1.125, 3, .076); belt(g, 'navy', 'navy')
    T(g, box_flap(g, (.09,1.31,.155), (.075,.085,.032)), 'navy', 160); T(g, rbox(g, (-.075,1.335,.147), (.11,.05,.01), .004), 'team', 80); ra = rbox(g, (-.15,1.29,.1), (.05,.12,.04), .008, (0,-35,0)); T(g, ra, 'hard', 140)
    gb = Grid((-.2,.98,-.36), (.2,1.86,-.08), .0045); bp = join(.012, rbox(gb, (0,1.26,-.2), (.25,.36,.12), .035), rbox(gb, (0,1.19,-.268), (.2,.17,.05), .02), both(gb, lambda s: rbox(gb, (s*.135,1.2,-.19), (.045,.2,.09), .015))); bp = rough(gb, bp, .004, 14, 4); piece('Torso', (0,.92,0), gb, bp, 'navy', 760); piece('Torso', (0,.92,0), gb, rbox(gb, (0,1.375,-.255), (.17,.055,.03), .008), 'team', 80); piece('Torso', (0,.92,0), gb, np.minimum(cone(gb, (.1,1.42,-.17), (.115,1.82,-.2), .0062, .0045), cyl(gb, (.1,1.38,-.17), (.101,1.46,-.172), .012)), 'rubber', 120)
    piece('Torso', (0,.92,0), gb, np.minimum.reduce([np.maximum(bp-.004, np.abs(gb.x-q)-.012) for q in (-.07,.07)]), 'rubber', 260); T(g, np.maximum(np.abs(ell(g, (0,1.5,-.005), (.088,.07,.09)))-.012, np.abs(g.y-1.51)-.028), 'charcoal', 260)
    legs('slate', 'boot', 'hard'); arms('slate', 'glove', band=.42, elbow='hard')
    h = headgrid(); f, _, _, ey, ir = head(h); bal = np.maximum(smin(f, cone(h, (0,-.05,-.02), (0,-.19,-.03), .068, .07), .03)-.004, -.19-h.y); bal = near(h, bal, lambda p: .002*np.clip(1-np.abs(2*fbm(p, (40,70,40), 9, 3)-1)*2.4, 0, 1)); Hd(h, bal, 'charcoal', 1100)
    lin_ = np.where(h.z > .02, .036, np.where(h.z > -.045, .036+(-(h.z-.02))*-.0, -.012)); lin_ = .036-.05*sstep(-h.z, .035, .075); he = np.maximum(cranium(h, .029), -(cranium(h, .017))); he = smax(he, lin_-h.y, .006); Hd(h, he, 'team', 1000); Hd(h, np.maximum(np.abs(cranium(h, .029))-.004, np.abs(h.y-lin_)-.005), 'rubber', 260)
    Hd(h, join(.004, rbox(h, (0,.075,.113), (.05,.05,.016), .005, (-28,0,0)), rbox(h, (0,.088,.118), (.028,.02,.024), .004, (-28,0,0))), 'hard', 140); Hd(h, both(h, lambda s: rbox(h, (s*.106,.052,-.01), (.012,.024,.1), .004, (0,0,s*14))), 'hard', 160); Hd(h, join(.005, rbox(h, (0,.09,-.123), (.055,.04,.03), .008, (30,0,0))), 'navy', 90)
    cups = both(h, lambda s: join(.012, ell(h, (s*.09,-.012,-.012), (.024,.042,.034)), rbox(h, (s*.1,-.012,-.012), (.02,.055,.045), .01))); Hd(h, cups, 'hard', 340); Hd(h, chain(h, [((-.095,-.03,.01),.0045),((-.075,-.06,.07),.004),((-.03,-.072,.108),.004)], .004), 'rubber', 90); Hd(h, ell(h, (-.024,-.071,.11), (.013,.008,.008)), 'rubber', 40)
    gf = ell(h, (0,.0,.03), (.082,.04,.075)); gf = smin(gf, rbox(h, (0,.004,.075), (.14,.062,.06), .022), .015); gl = np.maximum(gf, .03-h.z); gl = cut(gl, ell(h, (0,-.05,.115), (.02,.04,.04)), .008); inner = np.maximum(gl+.007, -9); win = np.maximum(np.maximum(np.abs(h.x)-.06, np.abs(h.y-.006)-.021), .05-h.z); Hd(h, cut(gl, win, .004), 'rubber', 460); Hd(h, np.maximum(gl+.004, win-.004), 'lens', 220); Hd(h, np.maximum(np.maximum(np.abs(cranium(h, .012))-.005, np.abs(h.y-.006)-.013), h.z-.05), 'rubber', 160)
    Hd(h, both(h, lambda s: chain(h, [((s*.088,.02,.02),.0045),((s*.075,-.05,.03),.0045),((s*.02,-.115,.055),.0045)], .003)), 'rubber', 160)
def green():
    g = body('field', 1500, .003); belt(g, 'bootb', 'khaki'); rig = np.maximum(np.maximum(torso(g)-.028, np.abs(g.y-1.15)-.055), -(torso(g)-.008)); T(g, rig, 'olive', 520); mags(g, 'khaki', .15, 1.14, 4, .066); T(g, both(g, lambda s: np.maximum(np.maximum(torso(g)-.027, np.abs(np.abs(g.x)-.085-.0*g.y)-.022), 1.17-g.y)), 'olive', 520)
    band = np.maximum(np.maximum(torso(g)-.034, np.abs((g.x*.75+(g.y-1.27)*.66))-.02), -(torso(g)-.012)); T(g, np.maximum(band, 1.02-g.y), 'bootb', 420)
    sg = Grid((-.24,1.32,-.2), (.24,1.66,.22), .004); lay = [np.abs(np.sqrt((sg.x/1.)**2+((sg.z-.012-.0)/1.02)**2)-r)*.9 for r in (.1,.125,.11)]; sc = sg.far()
    for i, (y, r, w, tl) in enumerate(((1.535,.098,.036,.12),(1.495,.125,.036,-.16),(1.455,.15,.036,.1))): yy = sg.y-y-tl*sg.x*.35+.13*sg.z*(1 if i else .6); sc = smin(sc, np.sqrt((np.sqrt(sg.x**2+(sg.z-.012)**2)-r+.012)**2+(yy*.8)**2)-w*.78, .012)
    tri = ell(sg, (.02,1.4,.13), (.11,.085,.035), (-14,0,10)); sc = smin(sc, tri, .03); sc = folds(sg, sc, .012, (13,24,13), 11); sc = cut(sc, ell(sg, (0,1.62,.0), (.075,.1,.08)), .006); piece('Torso', (0,.92,0), sg, sc, 'team', 1300)
    gb = Grid((-.3,.95,-.42), (.3,1.66,-.08), .005); bp = join(.02, rbox(gb, (0,1.22,-.215), (.3,.44,.17), .05), rbox(gb, (0,1.42,-.215), (.31,.09,.19), .035), rbox(gb, (0,1.12,-.32), (.2,.19,.06), .025), both(gb, lambda s: rbox(gb, (s*.17,1.14,-.21), (.06,.22,.11), .025))); bp = folds(gb, bp, .009, (9,12,9), 13); piece('Torso', (0,.92,0), gb, bp, 'khaki', 1000)
    ro = cyl(gb, (-.24,1.53,-.215), (.24,1.53,-.215), .072, .02); ro = folds(gb, ro, .007, (20,8,8), 15); piece('Torso', (0,.92,0), gb, ro, 'team', 520); piece('Torso', (0,.92,0), gb, np.minimum(both(gb, lambda s: np.maximum(np.minimum(bp, ro)-.005, np.abs(gb.x-s*.1)-.014)), 9), 'bootb', 420); piece('Torso', (0,.92,0), gb, cyl(gb, (.215,1.05,-.2), (.215,1.2,-.2), .038, .012), 'metal', 140)
    legs('field', 'bootb', None, None, 1, 1, 8); arms('field', 'glove', rolled=1, seed=9)
    h = headgrid(.0024, .22); f, _, _, ey, ir = head(h); Hd(h, np.maximum(f, -.17-h.y), 'skin', 1900, lambda p: -.35*sum(np.exp(-(((p[0]-q*.032)/.02)**2+((p[1]-.0)/.014)**2+((p[2]-.08)/.03)**2)) for q in (-1,1))); Hd(h, ey, 'teeth', 140); Hd(h, ir, 'iris', 60)
    br = join(.03, ell(h, (0,-.085,.045), (.056,.05,.055)), both(h, lambda s: ell(h, (s*.062,-.045,.02), (.016,.045,.03)))); br = np.maximum(br, f-.012); br = cut(br, ell(h, (0,-.066,.1), (.021,.0085,.03)), .003); br = np.maximum(br, -((h.y+.045+.35*np.abs(h.x))*-1) if False else h.y+.032-.25*np.maximum(np.abs(h.x)-.03,0)); br = near(h, br, lambda p: .006*(fbm((p[0],p[1],p[2]), (170,45,170), 6, 2)-.5)*2, .02); Hd(h, br, 'hair', 700); mu = np.maximum(both(h, lambda s: cone(h, (s*.004,-.051,.103), (s*.03,-.062,.082), .0065, .005)), -9); Hd(h, mu, 'hair', 120); Hd(h, both(h, lambda s: cone(h, (s*.014,.02,.092), (s*.045,.023,.074), .0042, .003)), 'hair', 80)
    hr = np.maximum(np.maximum(cranium(h, .007), h.y-.055), h.z-.0-.4*np.maximum(h.y,0)); hr = np.maximum(hr, -.055-h.y); hr = np.maximum(hr, -both(h, lambda s: ell(h, (s*.079,-.008,-.012), (.013,.036,.023)))); hr = near(h, hr, lambda p: .005*(fbm(p, (150,30,150), 4, 2)-.5)*2, .02); Hd(h, hr, 'hair', 420)
    rr = np.sqrt((h.x/.98)**2+((h.z+.016)/1.05)**2); wave = .062+.016*np.sin(np.arctan2(h.x,h.z)*2+.6)-.12*np.maximum(rr-.09,0)+.02*np.sin(np.arctan2(h.x,h.z)*3); brim = np.maximum(np.abs(h.y-wave)*.95-.0045, np.maximum(rr-.182, .078-rr)); brim = smax(brim, rr-.18, .006); cw = join(.02, np.maximum(ell(h, (0,.05,-.018), (.094,.1,.112)), .045-h.y), cyl(h, (0,.04,-.018), (0,.12,-.018), .088, .025)); cw = folds(h, cw, .005, (18,22,18), 17); hat = join(.012, cw, brim); hat = np.maximum(hat, -np.maximum(cranium(h, .004), .03-h.y)); Hd(h, hat, 'khaki', 1300); Hd(h, np.maximum(cw-.006, np.abs(h.y-.075)-.015), 'team', 300); Hd(h, np.maximum(cw-.004, .118-h.y), 'team', 260)
SQUADS = {'survivor_red': red, 'survivor_blue': blue, 'survivor_green': green}
