using System; using System.Diagnostics; using System.IO; using System.Net; using System.Net.Sockets; using System.Runtime.InteropServices; using System.Threading; using System.Threading.Tasks; using UnityEngine; using Debug = UnityEngine.Debug;
// The game server that ships with the game, for "Play on my PC". It runs hidden, only this PC can reach it,
// and it closes together with the game, even after a crash: Windows sees to that there, mac-start.mjs on a Mac.
public static class OwnServer {
#if UNITY_STANDALONE_OSX && !UNITY_EDITOR
    public const string PC = "Mac"; static readonly string NODE = RuntimeInformation.ProcessArchitecture == Architecture.Arm64 ? "node-arm64" : "node-x64"; const string MAIN = "mac-start.mjs", FAILED = "Could not start the game on this Mac. Try downloading Swarmlock again."; const bool MAC = true;
#else
    public const string PC = "PC", NODE = "node.exe", MAIN = "server\\index.js", FAILED = "Could not start the game on this PC. Antivirus may have blocked it."; const bool MAC = false;
#endif
    static Process p; static int port; static IntPtr job; static readonly object gate = new object();
    static string folder; public static string Folder { get {   // next to the game; next to Build in the project folder
        if (folder != null) return folder; var exe = Path.GetDirectoryName(Path.GetFullPath(Application.dataPath)); bool Good(string d) => File.Exists(Path.Combine(d, NODE)) && File.Exists(Path.Combine(d, "server", "index.js"));
        var a = MAC ? Path.Combine(Path.GetFullPath(Application.dataPath), "Resources", "Server") : Path.Combine(exe, "Server"); if (Good(a)) return folder = a; if (Path.GetFileName(exe) == "Build") { a = Path.Combine(Path.GetDirectoryName(exe), "Server"); if (Good(a)) return folder = a; } return folder = ""; } }
    public static bool There => Folder != "";
    static bool Alive { get { try { return p != null && !p.HasExited; } catch (Exception) { return false; } } }
    static bool closed;
    // Starts it if needed and gives its address. Throws with a message for the player.
    public static string Start(string dir) {
        lock (gate) {
            if (closed) throw new Exception(""); if (Alive && Answers(port)) return "ws://127.0.0.1:" + port; Kill();
            for (int go = 0; go < 3; go++) {
                port = FreePort(); var i = new ProcessStartInfo(Path.Combine(dir, NODE), MAIN) { WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = MAC };
                i.EnvironmentVariables["PORT"] = port + ""; i.EnvironmentVariables["HOST"] = "127.0.0.1"; i.EnvironmentVariables.Remove("PUBLIC_URL"); i.EnvironmentVariables.Remove("NODE_OPTIONS");
                try { p = Process.Start(i); Tie(p); } catch (Exception e) { Debug.LogWarning("Own server: " + e.Message); Kill(); throw new Exception(FAILED); }
                for (int t = 0; t < 100 && Alive; t++) { if (Answers(port)) { Debug.Log("OWN SERVER pid " + p.Id + " port " + port); return "ws://127.0.0.1:" + port; } Thread.Sleep(100); }
                Kill();   // it stopped by itself, for example because something else took the port: try another one
            }
            throw new Exception("Could not start the game on this " + PC + ". Try installing Swarmlock again.");
        }
    }
    public static void Stop() { closed = true; if (Monitor.TryEnter(gate, 2000)) try { Kill(); } finally { Monitor.Exit(gate); } }
    static void Kill() { try { if (Alive) p.Kill(); p?.Dispose(); } catch (Exception) { } p = null; }   // only ever the one started here
    static int FreePort() { var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); int n = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return n; }
    static bool Answers(int port) => Info(port, 1000).Contains("\"port\":" + port);
    // What a server on this PC says about itself, or nothing.
    public static string Info(int port, int ms) {
        try { var r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/info"); r.Timeout = r.ReadWriteTimeout = ms; r.Proxy = null; r.KeepAlive = false; using (var a = r.GetResponse()) using (var s = new StreamReader(a.GetResponseStream())) return s.ReadToEnd(); } catch (Exception) { return ""; }
    }
#if UNITY_STANDALONE_OSX && !UNITY_EDITOR
    static void Tie(Process q) { }   // mac-start.mjs notices when the game is gone
#else
    // A Windows job closes everything in it when its last handle goes, which happens however the game ends.
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string n); [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr j, int c, IntPtr i, int n); [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
    static void Tie(Process q) {
        if (job == IntPtr.Zero) { job = CreateJobObject(IntPtr.Zero, null); var b = Marshal.AllocHGlobal(144); for (int k = 0; k < 144; k += 4) Marshal.WriteInt32(b, k, 0); Marshal.WriteInt32(b, 16, 0x2000); if (!SetInformationJobObject(job, 9, b, 144)) Debug.LogWarning("Own server: no job limit"); Marshal.FreeHGlobal(b); }
        if (!AssignProcessToJobObject(job, q.Handle)) Debug.LogWarning("Own server: not tied to the game");
    }
#endif
}
