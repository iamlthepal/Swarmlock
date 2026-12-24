using System; using System.Collections.Concurrent; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading; using UnityEngine; using Debug = UnityEngine.Debug;
// Voice chat, in the same packets as the browser version: [codec][counter][sound], where the codec's top bit means
// "for my squad only". The server puts the speaker's id (2 bytes) in front. The microphone is off until the player
// turns it on. Nothing is recorded or stored.
public class Voice {
    const int OPUS = 1, ULAW = 2, SQUAD = 0x80, RATE = 16000, BLOCK = 640; const float HANG = .45f, LEAD = .1f, MAX_LAG = .5f;   // 40 ms blocks
    static readonly Stopwatch clock = Stopwatch.StartNew(); static double Now => clock.Elapsed.TotalSeconds;
    public class Peer { public volatile bool muted, squad; public double last = -9, heardS; public float[] ring = new float[1 << 16]; public int r, n; public Resampler rs; public OpusDecoder dec; public int crossings, opus, ulaw; public float peak, prev; }
    readonly ConcurrentDictionary<int, Peer> peers = new ConcurrentDictionary<int, Peer>(); BlockingCollection<byte[]> inbox = new BlockingCollection<byte[]>(200); readonly Game g; VoiceOut speaker;
    public bool on, squad, ptt, held, sending, silent; public string error = "", device = ""; public volatile float volume = 1; public bool quiet; public volatile bool noOpus; float level, floor = .004f, speech = .04f; double lastLoud = -9, moved, opened; int count, readAt; AudioClip clip; Resampler down; readonly List<float> block = new List<float>(); readonly Queue<float[]> recent = new Queue<float[]>(); float gain = 2; bool anySound; public long samplesIn; public int sent;
    public string testTone; double testAt;   // automatic tests use a made-up tone instead of a microphone

    public Voice(Game g) {
        this.g = g; ptt = PlayerPrefs.GetInt("ptt", 0) == 1; volume = PlayerPrefs.GetFloat("voices", 1); device = PlayerPrefs.GetString("mic", ""); var o = new GameObject("Voices"); speaker = o.AddComponent<VoiceOut>(); speaker.v = this; speaker.Begin();
        new Thread(Listen) { IsBackground = true, Name = "voices" }.Start();
    }

    // ----- talking -----
    public string Device { get { var d = Microphone.devices; return Array.IndexOf(d, device) >= 0 ? device : d.Length > 0 ? d[0] : ""; } }
    public void NextDevice() { var d = Microphone.devices; if (d.Length == 0) return; bool was = on; Stop(); device = d[(Array.IndexOf(d, Device) + 1) % d.Length]; PlayerPrefs.SetString("mic", device); if (was) Start(); }
    public void SetPtt(bool v) { ptt = v; held = false; PlayerPrefs.SetInt("ptt", v ? 1 : 0); }
    string opening;
    public void Start() {
        if (on) return; error = ""; silent = false; anySound = false; ResetTalk(); opened = moved = Now; readAt = 0; samplesIn = 0;
        if (testTone != null) { on = true; testAt = Now; down = new Resampler(48000, RATE); return; }
        opening = Device; if (opening == "") { error = "No microphone found. Plug one in and try again."; return; }
        Microphone.GetDeviceCaps(opening, out int lo, out int hi); int rate = lo == 0 && hi == 0 ? 48000 : Mathf.Clamp(48000, lo, hi);
        try { clip = Microphone.Start(opening, true, 2, rate); } catch (Exception) { clip = null; }
        if (clip == null) { error = "Could not open the microphone. Another app may be using it."; return; }
        down = new Resampler(clip.frequency, RATE); on = true;
    }
    public void Stop() { if (clip != null) { Microphone.End(opening); UnityEngine.Object.Destroy(clip); clip = null; } on = held = silent = false; ResetTalk(); }
    void ResetTalk() { sending = false; level = 0; lastLoud = -9; block.Clear(); recent.Clear(); }
    public void SetChannel(bool sq) { if (squad == sq) return; squad = sq; ResetTalk(); }   // nothing said to the squad can slip out to everyone
    // One key for each channel. Pressing the one in use turns the microphone off; with hold-to-talk it only talks while held.
    public void Key(bool sq, int mySquad, bool race) {
        if (sq && mySquad < 0) { Tell(race ? "There are no squads in Last One Out" : "Pick a squad first to talk to it"); return; }
        bool same = squad == sq; SetChannel(sq); if (!on) Start(); else if (!ptt && same) Stop();
        if (error != "") Tell(error);
    }
    void Tell(string t) { if (g.screen == "game") g.Say(t); else { g.note = t; g.noteEnd = Time.time + 8; } }
    public void Update(int mySquad) {
        if (squad && mySquad < 0) { if (on) Stop(); SetChannel(false); } if (!on) return;
        float[] got = null; double now = Now;
        if (testTone != null) { int n = (int)((now - testAt) * 48000); if (n > 0) { got = new float[n]; float hz = float.Parse(testTone); for (int i = 0; i < n; i++) got[i] = .12f * Mathf.Sin((float)(((testAt * 48000 + i) / 48000 * hz) % 1) * 2 * Mathf.PI); testAt += n / 48000.0; moved = now; } }
        else {
            if (clip == null || !Microphone.IsRecording(opening)) { Stop(); error = "Your microphone was disconnected."; Tell(error); return; }
            int at = Microphone.GetPosition(opening), n = (at - readAt + clip.samples) % clip.samples; if (n > 0) { var raw = new float[n * clip.channels]; clip.GetData(raw, readAt); readAt = at; moved = now; if (clip.channels == 1) got = raw; else { got = new float[n]; for (int i = 0; i < n; i++) got[i] = raw[i * clip.channels]; } }
            else if (now - moved > 3) { Stop(); error = "Your microphone was disconnected."; Tell(error); return; }
        }
        if (got != null) { samplesIn += got.Length; if (!anySound) foreach (var s in got) if (s != 0) { anySound = true; break; } down.Push(got, got.Length, block); }
        silent = !anySound && now - opened > 2.5;
        while (block.Count >= BLOCK) { var b = block.GetRange(0, BLOCK).ToArray(); block.RemoveRange(0, BLOCK); Block(b); }
    }
    void Block(float[] pcm) {
        float sum = 0; foreach (var s in pcm) sum += s * s; float rms = Mathf.Sqrt(sum / pcm.Length); double now = Now; level = Mathf.Max(rms, level * .7f);
        // learn how loud the room is, and only send what clearly stands out from it; more so while a teammate's voice may be coming from the speakers
        floor += (Mathf.Min(rms, .03f) - floor) * (rms < floor ? .2f : .004f); float need = Mathf.Max(.006f, floor * 2.6f); if (!sending && AnyoneTalking()) need = Mathf.Max(need, Mathf.Min(need * 2, .03f)); bool loud = rms > need; if (loud) { lastLoud = now; speech += (rms - speech) * .06f; }
        bool send = ptt ? held : now - lastLoud < HANG; if (!send) { sending = false; recent.Enqueue(pcm); if (recent.Count > 2) recent.Dequeue(); return; }
        if (!sending) { sending = true; if (!ptt) foreach (var b in recent) Encode(b); recent.Clear(); }   // so the start of a word isn't cut off
        Encode(pcm);
    }
    void Encode(float[] pcm) {   // brings quiet microphones up to a normal level, then packs it as mu-law
        float want = Mathf.Clamp(.1f / Mathf.Max(.001f, speech), .7f, 8), g0 = gain; gain += (want - gain) * .15f; var p = new byte[BLOCK + 2]; p[0] = (byte)(ULAW | (squad ? SQUAD : 0)); p[1] = (byte)count++;
        for (int i = 0; i < BLOCK; i++) { float s = Soft(pcm[i] * Mathf.Lerp(g0, gain, i / (float)BLOCK)), m = Mathf.Log(1 + 255 * Mathf.Abs(s)) / Mathf.Log(256); p[i + 2] = (byte)(Mathf.RoundToInt(m * 127) | (s < 0 ? 128 : 0)); }
        g.net?.SendVoice(p); sent++;
    }
    public static float Soft(float s) { float a = Math.Abs(s); return a < .7f ? s : Math.Sign(s) * (.7f + .3f * (float)Math.Tanh((a - .7f) / .3f)); }

    // ----- listening -----
    static readonly float[] ulaw = MakeUlaw(); static float[] MakeUlaw() { var t = new float[256]; for (int b = 0; b < 256; b++) t[b] = ((b & 128) != 0 ? -1 : 1) * (Mathf.Pow(256, (b & 127) / 127f) - 1) / 255; return t; }
    public void Receive(byte[] d) { if (d.Length >= 5) inbox.TryAdd(d); }   // called by the connection
    void Listen() {   // its own thread, so voices carry on while a level loads
        foreach (var b in inbox.GetConsumingEnumerable()) try {
            int id = b[0] << 8 | b[1], codec = b[2] & ~SQUAD; var p = peers.GetOrAdd(id, _ => new Peer()); p.last = Now; p.squad = (b[2] & SQUAD) != 0; if (p.muted) continue; float[] pcm; int rate;
            if (codec == ULAW) { pcm = new float[b.Length - 4]; for (int i = 0; i < pcm.Length; i++) pcm[i] = ulaw[b[i + 4]]; rate = RATE; p.ulaw++; }
            else if (codec == OPUS && !noOpus) { if (p.dec == null) try { p.dec = new OpusDecoder(); } catch (Exception e) { noOpus = true; Debug.LogWarning("Voices from browser players can't be played on this PC: " + e.Message); continue; } pcm = p.dec.Decode(b, 4, b.Length - 4); rate = p.dec.hz; p.opus++; if (pcm.Length == 0) continue; }
            else continue;
            int to = speaker.rate; if (p.rs == null || p.rs.from != rate || p.rs.to != to) p.rs = new Resampler(rate, to); var o = new List<float>(); p.rs.Push(pcm, pcm.Length, o);
            foreach (var s in pcm) { if (p.prev < 0 && s >= 0) p.crossings++; p.prev = s; if (Math.Abs(s) > p.peak) p.peak = Math.Abs(s); } p.heardS += pcm.Length / (double)rate;
            lock (p) { if (p.n > MAX_LAG * to) continue; if (p.n == 0) for (int i = 0; i < LEAD * to; i++) Put(p, 0); foreach (var s in o) Put(p, s); }   // new sentence: a short cushion first. Too far behind: skip ahead
        } catch (Exception e) { Debug.LogWarning("Skipped a voice packet: " + e.Message); }
    }
    static void Put(Peer p, float s) { if (p.n >= p.ring.Length) return; p.ring[(p.r + p.n) & p.ring.Length - 1] = s; p.n++; }
    public float outPeak;
    public void Mix(float[] data, int ch) {   // on the sound thread
        int len = data.Length / ch; float vol = volume * 1.6f; foreach (var kv in peers) { var p = kv.Value; lock (p) { int n = Math.Min(len, p.n); if (!p.muted) for (int i = 0; i < n; i++) { float s = Soft(p.ring[(p.r + i) & p.ring.Length - 1] * vol); if (Math.Abs(s) > outPeak) outPeak = Math.Abs(s); if (!quiet) for (int c = 0; c < ch; c++) data[i * ch + c] += s; } p.r = (p.r + n) & p.ring.Length - 1; p.n -= n; } }
    }
    bool AnyoneTalking() { foreach (var p in peers.Values) if (!p.muted && Now - p.last < .4) return true; return false; }
    public bool Talking(int id, bool me) => me ? on && sending : peers.TryGetValue(id & 0xffff, out var p) && !p.muted && Now - p.last < .26;
    public bool ToSquad(int id, bool me) => me ? squad : peers.TryGetValue(id & 0xffff, out var p) && p.squad;
    public bool Muted(int id) => peers.TryGetValue(id & 0xffff, out var p) && p.muted;
    public void ToggleMute(int id) { var p = peers.GetOrAdd(id & 0xffff, _ => new Peer()); p.muted = !p.muted; }
    public void Drop() { Stop(); SetChannel(false); error = ""; while (inbox.TryTake(out _)) { } peers.Clear(); }   // left the lobby
    public string Report() { var s = $"VOICE on={on} sq={squad} sending={sending} in={samplesIn} sent={sent} outPeak={outPeak:0.00} err={error}"; foreach (var k in peers) { var p = k.Value; s += $" | {k.Key}: {p.heardS:0.0}s {(p.heardS > 0 ? p.crossings / p.heardS : 0):0}Hz peak {p.peak:0.00} opus {p.opus} ulaw {p.ulaw} sq={p.squad} muted={p.muted}"; } return s; }
}
// Plays everyone's voice at the same loudness wherever they are, with its own volume.
public class VoiceOut : MonoBehaviour {
    public Voice v; public volatile int rate = 48000; AudioSource s;
    public void Begin() { rate = AudioSettings.outputSampleRate; s = gameObject.AddComponent<AudioSource>(); s.spatialBlend = 0; s.priority = 0; s.loop = true; s.ignoreListenerVolume = true; Go(); AudioSettings.OnAudioConfigurationChanged += _ => { if (this) Go(); }; }
    void Go() { rate = AudioSettings.outputSampleRate; s.clip = AudioClip.Create("quiet", rate, 1, rate, false); s.Play(); }
    void OnAudioFilterRead(float[] data, int ch) => v?.Mix(data, ch);
}
// Changes sound from one rate to another without the harsh ringing that skipping samples gives.
public class Resampler {
    public readonly int from, to; readonly double step; readonly int half; readonly float[] table; const int SUB = 64; readonly List<float> buf = new List<float>(); double pos;
    public Resampler(int from, int to) {
        this.from = from; this.to = to; step = from / (double)to; double cut = Math.Min(1, to / (double)from) * .94; half = (int)Math.Ceiling(12 / cut); table = new float[half * SUB + 2];
        for (int i = 0; i <= half * SUB; i++) { double x = i / (double)SUB, a = Math.PI * x * cut; table[i] = (float)(cut * (x == 0 ? 1 : Math.Sin(a) / a) * (.5 + .5 * Math.Cos(Math.PI * x / half))); } for (int i = 0; i < half; i++) buf.Add(0); pos = half;
    }
    public void Push(float[] d, int n, List<float> o) {
        for (int i = 0; i < n; i++) buf.Add(d[i]);
        while (pos + half + 1 < buf.Count) { int c = (int)pos; double f = pos - c; float s = 0; for (int k = -half + 1; k <= half; k++) { double x = Math.Abs(k - f) * SUB; int q = (int)x; if (q >= half * SUB) continue; float w = table[q] + (table[q + 1] - table[q]) * (float)(x - q); s += buf[c + k] * w; } o.Add(s); pos += step; }
        int cut = (int)pos - half; if (cut > 0) { buf.RemoveRange(0, cut); pos -= cut; }
    }
}
// Windows' own Opus decoder (part of Windows 10 and 11), for the voices of browser players.
public class OpusDecoder {
    [DllImport("ole32.dll")] static extern int CoInitializeEx(IntPtr r, int m); [DllImport("ole32.dll")] static extern int CoCreateInstance(ref Guid c, IntPtr outer, int ctx, ref Guid i, out IntPtr o);
    [DllImport("mfplat.dll")] static extern int MFStartup(int v, int f); [DllImport("mfplat.dll")] static extern int MFCreateMediaType(out IntPtr t); [DllImport("mfplat.dll")] static extern int MFCreateSample(out IntPtr s); [DllImport("mfplat.dll")] static extern int MFCreateMemoryBuffer(int n, out IntPtr b);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FSetInt(IntPtr t, ref Guid k, int v); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FGetInt(IntPtr t, ref Guid k, out int v); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FSetGuid(IntPtr t, ref Guid k, ref Guid v); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FSetType(IntPtr t, int id, IntPtr ty, int fl); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FGetType(IntPtr t, int id, int i, out IntPtr ty);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FMsg(IntPtr t, int m, IntPtr p); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FIn(IntPtr t, int id, IntPtr s, int fl); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FOut(IntPtr t, int fl, int n, ref Out o, out int st); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FAdd(IntPtr s, IntPtr b); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FLong(IntPtr s, long v);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FLock(IntPtr b, out IntPtr p, IntPtr max, IntPtr cur); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FOne(IntPtr b); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FLen(IntPtr b, int n); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FGetLen(IntPtr b, out int n); [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FInfo(IntPtr t, int id, out Info i); [StructLayout(LayoutKind.Sequential)] struct Info { public int flags, size, align; }
    [StructLayout(LayoutKind.Sequential)] struct Out { public int id; public IntPtr sample; public int status; public IntPtr events; }
    static T F<T>(IntPtr o, int slot) where T : Delegate => Marshal.GetDelegateForFunctionPointer<T>(Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), slot * IntPtr.Size)); static void Ok(int hr, string what) { if (hr < 0) throw new Exception(what + " 0x" + hr.ToString("X8")); }
    static Guid Media(int tag) => new Guid(tag, 0, 0x10, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71);
    static Guid MAJOR = new Guid("48eba18e-f8c9-4687-bf11-0a74c9f96a8f"), SUB = new Guid("f7e34c9a-42e8-4714-b74b-cb29d72c35e5"), CHANS = new Guid("37e48bf5-645e-4c5b-89de-ada9e29b696a"), HZ = new Guid("5faeeae7-0290-4c31-9e8a-c534f68d9dba"), BITS = new Guid("f2deb57f-40fa-4764-aa33-ed4f2d1ff669"), ALIGN = new Guid("322de230-9eeb-43bd-ab7a-ff412251541d"), BPS = new Guid("1aab75c8-cfef-451c-ab95-ac034b8e1731");
    readonly IntPtr mft, inBuf, inSample, outBuf, outSample; readonly FIn put; readonly FOut take; readonly FLock lockIn, lockOut; readonly FOne freeIn, freeOut; readonly FLen lenIn, lenOut; readonly FGetLen gotOut; readonly FLong timeIn; readonly int ch, bits; public readonly int hz; long t;
    static IntPtr Type(int tag, int ch, int bits) { Ok(MFCreateMediaType(out var ty), "type"); var g = F<FSetGuid>(ty, 24); var n = F<FSetInt>(ty, 21); var a = Media(0x73647561); var s = Media(tag); g(ty, ref MAJOR, ref a); g(ty, ref SUB, ref s); n(ty, ref CHANS, ch); n(ty, ref HZ, 48000); if (bits > 0) { n(ty, ref BITS, bits); n(ty, ref ALIGN, ch * bits / 8); n(ty, ref BPS, 48000 * ch * bits / 8); } return ty; }
    public OpusDecoder() {
        CoInitializeEx(IntPtr.Zero, 0); Ok(MFStartup(0x20070, 1), "start"); Guid c = new Guid("63e17c10-2d43-4c42-8fe3-8d8b63e46a6a"), i = new Guid("bf94c121-5b05-4e6f-8000-ba598961414d"); Ok(CoCreateInstance(ref c, IntPtr.Zero, 1, ref i, out mft), "decoder");
        var inT = Type(0x704f, 1, 0); Ok(F<FSetType>(mft, 15)(mft, 0, inT, 0), "input"); Marshal.Release(inT); int hr = -1; string offered = ""; for (int k = 0; k < 16 && hr < 0; k++) { if (F<FGetType>(mft, 14)(mft, 0, k, out var ty) < 0) break; var get = F<FGetInt>(ty, 7); get(ty, ref CHANS, out ch); get(ty, ref BITS, out bits); get(ty, ref HZ, out hz); offered += $" {ch}ch {bits}bit {hz}"; if ((bits == 32 || bits == 16) && ch > 0 && hz > 0) hr = F<FSetType>(mft, 16)(mft, 0, ty, 0); Marshal.Release(ty); } Ok(hr, "output" + offered); Debug.Log("voice decoder:" + offered);
        Ok(MFCreateMemoryBuffer(4096, out inBuf), "buffer"); Ok(F<FInfo>(mft, 7)(mft, 0, out var info), "info"); Ok(MFCreateMemoryBuffer(Math.Max(info.size, 1 << 17), out outBuf), "buffer"); Ok(MFCreateSample(out inSample), "sample"); Ok(MFCreateSample(out outSample), "sample"); F<FAdd>(inSample, 42)(inSample, inBuf); F<FAdd>(outSample, 42)(outSample, outBuf);
        put = F<FIn>(mft, 24); take = F<FOut>(mft, 25); lockIn = F<FLock>(inBuf, 3); freeIn = F<FOne>(inBuf, 4); lenIn = F<FLen>(inBuf, 6); lockOut = F<FLock>(outBuf, 3); freeOut = F<FOne>(outBuf, 4); gotOut = F<FGetLen>(outBuf, 5); lenOut = F<FLen>(outBuf, 6); timeIn = F<FLong>(inSample, 36); var msg = F<FMsg>(mft, 23); msg(mft, 0x10000000, IntPtr.Zero); msg(mft, 0x10000003, IntPtr.Zero);
    }
    public float[] Decode(byte[] d, int at, int n) {
        if (n <= 0 || n > 4096) return Array.Empty<float>(); Ok(lockIn(inBuf, out var p, IntPtr.Zero, IntPtr.Zero), "lock"); Marshal.Copy(d, at, p, n); freeIn(inBuf); lenIn(inBuf, n); timeIn(inSample, t); t += 400000; Ok(put(mft, 0, inSample, 0), "put"); var all = new List<float>();
        for (int k = 0; k < 8; k++) { lenOut(outBuf, 0); var o = new Out { sample = outSample }; int hr = take(mft, 0, 1, ref o, out _); if (o.events != IntPtr.Zero) Marshal.Release(o.events); if (hr < 0) { if ((uint)hr != 0xC00D6D72) Ok(hr, "take"); break; } gotOut(outBuf, out int len); if (len == 0) break; var f = new float[len * 8 / bits]; lockOut(outBuf, out p, IntPtr.Zero, IntPtr.Zero); if (bits == 32) Marshal.Copy(p, f, 0, f.Length); else { var h = new short[f.Length]; Marshal.Copy(p, h, 0, h.Length); for (int i = 0; i < h.Length; i++) f[i] = h[i] / 32768f; } freeOut(outBuf); for (int i = 0; i < f.Length; i += ch) all.Add(f[i]); }
        return all.ToArray();
    }
    ~OpusDecoder() { foreach (var o in new[] { inSample, outSample, inBuf, outBuf, mft }) if (o != IntPtr.Zero) Marshal.Release(o); }
}
