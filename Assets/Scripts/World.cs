using System.Collections.Generic; using UnityEngine; using UnityEngine.Rendering;
// Turns the server's flat map into 3D. 40 server pixels = 1 metre; server y runs towards the camera.
public class World {
    public const float U = 1f / 40; public static Vector3 V(float x, float y, float h = 0) => new Vector3(x * U, h, -y * U);
    static readonly Dictionary<string, GameObject> models = new Dictionary<string, GameObject>(); static readonly Dictionary<string, Material> mats = new Dictionary<string, Material>(); static readonly Dictionary<string, Bounds> bounds = new Dictionary<string, Bounds>();
    public static GameObject Model(string n) { if (!models.TryGetValue(n, out var g)) { g = Resources.Load<GameObject>("Models/" + n); if (!g) Debug.LogError("Missing model " + n); models[n] = g; } return g; }
    public static bool Has(string n) => Resources.Load<GameObject>("Models/" + n);
    public static Material Mat(string n) { if (!mats.TryGetValue(n, out var m)) { m = Resources.Load<Material>("Materials/" + n); if (!m) Debug.LogError("Missing material " + n); mats[n] = m; } return m; }
    static readonly Dictionary<string, Material> tints = new Dictionary<string, Material>();
    public static Material Tint(string baseMat, Color c) { var k = baseMat + ColorUtility.ToHtmlStringRGBA(c); if (!tints.TryGetValue(k, out var m)) { m = new Material(Mat(baseMat)); m.SetColor("_BaseColor", c); if (m.IsKeywordEnabled("_EMISSION")) m.SetColor("_EmissionColor", c * 3); tints[k] = m; } return m; }
    public static GameObject Spawn(string n, Transform parent, Vector3 pos, float yaw = 0, float scale = 1) { var g = Object.Instantiate(Model(n), parent); g.transform.localPosition = pos; g.transform.localRotation = Quaternion.Euler(0, yaw, 0); g.transform.localScale = Vector3.one * scale; return g; }
    public static void Paint(GameObject g, string mat, Material with) { foreach (var r in g.GetComponentsInChildren<MeshRenderer>()) { var a = r.sharedMaterials; bool ch = false; for (int i = 0; i < a.Length; i++) if (a[i] && a[i].name == mat) { a[i] = with; ch = true; } if (ch) r.sharedMaterials = a; } }
    static Bounds BoundsOf(string n) { if (!bounds.TryGetValue(n, out var b)) { bool f = true; foreach (var mf in Model(n).GetComponentsInChildren<MeshFilter>()) foreach (var v in mf.sharedMesh.vertices) { var p = mf.transform.localToWorldMatrix.MultiplyPoint3x4(v); if (f) { b = new Bounds(p, Vector3.zero); f = false; } else b.Encapsulate(p); } bounds[n] = b; } return b; }

    public GameObject root; GameObject gate; public J level; Vector3 gateHome; public Color fogCol;
    // Everything that never moves is merged per 24 m block and material, so big maps stay fast.
    readonly Dictionary<(int, int, Material, bool), List<CombineInstance>> parts = new Dictionary<(int, int, Material, bool), List<CombineInstance>>(); bool tall; GameObject tallRoot; public void Tall(bool on) { if (tallRoot && tallRoot.activeSelf != on) tallRoot.SetActive(on); }   // tall: upper walls and ceilings, only shown in first person;
    static Mesh cube, quad;
    void AddMesh(Mesh m, int sub, Matrix4x4 x, Material mat) { var p = x.MultiplyPoint3x4(m.bounds.center); var k = (Mathf.FloorToInt(p.x / 24), Mathf.FloorToInt(p.z / 24), mat, tall); if (!parts.TryGetValue(k, out var l)) parts[k] = l = new List<CombineInstance>(); l.Add(new CombineInstance { mesh = m, subMeshIndex = sub, transform = x }); }
    void AddModel(string n, Vector3 pos, float yaw, Vector3 scale, string swap = null, Material with = null) {
        var x = Matrix4x4.TRS(pos, Quaternion.Euler(0, yaw, 0), scale);
        foreach (var mf in Model(n).GetComponentsInChildren<MeshFilter>()) { var ms = mf.GetComponent<MeshRenderer>().sharedMaterials; for (int i = 0; i < mf.sharedMesh.subMeshCount; i++) { var m = ms[Mathf.Min(i, ms.Length - 1)]; AddMesh(mf.sharedMesh, i, x * mf.transform.localToWorldMatrix, swap != null && m.name == swap ? with : m); } }
    }
    void Box(float x, float y, float w, float h, float z0, float z1, Material m) => AddMesh(cube, 0, Matrix4x4.TRS(V(x + w / 2, y + h / 2, (z0 + z1) / 2), Quaternion.identity, new Vector3(w * U, z1 - z0, h * U)), m);
    void Fit(string n, J o, float ys, bool uniform = false, string swap = null, Material with = null) {
        float w = o["w"].F * U, h = o["h"].F * U, yaw = 0; var b = BoundsOf(n); if (h > w) { yaw = Hash(o, 9) > .5f ? 90 : -90; (w, h) = (h, w); }
        var c = V(o["x"].F + o["w"].F / 2, o["y"].F + o["h"].F / 2); float sx = w / b.size.x, sz = h / b.size.z;
        var s = uniform ? Vector3.one * Mathf.Min(sx, sz) : new Vector3(sx, ys, sz); if (uniform) s.y *= ys;
        AddModel(n, c - Quaternion.Euler(0, yaw, 0) * new Vector3(b.center.x * s.x, 0, b.center.z * s.z), yaw, s, swap, with);
    }
    static float Hash(J o, float n = 0) { float s = Mathf.Sin(o["x"].F * 12.9898f + o["y"].F * 78.233f + n * 37.719f) * 43758.5453f; return s - Mathf.Floor(s); }
    static Color C(string h) { ColorUtility.TryParseHtmlString(h, out var c); return c; }
    readonly List<Object> own = new List<Object>();
    void Floor(float x, float y, float w, float h, string kind, Color c, float up, float rough = .85f) {
        var g = GameObject.CreatePrimitive(PrimitiveType.Quad); Object.Destroy(g.GetComponent<Collider>()); g.transform.SetParent(root.transform); g.transform.SetPositionAndRotation(V(x + w / 2, y + h / 2, up), Quaternion.Euler(90, 0, 0)); g.transform.localScale = new Vector3(w * U, h * U, 1);
        var m = new Material(Mat(kind == "tile" ? "FloorTile" : kind == "wood" ? "FloorWood" : kind == "grass" ? "FloorGrass" : "FloorAsphalt")); var size = new Vector2(w * U, h * U); m.SetTextureScale("_BaseMap", m.GetTextureScale("_BaseMap") * size);  c *= 1.25f; c.a = 1; m.SetColor("_BaseColor", c); m.SetFloat("_Smoothness", rough < .6f ? 1.05f : 1); own.Add(m); g.GetComponent<MeshRenderer>().sharedMaterial = m; g.GetComponent<MeshRenderer>().shadowCastingMode = ShadowCastingMode.Off;
    }
    static readonly string[] walls = { "hospital", "#b4c1ba", "#5f9488", "police", "#7787a0", "#234a86", "school", "#a8804f", "#7b2d26", "market", "#bdb8a4", "#2e7d4f", "basement", "#5f6266", "#46484c", "street", "#5a5f69", "#3c4047" };
    static string Wall(string s, int i) { int k = System.Array.IndexOf(walls, s); if (k < 0) k = System.Array.IndexOf(walls, "street"); return walls[k + i]; }

    public void Clear() { if (root) { foreach (var mf in root.GetComponentsInChildren<MeshFilter>()) if (mf.name == "chunk") Object.Destroy(mf.sharedMesh); Object.Destroy(root); } foreach (var o in own) Object.Destroy(o); own.Clear(); parts.Clear(); root = null; gate = null; }
    public void Build(J L) {
        Clear(); level = L; root = new GameObject("World"); tallRoot = new GameObject("Tall"); tallRoot.transform.SetParent(root.transform); tallRoot.SetActive(false); if (!cube) { var t = GameObject.CreatePrimitive(PrimitiveType.Cube); cube = Object.Instantiate(t.GetComponent<MeshFilter>().sharedMesh); var mk = new Vector2[cube.vertexCount]; for (int i = 0; i < mk.Length; i++) mk[i] = new Vector2(-1000, 0); cube.uv = mk; Object.Destroy(t); }
        string th = L["theme"].S; float W = L["w"].F, H = L["h"].F; var street = C("#6a6e75");
        if (th == "forest") Floor(-1200, -1200, W + 2400, H + 2400, "grass", C("#4d6340"), 0); else if (th == "hospital") Floor(-200, -200, W + 400, H + 400, "tile", C("#8fa199"), 0, .45f); else if (th == "subway") Floor(-200, -200, W + 400, H + 400, "tile", C("#7a7d82"), 0, .5f); else Floor(-1200, -1200, W + 2400, H + 2400, "asphalt", street, 0);
        foreach (var a in L["areas"].a ?? new List<J>()) { var k = a["k"].S; Floor(a["x"].F, a["y"].F, a["w"].F, a["h"].F, k == "school" ? "wood" : k == "park" ? "grass" : k == "basement" || k == "street" ? "asphalt" : "tile", k == "hospital" ? C("#93a69e") : k == "police" ? C("#7c899d") : k == "school" ? C("#9a7a52") : k == "park" ? C("#4d6340") : k == "basement" ? C("#63666b") : C("#94927f"), .012f, k == "hospital" || k == "market" ? .45f : .7f); }
        var exit = L["exitZone"]; Floor(exit["x"].F, exit["y"].F, exit["w"].F, exit["h"].F, "asphalt", C("#4f8a5c"), .015f);
        foreach (var t in L["tracks"].a ?? new List<J>()) { float ty = t.F, x1 = L["gateX"].F; Floor(0, ty - 44, x1, 88, "asphalt", C("#2b2723"), .012f); Box(0, ty - 22, x1, 4, .0f, .09f, Mat("Steel")); Box(0, ty + 18, x1, 4, 0, .09f, Mat("Steel")); for (float x = 10; x < x1; x += 34) Box(x, ty - 34, 12, 68, 0, .04f, Mat("Wood")); Box(0, ty - 50, x1, 5, 0, .02f, Mat("Yellow")); Box(0, ty + 45, x1, 5, 0, .02f, Mat("Yellow")); }
        if (th == "city" || th == "deadcity") Streets(L);
        foreach (var o in L["obstacles"].a) Obstacle(o);
        // what falling bodies land on and bump into
        var solid = new GameObject("Solid"); solid.transform.SetParent(root.transform); void Block(float x, float y, float w, float h, float lo, float hi) { var c = solid.AddComponent<BoxCollider>(); c.center = V(x + w / 2, y + h / 2, (lo + hi) / 2); c.size = new Vector3(w * U, hi - lo, h * U); }
        Block(-1200, -1200, W + 2400, H + 2400, -2, 0); foreach (var o in L["obstacles"].a) if (o["kind"].S != "void") Block(o["x"].F, o["y"].F, o["w"].F, o["h"].F, 0, 3); foreach (var o in L["wall"].a) Block(o["x"].F, o["y"].F, o["w"].F, o["h"].F, 0, 3); Block(-40, -40, W + 80, 40, 0, 3); Block(-40, H, W + 80, 40, 0, 3); Block(-40, 0, 40, H, 0, 3); Block(W, 0, 40, H, 0, 3);
        foreach (var w in L["wall"].a) { Box(w["x"].F, w["y"].F, w["w"].F, w["h"].F, 0, 2.7f, Mat("Concrete")); Box(w["x"].F - 3, w["y"].F, w["w"].F + 6, w["h"].F, 2.7f, 2.85f, Mat("ConcreteDark")); Box(w["x"].F - 1, w["y"].F, w["w"].F + 2, w["h"].F, 1.2f, 1.45f, Mat("Yellow")); }
        foreach (var p in L["portals"].a ?? new List<J>()) { float x = p["x"].F, y = p["y"].F, w = p["w"].F, h = p["h"].F; for (int i = 0; i < 6; i++) Box(x, y + i * h / 6, w, h / 6, 0, .06f + (p["dir"].F > 0 ? 5 - i : i) * .09f, Mat("ConcreteDark")); Box(x - 5, y, 4, h, 0, .75f, Mat("GlowBlue")); Box(x + w + 1, y, 4, h, 0, .75f, Mat("GlowBlue")); }
        foreach (var e in new[] { new Vector4(-40, -40, W + 80, 40), new Vector4(-40, H, W + 80, 40), new Vector4(-40, 0, 40, H), new Vector4(W, 0, 40, H) }) Box(e.x, e.y, e.z, e.w, 0, e.y == H ? .9f : 2.4f, Mat("ConcreteDark"));
        // first person: full-height walls and ceilings
        tall = true; bool indoor = th == "hospital" || th == "subway"; if (indoor) Ceil(-40, -40, W + 80, H + 80, 3.3f, C("#5d6266"));
        foreach (var a in L["areas"].a ?? new List<J>()) { var k = a["k"].S; if (k != "park" && k != "lot") Ceil(a["x"].F, a["y"].F, a["w"].F, a["h"].F, 3, C(k == "school" ? "#8d8270" : "#7e8488")); }
        if (th == "deadcity" && L["floors"].Count > 1) { var b = L["floors"][1]; Ceil(b["x"].F, b["y"].F, b["w"].F, b["h"].F, 3.02f, C("#4a4c50")); }
        foreach (var e in new[] { new Vector4(-40, -40, W + 80, 40), new Vector4(-40, H, W + 80, 40), new Vector4(-40, 0, 40, H), new Vector4(W, 0, 40, H) }) Box(e.x, e.y, e.z, e.w, .8f, 4, Mat("ConcreteDark"));
        foreach (var w in L["wall"].a) Box(w["x"].F, w["y"].F, w["w"].F, w["h"].F, 2.8f, 3.6f, Mat("Concrete")); tall = false;
        vault = vaultDoor = vaultRoof = null; if (L["vault"].o != null) Vault(L["vault"]);
        AddModel("keypad", V(L["keypad"]["x"].F + 38, L["keypad"]["y"].F), -90, Vector3.one);
        var d = L["door"]; gateHome = V(d["x"].F + d["w"].F / 2, d["y"].F + d["h"].F / 2); gate = Spawn("gate", root.transform, gateHome, 90);
        foreach (var kv in parts) { var m = new Mesh { indexFormat = IndexFormat.UInt32 }; m.CombineMeshes(kv.Value.ToArray(), true, true); Wrap(m); var g = new GameObject("chunk", typeof(MeshFilter), typeof(MeshRenderer)); g.transform.SetParent(kv.Key.Item4 ? tallRoot.transform : root.transform); if (kv.Key.Item4) g.GetComponent<MeshRenderer>().shadowCastingMode = ShadowCastingMode.Off; g.GetComponent<MeshFilter>().sharedMesh = m; g.GetComponent<MeshRenderer>().sharedMaterial = kv.Key.Item3; }
        parts.Clear(); fogCol = th == "forest" ? C("#0b1410") : th == "hospital" ? C("#0a1012") : C("#0a0d14");
    }
    // Plain boxes get their surface laid on in metres, so a long wall and a short one show the same size of brick.
    static void Wrap(Mesh m) {
        var uv = m.uv; if (uv.Length == 0) return; var v = m.vertices; var n = m.normals; bool any = false;
        for (int i = 0; i < uv.Length; i++) if (uv[i].x < -900) { any = true; float ax = Mathf.Abs(n[i].x), ay = Mathf.Abs(n[i].y), az = Mathf.Abs(n[i].z); uv[i] = ay >= ax && ay >= az ? new Vector2(v[i].x, v[i].z) : ax > az ? new Vector2(v[i].z, v[i].y) : new Vector2(v[i].x, v[i].y); }
        if (any) { m.uv = uv; m.RecalculateTangents(); }
    }
    void Ceil(float x, float y, float w, float h, float up, Color c) { Floor(x, y, w, h, "tile", c, up, .9f); var t = root.transform.GetChild(root.transform.childCount - 1); t.SetParent(tallRoot.transform); t.rotation = Quaternion.Euler(-90, 0, 0); }
    void Streets(J L) {   // lamp posts, dead, along clear spots: scenery only
        var ob = L["obstacles"].a; float W = L["gateX"].F, H = L["theme"].S == "deadcity" ? 4200 : L["h"].F;
        for (float x = 300; x < W - 100; x += 620) for (float y = 60; y < H; y += 700) { bool hit = false; foreach (var o in ob) if (x > o["x"].F - 30 && x < o["x"].F + o["w"].F + 30 && y > o["y"].F - 30 && y < o["y"].F + o["h"].F + 30) { hit = true; break; } foreach (var a in L["areas"].a) if (x > a["x"].F - 30 && x < a["x"].F + a["w"].F + 30 && y > a["y"].F - 30 && y < a["y"].F + a["h"].F + 30) { hit = true; break; } if (!hit) AddModel("lamp", V(x, y), 180, new Vector3(.9f, .9f, .9f), "GlowWarm", Mat("Glass")); }
    }
    void Obstacle(J o) {
        float x = o["x"].F, y = o["y"].F, w = o["w"].F, h = o["h"].F, small = Mathf.Min(w, h) * U; var k = o["kind"].S;
        switch (k) {
            case "void": Box(x, y, w, h, .0f, .03f, Mat("Black")); break;
            case "building": {
                float s = (3f + Hash(o) * 1f) / 3f, top = 3 * s; Box(x + 3, y + 3, w - 6, h - 6, 0, top - .12f, Mat("ConcreteDark"));
                for (int side = 0; side < 4; side++) { bool ns = side < 2; float len = (ns ? w : h) * U; int n = Mathf.Max(1, Mathf.RoundToInt(len / 2)); for (int i = 0; i < n; i++) { float t = (i + .5f) / n, r = Hash(o, i * 7 + side * 31); var p = side == 0 ? V(x + w * t, y + h) : side == 1 ? V(x + w * t, y) : side == 2 ? V(x, y + h * t) : V(x + w, y + h * t); AddModel(i == n / 2 && side == (int)(Hash(o, 5) * 4) ? "wall_door" : r < .14f ? "wall_lit" : r < .34f ? "wall_board" : "wall_dark", p, side == 0 ? 180 : side == 1 ? 0 : side == 2 ? -90 : 90, new Vector3(len / n / 2, s, 1)); } }
                Box(x, y, w, 8, top - .1f, top + .25f, Mat("Concrete")); Box(x, y + h - 8, w, 8, top - .1f, top + .25f, Mat("Concrete")); Box(x, y, 8, h, top - .1f, top + .25f, Mat("Concrete")); Box(x + w - 8, y, 8, h, top - .1f, top + .25f, Mat("Concrete"));
                if (small > 3) { AddModel("roofunit", V(x + w * .3f, y + h * .3f, top - .12f), 0, Vector3.one); AddModel("roofunit", V(x + w * .7f, y + h * .65f, top - .12f), 90, Vector3.one); } break; }
            case "ward": {
                float T = 9; var wm = Tint("White", C("#b4c1ba")); var st = Tint("White", C("#5f9488")); Floor(x, y, w, h, "tile", C("#7e918a"), .02f, .5f);
                void Wl(float a, float b, float c, float d) { Box(a, b, c, d, 0, 1.5f, wm); Box(a - .6f, b - .6f, c + 1.2f, d + 1.2f, .65f, .85f, st); }
                Wl(x, y, w, T); Wl(x, y + h - T, w, T); Wl(x, y + T, T, h - 2 * T); Wl(x + w - T, y + T, T, h - 2 * T);
                tall = true; void Up(float a, float b, float c, float d) => Box(a, b, c, d, 1.5f, 3.3f, wm); Up(x, y, w, T); Up(x, y + h - T, w, T); Up(x, y + T, T, h - 2 * T); Up(x + w - T, y + T, T, h - 2 * T); tall = false; int beds = Mathf.Max(1, (int)((w - 30) / 70)); for (int i = 0; i < beds; i++) AddModel("bed", V(x + 35 + i * ((w - 50) / beds), y + 60), 90, new Vector3(.9f, 1, .8f)); break; }
            case "bwall": {
                if (o["s"].S == "bars") { bool ac = w >= h; float len = ac ? w : h; int n = Mathf.Max(2, Mathf.RoundToInt(len / 11)); for (int i = 0; i < n; i++) { float u = 3 + i * (len - 6) / (n - 1); if (ac) Box(x + u - 1, y + h / 2 - 1, 2, 2, 0, 2, Mat("Steel")); else Box(x + w / 2 - 1, y + u - 1, 2, 2, 0, 2, Mat("Steel")); } foreach (var z in new[] { .1f, 1.95f }) if (ac) Box(x, y + h / 2 - 2, w, 4, z, z + .09f, Mat("SteelDark")); else Box(x + w / 2 - 2, y, 4, h, z, z + .09f, Mat("SteelDark")); break; }
                var wm = Tint("White", C(Wall(o["s"].S, 1))); var st = Tint("White", C(Wall(o["s"].S, 2))); Box(x, y, w, h, 0, 1.45f, wm); Box(x - .6f, y - .6f, w + 1.2f, h + 1.2f, 0, .16f, st); Box(x - .6f, y - .6f, w + 1.2f, h + 1.2f, .6f, .78f, st); Box(x - 1, y - 1, w + 2, h + 2, 1.45f, 1.5f, Mat("ConcreteDark")); tall = true; Box(x, y, w, h, 1.5f, 3, wm); tall = false; break; }
            case "pillar": Fit(k, o, .9f); tall = true; Box(x + 2, y + 2, w - 4, h - 4, 2.6f, 3.3f, Mat("Concrete")); tall = false; break;
            case "car": Fit("car", o, 1, false, "Paint", Tint("Paint", C(new[] { "#7d3a31", "#34566e", "#77745f", "#3f5a45" }[(int)(Hash(o) * 4)]))); break;
            case "tree": Fit(Hash(o) > .5f ? "tree_a" : "tree_b", o, 1.25f, true); break;
            case "rock": Fit("rock", o, small * .7f); break;
            case "log": Fit("log", o, small * 1.2f); break;
            case "crate": Fit("crate", o, small * .85f); break;
            case "boiler": Fit("boiler", o, 1, true); break;
            case "locker": Fit("locker", o, 1, false, "Blue", Mat(Hash(o) > .5f ? "Blue" : "Goods1")); break;
            case "bed": case "cabinet": case "bench": case "turnstile": case "shelf": case "desk": case "table": case "counter": case "train": Fit(k, o, 1); break;
            default: Fit("crate", o, small * .85f); break;
        }
    }
    // The vault: a steel room with a key inside. Shut and roofed until the power comes on, then the door sinks and the roof goes.
    GameObject vault, vaultDoor, vaultRoof; float vaultT;
    public static Rect[] VaultWalls(J v) { float x = v["x"].F, y = v["y"].F, w = v["w"].F, h = v["h"].F, t = v["wall"].F; return new[] { new Rect(x, y, w, t), new Rect(x, y + t, t, h - t), new Rect(x + w - t, y + t, t, h - t) }; }
    void Vault(J v) {
        vaultT = 0; vault = new GameObject("Vault"); vault.transform.SetParent(root.transform); float x = v["x"].F, y = v["y"].F, w = v["w"].F, h = v["h"].F, t = v["wall"].F; var col = C(v["color"].S);
        GameObject Slab(Transform p, float a, float b, float c, float d, float lo, float hi, Material m) { var g = GameObject.CreatePrimitive(PrimitiveType.Cube); g.transform.SetParent(p); g.transform.position = V(a + c / 2, b + d / 2, (lo + hi) / 2); g.transform.localScale = new Vector3(c * U, hi - lo, d * U); g.GetComponent<MeshRenderer>().sharedMaterial = m; return g; }
        var glow = Tint("GlowBlue", Deep(col)); foreach (var q in VaultWalls(v)) { Slab(vault.transform, q.x, q.y, q.width, q.height, 0, 2.2f, Mat("Steel")); Slab(vault.transform, q.x - 1, q.y - 1, q.width + 2, q.height + 2, 0, .2f, Mat("SteelDark")); Slab(vault.transform, q.x - .8f, q.y - .8f, q.width + 1.6f, q.height + 1.6f, 1.75f, 1.83f, glow); }
        vaultDoor = new GameObject("door"); vaultDoor.transform.SetParent(vault.transform); var dt = vaultDoor.transform; float dy = y + h - t; Slab(dt, x + t, dy, w - 2 * t, t, 0, 2.1f, Mat("SteelDark")); for (int i = 0; i < 5; i++) Slab(dt, x + t + (w - 2 * t) * (i + .3f) / 5, dy + t - .5f, 10, 2, .1f, .4f, Mat("Yellow")); Slab(dt, x + w / 2 - 12, dy + t - .5f, 24, 3, 1, 1.5f, glow);
        vaultRoof = new GameObject("roof"); vaultRoof.transform.SetParent(vault.transform); var rt = vaultRoof.transform; Slab(rt, x, y, w, h, 2.2f, 2.35f, Mat("SteelDark")); Slab(rt, x + w / 2 - 6, y + 30, 12, h - 60, 2.35f, 2.39f, glow); Slab(rt, x + 30, y + h / 2 - 6, w - 60, 12, 2.35f, 2.39f, glow);
    }
    public static Color Deep(Color c) => new Color(c.r * c.r * c.r, c.g * c.g * c.g, c.b * c.b * c.b) * .55f;
    float gateT; public void Tick(bool open, bool vaultOpen) { if (vaultDoor && vaultOpen && vaultT < 1) { vaultT = Mathf.MoveTowards(vaultT, 1, Time.deltaTime * .8f); vaultDoor.transform.position = Vector3.down * vaultT * 2.2f; vaultRoof.SetActive(false); if (vaultT >= 1) vaultDoor.SetActive(false); } if (!gate) return; gateT = Mathf.MoveTowards(gateT, open ? 1 : 0, Time.deltaTime * .7f); gate.transform.position = gateHome + Vector3.down * gateT * 2.7f; }
}
