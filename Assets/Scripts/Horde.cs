using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using UnityEngine;
// What the zombies sound like right now: who moans, who noticed you, who bites and who dies.
// Each voice stays with its zombie, gets louder and clearer as it comes closer, and never cuts off a gunshot.
public class Horde {
    class Mouth { public AudioSource s; public AudioLowPassFilter low; public Body b; public int id, rank; public float y = 1.5f; }
    class Zed { public float next, spoke = -9, hurt = -9; public bool mad; }
    readonly Mouth[] mouths = new Mouth[16]; readonly Dictionary<int, Zed> all = new Dictionary<int, Zed>(); readonly Dictionary<string, AudioClip[]> clips = new Dictionary<string, AudioClip[]>(); readonly Dictionary<string, int> last = new Dictionary<string, int>();
    Task<Dictionary<string, float[][]>> making; float calm, ambT; public readonly Dictionary<string, int> heard = new Dictionary<string, int>();
    const float FAR = 36;
    public Horde(Transform root) {
        making = Task.Run(() => ZombieVoice.Kinds.ToDictionary(k => k.Key, k => Enumerable.Range(0, k.Value).Select(i => ZombieVoice.Make(k.Key, i)).ToArray()));
        var near = new AnimationCurve(new Keyframe(0, 1), new Keyframe(.05f, 1), new Keyframe(.14f, .62f), new Keyframe(.3f, .3f), new Keyframe(.6f, .1f), new Keyframe(1, 0)); for (int i = 0; i < near.length; i++) near.SmoothTangents(i, 0);
        for (int i = 0; i < mouths.Length; i++) { var g = new GameObject("zombie voice"); g.transform.SetParent(root); var s = g.AddComponent<AudioSource>(); s.playOnAwake = false; s.spatialBlend = .95f; s.dopplerLevel = 0; s.spread = 40; s.maxDistance = FAR; s.rolloffMode = AudioRolloffMode.Custom; s.SetCustomCurve(AudioSourceCurveType.CustomRolloff, near); mouths[i] = new Mouth { s = s, low = g.AddComponent<AudioLowPassFilter>() }; }
    }
    bool Ready() {
        if (making == null) return true; if (!making.IsCompleted) return false; var t = making; making = null; if (t.IsFaulted) { Debug.LogException(t.Exception); return true; }
        foreach (var k in t.Result) clips[k.Key] = k.Value.Select((q, i) => { var c = AudioClip.Create(k.Key + i, q.Length, 1, ZombieVoice.SR, false); c.SetData(q, 0); return c; }).ToArray(); return true;
    }
    Zed Of(int id) { if (!all.TryGetValue(id, out var z)) all[id] = z = new Zed { next = Time.time + Random.Range(.5f, 7) }; return z; }
    // rank: a more important sound may take over the voice of a less important one
    bool Say(string kind, int id, Body b, Vector3 at, float vol, int rank, Vector3 ear, float pitch = 1) {
        if (!Ready() || !clips.TryGetValue(kind, out var set)) return false; if (b != null) at = b.pos; float away = (at - ear).magnitude; if (away > FAR) return false;
        Mouth m = id == 0 ? null : mouths.FirstOrDefault(q => q.s.isPlaying && q.id == id); if (m != null && m.rank > rank) return false;   // one mouth each
        if (m == null) m = mouths.FirstOrDefault(q => !q.s.isPlaying); if (m == null) m = mouths.Where(q => q.rank < rank).OrderByDescending(q => (q.s.transform.position - ear).sqrMagnitude).FirstOrDefault(); if (m == null) return false;
        last.TryGetValue(kind, out int was); int n = Random.Range(0, set.Length); if (n == was && set.Length > 1) n = (n + 1) % set.Length; last[kind] = n;
        m.s.Stop(); m.b = b; m.id = id; m.rank = rank; m.y = b != null && (b.hurtFlags & 4) != 0 ? .3f : 1.5f; m.s.clip = set[n]; m.s.volume = vol; m.s.pitch = pitch * Random.Range(.93f, 1.07f) * (id == 0 ? 1 : .95f + id % 11 * .01f); Place(m, at, ear); m.s.Play(); heard.TryGetValue(kind, out int h); heard[kind] = h + 1; return true;
    }
    void Place(Mouth m, Vector3 at, Vector3 ear) { at.y = m.y; m.s.transform.position = at; m.low.cutoffFrequency = Mathf.Lerp(11000, 1100, Mathf.Sqrt(Mathf.Clamp01(((at - ear).magnitude - 3) / 30))); }
    public void Tick(Dictionary<int, Body> zs, Dictionary<int, int> type, HashSet<int> mad, Vector3 ear) {
        if (!Ready()) return; float now = Time.time; calm -= Time.deltaTime;
        foreach (var m in mouths) if (m.s.isPlaying) { if (m.b != null && m.b.root && zs.ContainsKey(m.id)) Place(m, m.b.pos, ear); }
        int busy = mouths.Count(q => q.s.isPlaying && q.rank == 0); ambT -= Time.deltaTime;
        foreach (var k in zs) {
            var z = Of(k.Key); int ty = type.TryGetValue(k.Key, out int q) ? q : 0; bool angry = mad.Contains(k.Key); float d = (k.Value.pos - ear).magnitude;
            if (angry && !z.mad) { z.mad = true; if (calm <= 0 && d < 24 && now - z.spoke > 1 && Say(ty == 3 ? "bossroar" : ty == 1 ? "shriek" : ty == 2 ? "brute" : "alert", k.Key, k.Value, default, ty == 3 ? 1 : .85f, 2, ear)) { calm = Random.Range(.35f, .9f); z.spoke = now; z.next = now + Random.Range(2.5f, 6); } }
            z.mad = angry; if (now < z.next) continue;
            z.next = now + (ty == 1 ? Random.Range(1.8f, 4.5f) : Random.Range(3.5f, 9)) * (angry ? .75f : 1.2f); if (d > 30 || busy >= 7 || ambT > 0) continue;
            bool close = angry && d < 3.2f && ty < 3; if (Say(close ? "snarl" : ty == 3 ? "bossgrowl" : ty == 2 ? "brute" : ty == 1 ? "rasp" : "moan", k.Key, k.Value, default, close ? .9f : ty == 3 ? 1 : .7f, close ? 1 : 0, ear)) { busy++; z.spoke = now; ambT = Random.Range(.12f, .5f); }
        }
        if (all.Count > zs.Count + 60) foreach (var id in all.Keys.Where(i => !zs.ContainsKey(i)).ToList()) all.Remove(id);
    }
    public void Bite(int id, Body b, Vector3 at, Vector3 ear) { Say("bite", 0, null, at, .8f, 3, ear); if (b != null) Say("snarl", id, b, at, 1, 3, ear); }
    public void Hit(int id, Body b, int ty, Vector3 ear) { var z = Of(id); if (ty == 3 || Time.time - z.hurt < .9f || Random.value > .4f) return; z.hurt = Time.time; Say("pain", id, b, default, .7f, 2, ear, ty == 1 ? 1.25f : ty == 2 ? .72f : 1); }
    public void Die(int id, int ty, bool head, Vector3 at, Vector3 ear) {
        foreach (var m in mouths) if (m.id == id && m.s.isPlaying) m.s.Stop(); all.Remove(id); Say("gore", 0, null, at, head ? .95f : .6f, 2, ear);
        if (ty == 3) Say("bossroar", 0, null, at, 1, 4, ear, .72f); else if (!head) Say("death", 0, null, at, .8f, 2, ear, ty == 1 ? 1.22f : ty == 2 ? .7f : 1);   // no head, no voice
    }
    public void Roar(int id, Body b, Vector3 at, Vector3 ear) => Say("bossroar", id, b, at, 1, 4, ear);
}
