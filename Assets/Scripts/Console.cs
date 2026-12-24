using System; using System.Collections.Generic; using System.Globalization; using System.Linq; using UnityEngine;
// The console: ~ opens and closes it, on every screen. The game keeps running behind it.
public class Console {
    readonly Game g; public bool open; string line = "", draft = ""; readonly List<(string t, Color c)> log = new List<(string, Color)>(); readonly List<string> past = new List<string>(); int back, scroll, keyFrame = -1; bool focus; GUIStyle st, field; Texture2D white;
    static readonly Color Ink = new Color(.9f, .93f, .95f), Dim = new Color(.6f, .67f, .73f), Gold = new Color(1, .83f, .3f), Red = new Color(1, .45f, .38f);
    readonly List<(string name, string args, string what, Action<string[]> run)> cmds = new List<(string, string, string, Action<string[]>)>();
    public Console(Game g) {
        this.g = g; void C(string n, string a, string w, Action<string[]> r) => cmds.Add((n, a, w, r));
        C("help", "", "list every command", a => { foreach (var c in cmds) Print("  " + (c.name + " " + c.args).PadRight(32) + c.what, Ink); });
        C("clear", "", "empty the console", a => log.Clear());
        C("status", "", "server, lobby, level and frame rate", a => { Print($"screen {g.screen}   {Mathf.RoundToInt(g.fps)} fps   {Screen.width} x {Screen.height}", Ink); if (g.screen != "menu") Print($"lobby {g.code}   players {(g.screen == "game" ? g.people.Count : g.lobby?["players"].Count ?? 0)}" + (g.screen == "game" && g.snap != null ? $"   level {g.snap["lv"].I}" : ""), Ink); });
        C("players", "", "everyone in this game, with kills and score", a => { if (g.screen == "game") foreach (var p in g.people.Values) Print($"  {p.name}   {p.s["k"].I} kills   {p.s["sc"].I} points   {p.s["hp"].I} health" + (p.s["dd"].B ? "   dead" : p.s["dn"].B ? "   down" : ""), Ink); else if (g.lobby != null) foreach (var p in g.lobby["players"].a) Print("  " + p["name"].S, Ink); else Print("You are not in a game.", Dim); });
        C("view", "first | top", "switch the camera", a => { if (a.Length > 0 && a[0] != "first" && a[0] != "top") { Print("Use: view first, or view top", Red); return; } if (a.Length == 0 || (a[0] == "first") != g.fp.First) { if (g.fp.rule != "any") { Print("The host has set the view for this lobby.", Red); return; } g.fp.Toggle(); } Print("view is " + (g.fp.First ? "first" : "top"), Ink); });
        Num("fov", 60, 110, "how wide first person sees", () => g.fp.fov, v => { g.fp.fov = v; PlayerPrefs.SetFloat("fov", v); });
        Num("mouse", .2f, 4, "mouse speed in first person", () => g.fp.sens, v => { g.fp.sens = v; PlayerPrefs.SetFloat("sens", v); });
        Num("volume", 0, 100, "sound volume", () => AudioListener.volume * 100, v => { AudioListener.volume = v / 100; PlayerPrefs.SetFloat("vol", v / 100); });
        Num("bright", .6f, 2.5f, "brightness", () => g.bright, v => { g.bright = v; PlayerPrefs.SetFloat("bright", v); });
        Num("graphics", 0, 2, "0 low, 1 medium, 2 high", () => g.quality, v => g.ApplyQuality(Mathf.RoundToInt(v)));
        Num("maxfps", 30, 500, "frame rate limit, until you quit", () => Application.targetFrameRate, v => Application.targetFrameRate = Mathf.RoundToInt(v));
        C("cannon", "pea | rail | support", "spend a shoulder cannon upgrade", a => { int b = a.Length == 0 ? -1 : Array.IndexOf(new[] { "pea", "rail", "support" }, a[0]); var me = g.Me; if (b < 0) Print("Use: cannon pea, cannon rail or cannon support", Red); else if (g.screen != "game" || me == null) Print("You are not in a game.", Red); else if (me["cn"][b].I >= 4) Print("That branch is already full.", Red); else if (me["cp"].I < 1) Print("No upgrades to spend. You get one every XP level.", Red); else g.Send("cannon", "\"b\":" + b); });
        C("leave", "", "leave this lobby or game", a => { if (g.screen == "menu") Print("You are not in a game.", Dim); else { g.Leave(); Print("Left the game.", Ink); } });
        C("quit", "", "close Swarmlock", a => Application.Quit());
        Print("Swarmlock 3D console. Type help for the commands, Tab to finish a word, ~ to close.", Gold);
        Application.logMessageReceived += (m, s, t) => { if (t == LogType.Error || t == LogType.Exception) Print("error: " + m, Red); };
    }
    void Num(string n, float lo, float hi, string what, Func<float> get, Action<float> set) => cmds.Add((n, lo.ToString("0.#", CultureInfo.InvariantCulture) + " to " + hi.ToString("0.#", CultureInfo.InvariantCulture), what, a => {
        if (a.Length > 0) { if (!float.TryParse(a[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var v) || float.IsNaN(v) || v < lo || v > hi) { Print(FormattableString.Invariant($"{n} needs a number from {lo:0.#} to {hi:0.#}"), Red); return; } set(v); }
        Print(FormattableString.Invariant($"{n} is {get():0.##}"), Ink); }));
    public void Print(string t, Color c) { foreach (var l in t.Split('\n')) log.Add((l, c)); if (log.Count > 400) log.RemoveRange(0, log.Count - 400); scroll = 0; }
    public void Heard(string t) => Print(t, Dim);   // messages from the game itself
    public void Run(string s) {
        s = s.Trim(); if (s == "") return; Print("> " + s, Gold); past.Remove(s); past.Add(s); var w = s.ToLowerInvariant().Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries); var c = cmds.FirstOrDefault(q => q.name == w[0]);
        if (c.run == null) Print("There is no command called " + w[0] + ". Type help for the list.", Red); else c.run(w.Skip(1).ToArray());
    }
    void Toggle() { open = !open; line = draft = ""; back = scroll = 0; focus = open; if (!open) { GUIUtility.keyboardControl = 0; } }
    // Runs before the rest of the screen, so nothing typed here reaches a text box or button behind it.
    public void Keys() {
        var e = Event.current; if (e.type != EventType.KeyDown) return; bool tick = e.character == '`' || e.character == '~';
        if (e.keyCode == KeyCode.BackQuote || tick) { if (Time.frameCount > keyFrame + 1) Toggle(); keyFrame = Time.frameCount; e.Use(); return; }   // the key and its letter arrive as two events; other keyboard layouts may only send the letter
        if (!open) return;
        switch (e.keyCode) {
            case KeyCode.Escape: Toggle(); e.Use(); break;
            case KeyCode.Return: case KeyCode.KeypadEnter: { var s = line; line = ""; back = 0; focus = true; e.Use(); Run(s); break; }
            case KeyCode.UpArrow: if (back < past.Count) { if (back == 0) draft = line; back++; line = past[past.Count - back]; End(); } e.Use(); break;
            case KeyCode.DownArrow: if (back > 0) { back--; line = back == 0 ? draft : past[past.Count - back]; End(); } e.Use(); break;
            case KeyCode.PageUp: scroll += 8; e.Use(); break; case KeyCode.PageDown: scroll -= 8; e.Use(); break;
            case KeyCode.Tab: { var m = cmds.Where(c => line != "" && c.name.StartsWith(line.ToLowerInvariant())).ToList(); if (m.Count == 1) { line = m[0].name + " "; End(); } else if (m.Count > 1) Print(string.Join("   ", m.Select(c => c.name)), Dim); e.Use(); break; }
            default: if (e.character == '\n' || e.character == '\t') e.Use(); break;
        }
    }
    int caret; void End() => caret = 2;
    public void Draw() {
        if (!open) return; float s = Screen.height / 1080f, W = Screen.width / s, H = 500; GUI.matrix = Matrix4x4.Scale(new Vector3(s, s, 1)); GUI.color = Color.white;
        if (!white) { white = new Texture2D(1, 1); white.SetPixel(0, 0, Color.white); white.Apply(); var f = Font.CreateDynamicFontFromOSFont(new[] { "Consolas", "Courier New" }, 22); st = new GUIStyle(GUI.skin.label) { font = f, fontSize = 22, richText = false, wordWrap = false, clipping = TextClipping.Clip, padding = new RectOffset() }; st.normal.textColor = st.hover.textColor = Color.white; field = new GUIStyle(st); field.focused.textColor = field.active.textColor = Color.white; }
        void Box(float y, float h, Color c) { GUI.color = c; GUI.DrawTexture(new Rect(0, y, W, h), white); GUI.color = Color.white; }
        Box(0, H, new Color(.03f, .04f, .055f, .94f)); Box(H, 3, new Color(.95f, .32f, .22f)); Box(H - 46, 1, new Color(1, 1, 1, .15f));
        var e = Event.current; if (e.type == EventType.ScrollWheel) { scroll += e.delta.y < 0 ? 3 : -3; e.Use(); }
        const float LH = 27; int rows = (int)((H - 60) / LH); scroll = Mathf.Clamp(scroll, 0, Mathf.Max(0, log.Count - rows)); int last = log.Count - scroll;
        for (int i = Mathf.Max(0, last - rows); i < last; i++) { GUI.color = log[i].c; GUI.Label(new Rect(24, H - 52 - (last - i) * LH, W - 48, LH + 2), log[i].t, st); }
        GUI.color = Gold; GUI.Label(new Rect(24, H - 38, 20, 30), ">", st); GUI.color = Color.white; GUI.SetNextControlName("console"); line = GUI.TextField(new Rect(48, H - 38, W - 72, 30), line, 120, field);
        if (focus && e.type == EventType.Repaint || GUI.GetNameOfFocusedControl() != "console") { GUI.FocusControl("console"); focus = false; }
        if (caret > 0 && e.type == EventType.Repaint) { caret--; if (GUIUtility.GetStateObject(typeof(TextEditor), GUIUtility.keyboardControl) is TextEditor t) { t.text = line; t.MoveTextEnd(); } }
    }
}
