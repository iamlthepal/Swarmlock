using System.Collections.Generic; using System.Linq; using UnityEngine;
// Test tool (-measure): how even the frames and the movement are.
public class Smooth {
    readonly List<float> ft = new List<float>(), cpu = new List<float>(); readonly List<string> spikes = new List<string>(); float time; int focus, lastSnap, lastZ, gc = -1, gc0; Vector3 me; float meV; bool any; int zN, zJ; double meD, meS, zD, zS; readonly Dictionary<int, (Vector3 p, float v)> z0 = new Dictionary<int, (Vector3, float)>();
    public void Frame(float dt, int snap, int nz, float cost, Vector3 at, Dictionary<int, Body> zs) {
        time += dt; int g = System.GC.CollectionCount(0); if (gc < 0) gc = gc0 = g; if (time < 3) { me = at; gc = gc0 = g; lastSnap = snap; lastZ = nz; return; }
        ft.Add(dt * 1000); if (Application.isFocused) focus++; cpu.Add(cost * 1000); if (dt > .012f && spikes.Count < 40) spikes.Add($"{time:0.0}s {dt * 1000:0.0}ms script={cost * 1000:0.0} snaps+{snap - lastSnap} zombies+{nz - lastZ} gc+{g - gc}"); gc = g; lastSnap = snap; lastZ = nz;
        float v = (at - me).magnitude / dt; me = at; if (any && v < 30) { meD += Mathf.Abs(v - meV); meS += v; } meV = v; any = true;
        foreach (var k in zs) { var p = k.Value.pos; if (z0.TryGetValue(k.Key, out var o)) { float q = (p - o.p).magnitude / dt; if (q < 30 && Mathf.Min(q, o.v) > .3f) { zN++; if (Mathf.Abs(q - o.v) > .5f) zJ++; zD += Mathf.Abs(q - o.v); zS += q; } z0[k.Key] = (p, q); } else z0[k.Key] = (p, 0); }
    }
    int nOwn, nPull, runFlips; float worstPull, total, off; bool wasRun; readonly Queue<(float t, Vector3 v)> win = new Queue<(float, Vector3)>();
    // How hard the server's corrections pull on your own player.
    public void Own(Predict p, float speed, float dt) {
        nOwn++; var f = p.fixedBy; p.fixedBy = Vector3.zero; total += f.magnitude; if (f.magnitude / dt > 1.2f) nPull++; win.Enqueue((time, f)); while (win.Peek().t < time - .1f) win.Dequeue(); var sum = Vector3.zero; foreach (var q in win) sum += q.v; worstPull = Mathf.Max(worstPull, sum.magnitude); off = Mathf.Max(off, p.gap);
        bool r = speed > 6.2f; if (r != wasRun) runFlips++; wasRun = r;
    }
    public void OwnReport(Predict p) => Debug.Log($"OWN frames={nOwn} visible pulls={100f * nPull / Mathf.Max(nOwn, 1):0.0}% worst in 0.1s={worstPull * 100:0}cm total={total:0.0}m hard jumps={p.snaps} biggest gap to server={off * 100:0}cm run-pose switches={runFlips}");
    public void Report() { var s = ft.OrderBy(x => x).ToList(); var c = cpu.OrderBy(x => x).ToList(); if (s.Count < 10) return; float P(List<float> l, float q) => l[(int)((l.Count - 1) * q)];
        Debug.Log($"SMOOTH focusedFrames={focus} vsync={QualitySettings.vSyncCount} target={Application.targetFrameRate} hz={Screen.currentResolution.refreshRateRatio.value:0} frames={s.Count} median={P(s, .5f):0.00}ms p99={P(s, .99f):0.00} p99.9={P(s, .999f):0.00} max={s.Last():0.0} | script median={P(c, .5f):0.00} p99={P(c, .99f):0.00} max={c.Last():0.0} | gc={gc - gc0} | speed wobble me={meD / System.Math.Max(meS, 1e-6) * 100:0.0}% zombies={zD / System.Math.Max(zS, 1e-6) * 100:0.0}% (moving only; sudden speed changes in {100f * zJ / Mathf.Max(zN, 1):0.0}% of {zN})"); foreach (var x in spikes) Debug.Log("SPIKE " + x); }
}
