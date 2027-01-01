using System; using System.Globalization; using System.IO; using System.Runtime.InteropServices; using UnityEngine;
// Xbox and PlayStation controllers, with the same buttons as the browser version:
// 0 A/✕, 1 B/○, 2 X/□, 3 Y/△, 4 LB/L1, 5 RB/R1, 6 LT/L2, 7 RT/R2, 8 View/Create, 9 Menu/Options, 10 L3, 11 R3, 12-15 D-pad up, down, left, right.
// Sticks point right and down, like the screen. A Mac reads them through Apple's GameController, Windows through XInput, with PlayStation controllers read as plain joysticks.
public class Pad {
    public const int A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5, LT = 6, RT = 7, VIEW = 8, MENU = 9, L3 = 10, R3 = 11, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
    static readonly string[] XB = { "A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Menu", "L3", "R3", "D-pad up", "D-pad down", "D-pad left", "D-pad right" }, PS = { "✕", "○", "□", "△", "L1", "R1", "L2", "R2", "Create", "Options", "L3", "R3", "D-pad up", "D-pad down", "D-pad left", "D-pad right" };
    public bool on, ps, run; public Vector2 move, look; public Vector2Int nav; public float sens; readonly string test; readonly bool[] now = new bool[16], hit = new bool[16]; readonly float[] ax = new float[4]; Vector2Int held; float navT;
    public Pad(string testFile) { test = testFile; sens = PlayerPrefs.GetFloat("padsens", 1); }
    public bool Testing => test != null; public string Name(int b) => (ps ? PS : XB)[b]; public bool Down(int b) => on && now[b]; public bool Hit(int b) => on && hit[b];
    public bool Take(int b) { bool h = Hit(b); hit[b] = false; return h; }   // a press counts for one thing only
    static Vector2 Zone(float x, float y, float dead) { var v = new Vector2(x, y); float m = v.magnitude; return m < dead ? Vector2.zero : v / m * Mathf.Clamp01((m - dead) / (.97f - dead)); }
    // Once a frame. stick: the left stick may move through menus too. True the moment the controller takes over from mouse and keyboard.
    public bool Tick(float dt, bool stick) {
        Span<bool> was = stackalloc bool[16]; for (int i = 0; i < 16; i++) { was[i] = now[i]; now[i] = false; } Array.Clear(ax, 0, 4);
        if (test != null) ReadTest(); else if (Application.isFocused) { try { Read(); } catch (Exception e) { if (!broken) Debug.LogWarning("Controller: " + e.Message); broken = true; } }
        bool used = false; for (int i = 0; i < 16; i++) { hit[i] = now[i] && !was[i]; used |= hit[i]; } move = Zone(ax[0], ax[1], .2f); look = Zone(ax[2], ax[3], .15f); used |= move.sqrMagnitude > .1f || look.sqrMagnitude > .1f; bool first = used && !on; if (used) on = true; else if (on && Mathf.Abs(Input.GetAxisRaw("Mouse X")) + Mathf.Abs(Input.GetAxisRaw("Mouse Y")) > .6f) on = false;
        if (now[L3]) run = true; else if (move.magnitude < .3f) run = false;   // press once to run, until you let go of the stick
        var d = new Vector2Int((now[RIGHT] ? 1 : 0) - (now[LEFT] ? 1 : 0), (now[DOWN] ? 1 : 0) - (now[UP] ? 1 : 0)); if (d == Vector2Int.zero && stick && move.magnitude > .55f) d = Mathf.Abs(move.x) > Mathf.Abs(move.y) ? new Vector2Int(move.x > 0 ? 1 : -1, 0) : new Vector2Int(0, move.y > 0 ? 1 : -1);
        nav = Vector2Int.zero; if (d != held) { held = d; nav = d; navT = .38f; } else if (d != Vector2Int.zero && (navT -= dt) <= 0) { nav = d; navT = .11f; } if (!on) nav = Vector2Int.zero; if (rumbleEnd > 0 && Time.unscaledTime > rumbleEnd) { rumbleEnd = 0; Shake(0, 0); } return first;
    }
    bool broken; float rumbleEnd; public void Rumble(float strong, float weak, float s) { if (!on || test != null) return; rumbleEnd = Time.unscaledTime + s; Shake(strong, weak); } public void Stop() { if (rumbleEnd > 0) Shake(0, 0); rumbleEnd = 0; }
    // For tests: a file with "lx ly rx ry" and then the buttons that are down.
    void ReadTest() { string[] w; try { w = File.ReadAllText(test).Split(new[] { ' ', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries); } catch (Exception) { return; } for (int i = 0; i < w.Length; i++) { if (w[i] == "ps") ps = true; else if (i < 4) float.TryParse(w[i], NumberStyles.Float, CultureInfo.InvariantCulture, out ax[i]); else if (int.TryParse(w[i], out int b) && b >= 0 && b < 16) now[b] = true; } }
#if UNITY_STANDALONE_OSX
    const string OBJC = "/usr/lib/libobjc.A.dylib"; [DllImport("/usr/lib/libSystem.B.dylib")] static extern IntPtr dlopen(string path, int mode); [DllImport(OBJC)] static extern IntPtr objc_getClass(string n); [DllImport(OBJC)] static extern IntPtr sel_registerName(string n);
    [DllImport(OBJC, EntryPoint = "objc_msgSend")] static extern IntPtr Get(IntPtr o, IntPtr s); [DllImport(OBJC, EntryPoint = "objc_msgSend")] static extern IntPtr At(IntPtr o, IntPtr s, IntPtr i); [DllImport(OBJC, EntryPoint = "objc_msgSend")] static extern float Float(IntPtr o, IntPtr s);
    static IntPtr S(string n) => sel_registerName(n); static IntPtr cls; static readonly IntPtr VALUE = S("value"), XAXIS = S("xAxis"), YAXIS = S("yAxis"), LIST = S("controllers"), CURRENT = S("current"), COUNT = S("count"), ITEM = S("objectAtIndex:"), EXT = S("extendedGamepad"), KIND = S("productCategory"), UTF8 = S("UTF8String");
    static readonly IntPtr[] BUTTONS = Array.ConvertAll(new[] { "buttonA", "buttonB", "buttonX", "buttonY", "leftShoulder", "rightShoulder", "leftTrigger", "rightTrigger", "buttonOptions", "buttonMenu", "leftThumbstickButton", "rightThumbstickButton" }, S), SIDES = Array.ConvertAll(new[] { "up", "down", "left", "right" }, S); static readonly IntPtr DPAD = S("dpad"), LSTICK = S("leftThumbstick"), RSTICK = S("rightThumbstick"); IntPtr known;
    static float Value(IntPtr o) => o == IntPtr.Zero ? 0 : Float(o, VALUE);   // missing buttons count as not pressed
    void Read() {
        if (cls == IntPtr.Zero) { dlopen("/System/Library/Frameworks/GameController.framework/GameController", 1); cls = objc_getClass("GCController"); if (cls == IntPtr.Zero) return; }
        var c = Get(cls, CURRENT); var g = c == IntPtr.Zero ? c : Get(c, EXT); if (g == IntPtr.Zero) { var l = Get(cls, LIST); long n = l == IntPtr.Zero ? 0 : (long)Get(l, COUNT); for (long i = 0; i < n && g == IntPtr.Zero; i++) { c = At(l, ITEM, (IntPtr)i); g = Get(c, EXT); } } if (g == IntPtr.Zero) { known = g; return; }
        if (c != known) { known = c; var k = Get(c, KIND); string s = k == IntPtr.Zero ? "" : Marshal.PtrToStringAnsi(Get(k, UTF8)) ?? ""; ps = s.StartsWith("Dual"); Debug.Log("CONTROLLER " + s); }
        for (int i = 0; i < 12; i++) now[i] = Value(Get(g, BUTTONS[i])) > .35f; var d = Get(g, DPAD); for (int i = 0; i < 4; i++) now[12 + i] = Value(Get(d, SIDES[i])) > .35f;
        var a = Get(g, LSTICK); ax[0] = Value(Get(a, XAXIS)); ax[1] = -Value(Get(a, YAXIS)); a = Get(g, RSTICK); ax[2] = Value(Get(a, XAXIS)); ax[3] = -Value(Get(a, YAXIS));
    }
    void Shake(float strong, float weak) { }   // no rumble on a Mac yet
#else
    [StructLayout(LayoutKind.Sequential)] struct State { public uint packet; public ushort buttons; public byte lt, rt; public short lx, ly, rx, ry; } [StructLayout(LayoutKind.Sequential)] struct Motors { public ushort strong, weak; }
    [DllImport("xinput1_4.dll")] static extern uint XInputGetState(uint i, out State s); [DllImport("xinput1_4.dll")] static extern uint XInputSetState(uint i, ref Motors m);
    static readonly int[] BITS = { 0x1000, 0x2000, 0x4000, 0x8000, 0x100, 0x200, 0, 0, 0x20, 0x10, 0x40, 0x80, 1, 2, 4, 8 }, SONY = { 1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11 }; int slot = -1, sony = -1; float lookT;
    [StructLayout(LayoutKind.Sequential)] struct Joy { public uint size, flags, x, y, z, r, u, v, buttons, count, pov, a, b; }   // x, y: left stick. z, r: right stick
    [DllImport("winmm.dll")] static extern uint joyGetPosEx(uint id, ref Joy j); [DllImport("winmm.dll")] static extern uint joyGetDevCapsW(UIntPtr id, byte[] caps, uint size);
    static bool ReadJoy(int id, out Joy j) { j = new Joy { size = 52, flags = 255 }; return joyGetPosEx((uint)id, ref j) == 0; }
    static int FindSony() { if (!Array.Exists(Input.GetJoystickNames(), n => !string.IsNullOrEmpty(n))) return -1; var caps = new byte[728]; for (int i = 0; i < 16; i++) if (joyGetDevCapsW((UIntPtr)(uint)i, caps, 728) == 0 && BitConverter.ToUInt16(caps, 0) == 0x054c && ReadJoy(i, out _)) return i; return -1; }   // 054c is Sony
    void Read() {
        State s = default; if (slot >= 0 && XInputGetState((uint)slot, out s) != 0) slot = -1;
        if (slot < 0 && Time.unscaledTime > lookT) { lookT = Time.unscaledTime + 2; for (uint i = 0; i < 4; i++) if (XInputGetState(i, out s) == 0) { slot = (int)i; Debug.Log("CONTROLLER Xbox"); break; } int had = sony; if (slot >= 0) sony = -1; else if (sony < 0) sony = FindSony(); if (sony >= 0 && had < 0) Debug.Log("CONTROLLER PlayStation"); }   // asking an empty slot is slow, so not every frame
        if (slot >= 0) { ps = false; for (int i = 0; i < 16; i++) now[i] = (s.buttons & BITS[i]) != 0; now[LT] = s.lt > 89; now[RT] = s.rt > 89; ax[0] = s.lx / 32767f; ax[1] = -s.ly / 32767f; ax[2] = s.rx / 32767f; ax[3] = -s.ry / 32767f; }
        else if (sony >= 0) { if (!ReadJoy(sony, out var j)) { sony = -1; return; } ps = true; for (int i = 0; i < 12; i++) now[i] = (j.buttons >> SONY[i] & 1) != 0; ax[0] = Stick(j.x); ax[1] = Stick(j.y); ax[2] = Stick(j.z); ax[3] = Stick(j.r); if (j.pov < 36000) { now[UP] = j.pov >= 31500 || j.pov <= 4500; now[RIGHT] = j.pov >= 4500 && j.pov <= 13500; now[DOWN] = j.pov >= 13500 && j.pov <= 22500; now[LEFT] = j.pov >= 22500 && j.pov <= 31500; } }
    }
    static float Stick(uint v) => Mathf.Clamp(v / 32767.5f - 1, -1, 1);
    void Shake(float strong, float weak) { if (slot < 0) return; var m = new Motors { strong = (ushort)(strong * 65535), weak = (ushort)(weak * 65535) }; try { XInputSetState((uint)slot, ref m); } catch (Exception) { } }
#endif
}
