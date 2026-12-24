# Human body shapes shared by players and zombies.
from sculptkit import *
def sstep(v, a, b): t = np.clip((v-a)/(b-a), 0, 1); return t*t*(3-2*t)

# ---------- anatomy ----------
def torso(g, W=1, B=1, belly=0, thin=0, mus=0):
    w, b = W, B; E = lambda c, r, ro=None: ell(g, (c[0]*w, c[1], c[2]*b), (r[0]*w, r[1], r[2]*b), ro)
    f = join(.05, E((0,.97,-.005),(.165,.115,.115)), E((0,1.1,.0),(.14-.02*thin,.15,.098-.018*thin)), E((0,1.27,-.008),(.168,.18,.12)))
    f = smin(f, cone(g, (-.15*w,1.415,-.015), (.15*w,1.415,-.015), .058*b), .05); f = smin(f, both(g, lambda s: cone(g, (s*.13*w,1.435,-.02), (s*.025,1.53,-.015), .042*b, .045)), .05)
    f = smin(f, both(g, lambda s: ell(g, (s*.076*w,1.325,.078*b), (.082*w,.062,.036*b), (0,s*14,0))), .03); f = smin(f, both(g, lambda s: ell(g, (s*.09*w,1.29,-.09*b), (.075*w,.12,.04*b))), .04); f = smin(f, both(g, lambda s: ell(g, (s*.075*w,.93,-.075*b), (.085*w,.085,.07*b))), .03)
    f = smin(f, cone(g, (0,1.44,-.02), (0,1.57,.012), .056+.012*(b-1), .053+.01*(b-1)), .035)
    if belly: f = smin(f, ell(g, (0,1.09,.03*b+belly*.5), (.17*w,.17,.1*b+belly)), .08)
    spine = np.sqrt(g.x**2+(g.z+.125*b)**2)-.018; f = cut(f, spine, .03)
    if thin: f = near(g, f, lambda p: -.0065*thin*np.clip(np.sin((p[1]-.35*np.abs(p[0]))*2*math.pi/.037), -.3, 1)*sstep(p[1],1.1,1.17)*(1-sstep(p[1],1.36,1.42))*sstep(np.abs(p[0]),.02,.05)); f = cut(f, ell(g, (0,1.07,.13), (.1,.08,.055)), .05)
    if mus: f = smin(f, both(g, lambda s: ell(g, (s*.15*w,1.45,-.04*b), (.09*w,.08,.07*b))), .05)
    return f
def head(g, zed=0, jaw=1.):   # middle of the head at the origin of g; returns face, inside of the mouth, teeth, eyes
    d = .016*zed; E = lambda c, r, ro=None: ell(g, c, r, ro)
    f = smin(E((0,.03,-.018),(.075,.09,.095)), E((0,-.03,.03),(.058*jaw,.08,.06)), .04)
    f = smin(f, both(g, lambda s: cone(g, (s*.05*jaw,-.055-d,.005), (s*.012,-.1-d,.067), .02, .02)), .03); f = smin(f, E((0,-.1-d,.072),(.02*jaw,.016,.016)), .02)
    f = smin(f, both(g, lambda s: E((s*.05,-.02,.052),(.022,.013,.024),(0,s*35,0))), .02); f = smin(f, both(g, lambda s: cone(g, (s*.012,.02,.083), (s*.045,.024,.064), .011+.003*zed, .009)), .016)
    f = cut(f, both(g, lambda s: E((s*.032,-.001,.09),(.0205+.003*zed,.0145+.003*zed,.02+.006*zed))), .014); f = cut(f, both(g, lambda s: E((s*.062,-.05-d*.5,.05),(.016,.03,.022))), .03+.0*zed)
    nose = join(.008, cone(g, (0,.01,.083), (0,-.03,.107), .0075, .011), both(g, lambda s: E((s*.012,-.036,.094),(.0085,.0075,.011)))); nose = cut(nose, both(g, lambda s: E((s*.0065,-.044,.1),(.0042,.006,.006))), .003); f = smin(f, nose, .01)
    if zed: f = cut(f, both(g, lambda s: E((s*.0055,-.033,.103),(.0058,.0115,.014),(0,0,s*14))), .004)
    f = smin(f, join(.004, cone(g, (-.02,-.066,.087), (.02,-.066,.087), .0068), E((0,-.066,.094),(.018,.0075,.008))), .012); f = smin(f, cone(g, (-.018,-.079-d*1.6,.084), (.018,-.079-d*1.6,.084), .007), .012)
    mouth = E((0,-.073-d*.75,.088),(.024+.004*zed,.003+.017*zed,.028)); f = cut(f, mouth, .004)
    f = smin(f, both(g, lambda s: cut(E((s*.077,-.008,-.012),(.0085,.031,.019),(0,s*-22,0)), E((s*.084,-.006,-.006),(.006,.021,.011),(0,s*-22,0)), .004)), .008)
    f = smin(f, cone(g, (0,-.07,-.03), (0,-.2,-.055), .055, .056), .035); lid = both(g, lambda s: cut(ell(g, (s*.0315,-.001,.0705-.003*zed), .0156), E((s*.0315,-.002-.0015*zed,.087),(.0135,.0046+.0017*zed,.02)), .002)); f = smin(f, lid, .004)
    eyes = both(g, lambda s: ell(g, (s*.0315,-.001,.0705-.003*zed), .0128)); iris = both(g, lambda s: ell(g, (s*.0315,-.002,.0785-.003*zed), (.0058,.0058,.0053)))
    if zed:
        f = near(g, f, lambda p: .0022*np.clip(1-np.abs(2*fbm(p, (45,85,45), 21, 3)-1)*2.6, 0, 1)+(fbm(p, 55, 5, 3)-.5)*.0022); teeth = g.far()
        for i in range(-3, 4):
            a = i*.0068; z = .0815-abs(i)**2*.0014; teeth = np.minimum(teeth, rbox(g, (a,-.0665-.0007*(i%2),z+.0055), (.0058,.012,.006), .002, (0,i*12,0))); teeth = np.minimum(teeth, rbox(g, (a,-.082-d*1.35+.0012*(i%3),z-.003), (.0055,.011,.006), .002, (0,i*12,0)))
        return f, smax(E((0,-.075-d*.7,.06),(.03,.028,.03)), f-.004, .003), teeth, eyes, iris
    return f, None, None, eyes, iris
def along(g, S, E, W):   # 0 at the shoulder, 1 at the elbow, 2 at the wrist
    def q(A, B): d = [y-x for x, y in zip(A, B)]; t = np.clip(((g.x-A[0])*d[0]+(g.y-A[1])*d[1]+(g.z-A[2])*d[2])/sum(v*v for v in d), 0, 1); return t, np.sqrt((g.x-A[0]-t*d[0])**2+(g.y-A[1]-t*d[1])**2+(g.z-A[2]-t*d[2])**2)
    (t1, d1), (t2, d2) = q(S, E), q(E, W); return np.where(d1 < d2, t1, 1+t2)
def zhand(g, w, s, k=1, claw=0, dr=(0,-.35,1), cu=1.):   # a grasping hand hanging from the wrist w
    d = Vector(dr).normalized(); sd = Vector((1,0,0)); up = d.cross(sd)*-1; up = up if up.y > 0 else -up; W = Vector(w); P = lambda a, b, c: tuple(W+d*a*k+sd*b*k+up*c*k)
    f = smin(cone(g, P(0,0,0), P(.03,0,0), .026*k, .03*k), join(.015, cone(g, P(.04,-.024,0), P(.085,-.03,.004), .017*k), cone(g, P(.04,0,.002), P(.09,-.004,.007), .017*k), cone(g, P(.04,.022,0), P(.083,.024,.003), .017*k)), .02); nail = g.far()
    for i, (b, L) in enumerate(((-.033,.9),(-.011,1.04),(.012,1.),(.033,.82))):
        sp = b*.45; p = [((P(.085,b,.004)), .0105*k), (P(.085+.04*L,b+sp*.3,.004-.004*cu), .0092*k), (P(.085+.066*L,b+sp*.55,-.018*cu), .0082*k), (P(.085+.08*L,b+sp*.6,-.04*cu), .0066*k)]; f = smin(f, chain(g, p, .005), .008); q = p[-1][0]; nail = np.minimum(nail, cone(g, q, P(.085+(.083+.02*claw)*L+.0,b+sp*.65,(-.049-.065*claw)*cu), (.0045+.002*claw)*k, .0012*k))
    t = -s; p = [(P(.02,t*.026,-.005), .0135*k), (P(.05,t*.052,-.016), .0115*k), (P(.078,t*.06,-.034), .009*k)]; f = smin(f, chain(g, p, .006), .012); nail = np.minimum(nail, cone(g, p[-1][0], P(.095+.03*claw,t*.06,-.048-.03*claw), .0045*k, .0012*k)); return f, nail
def shoe(g, x, sole=.016, k=1, tread=0):
    up = join(.03, ell(g, (x,.052,.105), (.047*k,.042,.075)), ell(g, (x,.06,.02), (.043*k,.055,.09)), cone(g, (x,.09,-.02), (x,.13,-.022), .047*k)); so = np.maximum(np.minimum(ell(g, (x,.03,.1), (.053*k,.1,.085)), ell(g, (x,.03,-.0), (.046*k,.1,.085))), np.abs(g.y-sole/2-.004)-sole/2); up = np.maximum(up, .012-g.y)
    if tread: so = near(g, so, lambda p: .004*(np.sin(p[2]*2*math.pi/.022) > .3)*(p[1] < .012))
    return up, so
def barefoot(g, x, s):
    f = join(.025, cone(g, (x,.09,-.02), (x,.05,.0), .036, .04), cone(g, (x,.035,-.035), (x,.032,.09), .031, .03), ell(g, (x,.03,.1), (.045,.024,.035)))
    for i in range(5): f = smin(f, cone(g, (x-s*(.032-i*.016),.02,.125), (x-s*(.034-i*.0165),.016,.157-i*.007-(.0 if i else -.004)), .012 if i == 0 else .0085), .008)
    return np.maximum(f, .003-g.y)
def leg(g, s, x, k=1, mus=0):   # hip to ankle
    return join(.03, cone(g, (x,.93,-.005), (x*1.03,.52,.012), .088*k, .057*k), ell(g, (x+s*.01,.74,.025*k), (.066*k,.17,.055*k)), ell(g, (x*1.03,.5,.028*k), (.045*k,.055,.04*k)), cone(g, (x*1.03,.5,.008), (x*1.03,.1,-.018), .053*k, .034*k), ell(g, (x*1.03,.36,-.03*k), (.047*k,.12,.044*k)))

