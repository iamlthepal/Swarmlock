// Swarmlock 3D installer / uninstaller. The game zip is appended to this exe:
// [exe][zip][8-byte zip length][8-byte magic]. Installs per user, no admin needed.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Swarmlock 3D Setup")]
[assembly: AssemblyProduct("Swarmlock 3D")]
[assembly: AssemblyCompany("Swarmlock")]
[assembly: AssemblyVersion("0.5.0.0")]
[assembly: AssemblyFileVersion("0.5.0.0")]

// A read-only window onto part of a file.
class Slice : Stream {
    readonly Stream s; readonly long start, len; long pos;
    public Slice(Stream s, long start, long len) { this.s = s; this.start = start; this.len = len; }
    public override bool CanRead { get { return true; } }
    public override bool CanSeek { get { return true; } }
    public override bool CanWrite { get { return false; } }
    public override long Length { get { return len; } }
    public override long Position { get { return pos; } set { pos = value; } }
    public override int Read(byte[] b, int o, int c) {
        if (pos >= len) return 0;
        s.Position = start + pos; int n = s.Read(b, o, (int)Math.Min(c, len - pos)); pos += n; return n;
    }
    public override long Seek(long o, SeekOrigin w) { pos = w == SeekOrigin.Begin ? o : w == SeekOrigin.Current ? pos + o : len + o; return pos; }
    public override void Flush() { }
    public override void SetLength(long v) { throw new NotSupportedException(); }
    public override void Write(byte[] b, int o, int c) { throw new NotSupportedException(); }
}

static class Setup {
    const string Title = "Swarmlock 3D", Exe = "Swarmlock3D.exe", Un = "Uninstall.exe", List = "installed-files.txt", Magic = "SWRMZIP1";
    const string RegPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Swarmlock3D";
    static string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Swarmlock3D");
    static bool silent, bare;   // bare: files only, no shortcuts or registry (for testing)

    static string Self { get { return Assembly.GetExecutingAssembly().Location; } }
    static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Title + ".lnk"); } }
    static string MenuLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Title + ".lnk"); } }

    [STAThread]
    static int Main(string[] args) {
        bool un = string.Equals(Path.GetFileName(Self), Un, StringComparison.OrdinalIgnoreCase);
        foreach (string a in args) {
            if (a == "/silent") silent = true;
            else if (a == "/bare") bare = true;
            else if (a.StartsWith("/dir=")) dir = Path.GetFullPath(a.Substring(5));
        }
        Application.EnableVisualStyles();
        try {
            if (un) return Uninstall();
            if (silent) { Install(delegate(int p) { }); return 0; }
            Application.Run(new Window());
            return 0;
        } catch (Exception e) { Say(e.Message, MessageBoxIcon.Error); return 1; }
    }

    static void Say(string t, MessageBoxIcon i) { if (silent) Console.Error.WriteLine(t); else MessageBox.Show(t, Title, MessageBoxButtons.OK, i); }

    static void CheckNotRunning() {
        string game = Path.Combine(dir, Exe);
        foreach (Process p in Process.GetProcessesByName("Swarmlock3D")) {
            string f = null; try { f = p.MainModule.FileName; } catch { }
            if (f != null && string.Equals(f, game, StringComparison.OrdinalIgnoreCase)) throw new Exception("Swarmlock 3D is open. Close the game, then try again.");
        }
    }

    // The game closes its own server when it quits. If one was left behind, stop it so its files can be replaced.
    static void StopServer() {
        string node = Path.Combine(dir, @"Server\node.exe");
        foreach (Process p in Process.GetProcessesByName("node")) {
            string f = null; try { f = p.MainModule.FileName; } catch { }
            if (f != null && string.Equals(f, node, StringComparison.OrdinalIgnoreCase)) { try { p.Kill(); p.WaitForExit(5000); } catch { } }
        }
    }

    public static void Install(Action<int> progress) {
        CheckNotRunning(); StopServer();
        using (FileStream f = new FileStream(Self, FileMode.Open, FileAccess.Read, FileShare.Read)) {
            byte[] tail = new byte[16]; f.Seek(-16, SeekOrigin.End); f.Read(tail, 0, 16);
            long len = BitConverter.ToInt64(tail, 0);
            if (Encoding.ASCII.GetString(tail, 8, 8) != Magic || len <= 0 || len > f.Length - 16) throw new Exception("This installer is incomplete. Please download it again.");
            long exeLen = f.Length - 16 - len;
            using (ZipArchive zip = new ZipArchive(new Slice(f, exeLen, len), ZipArchiveMode.Read)) {
                long total = 0, done = 0; foreach (ZipArchiveEntry e in zip.Entries) total += e.Length;
                Directory.CreateDirectory(dir);
                string root = Path.GetPathRoot(dir);
                if (!root.StartsWith(@"\\") && new DriveInfo(root).AvailableFreeSpace < total + (50L << 20)) throw new Exception("Not enough free disk space. The game needs about " + ((total >> 20) + 50) + " MB.");
                RemoveFiles();   // an older version, if there is one
                List<string> files = new List<string>(); string full = Path.GetFullPath(dir) + "\\";
                byte[] buf = new byte[1 << 20];
                foreach (ZipArchiveEntry e in zip.Entries) {
                    string rel = e.FullName.Replace('/', '\\'); if (rel.EndsWith("\\")) continue;
                    string to = Path.GetFullPath(Path.Combine(dir, rel));
                    if (!to.StartsWith(full, StringComparison.OrdinalIgnoreCase)) throw new Exception("Bad file name in the installer: " + rel);
                    files.Add(rel);
                }
                files.Add(Un);
                File.WriteAllLines(Path.Combine(dir, List), files.ToArray());   // written first, so a broken install can still be removed
                foreach (ZipArchiveEntry e in zip.Entries) {
                    string rel = e.FullName.Replace('/', '\\'); if (rel.EndsWith("\\")) continue;
                    string to = Path.Combine(dir, rel); Directory.CreateDirectory(Path.GetDirectoryName(to));
                    using (Stream i = e.Open()) using (FileStream o = File.Create(to)) { int n; while ((n = i.Read(buf, 0, buf.Length)) > 0) { o.Write(buf, 0, n); done += n; progress((int)(done * 100 / Math.Max(1, total))); } }
                }
                // the uninstaller is this program without the game attached
                byte[] stub = new byte[exeLen]; f.Position = 0; int at = 0, k; while (at < exeLen && (k = f.Read(stub, at, (int)exeLen - at)) > 0) at += k;
                File.WriteAllBytes(Path.Combine(dir, Un), stub);
                if (bare) return;
                Link(DesktopLink); Link(MenuLink);
                using (RegistryKey r = Registry.CurrentUser.CreateSubKey(RegPath)) {
                    r.SetValue("DisplayName", Title); r.SetValue("DisplayVersion", "0.5.0"); r.SetValue("Publisher", "Swarmlock");
                    r.SetValue("InstallLocation", dir); r.SetValue("DisplayIcon", Path.Combine(dir, Exe));
                    r.SetValue("UninstallString", "\"" + Path.Combine(dir, Un) + "\"");
                    r.SetValue("EstimatedSize", (int)(total >> 10), RegistryValueKind.DWord);
                    r.SetValue("NoModify", 1, RegistryValueKind.DWord); r.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                }
            }
        }
    }

    static void Link(string path) {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic l = shell.CreateShortcut(path);
        l.TargetPath = Path.Combine(dir, Exe); l.WorkingDirectory = dir; l.Description = "Co-op zombie survival in the dark"; l.Save();
    }

    // Deletes only what an earlier install listed, never anything else in the folder.
    static void RemoveFiles() {
        string list = Path.Combine(dir, List); if (!File.Exists(list)) return;
        string full = Path.GetFullPath(dir) + "\\"; HashSet<string> dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string rel in File.ReadAllLines(list)) {
            if (rel.Trim() == "") continue;
            string p = Path.GetFullPath(Path.Combine(dir, rel)); if (!p.StartsWith(full, StringComparison.OrdinalIgnoreCase)) continue;
            if (string.Equals(p, Self, StringComparison.OrdinalIgnoreCase)) continue;
            if (File.Exists(p)) File.Delete(p);
            for (string d = Path.GetDirectoryName(p); d.Length > full.Length - 1; d = Path.GetDirectoryName(d)) dirs.Add(d);
        }
        List<string> order = new List<string>(dirs); order.Sort(delegate(string a, string b) { return b.Length - a.Length; });
        foreach (string d in order) if (Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length == 0) Directory.Delete(d);
        File.Delete(list);
    }

    static int Uninstall() {
        dir = Path.GetDirectoryName(Self);
        if (!silent && MessageBox.Show("Remove Swarmlock 3D from this PC?", Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
        CheckNotRunning(); StopServer();
        RemoveFiles();
        if (!bare) {
            File.Delete(DesktopLink); File.Delete(MenuLink);
            Registry.CurrentUser.DeleteSubKeyTree(RegPath, false);
        }
        Say("Swarmlock 3D has been removed.", MessageBoxIcon.Information);
        // this file can't delete itself while running; rmdir only works if the folder is empty
        ProcessStartInfo s = new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del \"" + Self + "\" & rmdir \"" + dir + "\"");
        s.CreateNoWindow = true; s.UseShellExecute = false; s.WorkingDirectory = Path.GetTempPath(); Process.Start(s);
        return 0;
    }

    class Window : Form {
        readonly Label text = new Label(); readonly ProgressBar bar = new ProgressBar(); readonly Button go = new Button(), close = new Button();
        bool busy, done;
        public Window() {
            Text = Title + " Setup"; ClientSize = new Size(460, 190); FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen; Font = new Font("Segoe UI", 9.5f); AutoScaleMode = AutoScaleMode.Dpi;
            Label head = new Label(); head.Text = "SWARMLOCK 3D"; head.Font = new Font("Segoe UI", 18f, FontStyle.Bold); head.SetBounds(20, 14, 420, 40);
            text.Text = "Installs the game for you on this PC, with a desktop shortcut. It needs about 600 MB."; text.SetBounds(22, 60, 416, 44);
            bar.SetBounds(22, 108, 416, 20); bar.Visible = false;
            go.Text = "Install"; go.SetBounds(236, 144, 98, 32); close.Text = "Cancel"; close.SetBounds(340, 144, 98, 32);
            Controls.AddRange(new Control[] { head, text, bar, go, close }); AcceptButton = go;
            close.Click += delegate { Close(); };
            go.Click += delegate { if (done) { ProcessStartInfo s = new ProcessStartInfo(Path.Combine(dir, Exe)); s.WorkingDirectory = dir; Process.Start(s); Close(); } else Start(); };
            FormClosing += delegate(object o, FormClosingEventArgs e) { if (busy) e.Cancel = true; };
        }
        void Start() {
            busy = true; go.Enabled = close.Enabled = false; bar.Visible = true; text.Text = "Installing...";
            BackgroundWorker w = new BackgroundWorker(); w.WorkerReportsProgress = true; int last = -1;
            w.DoWork += delegate { Install(delegate(int p) { if (p != last) { last = p; w.ReportProgress(Math.Min(100, p)); } }); };
            w.ProgressChanged += delegate(object o, ProgressChangedEventArgs e) { bar.Value = e.ProgressPercentage; };
            w.RunWorkerCompleted += delegate(object o, RunWorkerCompletedEventArgs e) {
                busy = false; go.Enabled = close.Enabled = true;
                if (e.Error != null) { text.Text = e.Error.Message; bar.Visible = false; go.Text = "Try again"; return; }
                done = true; bar.Value = 100; text.Text = "Done. Play on your own PC, or join a friend with their 5-letter code."; go.Text = "Play"; close.Text = "Close";
            };
            w.RunWorkerAsync();
        }
    }
}
