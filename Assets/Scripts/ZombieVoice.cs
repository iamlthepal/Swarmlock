using System;
using System.Collections.Generic;
// Zombie voices made from scratch: a rough throat (vocal folds that shake, skip and growl), breath,
// a mouth that changes shape, and wet noises. No recordings, so nothing to license.
public static class ZombieVoice {
    public const int SR = 32000;
    public static readonly Dictionary<string, int> Kinds = new Dictionary<string, int> {
        { "moan", 6 }, { "rasp", 4 }, { "brute", 3 }, { "alert", 4 }, { "shriek", 3 }, { "snarl", 4 }, { "bite", 3 }, { "pain", 4 }, { "death", 5 }, { "gore", 4 }, { "bossgrowl", 3 }, { "bossroar", 4 } };
    // mouth shapes: the three lowest resonances
    static readonly double[] UH = { 560, 980, 2350 }, AH = { 760, 1180, 2500 }, OO = { 340, 760, 2200 }, RR = { 460, 1120, 1600 }, EH = { 580, 1650, 2500 };
    class Band {   // one resonance
        double a, b, c, y1, y2;
        public void Tune(double f, double w) { double r = Math.Exp(-Math.PI * w / SR); b = 2 * r * Math.Cos(2 * Math.PI * f / SR); c = -r * r; a = (1 - r * r) * .5; }
        double x1, x2; public double Run(double x) { double y = a * (x - x2) + b * y1 + c * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }
    }
    class Look { public double len, f0, f1, f2, rough = .5, sub = .4, breath = .25, skip = .05, gurgle = 6, drive = 2, size = .86, attack = .12, fall = .35, wobble = .06; public double[] from, mid, to; }
    static double Mix(double a, double b, double t) => a + (b - a) * Math.Max(0, Math.Min(1, t));
    static double Smooth(double t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

    static double[] Throat(Look v, Random r) {
        int n = (int)(v.len * SR); var o = new double[n]; var m = new[] { new Band(), new Band(), new Band(), new Band() }; double N() => r.NextDouble() * 2 - 1;
        double ph = 0, was = 0, amp = 1, slow = 0, shake = 0, drift = 0, tilt = 0, hiss = 0, bub = 0, bubF = 0, bubP = 0, jit = 1; int cycle = 0; double w1 = r.NextDouble() * 6, w2 = r.NextDouble() * 6;
        for (int i = 0; i < n; i++) {
            double t = i / (double)SR, u = t / v.len;
            slow += (N() - slow) * .0016; drift += (N() - drift) * .0004; shake += (N() - shake) * .018;
            double f = (u < .4 ? Mix(v.f0, v.f1, Smooth(u / .4)) : Mix(v.f1, v.f2, Smooth((u - .4) / .6))) * (1 + v.wobble * Math.Sin(t * 27 + w1) * u + v.wobble * .8 * Math.Sin(t * 9.3 + w2) + drift * 2.5) * jit;
            ph += f / SR; if (ph >= 1) { ph -= 1; cycle++; jit = 1 + N() * .07 * v.rough; amp = (cycle % 2 == 0 ? 1 : 1 - v.sub) * (1 + N() * .35 * v.rough); if (r.NextDouble() < v.skip) amp *= .12; }
            double g = ph < .4 ? .5 * (1 - Math.Cos(Math.PI * ph / .4)) : ph < .54 ? Math.Cos(Math.PI * (ph - .4) / .28) : 0, d = (g - was) * SR / Math.Max(f, 20) * .16; was = g;
            double e = Smooth(t / v.attack) * Smooth((v.len - t) / (v.fall * v.len)) * (1 + slow * 6);
            double noise = N(); hiss += (noise - hiss) * .55;
            double x = d * amp * (1 + shake * 9 * v.rough) * (1 - v.breath) + hiss * v.breath * (.35 + .9 * g) * 1.1; tilt += (x - tilt) * .42;
            if (i % 32 == 0) for (int k = 0; k < 3; k++) { double c = u < .45 ? Mix(v.from[k], v.mid[k], Smooth(u / .45)) : Mix(v.mid[k], v.to[k], Smooth((u - .45) / .55)); m[k].Tune(c * v.size * (1 + slow), (70 + 45 * k) * (1 + v.rough * .8)); }
            if (i == 0) m[3].Tune(3300 * v.size, 320);
            double y = m[0].Run(tilt) * 3.1 + m[1].Run(tilt) * 2.5 + m[2].Run(tilt) * 1.5 + m[3].Run(tilt) * .8 + tilt * .05;
            if (r.NextDouble() < v.gurgle / SR) { bub = .5 + r.NextDouble() * .5; bubF = 220 + r.NextDouble() * 420; bubP = 0; }   // spit and blood in the throat
            if (bub > .001) { bubP += bubF / SR; bubF *= 1.0011; bub *= .9975; y += Math.Sin(2 * Math.PI * bubP) * bub * .22; y *= 1 - bub * .45; }
            o[i] = Math.Tanh(y * e * v.drive * 1.6);
        }
        return o;
    }
    static double[] Wet(double len, double low, double wet, Random r) {   // flesh: a thump, then tearing and dripping
        int n = (int)(len * SR); var o = new double[n]; double N() => r.NextDouble() * 2 - 1; var a = new Band(); var b = new Band(); double lp = 0, ph = 0; var hits = new List<double[]>();
        for (double t = .004; t < len * .7; t += .012 + r.NextDouble() * .05 * (1 + t * 6)) hits.Add(new[] { t, (.35 + r.NextDouble() * .65) * Math.Exp(-t * 6), 60 + r.NextDouble() * 160 });
        for (int i = 0; i < n; i++) {
            double t = i / (double)SR, e = 0; foreach (var h in hits) if (t >= h[0]) e += h[1] * Math.Exp(-(t - h[0]) * h[2]) * Math.Min(1, (t - h[0]) * 900);
            if (i % 32 == 0) { a.Tune(520 + 420 * Math.Sin(t * 31) * Math.Exp(-t * 3), 260); b.Tune(1500 + 700 * Math.Sin(t * 47 + 1), 600); }
            double x = N() * e; lp += (x - lp) * .25; ph += low * Math.Exp(-t * 9) / SR + 24.0 / SR;
            o[i] = Math.Tanh((a.Run(lp) * 5 * wet + b.Run(x) * 1.5 * wet + lp * .7 + Math.Sin(2 * Math.PI * ph) * Math.Exp(-t * 22) * .9) * 1.3) * Smooth((len - t) / .06);
        }
        return o;
    }
    static double[] Crunch(double len, Random r) {   // teeth
        var o = new double[(int)(len * SR)]; var b = new Band(); b.Tune(1900 + r.NextDouble() * 500, 500); int k = 5 + r.Next(4); var at = new double[k]; for (int i = 0; i < k; i++) at[i] = .01 + i * .022 + r.NextDouble() * .015;
        for (int i = 0; i < o.Length; i++) { double t = i / (double)SR, e = 0; foreach (var a in at) if (t >= a) e += Math.Exp(-(t - a) * 320); o[i] = Math.Tanh(b.Run((r.NextDouble() * 2 - 1) * e) * 5); }
        return o;
    }
    static double[] Add(double[] a, double[] b, double g, double at = 0) { int s = (int)(at * SR); var o = new double[Math.Max(a.Length, b.Length + s)]; for (int i = 0; i < a.Length; i++) o[i] += a[i]; for (int i = 0; i < b.Length; i++) o[i + s] += b[i] * g; return o; }
    public static float[] Make(string kind, int k) {
        var r = new Random(kind.Length * 977 + kind[0] * 31 + kind[1] * 7 + k * 101); double R(double a, double b) => a + r.NextDouble() * (b - a); double[] o;
        switch (kind) {
            case "moan": { double f = 68 + k * 9; var end = k % 3 == 0 ? OO : k % 3 == 1 ? RR : UH; o = Throat(new Look { len = R(1.5, 2.6), f0 = f * .92, f1 = f * R(1.12, 1.38), f2 = f * .78, rough = R(.45, .8), sub = R(.3, .6), breath = R(.2, .42), skip = .06, gurgle = R(3, 10), from = OO, mid = k % 2 == 0 ? AH : UH, to = end, attack = .28, fall = .5, size = R(.8, .92), drive = 1.6 }, r); break; }
            case "rasp": { double f = 118 + k * 17; o = Throat(new Look { len = R(.7, 1.2), f0 = f, f1 = f * 1.3, f2 = f * .9, rough = .95, sub = .55, breath = .55, skip = .16, gurgle = 9, from = EH, mid = AH, to = UH, attack = .07, fall = .5, size = .95, drive = 2.2 }, r); break; }
            case "brute": { double f = 44 + k * 6; o = Throat(new Look { len = R(1.3, 2), f0 = f, f1 = f * 1.25, f2 = f * .8, rough = .8, sub = .55, breath = .22, skip = .04, gurgle = 7, from = OO, mid = UH, to = OO, attack = .16, fall = .5, size = .68, drive = 2.6 }, r); break; }
            case "alert": { double f = 84 + k * 11; o = Throat(new Look { len = R(1, 1.5), f0 = f * .8, f1 = f * 1.9, f2 = f * 1.25, rough = .85, sub = .5, breath = .3, skip = .05, gurgle = 5, from = RR, mid = AH, to = EH, attack = .1, fall = .35, size = .88, drive = 3.2 }, r); break; }
            case "shriek": { double f = 190 + k * 36; o = Throat(new Look { len = R(.8, 1.15), f0 = f, f1 = f * 2, f2 = f * 1.3, rough = 1, sub = .5, breath = .45, skip = .07, gurgle = 3, from = EH, mid = AH, to = EH, attack = .05, fall = .4, size = 1.02, drive = 3.4, wobble = .09 }, r); break; }
            case "snarl": { double f = 92 + k * 15; o = Throat(new Look { len = R(.42, .7), f0 = f * 1.1, f1 = f * 1.6, f2 = f, rough = 1, sub = .65, breath = .38, skip = .08, gurgle = 14, from = RR, mid = EH, to = AH, attack = .03, fall = .4, size = .9, drive = 3.8 }, r); break; }
            case "bite": o = Add(Crunch(.3, r), Wet(.45, 90, 1.2, r), .9, .02); break;
            case "pain": { double f = 105 + k * 18; o = Throat(new Look { len = R(.3, .5), f0 = f * 1.5, f1 = f * 1.2, f2 = f * .8, rough = .9, sub = .5, breath = .35, skip = .08, gurgle = 10, from = AH, mid = UH, to = OO, attack = .012, fall = .6, size = .9, drive = 2.8 }, r); break; }
            case "death": { double f = 104 + k * 10; o = Throat(new Look { len = R(1.1, 1.7), f0 = f * 1.45, f1 = f * .95, f2 = f * .42, rough = 1, sub = .6, breath = .4, skip = .2, gurgle = 30, from = AH, mid = UH, to = OO, attack = .02, fall = .65, size = .88, drive = 2.4 }, r); break; }
            case "gore": o = Wet(R(.35, .55), R(70, 120), 1.3, r); break;
            case "bossgrowl": { double f = 34 + k * 4; var L = new Look { len = R(2, 2.8), f0 = f, f1 = f * 1.3, f2 = f * .9, rough = .9, sub = .6, breath = .25, skip = .03, gurgle = 9, from = OO, mid = RR, to = OO, attack = .25, fall = .4, size = .56, drive = 3 }; o = Throat(L, r); L.f0 *= 1.98; L.f1 *= 2.03; L.f2 *= 1.95; L.size = .66; o = Add(o, Throat(L, r), .45); break; }
            default: { double f = 46 + k * 6; var L = new Look { len = R(2, 2.7), f0 = f, f1 = f * 1.9, f2 = f * .8, rough = 1, sub = .55, breath = .32, skip = .03, gurgle = 7, from = OO, mid = AH, to = UH, attack = .1, fall = .5, size = .6, drive = 4 }; o = Throat(L, r); L.f0 *= 2.02; L.f1 *= 2.1; L.f2 *= 1.9; L.size = .74; L.breath = .5; o = Add(o, Throat(L, r), .6, .03); break; }   // bossroar: two throats at once
        }
        // a little of the room, no deep rumble speakers can't play, then the same loudness for all
        double hp = 0, prev = 0, sum = 0; var w = new double[o.Length + SR / 12]; int d1 = SR * 23 / 1000, d2 = SR * 37 / 1000;
        for (int i = 0; i < w.Length; i++) { double x = i < o.Length ? o[i] : 0; hp = .992 * (hp + x - prev); prev = x; w[i] = hp + (i >= d1 ? w[i - d1] * .13 : 0) + (i >= d2 ? w[i - d2] * .1 : 0); sum += w[i] * w[i]; }
        double gain = .2 / Math.Sqrt(sum / w.Length + 1e-9); var q = new float[w.Length]; for (int i = 0; i < q.Length; i++) q[i] = (float)(Math.Tanh(w[i] * gain * 1.1) * .95 * Math.Min(1, (q.Length - i) / 600.0)); return q;
    }
}
