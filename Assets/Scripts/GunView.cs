using System.Collections.Generic; using UnityEngine;
// A gun model with its moving parts: slides, bolts, pump, cylinder, spinning barrels.
public class GunView {
    static J info; public static J Info(string model) { if (info == null) info = J.Parse(Resources.Load<TextAsset>("guns").text); return info[model]; }
    static Vector3 V(J a) => new Vector3(a[0].F, a[1].F, a[2].F);
    public readonly Transform root; public readonly string model; public readonly Vector3 muzzle, fore; public readonly bool pistol; readonly Dictionary<string, (Transform t, Vector3 p)> parts = new Dictionary<string, (Transform, Vector3)>(); float since = 9, spin, turn, turnTo; int shots; readonly Vector3 magAt; readonly bool hasMag; public System.Action<string> say; float rel = -1, relT = 1, relAt; int cue;
    public GunView(string model, Transform parent, Vector3 at) { this.model = model; root = World.Spawn("gun_" + model, parent, at).transform; var i = Info(model); muzzle = V(i["muzzle"]); fore = V(i["fore"]); pistol = i["how"].S == "pistol"; foreach (var t in root.GetComponentsInChildren<Transform>()) if (t != root) parts[t.name] = (t, t.localPosition); if (parts.TryGetValue("Mag", out var mg)) { hasMag = true; magAt = root.InverseTransformPoint(mg.t.GetComponent<MeshRenderer>().bounds.center); } else magAt = model == "shotgun" ? new Vector3(0, -.01f, .075f) : model == "launcher" ? new Vector3(0, 0, .125f) : model == "magnum" ? new Vector3(-.03f, .03f, .036f) : fore; }
    // ----- reloading: u runs from 0 to 1 -----
    public void Reload(float T) { rel = 0; relT = T; relAt = Time.time; cue = 0; } public void Cancel() { if (rel >= 0 && Time.time - relAt > .35f) rel = -1; } public bool Reloading => rel >= 0; float U => rel < 0 ? 0 : rel / relT;
    static float S(float a, float b, float u) => Mathf.SmoothStep(0, 1, Mathf.InverseLerp(a, b, u)); int Loads => model == "shotgun" ? 5 : model == "launcher" ? 3 : 2;
    public float Tilt => rel < 0 ? 0 : S(0, .12f, U) * (1 - S(.86f, 1, U)); float Rack => rel < 0 ? 0 : Mathf.Sin(S(.80f, .93f, U) * Mathf.PI); float Loading => Mathf.InverseLerp(.16f, .78f, U) * Loads;
    Vector3 MagOff { get { float u = U; var way = model == "tesla" ? new Vector3(-1, .2f, 0) : Vector3.down; if (rel < 0 || u < .15f || u > .70f) return Vector3.zero; if (u < .40f) { float q = Mathf.InverseLerp(.15f, .40f, u); return way * q * q * .55f + Vector3.back * q * .06f; } return (way * .34f + Vector3.back * .08f) * (1 - S(.48f, .70f, u)); } }
    // Where the left hand is during a reload: off the grip, down with the old magazine, back up with the new one.
    public Vector3 Hand { get {
        float u = U; if (rel < 0) return fore; var grip = magAt + (model == "tesla" ? new Vector3(-.045f, -.03f, 0) : Vector3.down * .055f); if (hasMag) { var down = magAt + (model == "tesla" ? new Vector3(-.36f, -.16f, 0) : new Vector3(-.05f, -.40f, -.14f)); if (u < .15f) return Vector3.Lerp(fore, grip, S(0, .15f, u)); if (u < .36f) return Vector3.Lerp(grip, down, S(.15f, .36f, u)); if (u < .48f) return down; if (u < .74f) return Vector3.Lerp(down, grip, S(.48f, .70f, u)); return Vector3.Lerp(grip, fore, S(.74f, .88f, u)); }
        var pocket = magAt + new Vector3(-.07f, -.26f, -.14f); if (u < .16f) return Vector3.Lerp(fore, pocket, S(0, .16f, u)); if (u < .78f) { float c = Mathf.Repeat(Loading, 1); return Vector3.Lerp(pocket, magAt + Vector3.down * .045f, Mathf.Sin(S(0, 1, c) * Mathf.PI)); } return Vector3.Lerp(pocket, fore, S(.78f, .88f, u)); } }
    void Cues() { float u = U; if (hasMag) { if (cue == 0 && u > .15f) { cue = 1; say?.Invoke("magout"); } if (cue == 1 && u > .69f) { cue = 2; say?.Invoke("magin"); } } else if (u < .78f && Loading > cue + .5f) { cue++; turnTo += model == "shotgun" ? 0 : 60; say?.Invoke("shell"); } if (cue < 90 && u > .82f) { cue = 99; say?.Invoke("rack"); } }
    public Vector3 Muzzle => root.TransformPoint(muzzle); public Vector3 Port => root.TransformPoint(.02f, .05f, .06f);
    public float Pump { get { if (model != "shotgun") return 0; float t = Mathf.Clamp01((since - .16f) / .42f); return -.085f * Mathf.Max(Mathf.Sin(Mathf.SmoothStep(0, 1, t) * Mathf.PI), Rack); } }
    public void Fire() { since = 0; shots++; if (model == "minigun") spin = 1500; turnTo += 60; }
    bool P(string n, out Transform t, out Vector3 p) { if (parts.TryGetValue(n, out var v)) { t = v.t; p = v.p; return true; } t = null; p = default; return false; }
    public void Tick(float dt) {
        since += dt; float back = since < .03f ? since / .03f : Mathf.Clamp01(1 - (since - .03f) / .07f); Transform t; Vector3 p; if (rel >= 0) { rel += dt; Cues(); if (rel >= relT) rel = -1; } back = Mathf.Max(back, Rack);
        if (P("Mag", out t, out p)) { t.localPosition = p + MagOff; bool on = rel < 0 || U < .40f || U > .48f; if (t.gameObject.activeSelf != on) t.gameObject.SetActive(on); }
        if (P("Slide", out t, out p)) t.localPosition = p + Vector3.back * .034f * back; if (P("Bolt", out t, out p)) { if (model == "crossbow") t.gameObject.SetActive(since > .55f); else t.localPosition = p + Vector3.back * (model == "rifle" ? .06f : .042f) * back; }
        if (P("Pump", out t, out p)) t.localPosition = p + Vector3.forward * Pump; if (P("Trigger", out t, out p)) t.localRotation = Quaternion.Euler(since < .1f ? 16 : 0, 0, 0); if (P("Hammer", out t, out p)) t.localRotation = Quaternion.Euler(since < .05f ? 34 : 0, 0, 0);
        turn = Mathf.MoveTowards(turn, turnTo, dt * 420); if (P("Cylinder", out t, out p)) { t.localRotation = Quaternion.Euler(0, 0, turn); if (model == "magnum") t.localPosition = p + new Vector3(-.036f, -.006f, 0) * (rel < 0 ? 0 : S(.08f, .16f, U) * (1 - S(.80f, .88f, U))); }
        if (P("Barrels", out t, out p)) { spin = Mathf.MoveTowards(spin, 0, dt * 1100); t.Rotate(0, 0, spin * dt, Space.Self); }
        if (P("String", out t, out p)) { float s = since < .04f ? 1 - since / .04f : since < .35f ? 0 : Mathf.SmoothStep(0, 1, (since - .35f) / .25f); t.localPosition = p + Vector3.forward * .207f * (1 - s); t.localScale = new Vector3(1, 1, Mathf.Max(s, .02f)); }
        if (P("Coil", out t, out p)) t.localScale = Vector3.one * (1 + .18f * Mathf.Sin(Time.time * 23) + (since < .15f ? .8f : 0));
    }
}
