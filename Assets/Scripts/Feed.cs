using System.Collections.Generic; using System.Linq; using UnityEngine;
// The list in the top right corner: who is killing what, and who found, fixed or finished something important.
public class Feed {
    public class Row { public string name, text; public Color color, ink; public float end, last; public int[] kills; public int id, total, heads; }
    public const float STREAK = 2.5f;   // the server's own time limit between two kills of one streak
    static readonly string[] One = { "zombie", "runner", "brute", "boss" }; static readonly Color Gold = new Color(1, .83f, .3f), Ink = new Color(.93f, .95f, .97f), Red = new Color(1, .5f, .42f), Green = new Color(.5f, 1, .62f);
    public readonly List<Row> rows = new List<Row>(); readonly List<(int id, Vector2 at)> waiting = new List<(int, Vector2)>(); readonly List<(string name, Vector2 at)> bosses = new List<(string, Vector2)>(); readonly Dictionary<int, (int by, bool entered)> keys = new Dictionary<int, (int, bool)>();
    public void Clear() { rows.Clear(); waiting.Clear(); bosses.Clear(); keys.Clear(); }
    void Add(Row r) { rows.Add(r); if (rows.Count > 7) rows.Remove(rows.FirstOrDefault(q => q.kills != null && Time.time - q.last > STREAK) ?? rows[0]); }
    void Note(Survivor p, string text, Color ink) { Add(new Row { id = p.id, name = p.name, color = p.color, text = text, ink = ink, end = Time.time + 9 }); Debug.Log("FEED " + p.name + " " + text); }
    // Points say who made a kill; the death right after it, at the same spot, says what was killed.
    public void Points(J f, Dictionary<int, Survivor> people) {
        int b = f["b"].I; if (b == 2 || !people.TryGetValue(f["id"].I, out var p)) return; var at = new Vector2(f["x"].F, f["y"].F);
        if (b == 0) { waiting.Add((p.id, at)); return; }
        string n = "the boss"; float best = 400 * 400; foreach (var q in bosses) { float d = (q.at - at).sqrMagnitude; if (d < best) { best = d; n = q.name; } } Note(p, "killed " + n, Gold);
    }
    public void Died(J f, Dictionary<int, Survivor> people) {
        var at = new Vector2(f["x"].F, f["y"].F); int i = waiting.FindIndex(w => (w.at - at).sqrMagnitude < 4); if (i < 0) return; int id = waiting[i].id, t = Mathf.Clamp(f["t"].I, 0, 2); waiting.RemoveAt(i); if (!people.TryGetValue(id, out var p)) return;
        var r = rows.LastOrDefault(q => q.id == id && q.kills != null && Time.time - q.last <= STREAK); if (r == null) Add(r = new Row { id = id, name = p.name, color = p.color, ink = Ink, kills = new int[3] });
        r.kills[t]++; r.total++; if (f["p"].I == 1) r.heads++; r.last = Time.time; r.end = Time.time + STREAK + 3.5f; r.text = "killed " + string.Join(", ", Enumerable.Range(0, 3).Where(k => r.kills[k] > 0).Select(k => r.kills[k] + " " + One[k] + (r.kills[k] > 1 ? "s" : ""))) + (r.heads > 0 ? " (" + r.heads + " headshot" + (r.heads > 1 ? "s)" : ")") : "");
    }
    // The server announces the rest in words that start with the player's name.
    public void Said(string t, Dictionary<int, Survivor> people) {
        var p = people.Values.Where(q => t.StartsWith(q.name + " ")).OrderByDescending(q => q.name.Length).FirstOrDefault(); if (p == null) return; var s = t.Substring(p.name.Length + 1);
        if (s.StartsWith("has THE KEY")) Note(p, "found THE KEY", Gold); else if (s.StartsWith("has ") && s.EndsWith(" KEY!")) Note(p, "found " + s.Substring(4, s.Length - 9).ToLowerInvariant() + " key card", Gold); else if (s.StartsWith("is carrying ")) Note(p, s, Green);
        else if (s.StartsWith("has the FUSE")) Note(p, "found a fuse", Gold); else if (s.StartsWith("has the CAR BATTERY")) Note(p, "found a car battery", Gold); else if (s.StartsWith("fitted the ")) Note(p, s.Split('.')[0] + " in the fuse box", Gold); else if (s.StartsWith("FIXED THE POWER")) Note(p, "turned on the lights", Gold);
        else if (s.StartsWith("lit a totem")) Note(p, "lit a green totem", Gold); else if (s.StartsWith("OPENED THE GATE")) Note(p, "opened the gate", Gold); else if (s.StartsWith("GOT OUT FIRST")) Note(p, "got out first", Green); else if (s.StartsWith("escaped ")) Note(p, "escaped", Green);
        else if (s.StartsWith("revived ")) Note(p, s, Green); else if (s.StartsWith("got back up")) Note(p, "got back up", Green); else if (s.StartsWith("is down")) Note(p, "is down", Red); else if (s == "bled out") Note(p, s, Red);
    }
    public void After(J m, Dictionary<int, Survivor> people) {   // once per update, when its events have been read
        waiting.Clear(); bosses.Clear(); foreach (var b in new[] { m["boss"], m["big"] }) if (b.o != null) bosses.Add((b["n"].S, new Vector2(b["x"].F, b["y"].F)));
        foreach (var k in m["keys"].a) { int id = k["id"].I; bool e = k["e"].B; if (keys.TryGetValue(id, out var was) && e && !was.entered && people.TryGetValue(was.by, out var p)) Note(p, "entered a gate code", Gold); keys[id] = (k["cr"].IsNull ? (e && keys.ContainsKey(id) ? was.by : -1) : k["cr"].I, e); }
    }
    public void Tick() => rows.RemoveAll(r => r.end < Time.time);
}
