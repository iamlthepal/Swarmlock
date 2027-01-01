using System.Collections.Generic; using UnityEngine; using UnityEngine.Rendering; using UnityEngine.Rendering.Universal;
// First-person view: mouse look, the gun you see in your hands, and head movement. V switches views.
public class FirstPerson {
    readonly Game g; public bool on; public float yaw, pitch, sens, fov; Transform rig, hold, armR, armL; GunView gun, gun2; string gunName; Light fill, rim, shine; Flash flash; float bob, sway, swayY, eye = 1.62f, near = 8; bool wasLocked; Survivor hiddenOwner; bool hidden;
    public string rule = "any"; public bool First => rule == "first" || rule != "top" && on;   // rule: what the host allows
    public bool Active => First && g.screen == "game" && g.over == null && g.Me != null && !g.Me["dd"].B && g.Me["es"].I == 0;
    public FirstPerson(Game g) { this.g = g; on = PlayerPrefs.GetInt("fp", 0) == 1; sens = PlayerPrefs.GetFloat("sens", 1); fov = PlayerPrefs.GetFloat("fov", 72); }
    public Vector3 Forward => new Vector3(Mathf.Sin(yaw * Mathf.Deg2Rad), 0, Mathf.Cos(yaw * Mathf.Deg2Rad)); public Vector3 Right => new Vector3(Forward.z, 0, -Forward.x);
    public void Toggle() { if (rule != "any") { g.Say(rule == "first" ? "The host set this lobby to first person only" : "The host set this lobby to top-down only", 3); return; } on = !on; PlayerPrefs.SetInt("fp", on ? 1 : 0); if (on) { yaw = Survivor.Yaw(g.aim); pitch = 0; } g.Say(on ? "First person. V goes back to the top-down view" : "Top-down view. V goes to first person", 3); }
    float runPose, warnT, lastShot = -9; public int warned;
    // A low growl when something is close behind you, where you can't see it.
    public void Behind(float dt, Vector3 at, IEnumerable<Body> zombies, Predict walls, Sfx sfx) {
        warnT -= dt; if (!Active || warnT > 0) return; Body near = null; float best = 7;
        foreach (var z in zombies) { var v = z.pos - at; v.y = 0; float d = v.magnitude; if (d >= best || d < .01f || Vector3.Dot(v / d, Forward) > -.25f || walls.Ray(at, v / d, d) < d - .4f) continue; best = d; near = z; }
        if (near == null) { warnT = .15f; return; } warned++; warnT = Mathf.Lerp(1.1f, 2.6f, best / 7); sfx.Play("behind", near.pos + Vector3.up * 1.5f, Mathf.Lerp(1, .55f, best / 7));
    }
    void Layer(GameObject o) { foreach (var r in o.GetComponentsInChildren<MeshRenderer>()) { r.renderingLayerMask = 2; r.shadowCastingMode = ShadowCastingMode.Off; } }
    // How each gun is held, in real metres from the eye. The hands are drawn as if through a narrower lens, so nothing looks stretched at the screen's edge.
    const float SIZE = .5f, LENS = 52; Vector3 rest, kickPos, kickVel, turnPos; Vector2 lag; float kickUp, kickUpVel, roll, rollVel, equip = 1, throwT = 9, strafe; int shotSide = 1; public Vector3 Eye => g.cam.transform.position;
    static Vector3 Rest(string m) => m switch { "pistol" => new Vector3(.055f, -.125f, .43f), "magnum" => new Vector3(.055f, -.135f, .43f), "smg" => new Vector3(.10f, -.135f, .33f), "minigun" => new Vector3(.15f, -.19f, .36f), "lmg" => new Vector3(.115f, -.15f, .31f), "launcher" => new Vector3(.12f, -.165f, .32f), "crossbow" => new Vector3(.095f, -.145f, .33f), "tesla" => new Vector3(.115f, -.15f, .32f), "flamer" => new Vector3(.12f, -.145f, .31f), _ => new Vector3(.105f, -.14f, .30f) };
    static float Power(string w) => w switch { "shotgun" => 2.1f, "magnum" => 2.2f, "rifle" => 1.35f, "launcher" => 1.9f, "crossbow" => .7f, "pistol" => 1, "dualp" => .8f, "tesla" => .6f, "flamer" => .12f, "minigun" => .3f, "lmg" => .55f, "dualsmg" => .35f, _ => .45f };
    // Your hands wear what your squad wears, with your own colour on the straps.
    Transform Arm(string n, Survivor me, bool mirror = false) { n += me.look.Substring(me.look.IndexOf('_')); var a = World.Spawn(n, hold, Vector3.zero).transform; var c = me.color; World.Paint(a.gameObject, "Team", World.Tint(n, new Color(Mathf.Pow(c.r, 1.6f), Mathf.Pow(c.g, 1.6f), Mathf.Pow(c.b, 1.6f)))); if (mirror) a.localScale = new Vector3(-1, 1, 1); return a; }
    void Rig(Survivor me) {
        if (!rig) {
            rig = new GameObject("Hands").transform; rig.SetParent(g.cam.transform, false); hold = new GameObject("hold").transform; hold.SetParent(rig, false);
            Light L(string n, Vector3 at, Color c, float r) { var l = new GameObject(n).AddComponent<Light>(); l.transform.SetParent(g.cam.transform, false); l.transform.localPosition = at; l.type = LightType.Point; l.color = c; l.range = r; l.GetUniversalAdditionalLightData().renderingLayers = 2; return l; }
            fill = L("handlight", new Vector3(-.45f, .50f, -.30f), new Color(1, .93f, .82f), 4); rim = L("handrim", new Vector3(.75f, .35f, .60f), new Color(.62f, .78f, 1), 4); shine = L("handflash", Vector3.zero, new Color(1, .72f, .4f), 1.6f); shine.intensity = 0; flash = new Flash(g.cam.transform); gunName = null;
        }
        var w = me.s["w"].S; var key = w + me.look + me.color; if (key == gunName) return; gunName = key; foreach (Transform t in hold) Object.Destroy(t.gameObject); var m = Survivor.GunModel(w); bool dual = w.StartsWith("dual"); rest = Rest(m); if (dual) rest = new Vector3(.17f, rest.y, .40f);
        gun = new GunView(m, hold, Vector3.zero); gun2 = dual ? new GunView(m, hold, new Vector3(-rest.x * 2, 0, 0)) : null; armR = Arm("hand_right", me); armL = dual ? Arm("hand_right", me, true) : Arm(gun.pistol ? "hand_leftp" : "hand_left", me); Layer(hold.gameObject); equip = 0;
    }
    public Vector3 Muzzle => gun != null ? (shotSide < 0 && gun2 != null ? gun2 : gun).Muzzle : g.cam.transform.position;
    // Called when the server says your shot went off. side: which hand, for two guns.
    public void Shot(string w, int side) {
        if (gun == null) return; shotSide = side; float p = Power(w); (side < 0 && gun2 != null ? gun2 : gun).Fire(); kickVel += new Vector3(Random.Range(-.12f, .12f), .1f, -1.5f) * p; kickUpVel += 95 * p; rollVel += Random.Range(-60, 60) * p; pitchKick += p * .35f;
        if (w != "crossbow" && w != "flamer") flash.Fire(Muzzle, w == "tesla" ? new Color(.35f, .75f, 1) : new Color(1, .8f, .5f), w == "shotgun" || w == "magnum" || w == "rifle" || w == "launcher" ? .30f : .2f); if (w != "crossbow" && w != "flamer" && w != "tesla" && w != "magnum" && w != "launcher") flash.Casing((side < 0 && gun2 != null ? gun2 : gun).Port, g.cam.transform, w == "shotgun");
    }
    float pitchKick, dip; public void Throw() => throwT = 0; public void Reload(float T) { gun?.Reload(T); gun2?.Reload(T); }
    // Where your crosshair's line ends for a bullet flying this way: the first zombie, wall or bit of ground.
    public Vector3 HitPoint(Vector3 feet, Vector3 dir, IEnumerable<Body> zombies, Predict walls, float spread) {
        feet.y = 0; var from = Eye; float slope = Mathf.Tan((pitch - pitchKick + spread) * Mathf.Deg2Rad), d = walls.Ray(feet + Vector3.up * walls.H, dir, 26), up = from.y - feet.y; if (slope > .001f) d = Mathf.Min(d, up / slope); Body hit = null;
        foreach (var z in zombies) { var v = z.pos - feet; v.y = 0; float along = Vector3.Dot(v, dir); if (along < .2f || along > d) continue; if ((v - dir * along).magnitude < .5f * z.root.localScale.x) { d = along; hit = z; } }
        float h = up - slope * d; if (hit != null) h = Mathf.Clamp(h, .35f, 1.65f * hit.root.localScale.y); return feet + dir * d + Vector3.up * Mathf.Max(h, .03f);
    }
    void Hide(Survivor s, bool h) { if (s == null || s.b.go == null) return; foreach (var r in s.b.go.GetComponentsInChildren<MeshRenderer>(true)) r.enabled = !h; if (!h) { s.lamp.transform.localPosition = new Vector3(0, 1.55f, .3f); s.lamp.transform.localRotation = Quaternion.Euler(7, 0, 0); } }
    public void Look(bool free, bool stick) {
        bool want = Active && free && !g.auto; if (Cursor.lockState != (want ? CursorLockMode.Locked : CursorLockMode.None)) Cursor.lockState = want ? CursorLockMode.Locked : CursorLockMode.None;
        if (g.steady) { yaw = -4 + 9 * Mathf.Sin(Time.time * .5f); pitch = g.testPitch * Mathf.Sin(Time.time * .7f); return; } if (g.auto) { yaw = Mathf.LerpAngle(yaw, Survivor.Yaw(g.aim), .2f); pitch = g.testPitch * Mathf.Sin(Time.time * .7f); return; }
        if (want && wasLocked) { float mx = Input.GetAxisRaw("Mouse X") * 1.6f * sens, my = Input.GetAxisRaw("Mouse Y") * 1.6f * sens; yaw = Mathf.Repeat(yaw + mx, 360); pitch = Mathf.Clamp(pitch - my, -80, 80); sway = Mathf.Lerp(sway, Mathf.Clamp(mx, -8, 8), .2f); swayY = Mathf.Lerp(swayY, Mathf.Clamp(my, -8, 8), .2f); } wasLocked = want;
        if (stick && Active && g.pad.look != Vector2.zero) { var l = g.pad.look * g.pad.look.magnitude * g.pad.sens; float lx = l.x * 200 * Time.deltaTime, ly = l.y * 130 * Time.deltaTime; yaw = Mathf.Repeat(yaw + lx, 360); pitch = Mathf.Clamp(pitch + ly, -80, 80); sway = Mathf.Lerp(sway, Mathf.Clamp(lx * 2, -8, 8), .2f); swayY = Mathf.Lerp(swayY, Mathf.Clamp(-ly * 2, -8, 8), .2f); }
        g.aim = (yaw - 90) * Mathf.Deg2Rad; if (g.aim > Mathf.PI) g.aim -= 2 * Mathf.PI;
    }
    public void Camera(Survivor me, float dt, bool active) {
        if (hidden != active || hiddenOwner != me) { if (hiddenOwner != null && hiddenOwner != me) Hide(hiddenOwner, false); Hide(me, active); hidden = active; hiddenOwner = me; }
        if (rig) { rig.gameObject.SetActive(active); fill.enabled = rim.enabled = shine.enabled = active; if (!active) flash.Off(); } var c = g.cam; c.fieldOfView = active ? fov : 42; c.nearClipPlane = active ? .04f : .3f; c.farClipPlane = 120; if (!active) return;
        Hide(me, true); Rig(me); bool dn = me.s["dn"].B; eye = Mathf.MoveTowards(eye, me.s["by"].I > 0 ? 1.75f : dn ? .55f : 1.62f, dt * 2.5f); float sp = Mathf.Clamp01(me.b.speed / 5); bob += me.b.speed * dt * 1.9f; sway = Mathf.Lerp(sway, 0, dt * 8); swayY = Mathf.Lerp(swayY, 0, dt * 8);
        dip = Mathf.Max(dip * Mathf.Exp(-9 * dt), g.Landed * .16f); c.transform.position = me.b.pos + Vector3.up * (eye - dip + Mathf.Sin(bob * 2) * .016f * sp) + Right * Mathf.Cos(bob) * .012f * sp + Random.insideUnitSphere * g.shake * g.shake * .12f; c.transform.rotation = Quaternion.Euler(pitch - pitchKick, yaw, (dn ? 14 : 0) - strafe * .5f); pitchKick = Mathf.Lerp(pitchKick, 0, 1 - Mathf.Exp(-11 * dt)); if (me.kick > .95f) lastShot = Time.time;
        // springs: the gun jumps back and up with each shot, then settles
        float st = dt; while (st > 0) { float h = Mathf.Min(st, .008f); st -= h; kickVel += (-kickPos * 420 - kickVel * 26) * h; kickPos += kickVel * h; kickUpVel += (-kickUp * 300 - kickUpVel * 22) * h; kickUp += kickUpVel * h; rollVel += (-roll * 260 - rollVel * 20) * h; roll += rollVel * h; } kickPos = Vector3.ClampMagnitude(kickPos, .11f); kickUp = Mathf.Clamp(kickUp, -4, 16);
        runPose = Mathf.MoveTowards(runPose, me.b.speed > 6.2f && Time.time - lastShot > .35f ? 1 : 0, dt * 4.5f); float rp = Mathf.SmoothStep(0, 1, runPose), e = 1 - Mathf.Pow(1 - equip, 3), breathe = Mathf.Sin(Time.time * 1.5f); equip = Mathf.MoveTowards(equip, 1, dt * 2.8f); throwT += dt; float th = throwT < .55f ? Mathf.Sin(throwT / .55f * Mathf.PI) : 0;
        lag = Vector2.Lerp(lag, new Vector2(sway, swayY), 1 - Mathf.Exp(-14 * dt)); float side = Vector3.Dot(me.b.Moving, Right); strafe = Mathf.Lerp(strafe, Mathf.Clamp(side / 5, -1, 1), 1 - Mathf.Exp(-7 * dt)); bool two = gun2 != null;
        float lens = Mathf.Tan(c.fieldOfView * .5f * Mathf.Deg2Rad) / Mathf.Tan(LENS * .5f * Mathf.Deg2Rad); rig.localScale = new Vector3(lens, lens, 1) * SIZE;
        hold.localPosition = rest + kickPos + new Vector3(-lag.x * .0028f + Mathf.Cos(bob) * .011f * sp - strafe * .008f, -lag.y * .0022f - Mathf.Abs(Mathf.Sin(bob)) * .012f * sp + breathe * .0022f - (1 - e) * .28f - rp * .035f - th * .03f, -rp * .03f);
        hold.localRotation = Quaternion.Euler(-kickUp - breathe * .25f + lag.y * .5f + (1 - e) * 38 + rp * (two ? 24 : 9) + th * 5, -lag.x * .7f - rp * (two ? 0 : 30) + Mathf.Cos(bob) * .5f * sp, roll - strafe * 3.2f - lag.x * .45f + rp * (two ? 0 : 9) + Mathf.Cos(bob) * .8f * sp - (1 - e) * 14);
        gun.Tick(dt); gun2?.Tick(dt); if (me.s["mg"][2].F < 0) { gun.Cancel(); gun2?.Cancel(); }
        float tl = gun.Tilt; if (tl > 0) { hold.localPosition += two ? new Vector3(0, -.24f, -.05f) * tl : (gun.pistol ? new Vector3(-.01f, .045f, .02f) : new Vector3(.015f, .055f, .05f)) * tl; hold.localRotation *= two ? Quaternion.Euler(28 * tl, 0, 0) : gun.model == "tesla" ? Quaternion.Euler(5 * tl, -8 * tl, 14 * tl) : gun.pistol ? Quaternion.Euler(-12 * tl, -14 * tl, -30 * tl) : Quaternion.Euler(-3 * tl, -13 * tl, -34 * tl); }
        if (two) { armL.localPosition = new Vector3(-rest.x * 2, 0, 0); armL.localRotation = Quaternion.identity; } else { armL.localPosition = (gun.Reloading ? gun.Hand : gun.fore) + Vector3.forward * gun.Pump + new Vector3(-.16f, -.10f, throwT < .28f ? -.12f : .20f) * th; armL.localRotation = Quaternion.Euler(-38 * th - 14 * tl, 22 * th + 10 * tl, 0); }
        bool torch = me.lamp.enabled; float room = Mathf.Lerp(.55f, 2.4f, g.Lit) * g.handLight; fill.intensity = Mathf.Lerp(fill.intensity, room + (torch ? 1.6f * g.handLight : 0), dt * 9); rim.intensity = Mathf.Lerp(rim.intensity, 1 + room * .7f, dt * 9); flash.Tick(dt); flash.Stay(Muzzle); shine.intensity = flash.Glow * 1.1f; shine.transform.position = Muzzle + c.transform.up * .22f - c.transform.right * .18f + c.transform.forward * .1f;
        me.lamp.transform.SetPositionAndRotation(c.transform.position + Right * .12f - Vector3.up * .12f, Quaternion.Euler(pitch * .85f + 2, yaw, 0));
        near = Mathf.Lerp(near, Mathf.Min(g.Ahead(me.b.pos, Forward), g.Facing(me)), 1 - Mathf.Exp(-10 * dt)); me.lamp.intensity = Mathf.Clamp(near * near * 8.5f, 1.6f, 520); me.Spill();   // like your eyes adjusting: dimmer up close
    }
}
// Muzzle flash and the brass that flies out, drawn on the first-person gun.
public class Flash {
    readonly Transform star; readonly Light light; float t; readonly List<(Transform t, Vector3 v, Vector3 spin, float life)> brass = new List<(Transform, Vector3, Vector3, float)>(); readonly Queue<Transform> spare = new Queue<Transform>(); float size;
    public Flash(Transform cam) {
        star = GameObject.CreatePrimitive(PrimitiveType.Quad).transform; Object.Destroy(star.GetComponent<Collider>()); var r = star.GetComponent<MeshRenderer>(); r.sharedMaterial = new Material(World.Mat("Flash")); r.sharedMaterial.SetTexture("_BaseMap", Star()); r.shadowCastingMode = ShadowCastingMode.Off; star.SetParent(cam, true); star.gameObject.SetActive(false);
        light = new GameObject("flashlight").AddComponent<Light>(); light.type = LightType.Point; light.range = 7; light.GetUniversalAdditionalLightData().renderingLayers = 1; light.transform.SetParent(cam, false); light.enabled = false;
    }
    static Texture2D Star() { const int N = 128; var x = new Texture2D(N, N, TextureFormat.RGBA32, true); for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) { float u = (i - 63.5f) / 63.5f, v = (j - 63.5f) / 63.5f, d = Mathf.Sqrt(u * u + v * v), a = Mathf.Atan2(v, u), ray = Mathf.Pow(Mathf.Abs(Mathf.Cos(a * 2.5f + .4f)), 5) * .75f + Mathf.Pow(Mathf.Abs(Mathf.Cos(a * 3.5f + 1.7f)), 9) * .45f, k = Mathf.Clamp01(1 - d / (.28f + ray * .7f)); k = k * k + Mathf.Clamp01(1 - d * 4.2f) * .8f; x.SetPixel(i, j, new Color(1, 1, 1, Mathf.Clamp01(k))); } x.Apply(); return x; }
    public void Fire(Vector3 at, Color c, float s) { t = .055f; size = s * Random.Range(.8f, 1.25f); star.gameObject.SetActive(true); star.position = at; star.localRotation = Quaternion.Euler(0, 0, Random.value * 360); star.localScale = Vector3.one * size; star.GetComponent<MeshRenderer>().sharedMaterial.SetColor("_BaseColor", new Color(c.r * 2.6f, c.g * 2.1f, c.b * 1.7f, 1)); light.enabled = true; light.color = c; light.transform.position = at - star.parent.forward * .05f + Vector3.up * .05f; }
    public void Casing(Vector3 at, Transform cam, bool shell) {
        Transform b; if (spare.Count > 0) b = spare.Dequeue(); else { b = GameObject.CreatePrimitive(PrimitiveType.Cylinder).transform; Object.Destroy(b.GetComponent<Collider>()); var r = b.GetComponent<MeshRenderer>(); r.shadowCastingMode = ShadowCastingMode.Off; r.renderingLayerMask = 3; } b.gameObject.SetActive(true); b.GetComponent<MeshRenderer>().sharedMaterial = World.Mat(shell ? "Red" : "Casing"); b.localScale = shell ? new Vector3(.010f, .016f, .010f) : new Vector3(.0055f, .0085f, .0055f); b.position = at; b.rotation = cam.rotation * Quaternion.Euler(90, 0, 0);
        brass.Add((b, cam.right * Random.Range(1.1f, 1.7f) + Vector3.up * Random.Range(.8f, 1.5f) - cam.forward * Random.Range(0, .4f), Random.insideUnitSphere * 1400, 0));
    }
    public void Stay(Vector3 at) => star.position = at; public float Glow => t > 0 ? Mathf.Clamp01(t / .055f) : 0; public void Off() { t = 0; star.gameObject.SetActive(false); light.enabled = false; }
    public void Tick(float dt) {
        if (t > 0) { t -= dt; float k = Mathf.Clamp01(t / .055f); star.localScale = Vector3.one * size * (.6f + .4f * k); light.intensity = 9 * k; if (t <= 0) Off(); }
        for (int i = brass.Count - 1; i >= 0; i--) { var b = brass[i]; b.life += dt; b.v += Vector3.down * 9.8f * dt; b.t.position += b.v * dt; b.t.Rotate(b.spin * dt); if (b.t.position.y < .02f) { var p = b.t.position; p.y = .02f; b.t.position = p; b.v = new Vector3(b.v.x * .4f, -b.v.y * .3f, b.v.z * .4f); b.spin *= .4f; } if (b.life > 2.5f) { b.t.gameObject.SetActive(false); spare.Enqueue(b.t); brass.RemoveAt(i); } else brass[i] = b; }
    }
}
// Moves your own survivor straight away with the server's rules, then blends in any difference from the server.
public class Predict {
    // ----- jumping: the same rules and numbers as server/jump.js, so you land where the server says you do -----
    class Low { public Rect r; public float top, low; public bool car; }
    const float JUMP = 7.5f, GRAVITY = 20, AIR = .75f, STEP = .45f, HOLD = 12.5f; readonly List<Low> lows = new List<Low>(); float h, vz, want, serverH, apart, slide; bool air; public int jumps; public float landed;   // jumps: counted, and sent to the server; slide: evens out pulling yourself up
    public float H => h + slide; public bool InAir => air; public void Jump() => want = .15f;
    public static float Over(float h) => h > .3f ? h + .9f : 0;   // from up there you see and shoot over low things
    static Low LowOf(J o) { float t = o["top"].F; bool car = o["kind"].S == "car"; return new Low { r = R(o), top = t, low = car ? .76f : t, car = car }; }
    bool InWay(int i) => i >= lows.Count || lows[i].top <= 0 || h <= 0 || lows[i].low > h + STEP;
    void Height(float x, float y, float dt, bool can) {
        want -= dt; if (want > 0 && !air && can) { air = true; vz = JUMP; want = 0; jumps++; }
        float ground = 0; if (h > 0 || vz > 0) foreach (var o in lows) {
            if (o.top <= 0 || h <= 0 || o.low > h + STEP) continue; float dx = x - Mathf.Clamp(x, o.r.xMin, o.r.xMax), dy = y - Mathf.Clamp(y, o.r.yMin, o.r.yMax); if (dx * dx + dy * dy >= HOLD * HOLD) continue;
            float t = Mathf.Clamp01(o.r.width >= o.r.height ? (x - o.r.xMin) / o.r.width : (y - o.r.yMin) / o.r.height); ground = Mathf.Max(ground, o.car && !(t > .22f && t < .75f) ? o.low : o.top);
        }
        float was = h;
        if (air) { h += vz * dt - GRAVITY * dt * dt / 2; vz -= GRAVITY * dt; if (vz <= 0 && h <= ground) { landed = Mathf.Clamp01(-vz / 7); was = h; h = ground; slide += was - h; vz = 0; air = false; } }
        else if (ground >= h - STEP) { h = ground; slide += was - h; } else { air = true; vz = 0; }
        slide = Mathf.Abs(slide) < .002f ? 0 : slide * Mathf.Exp(-16 * dt);
        // the server has the last word, once it has clearly settled somewhere else
        apart = !air && Mathf.Abs(serverH - h) > .12f ? apart + dt : 0; if (apart > .4f) { slide += h - serverH; h = serverH; apart = 0; }
    }
    void Ground() { h = vz = want = slide = apart = 0; air = false; }
    Vector3 pos; bool has; readonly Queue<(float t, Vector3 p)> past = new Queue<(float, Vector3)>(); J level; readonly List<Rect> solids = new List<Rect>(); Rect door; public bool off;
    public static bool Log; float logT, breath; Vector2 lastDir; bool lastSprint; bool tired; public static bool OldPredict; public void Reset() { Ground(); has = tired = false; err = Vector3.zero; past.Clear(); }
    public Vector3 Pos => pos;
    public void Server(Vector3 s, float up = 0) {
        serverH = up;
        if (!has || (s - pos).sqrMagnitude > 9) { if (has) { snaps++; if (Log) Debug.Log($"GAP JUMP t={Time.time:0.00} from {pos} to {s}"); } pos = s; has = true; err = Vector3.zero; past.Clear(); return; }
        // the server answers with where we were a moment ago: compare with our own recent path
        Vector3 best = pos; float bd = (s - pos).sqrMagnitude; foreach (var h in past) { float d = (s - h.p).sqrMagnitude; if (d < bd) { bd = d; best = h.p; } }
        gap = Mathf.Sqrt(bd); if (Log && gap > .3f && Time.time > logT) { logT = Time.time + .15f; float ox = s.x / World.U, oy = -s.z / World.U; string near = ""; foreach (var r in solids) { float dx = Mathf.Max(r.xMin - ox, 0, ox - r.xMax), dy = Mathf.Max(r.yMin - oy, 0, oy - r.yMax); if (dx * dx + dy * dy < 2500) near += $" [{r.xMin:0},{r.yMin:0} {r.width:0}x{r.height:0}]"; } Debug.Log($"GAP t={Time.time:0.00} gap={gap:0.00} server=({ox:0},{oy:0}) me=({pos.x / World.U:0},{-pos.z / World.U:0}) breath={breath:0.00} tired={tired} sprint={lastSprint} dir={lastDir} age={Time.time - (past.Count > 0 ? past.Peek().t : 0):0.00} walls:{near}"); } if (bd < .0009f) { err = Vector3.zero; return; } if (Body.OldMotion) Shift((s - best) * (bd > .5f ? .6f : .22f)); else err = s - best;
    }
    Vector3 err; public Vector3 fixedBy; public float gap; public int snaps; void Shift(Vector3 f) { pos += f; fixedBy += f; int n = past.Count; for (int i = 0; i < n; i++) { var h = past.Dequeue(); past.Enqueue((h.t, h.p + f)); } }
    static Rect R(J o) => new Rect(o["x"].F, o["y"].F, o["w"].F, o["h"].F);
    static void Push(ref float x, ref float y, Rect r) {
        const float P = 14; float cx = Mathf.Clamp(x, r.xMin, r.xMax), cy = Mathf.Clamp(y, r.yMin, r.yMax), dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy; if (d2 >= P * P) return;
        if (d2 > 1e-6f) { float d = Mathf.Sqrt(d2); x = cx + dx / d * P; y = cy + dy / d * P; return; }
        float l = x - r.xMin, ri = r.xMax - x, t = y - r.yMin, b = r.yMax - y, m = Mathf.Min(Mathf.Min(l, ri), Mathf.Min(t, b)); if (m == l) x = r.xMin - P; else if (m == ri) x = r.xMax + P; else if (m == t) y = r.yMin - P; else y = r.yMax + P;
    }
    public float Ray(Vector3 from, Vector3 dir, float best) {   // distance to the first wall ahead, in metres
        float ox = from.x / World.U, oy = -from.z / World.U, dx = dir.x, dy = -dir.z; best /= World.U;
        if (level != null) { float W = level["w"].F, H = level["h"].F; if (dx < -1e-4f) best = Mathf.Min(best, Mathf.Max(0, -ox / dx)); else if (dx > 1e-4f) best = Mathf.Min(best, Mathf.Max(0, (W - ox) / dx)); if (dy < -1e-4f) best = Mathf.Min(best, Mathf.Max(0, -oy / dy)); else if (dy > 1e-4f) best = Mathf.Min(best, Mathf.Max(0, (H - oy) / dy)); }   // the outer walls
        float over = Over(from.y); for (int i = 0; i < solids.Count; i++) { if (over > 0 && i < lows.Count && lows[i].top > 0 && lows[i].top <= over) continue; var r = solids[i]; float x1 = (r.xMin - ox) / (Mathf.Abs(dx) < 1e-5f ? 1e-5f : dx), x2 = (r.xMax - ox) / (Mathf.Abs(dx) < 1e-5f ? 1e-5f : dx), y1 = (r.yMin - oy) / (Mathf.Abs(dy) < 1e-5f ? 1e-5f : dy), y2 = (r.yMax - oy) / (Mathf.Abs(dy) < 1e-5f ? 1e-5f : dy); float a = Mathf.Max(Mathf.Min(x1, x2), Mathf.Min(y1, y2)), b = Mathf.Min(Mathf.Max(x1, x2), Mathf.Max(y1, y2)); if (b >= a && b > 0 && a < best) best = Mathf.Max(a, 0); }
        return best * World.U;
    }
    public bool vaultOpen; int shut = -1, vaultN;
    public void Move(J lv, J me, Vector2 dir, bool sprint, bool gateOpen, float dt) {
        if (!has) return; if (level != lv) { level = lv; solids.Clear(); lows.Clear(); vaultN = 0; foreach (var o in lv["obstacles"].a) { solids.Add(R(o)); lows.Add(LowOf(o)); } foreach (var o in lv["wall"].a) solids.Add(R(o)); door = R(lv["door"]); shut = -1; }
        var va = lv["vault"]; int nowShut = va.o == null || vaultOpen ? 0 : 1; if (nowShut != shut) { shut = nowShut; if (vaultN > 0) solids.RemoveRange(solids.Count - vaultN, vaultN); vaultN = 0; if (va.o != null) { if (shut == 1) { solids.Add(R(va)); vaultN = 1; } else { solids.AddRange(World.VaultWalls(va)); vaultN = 3; } } }
        if (me["by"].I > 0) { var follow = err * (1 - Mathf.Exp(-14 * dt)); err -= follow; Shift(follow); }   // carried: go where you are taken
        else if (err != Vector3.zero) { 
            // Corrections are never big enough to see: at most a small part of your walking speed, and none for a small error while you stand still.
            float e = err.magnitude; var part = err * (1 - Mathf.Exp(-(e > .7f ? 16 : 5) * dt)); if (!OldPredict && e < 1.2f) part = dir == Vector2.zero && e < .4f ? Vector3.zero : Vector3.ClampMagnitude(part, (dir == Vector2.zero ? .5f : 1) * dt); err -= part; Shift(part);
        }
        lastDir = dir; lastSprint = sprint; float was = breath; breath = me["stm"].F; if (breath < .005f) tired = true; else if (breath > .295f || breath < was - .001f) tired = false;   // out of breath: the server makes you walk until 30% (sent rounded); falling breath means it is letting you run
        float x = pos.x / World.U, y = -pos.z / World.U; bool stuck = me["dn"].B || me["hk"].a != null || off; if (dir.sqrMagnitude > 1) dir.Normalize();
        if (!stuck) { int swift = 0; foreach (var k in me["pk"].a ?? new List<J>()) if (k[0].S == "swift") swift = k[1].I; var kind = me.Has("cl") ? lv["classes"][me["cl"].I] : null; float sp = 210 * (kind?.o != null ? kind["speed"].F : 1) * (1 + .1f * swift) * (me["cy"].I > 0 ? .65f : sprint && (OldPredict ? breath > .02f : !tired) ? 1.5f : 1) * (air ? AIR : 1); x += dir.x * sp * dt; y += dir.y * sp * dt; for (int i = 0; i < solids.Count; i++) { var r = solids[i]; if (x > r.xMin - 20 && x < r.xMax + 20 && y > r.yMin - 20 && y < r.yMax + 20 && InWay(i)) Push(ref x, ref y, r); } if (!gateOpen) Push(ref x, ref y, door); x = Mathf.Clamp(x, 14, lv["w"].F - 14); y = Mathf.Clamp(y, 14, lv["h"].F - 14); }
        if (me["dn"].B || me["dd"].B || me["by"].I > 0) Ground(); else Height(x, y, dt, lv["jump"].B && !stuck && me["cy"].I == 0);
        pos = new Vector3(x * World.U, 0, -y * World.U); past.Enqueue((Time.time, pos)); while (past.Count > 0 && past.Peek().t < Time.time - .45f) past.Dequeue();
    }
}
