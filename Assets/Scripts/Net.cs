using System; using System.Collections.Concurrent; using System.IO; using System.Net.WebSockets; using System.Text; using System.Threading; using System.Threading.Tasks;
// WebSocket link to the Swarmlock server. Same messages as the browser version.
public class Net {
    ClientWebSocket ws; CancellationTokenSource stop; readonly BlockingCollection<(byte[] d, bool voice)> outbox = new BlockingCollection<(byte[], bool)>(); public Action<byte[]> heard;
    public readonly ConcurrentQueue<J> inbox = new ConcurrentQueue<J>();
    public volatile bool open, failed; public volatile string error = "";
    public Net(string url) {
        stop = new CancellationTokenSource(); ws = new ClientWebSocket(); ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(15);
        Task.Run(() => Run(new Uri(url)));
    }
    async Task Run(Uri u) {
        try {
            using (var limit = CancellationTokenSource.CreateLinkedTokenSource(stop.Token)) { limit.CancelAfter(10000); await ws.ConnectAsync(u, limit.Token); }
            open = true;
            new Thread(SendLoop) { IsBackground = true }.Start();
            var buf = new byte[65536]; var ms = new MemoryStream();
            while (ws.State == WebSocketState.Open) {
                ms.SetLength(0); WebSocketReceiveResult r;
                do { r = await ws.ReceiveAsync(new ArraySegment<byte>(buf), stop.Token); ms.Write(buf, 0, r.Count); } while (!r.EndOfMessage);
                if (r.MessageType == WebSocketMessageType.Close) break;
                if (r.MessageType == WebSocketMessageType.Binary) { heard?.Invoke(ms.ToArray()); continue; }   // voice chat
                try { inbox.Enqueue(J.Parse(Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length))); } catch (Exception) { }
            }
            error = "The connection to the game server was lost.";
        } catch (Exception) { error = open ? "The connection to the game server was lost." : "Could not reach the game server. Is it running?"; }
        open = false; failed = true;
    }
    void SendLoop() {
        try { foreach (var m in outbox.GetConsumingEnumerable(stop.Token)) ws.SendAsync(new ArraySegment<byte>(m.d), m.voice ? WebSocketMessageType.Binary : WebSocketMessageType.Text, true, stop.Token).Wait(); } catch (Exception) { }
    }
    public void Send(string s) { if (!failed) outbox.Add((Encoding.UTF8.GetBytes(s), false)); }
    public void SendVoice(byte[] b) { if (open && !failed && outbox.Count < 12) outbox.Add((b, true)); }   // on a slow connection, words are skipped rather than arriving late
    public void Close() { try { stop.Cancel(); ws.Abort(); } catch (Exception) { } failed = true; open = false; }
}
