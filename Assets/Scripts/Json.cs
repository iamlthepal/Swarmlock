using System.Collections.Generic;
using System.Globalization;
using System.Text;
// Small JSON reader for the server's messages. Missing values read as 0, "" or empty.
public class J {
    public Dictionary<string, J> o; public List<J> a; public string s; public double n; public bool isNum;
    static readonly J Nil = new J();
    public J this[string k] => o != null && o.TryGetValue(k, out var v) ? v : Nil;
    public J this[int i] => a != null && i >= 0 && i < a.Count ? a[i] : Nil;
    public int Count => a?.Count ?? 0;
    public float F => (float)n; public int I => (int)n; public bool B => n != 0 || o != null || a != null || !string.IsNullOrEmpty(s);
    public string S => s ?? (isNum ? n.ToString(CultureInfo.InvariantCulture) : ""); public bool IsNull => o == null && a == null && s == null && !isNum;
    public bool Has(string k) => o != null && o.ContainsKey(k);
    public static J Parse(string t) { int i = 0; return Val(t, ref i); }
    static void Ws(string t, ref int i) { while (i < t.Length && t[i] <= ' ') i++; }
    static J Val(string t, ref int i) {
        Ws(t, ref i); char c = t[i];
        if (c == '{') {
            var r = new J { o = new Dictionary<string, J>() }; i++; Ws(t, ref i);
            if (t[i] == '}') { i++; return r; }
            while (true) { Ws(t, ref i); var k = Str(t, ref i); Ws(t, ref i); i++; r.o[k] = Val(t, ref i); Ws(t, ref i); if (t[i++] == '}') return r; }
        }
        if (c == '[') {
            var r = new J { a = new List<J>() }; i++; Ws(t, ref i);
            if (t[i] == ']') { i++; return r; }
            while (true) { r.a.Add(Val(t, ref i)); Ws(t, ref i); if (t[i++] == ']') return r; }
        }
        if (c == '"') return new J { s = Str(t, ref i) };
        if (c == 't') { i += 4; return new J { n = 1, isNum = true }; }
        if (c == 'f') { i += 5; return new J { n = 0, isNum = true }; }
        if (c == 'n') { i += 4; return Nil; }
        int st = i; while (i < t.Length && "+-0123456789.eE".IndexOf(t[i]) >= 0) i++;
        if (i == st) throw new System.FormatException("bad json at " + i);
        return new J { n = double.Parse(t.Substring(st, i - st), CultureInfo.InvariantCulture), isNum = true };
    }
    static string Str(string t, ref int i) {
        var b = new StringBuilder(); i++;
        while (t[i] != '"') {
            if (t[i] == '\\') { i++; switch (t[i]) { case 'n': b.Append('\n'); break; case 't': b.Append('\t'); break; case 'r': break; case 'b': case 'f': break;
                case 'u': b.Append((char)int.Parse(t.Substring(i + 1, 4), NumberStyles.HexNumber)); i += 4; break; default: b.Append(t[i]); break; } }
            else b.Append(t[i]);
            i++;
        }
        i++; return b.ToString();
    }
    public static string Q(string s) { var b = new StringBuilder("\""); foreach (var c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c >= ' ') b.Append(c); } return b.Append('"').ToString(); }
}
