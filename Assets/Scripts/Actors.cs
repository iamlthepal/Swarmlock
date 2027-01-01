using System.Collections.Generic; using UnityEngine;
// A walking body made from the Blender parts. It moves smoothly between server updates.
public class Body {
    float air;   // 0 to 1: jumping or falling
    public Transform root, upper, lower, legL, legR, shinL, shinR, armL, armR, head; public Vector3 pos, target; public float yaw, yawT, moveYaw, speed, phase, fall, seen; public bool down; readonly bool zombie; Quaternion armL0, armR0; Vector3 vel; float seed;
    public GameObject go; public Vector3 Moving => vel;
    public Body(string model, Transform parent, Vector3 at, float yaw, bool zombie, float scale) {
        go = new GameObject(model); root = go.transform; root.SetParent(parent); this.zombie = zombie; seed = Random.value * 10;
        var m = World.Spawn(model, root, Vector3.zero); upper = new GameObject("upper").transform; upper.SetParent(root, false); upper.localPosition = new Vector3(0, .92f, 0); lower = new GameObject("lower").transform; lower.SetParent(root, false);
        var kids = new List<Transform>(); foreach (Transform t in m.transform) kids.Add(t);
        foreach (var t in kids) { if (t.name.StartsWith("Shin")) continue; bool leg = t.name.StartsWith("Leg"); t.SetParent(leg ? lower : upper, true); switch (t.name) { case "LegL": legL = t; break; case "LegR": legR = t; break; case "ArmL": armL = t; break; case "ArmR": armR = t; break; case "Head": head = t; break; } }
        foreach (var t in kids) if (t.name == "ShinL") { shinL = t; t.SetParent(legL, true); } else if (t.name == "ShinR") { shinR = t; t.SetParent(legR, true); }
        Measure(); Object.Destroy(m); pos = target = at; this.yaw = yawT = moveYaw = yaw; root.localScale = Vector3.one * scale; root.SetPositionAndRotation(at, Quaternion.identity);
    }
    // The box around each part, for aiming at it and for its ragdoll. part: 0 body, 1 head, 2 arm, 3 leg.
    public readonly List<(Transform t, Bounds b, int part)> boxes = new List<(Transform, Bounds, int)>();
    void Measure() {
        void Box(Transform t, int part, System.Func<Transform, bool> own) { bool any = false; Bounds b = default; foreach (var mf in t.GetComponentsInChildren<MeshFilter>()) { if (!own(mf.transform)) continue; var mb = mf.sharedMesh.bounds; for (int i = 0; i < 8; i++) { var p = t.InverseTransformPoint(mf.transform.TransformPoint(mb.center + Vector3.Scale(mb.extents, new Vector3((i & 1) * 2 - 1, (i >> 1 & 1) * 2 - 1, (i >> 2 & 1) * 2 - 1)))); if (any) b.Encapsulate(p); else { b = new Bounds(p, Vector3.zero); any = true; } } } if (any) boxes.Add((t, b, part)); }
        bool Limb(Transform x) { for (var q = x; q && q != root; q = q.parent) if (q == head || q == armL || q == armR) return true; return false; }
        Box(upper, 0, x => !Limb(x)); if (head) Box(head, 1, x => true); if (armL) Box(armL, 2, x => true); if (armR) Box(armR, 2, x => true); if (legL) Box(legL, 3, x => true); if (legR) Box(legR, 3, x => true);
    }
    // Which part a line of sight points at, or -1: of the parts it crosses, the one it passes closest to the middle of.
    public int Pick(Ray r, float pad, out float dist) {
        dist = 1e9f; int hit = -1; float best = 1e9f; foreach (var x in boxes) { if (!x.t.gameObject.activeSelf) continue; var o = x.t.InverseTransformPoint(r.origin); var v = x.t.InverseTransformVector(r.direction); float k = v.magnitude; var b = x.b; b.Expand(2 * pad * k); if (!b.IntersectRay(new Ray(o, v), out float d)) continue; dist = Mathf.Min(dist, d / k); var e = x.b.extents; float off = Vector3.Cross(v / k, x.b.center - o).magnitude / ((e.x + e.y + e.z) / 3); if (off < best) { best = off; hit = x.part; } } return hit;
    }
    public Vector3 Mid(int part, int id = 0) { foreach (var x in boxes) if (x.part == part && x.t.gameObject.activeSelf) return x.t.TransformPoint(x.b.center); return pos + Vector3.up * 1.1f; }
    // Shot limbs: 1 left arm gone, 2 right arm gone, 4 crawling.
    public int hurtFlags; float crawl, flinch; int flinchAt; public void Hurt(int f) { hurtFlags = f; if (armL && (f & 3) == 1) armL.gameObject.SetActive(false); if (armR && (f & 3) == 2) armR.gameObject.SetActive(false); } public void Flinch(int part) { flinch = 1; flinchAt = part; }
    // Movement is played back a moment late, along the server's own evenly spaced steps, so it stays steady however the updates arrive.
    readonly List<(int n, Vector3 p)> path = new List<(int, Vector3)>(); Vector3 last; bool hasLast, backing; float hip; public static bool OldMotion;
    public void Set(Vector3 t, float y, int n = -1) { if ((t - target).sqrMagnitude > 16) { pos = last = t; path.Clear(); } target = t; yawT = y; if (n >= 0) { path.Add((n, t)); if (path.Count > 12) path.RemoveAt(0); } }
    public bool carried; public float carryYaw; public Vector3 carryAt; float lift;   // over a teammate's shoulder
    public void Follow(float clock) {
        if (OldMotion || path.Count == 0) return; int n = Mathf.FloorToInt(clock + .5f); while (path.Count > 1 && path[1].n < n) path.RemoveAt(0);
        // a curve through three steps, which also evens out the server's rounding to whole pixels
        Vector3 At(int k) { var r = path[0].p; foreach (var q in path) { if (q.n > k) break; r = q.p; } return r; } float u = clock + .5f - n; pos = At(n - 1) * (.5f * (1 - u) * (1 - u)) + At(n) * (.5f + u * (1 - u)) + At(n + 1) * (.5f * u * u);
    }
    public void Tick(float dt, float follow = 14) {
        if (OldMotion) pos = Vector3.Lerp(pos, target, 1 - Mathf.Exp(-follow * dt)); if (!hasLast || (pos - last).sqrMagnitude > 16) { last = pos; hasLast = true; } var v = dt > 0 ? (pos - last) / dt : Vector3.zero; air = Mathf.MoveTowards(air, Mathf.Abs(v.y) > .8f && !down && !carried ? 1 : 0, dt * 7); v.y = 0; last = pos; vel = Vector3.Lerp(vel, v, 1 - Mathf.Exp(-10 * dt)); speed = vel.magnitude; yaw = Mathf.LerpAngle(yaw, yawT, 1 - Mathf.Exp(-(zombie ? 9 : 25) * dt));
        float want = 0; if (speed > .3f) { float d = Mathf.DeltaAngle(yaw, Mathf.Atan2(vel.x, vel.z) * Mathf.Rad2Deg); if (Mathf.Abs(d) > (backing ? 80 : 105)) { d = Mathf.DeltaAngle(180, d); backing = true; } else backing = false; want = Mathf.Clamp(d, -70, 70); }
        hip = Mathf.Lerp(hip, want, 1 - Mathf.Exp(-14 * dt)); moveYaw = yaw + hip; float back = backing ? -1 : 1;   // the legs turn round instead of snapping
        phase += speed * dt * (zombie ? 2.6f : 2.1f) * back / root.localScale.y; float amp = Mathf.Clamp01(speed / 2.5f), sw = Mathf.Sin(phase) * 38 * amp;
        fall = Mathf.MoveTowards(fall, down ? 1 : 0, dt * 3); crawl = Mathf.MoveTowards(crawl, (hurtFlags & 4) != 0 ? 1 : 0, dt * 2.5f); flinch = Mathf.MoveTowards(flinch, 0, dt * 6); root.position = pos + Vector3.up * (.18f * fall + .2f * crawl) - Quaternion.Euler(0, yaw, 0) * Vector3.forward * (.75f * crawl); root.rotation = Quaternion.Euler(-82 * fall + 78 * crawl, yaw, 0); lift = Mathf.MoveTowards(lift, carried ? 1 : 0, dt * 4); if (lift > 0) { root.rotation = Quaternion.Slerp(root.rotation, Quaternion.Euler(0, carryYaw + 180, 0), lift); root.position = Vector3.Lerp(root.position, carryAt + Quaternion.Euler(0, carryYaw, 0) * new Vector3(.2f, 0, .16f) + Vector3.up * .56f, lift); sw *= 1 - lift; } sw *= 1 - .75f * crawl;
        lower.localRotation = Quaternion.Euler(0, moveYaw - yaw, 0); if (legL) legL.localRotation = Quaternion.Euler(sw, 0, 0); if (legR) legR.localRotation = Quaternion.Euler(-sw, 0, 0);
        float lift2 = Mathf.Cos(phase) * back * amp * (1 - crawl) * (1 - fall) * (1 - lift), knee = zombie ? 34 : 58, rest = zombie ? 7 : 4;   // the knee bends while its foot swings forward
        if (shinL) shinL.localRotation = Quaternion.Euler(rest + knee * Mathf.Max(0, -lift2), 0, 0); if (shinR) shinR.localRotation = Quaternion.Euler(rest + knee * Mathf.Max(0, lift2), 0, 0);
        if (air > 0 && !zombie) { if (legL) legL.localRotation = Quaternion.Slerp(legL.localRotation, Quaternion.Euler(-42, 0, 0), air); if (legR) legR.localRotation = Quaternion.Slerp(legR.localRotation, Quaternion.Euler(-8, 0, 0), air); if (shinL) shinL.localRotation = Quaternion.Slerp(shinL.localRotation, Quaternion.Euler(62, 0, 0), air); if (shinR) shinR.localRotation = Quaternion.Slerp(shinR.localRotation, Quaternion.Euler(48, 0, 0), air); }   // knees up
        float t = Time.time + seed, bob = Mathf.Abs(Mathf.Cos(phase)) * .05f * amp; upper.localPosition = new Vector3(0, .92f + bob - .03f * amp, 0);
        if (zombie) { upper.localRotation = Quaternion.Euler(6 + Mathf.Sin(t * 1.7f) * 4, Mathf.Sin(phase) * 9 * amp, Mathf.Sin(t * 1.3f) * 5 + Mathf.Sin(phase) * 4 * amp); if (armL) armL.localRotation = Quaternion.Euler(Mathf.Sin(t * 2.3f) * 12, -6, 0); if (armR) armR.localRotation = Quaternion.Euler(Mathf.Sin(t * 2.3f + 2) * 14, 6, 0); if (head) head.localRotation = Quaternion.Euler(Mathf.Sin(t * 1.1f) * 8, Mathf.Sin(t * .8f) * 14, Mathf.Sin(t * 1.9f) * 10); }
        else upper.localRotation = Quaternion.Euler(4 + amp * 5, 0, Mathf.Sin(phase) * 2 * amp);
        if (zombie && crawl > 0) { float cr = Mathf.Sin(phase * 1.6f) * 34 * amp; upper.localRotation = Quaternion.Slerp(upper.localRotation, Quaternion.Euler(-10, Mathf.Sin(phase * 1.6f) * 8 * amp, 0), crawl); if (armL) armL.localRotation = Quaternion.Slerp(armL.localRotation, Quaternion.Euler(-72 + cr, -8, 0), crawl); if (armR) armR.localRotation = Quaternion.Slerp(armR.localRotation, Quaternion.Euler(-72 - cr, 8, 0), crawl); if (head) head.localRotation = Quaternion.Slerp(head.localRotation, Quaternion.Euler(-52, 0, 0), crawl); }
        if (lift > 0) { upper.localRotation = Quaternion.Slerp(upper.localRotation, Quaternion.Euler(128 + 3 * Mathf.Sin(carryAt.x * 3 + carryAt.z * 3), 0, 0), lift); lower.localRotation = Quaternion.identity; }
        if (flinch > 0) { if (flinchAt == 1 && head) head.localRotation *= Quaternion.Euler(-34 * flinch, 0, 0); else if (flinchAt < 3) upper.localRotation *= Quaternion.Euler(-13 * flinch, flinchAt == 2 ? 16 * flinch : 0, 0); }
    }
}
public class Survivor {
    public Body b; public int id; public J s; public float dim = 1; public Light lamp, spill, glow, rear; Transform gun; GunView view, view2; string gunName; int side = 1; public float kick; readonly GameObject domeGo; public string name; public Color color;
    // Each squad has its own look. Last One Out has no squads, so there the looks are mixed.
    public string look; public static string Look(J p) { int q = p["sq"].I; return "survivor_" + new[] { "red", "blue", "green" }[(q >= 0 ? q : p["id"].I) % 3]; }
    public Survivor(J p, Transform parent, bool me) {
        id = p["id"].I; name = p["n"].S; ColorUtility.TryParseHtmlString(p["c"].S, out color); b = new Body(look = Look(p), parent, World.V(p["x"].F, p["y"].F), Yaw(p["a"].F), false, 1); b.root.localScale = !p.Has("cl") ? Vector3.one : p["cl"].I == 1 ? new Vector3(1.16f, 1.04f, 1.16f) : p["cl"].I == 2 ? new Vector3(.9f, .97f, .9f) : Vector3.one; World.Paint(b.go, "Team", World.Tint(look, new Color(Mathf.Pow(color.r, 1.6f), Mathf.Pow(color.g, 1.6f), Mathf.Pow(color.b, 1.6f))));   // same worn surface as the rest, in the player's colour
        Light L(string n, Transform t, Vector3 at, LightType ty) { var g = new GameObject(n); g.transform.SetParent(t, false); g.transform.localPosition = at; var l = g.AddComponent<Light>(); l.type = ty; return l; }
        lamp = L("lamp", b.root, new Vector3(.0f, 1.55f, .3f), LightType.Spot); lamp.transform.localRotation = Quaternion.Euler(7, 0, 0); lamp.color = new Color(1, .95f, .84f); lamp.shadows = LightShadows.Soft; lamp.shadowNearPlane = .2f; lamp.shadowStrength = .95f;
        spill = L("spill", lamp.transform, Vector3.zero, LightType.Spot); spill.color = lamp.color; spill.innerSpotAngle = 20; spill.shadows = me ? LightShadows.Soft : LightShadows.None; spill.shadowNearPlane = .2f; spill.enabled = false;
        rear = L("rear", b.root, new Vector3(0, 1.5f, -.4f), LightType.Spot); rear.transform.localRotation = Quaternion.Euler(12, 180, 0); rear.color = lamp.color; rear.spotAngle = 80; rear.range = 8; rear.intensity = 25; rear.enabled = false;
        glow = L("glow", b.root, new Vector3(0, 4f, 0), LightType.Point); glow.range = 9f; glow.intensity = me ? 9f : 5f; glow.color = Color.Lerp(Color.white, color, .35f);
        var c = World.Spawn("cannon", b.upper, new Vector3(-.27f, .66f, -.03f)); c.name = "cannon";
        domeGo = GameObject.CreatePrimitive(PrimitiveType.Sphere); Object.Destroy(domeGo.GetComponent<Collider>()); domeGo.transform.SetParent(b.root, false); domeGo.transform.localPosition = Vector3.up; domeGo.transform.localScale = new Vector3(1.3f, 2.2f, 1.3f); domeGo.GetComponent<MeshRenderer>().sharedMaterial = World.Mat("Shield"); domeGo.SetActive(false);
    }
    public void Spill() { spill.enabled = lamp.enabled; spill.range = lamp.range * .7f; spill.spotAngle = Mathf.Min(150, lamp.spotAngle + 58); spill.intensity = lamp.intensity * .16f; }
    public static float Yaw(float a) => 90 + a * Mathf.Rad2Deg;
    public static string GunModel(string w) => w == "dualp" ? "pistol" : w == "dualsmg" ? "smg" : w;
    public void Set(J p, bool me, float aim, int n = -1) {
        s = p; b.Set(World.V(p["x"].F, p["y"].F, p["h"].F), Yaw(me ? aim : p["a"].F), n); b.down = p["dn"].B || p["dd"].B; b.carried = p["by"].I > 0; b.go.SetActive(!p["dd"].B && !(p["es"].I > 0));
        var w = p["w"].S; if (w != gunName) { gunName = w; if (gun) Object.Destroy(gun.gameObject); gun = new GameObject("gun").transform; gun.SetParent(b.upper, false); gun.localPosition = new Vector3(.1f, .33f, .38f); view = new GunView(GunModel(w), gun, Vector3.zero); view2 = w.StartsWith("dual") ? new GunView(GunModel(w), gun, new Vector3(-.16f, 0, .1f)) : null; }
        if (p["mg"][2].F < 0) { view.Cancel(); view2?.Cancel(); } bool on = p["lo"].B && !b.down; var fl = p["fl"]; float bt = p["bt"].F; lamp.enabled = on; rear.enabled = on && fl[2].I > 0; lamp.range = 26 + 6 * fl[0].I; lamp.spotAngle = 62 + 12 * fl[1].I + (bt > 0 && (bt > 3 || Mathf.Repeat(Time.time * 7, 1) > .4f) ? 35 : 0); lamp.innerSpotAngle = lamp.spotAngle * .45f; lamp.intensity = 330 * dim * (p["bat"].F < 12 && Random.value < .15f ? .3f : 1); Spill(); domeGo.SetActive(p["ov"].F > 0);
    }
    public void Tick(float dt, bool me) { b.Tick(dt, me ? 22 : 14); kick = Mathf.MoveTowards(kick, 0, dt * 8); if (gun) { view.Tick(dt); view2?.Tick(dt); float tl = view.Tilt; gun.localPosition = new Vector3(.1f, .33f - .05f * tl, .38f - kick * .09f - .06f * tl); gun.localRotation = Quaternion.Euler(-kick * 6 - 26 * tl, 0, 24 * tl); } if (b.root.localScale.x > 0 && glow) glow.transform.position = b.pos + Vector3.up * 4f; }
    public Vector3 Muzzle => gun ? (side < 0 && view2 != null ? view2 : view).Muzzle : b.pos + Vector3.up;
    public void Reload(float T, System.Action<string> say) { if (view == null) return; view.Reload(T); view.say = say; view2?.Reload(T); }
    public void Shot(int hand) { kick = 1; side = hand; if (gun) (hand < 0 && view2 != null ? view2 : view).Fire(); }
}
