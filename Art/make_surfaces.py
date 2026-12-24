# Seamless surface textures (colour, relief, shine) for the world, clothes and skin, all generated from noise.
# blender -b --factory-startup -P make_surfaces.py -- OUTDIR
import bpy, sys, numpy as np
OUT = sys.argv[sys.argv.index('--')+1]; N = 1024; yy, xx = np.mgrid[0:N,0:N].astype(np.float32); U, V = xx/N, yy/N; fx = np.fft.fftfreq(N)*N; FX, FY = np.meshgrid(fx, fx)
def fbm(beta, seed, lo=1, hi=512, sx=1, sy=1):   # cloudy noise that repeats without a seam
    r = np.random.default_rng(seed); k = np.sqrt((FX*sx)**2+(FY*sy)**2); a = np.where((k >= lo) & (k <= hi), np.maximum(k, 1e-3)**(-beta/2), 0); f = np.real(np.fft.ifft2(np.fft.fft2(r.standard_normal((N,N)))*a)); f = (f-f.mean())/f.std(); return np.clip(.5+f*.2, 0, 1).astype(np.float32)
def cells(n, seed, ny=None, jit=.85):   # distance to nearest and second nearest point, repeating
    ny = ny or n; r = np.random.default_rng(seed); px, py, idv = r.random((ny,n))*jit+(1-jit)/2, r.random((ny,n))*jit+(1-jit)/2, r.random((ny,n)); gx, gy = U*n, V*ny; ix, iy = gx.astype(int), gy.astype(int); d1 = np.full((N,N), 9., np.float32); d2 = d1.copy(); who = np.zeros((N,N), np.float32)
    for dy in (-1,0,1):
        for dx in (-1,0,1):
            cx, cy = ix+dx, iy+dy; d = np.hypot(cx+px[cy%ny,cx%n]-gx, cy+py[cy%ny,cx%n]-gy); nw = d < d1; d2 = np.where(nw, d1, np.minimum(d2, d)); who = np.where(nw, idv[cy%ny,cx%n], who); d1 = np.where(nw, d, d1)
    return d1, d2, who
def step(a, b, x): t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def mix(a, b, t): return a*(1-t)+b*t
def col(*c): return np.array(c, np.float32)
def save(kind, rgb, h, smooth, metal, metres, depth, ao=None):   # h 0..1, depth in metres
    if rgb.ndim == 2: rgb = np.repeat(rgb[...,None], 3, 2)
    s = depth*N/metres/2; dx = (np.roll(h,-1,1)-np.roll(h,1,1))*s; dy = (np.roll(h,-1,0)-np.roll(h,1,0))*s; l = np.sqrt(dx*dx+dy*dy+1); nm = np.stack([-dx/l*.5+.5, -dy/l*.5+.5, .5/l+.5], 2)
    if ao is None:
        f = np.fft.fft2(h); k = np.sqrt(FX**2+FY**2); bl = np.real(np.fft.ifft2(f*np.exp(-(k/26)**2))); ao = np.clip(1-(bl-h)*1.6, .35, 1)
    one = np.ones((N,N,1), np.float32); sm = np.broadcast_to(np.asarray(smooth, np.float32), (N,N)); me = np.broadcast_to(np.asarray(metal, np.float32), (N,N))
    for t, a in (('a', np.concatenate([np.clip(rgb,0,1), one], 2)), ('n', np.concatenate([nm, one], 2)), ('m', np.stack([me, ao, np.zeros((N,N)), np.clip(sm,0,1)], 2))):
        i = bpy.data.images.new(kind+t, N, N, alpha=True); i.alpha_mode = 'CHANNEL_PACKED'; i.colorspace_settings.name = 'Non-Color'; i.pixels.foreach_set(a.astype(np.float32).ravel()); i.filepath_raw = f'{OUT}/{kind}_{t}.png'; i.file_format = 'PNG'; i.save()
    print('SURF', kind, 'mean %.2f' % rgb.mean(), flush=True)
g = fbm(0, 1, 60); big = fbm(2.4, 2); mid = fbm(1.6, 3, 6); fine = fbm(.8, 4, 40)
def crack(n, seed, w): d1, d2, _ = cells(n, seed); wob = fbm(2, seed+50, 8); return 1-step(0, w, d2-d1+(wob-.5)*.12)
# concrete: pour stains, pits, hairline cracks, drips
pit = step(.74, .82, fbm(.4, 5, 30, 140)); ck = crack(3, 6, .02)*step(.52, .62, fbm(2, 7, 2)); drip = step(.55, .85, fbm(1.4, 8, 1, 512, .12, 1)*0+fbm(1.6, 8, 2, 512, 1, .1)); c = .82+(big-.5)*.42+(fine-.5)*.2-pit*.25-ck*.4-drip*.14
save('concrete', c[...,None]*mix(col(1,1,1), col(1,.95,.86), (big*.8)[...,None]), .5+(mid-.5)*.5+(fine-.5)*.35-pit*.5-ck*.6, .22+(big-.5)*.25-pit*.1, 0, 3, .012)
# painted plaster: scuffs, chips showing dark filler, grime
chip = step(.735, .76, fbm(1.9, 11, 3)+(fine-.5)*.12); sc = step(.72, .8, fbm(.9, 12, 5, 512, .1, 1)); c = .9+(big-.5)*.2-(sc*.16); rgb = mix(np.repeat(c[...,None],3,2), col(.46,.42,.37)*(.8+.4*fine[...,None]), chip[...,None]); save('plaster', rgb, .6+(fbm(1, 13, 20)-.5)*.25-chip*.45, .34-chip*.25+(big-.5)*.2, 0, 2.6, .006)
# brick
R, B = 16, 6; ro = np.floor(V*R); uu = (U*B+.5*(ro%2))%B; bi = np.floor(uu); ex = np.minimum(uu-bi, 1-(uu-bi))/B*1.5; ey = np.minimum(V*R-ro, 1-(V*R-ro))/R*1.5; ed = np.minimum(ex, ey)+(mid-.5)*.012; face = step(.004, .011, ed); rv = np.random.default_rng(9).random((R, B))[ro.astype(int), bi.astype(int)%B]
c = (.68+rv*.26+(mid-.5)*.3+(fine-.5)*.25)[...,None]*mix(col(1,.9,.84), col(1.02,1,.95), rv[...,None]); rgb = mix(col(.78,.8,.78)*(.8+.3*fine[...,None]), c, face[...,None])*(1-.3*step(.5,.8,big)[...,None]); save('brick', rgb, face*(.72+rv*.15)+(fine-.5)*.2+(mid-.5)*.15, .16, 0, 1.5, .016)
# painted metal: chips to rust, scratches, streaks
rf = fbm(1.9, 21, 2)+(fine-.5)*.22; rust = step(.715, .745, rf); halo = step(.62, .73, rf); scr = step(.80, .84, fbm(.4, 22, 20, 512, .06, 1))+step(.81, .85, fbm(.4, 23, 20, 512, 1, .06)); scr = np.clip(scr, 0, 1)*step(.45, .6, big); c = .88+(big-.5)*.22
rcol = mix(col(.42,.21,.10), col(.62,.34,.15), fine[...,None])*(.7+.6*mid[...,None]); rgb = mix(np.repeat(c[...,None],3,2)*mix(col(1,1,1), col(.86,.72,.58), halo[...,None]*.6), rcol, rust[...,None]); rgb = mix(rgb, col(.95,.95,.96), scr[...,None]*.5*(1-rust[...,None])); save('metal', rgb, .7-rust*.35+(fine-.5)*(.1+.5*rust)-scr*.12, .52-rust*.42+(big-.5)*.2+scr*.1, .25+scr*.5-rust*.25, 1.6, .004)
# all rust
c = mix(col(.62,.40,.24), col(1,.72,.45), fine[...,None])*(.65+.7*mid[...,None]); save('rust', c, mid*.6+fine*.4, .15+(big-.5)*.2, .1, 1.2, .007)
# wood: long grain with knots, and floor planks
def grain(u, v, sd): w = fbm(2.2, sd, 1); return .5+.5*np.sin((v*26+(w-.5)*9+.5*np.sin(u*6.283))*6.283*.5)
gr = grain(U, V, 31); fib = fbm(1.1, 32, 3, 512, 1, .04); c = .56+gr*.34+(fib-.5)*.5+(big-.5)*.2; sp = step(.77, .83, fib); save('wood', (c-sp*.3)[...,None]*mix(col(1,.97,.92), col(1,.86,.7), gr[...,None]), .6+(fib-.5)*.6-sp*.4+(gr-.5)*.15, .3+(gr-.5)*.12, 0, 1.2, .005)
P = 8; pr = np.floor(V*P); off = np.random.default_rng(33).random(P)[pr.astype(int)]; pu = (U*2+off)%2; pid = np.random.default_rng(34).random((P,2))[pr.astype(int), pu.astype(int)%2]; e = np.minimum(np.minimum(V*P-pr, 1-(V*P-pr))/P, np.minimum(pu%1, 1-pu%1)/2); gap = 1-step(.0008, .0028, e); c = (.55+pid*.3+(fib-.5)*.45+gr*.1)*(1-gap*.8); wear = step(.55,.75,big); save('planks', c[...,None]*mix(col(1,.92,.82), col(.95,.95,.95), wear[...,None]*.5), .7+(fib-.5)*.35-gap*.7+pid*.06, .42-wear*.25+(fine-.5)*.15, 0, 2, .006)
# floor tiles, some cracked, dirty joints
T = 6; tx, ty = np.floor(U*T), np.floor(V*T); e = np.minimum(np.minimum(U*T-tx, 1-(U*T-tx)), np.minimum(V*T-ty, 1-(V*T-ty)))/T; j = 1-step(.0022, .0045, e); tid = np.random.default_rng(41).random((T,T))[ty.astype(int), tx.astype(int)]; ck = crack(7, 42, .03)*(tid > .72); dirt = step(.5, .85, big+(1-step(0,.03,e))*.22); c = (.84+tid*.12+(fine-.5)*.08)*(1-j*.62)*(1-ck*.6); save('tile', c[...,None]*mix(col(1,1,1), col(.55,.47,.38), dirt[...,None]*.28), .8+tid*.05-j*.6-ck*.5+(fine-.5)*.04, .74-dirt*.5-j*.4+(mid-.5)*.12, 0, 2.4, .005)
# asphalt: stones in tar, cracks, patches
d1, d2, w = cells(170, 51); st = 1-step(.25, .62, d1); ck = crack(4, 52, .011)*step(.5, .62, fbm(2.2, 55, 2))*.7; pa = step(.60, .615, fbm(2.8, 54, 1, 12)); c = .50+st*(w*.42+.05)+(big-.5)*.08-ck*.4-pa*.03; save('asphalt', c[...,None]*mix(col(1,.98,.94), col(.92,.96,1), w[...,None]), .4+st*(.35+w*.25)*(1-pa*.15)-ck*.8+(mid-.5)*.06, .24+pa*.05+(big-.5)*.08-st*.08, 0, 4, .011)
# strokes: grass blades and leaves
def strokes(n, L, W, seed, curl=.35, lean=None):
    r = np.random.default_rng(seed); h = np.zeros(N*N, np.float32); tone = np.zeros(N*N, np.float32); x, y, a, z, tn = r.random(n)*N, r.random(n)*N, r.random(n)*6.283 if lean is None else r.normal(lean, .7, n), r.random(n), r.random(n); ln = L*(.6+.8*r.random(n)); cu = r.normal(0, curl, n); o = np.argsort(z); M = int(L*1.5)
    x, y, a, z, tn, ln, cu = (q[o] for q in (x,y,a,z,tn,ln,cu))
    for s in range(M):
        t = s/M; w = W*np.sqrt(max(0, 4*t*(1-t))) if W > 2 else W*(1-t*.7); aa = a+cu*t; px, py = x+np.cos(aa)*ln*t, y+np.sin(aa)*ln*t
        for q in np.arange(-w, w+.01, 1.0):
            i = ((py+np.cos(aa)*q).astype(int)%N)*N+((px-np.sin(aa)*q).astype(int)%N); hv = .25+.5*z+.25*t-abs(q)/(w+1)*.08; up = hv > h[i]; h[i[up]] = hv[up]; tone[i[up]] = (tn*.6+t*.4-(.18 if W > 2 and abs(q) < 1 else 0))[up]
    return h.reshape(N,N), tone.reshape(N,N)
h, t = strokes(60000, 26, 1.3, 61); soil = step(.60, .72, big); c = mix(col(.42,.50,.26), col(1.0,1.0,.62), t[...,None])*(.45+.75*h[...,None]); c = mix(c, col(.62,.48,.32)*(.6+.6*fine[...,None]), soil[...,None]*.4); save('grass', c, h*(1-soil*.8)+fine*.1, .16, 0, 3, .03)
h, t = strokes(9000, 30, 8, 62); save('leaf', mix(col(.45,.52,.3), col(1,1,.72), t[...,None])*(.35+.8*h[...,None]), h, .3, 0, 1.1, .03)
# bark, rock
rg = 1-np.abs(fbm(1.5, 71, 3, 512, .14, 1)-.5)*4; rg = np.clip(rg, 0, 1); c = .55+.5*(1-rg)+(fine-.5)*.35; save('bark', c[...,None]*mix(col(1,.95,.88), col(.85,.95,.78), step(.55,.75,big)[...,None]), 1-rg*.9+(fine-.5)*.2, .12, 0, .9, .022)
d1, d2, w = cells(5, 72); fac = np.clip(d2-d1, 0, .6)/.6; ly = fbm(1.8, 73, 2, 512, .4, 1); mos = step(.58, .7, fbm(2, 74, 2)+(fine-.5)*.15); c = .55+ly*.45+(fine-.5)*.35+fac*.08; save('rock', mix(c[...,None]*col(1,.98,.95), col(.5,.62,.26)*(.6+.7*fine[...,None]), mos[...,None]*.8), ly*.6+fine*.25+fac*.25+mos*.05, .2-mos*.1, 0, 2, .05)
# cloth: weave, creases, stains
wv = .5+.25*(np.sin(U*6.283*128)*np.sign(np.sin(V*6.283*64))+np.sin(V*6.283*128)*np.sign(np.sin(U*6.283*64))); cr = 1-np.abs(fbm(2.2, 81, 2)-.5)*5; cr = np.clip(cr, 0, 1); stn = step(.6, .75, fbm(2.2, 82, 2)); c = .82+(wv-.5)*.18+(big-.5)*.3-cr*.12; save('cloth', c[...,None]*mix(col(1,1,1), col(.62,.5,.4), stn[...,None]*.7), .5+(wv-.5)*.12+(1-cr)*.4, .1, 0, .6, .008)
# dead skin: mottling, veins, sores
ve = np.maximum(1-np.abs(fbm(2, 91, 3)-.5)*26, 0); ve = ve*step(.45,.6,fbm(2,92,2)); so = step(.72, .78, fbm(1.7, 93, 5)); po = cells(120, 94)[0]; c = mix(col(.72,.76,.70), col(1.05,1.0,.92), big[...,None])*(.8+.35*mid[...,None]); c = mix(c, col(.52,.42,.55), ve[...,None]*.55); c = mix(c, col(.55,.16,.13), so[...,None]*.85); save('skin', c, .5+(mid-.5)*.5+ve*.25-so*.35+(np.clip(po,0,.5)-.25)*-.35, .36+so*.35+(mid-.5)*.2, 0, .5, .006)
# wet flesh
c = mix(col(.5,.35,.3), col(1.3,.8,.7), mid[...,None])*(.7+.5*fine[...,None]); save('gore', c, mid*.7+fine*.3, .72+(mid-.5)*.3, 0, .35, .01)
# large soft blotches, laid over floors and walls so the pattern doesn't visibly repeat
m_ = fbm(3.4, 95, 1, 10); save('macro', .5+(m_-.5)*.6, m_, .5, 0, 20, .01)
