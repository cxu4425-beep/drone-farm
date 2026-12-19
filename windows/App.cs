// 無人機農場 Windows 版:一個視窗顯示內建的遊戲頁面,並幫它檢查、下載和換上新版。頁面只能連到帳號和同步用的 Firebase。
// 用 Windows 內建的 .NET Framework 編譯器(C# 5)編譯,見 build-exe.js。
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program {
    public static string Data;      // 存檔的資料夾
    public static string Base = "https://github.com/cxu4425-beep/drone-farm/releases/";
    public static uint ShowMessage; // 第二次打開時,請已經開著的視窗跑到前面

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterWindowMessage(string s);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibrary(string path);

    [STAThread]
    static int Main(string[] args) {
        // WebView2 的兩個 DLL 包在這個 exe 裡面
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object s, ResolveEventArgs e) {
            byte[] b = Resource(new AssemblyName(e.Name).Name + ".dll");
            return b == null ? null : Assembly.Load(b);
        };
        return Start(args);
    }

    public static byte[] Resource(string name) {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) {
            if (s == null) return null;
            byte[] b = new byte[s.Length];
            for (int n = 0; n < b.Length; ) { int k = s.Read(b, n, b.Length - n); if (k <= 0) break; n += k; }
            return b;
        }
    }

    static int Start(string[] args) {
        Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DroneFarm");
        foreach (string a in args) {
            if (a.StartsWith("--data=")) Data = Path.GetFullPath(a.Substring(7));
            if (a.StartsWith("--wait=")) { // 更新後重新打開:等舊的那個先關好
                try { Process.GetProcessById(int.Parse(a.Substring(7))).WaitForExit(15000); } catch (ArgumentException) { } catch (FormatException) { }
            }
#if TEST
            if (a.StartsWith("--base=")) Base = a.Substring(7);
#endif
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string id = "DroneFarm." + Hex(SHA256.Create().ComputeHash(Encoding.UTF8.GetBytes(Data.ToLowerInvariant()))).Substring(0, 16);
        ShowMessage = RegisterWindowMessage(id);
        bool first;
        using (Mutex one = new Mutex(true, id, out first)) {
            if (!first) { // 同一份存檔只能開一個視窗
                AllowSetForegroundWindow(-1);
                PostMessage((IntPtr)0xffff, ShowMessage, IntPtr.Zero, IntPtr.Zero);
                return 0;
            }
            try {
                Directory.CreateDirectory(Data);
                LoadLoader();
                Updater.CleanUp();
                Application.Run(new Farm());
                return 0;
            } catch (Exception e) {
                MessageBox.Show("遊戲打不開。\n\n" + e.Message, "無人機農場", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            } finally {
                one.ReleaseMutex();
            }
        }
    }

    // 原生的 DLL 一定要放在硬碟上才能載入。檔名帶雜湊值,換版本時不會互相蓋掉
    static void LoadLoader() {
        byte[] b = Resource("WebView2Loader.dll");
        string dir = Path.Combine(Data, "bin", Hex(SHA256.Create().ComputeHash(b)).Substring(0, 12)), f = Path.Combine(dir, "WebView2Loader.dll");
        Directory.CreateDirectory(dir);
        bool same = false;
        if (File.Exists(f)) { byte[] old = File.ReadAllBytes(f); same = Hex(SHA256.Create().ComputeHash(old)) == Hex(SHA256.Create().ComputeHash(b)); }
        if (!same) File.WriteAllBytes(f, b);
        if (LoadLibrary(f) == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
    }

    public static string Hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        foreach (byte x in b) s.Append(x.ToString("x2"));
        return s.ToString();
    }
}

class Farm : Form {
    const string Origin = "https://drone-farm.example/";
    static readonly string[] Cloud = { "identitytoolkit.googleapis.com", "securetoken.googleapis.com", "firestore.googleapis.com" }; // 登入之後才會用到
    // 遊戲頁面可以使用的功能。結果用 window.onUpdater(種類, 內容) 傳回去
    const string Bridge = "(()=>{const p=(...a)=>chrome.webview.postMessage(a.join('\\n'));window.Updater={os:'win',check(){p('check')},install(n,s,z){p('install',n,s,z)},browser(n){p('browser',n)},restart(){p('restart')},full(){p('full')}}})()";
    readonly WebView2 web = new WebView2();
    readonly string place = Path.Combine(Program.Data, "window.txt");
    bool checking, installing, saved, full, restart;
    FormWindowState before;

    public Farm() {
        Text = "無人機農場";
        BackColor = Color.FromArgb(0xf4, 0xf8, 0xf6);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.None;
        float k;
        using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f; // 視窗還沒建立時,DeviceDpi 一律是 96
        Rectangle area = Screen.PrimaryScreen.WorkingArea;
        MinimumSize = new Size((int)(420 * k), (int)(560 * k));
        Size = new Size(Math.Min((int)(1360 * k), area.Width), Math.Min((int)(860 * k), area.Height));
        StartPosition = FormStartPosition.CenterScreen;
        Place();
        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = BackColor;
        Controls.Add(web);
        Load += async delegate { await Open(); };
    }

    // 記住上次的視窗位置
    void Place() {
        try {
            if (!File.Exists(place)) return;
            string[] p = File.ReadAllText(place).Split(',');
            Rectangle r = new Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
            Rectangle a = Screen.FromRectangle(r).WorkingArea, seen = Rectangle.Intersect(a, r);
            if (seen.Width < 200 || seen.Height < 200) return; // 螢幕換過了
            StartPosition = FormStartPosition.Manual;
            Bounds = r;
            if (p[4] == "1") WindowState = FormWindowState.Maximized;
        } catch (Exception) { /* 內容壞掉就用預設大小 */ }
    }

    async Task Open() {
        try {
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Data, "save"), null);
            await web.EnsureCoreWebView2Async(env);
        } catch (WebView2RuntimeNotFoundException) {
            if (MessageBox.Show("這台電腦少了「Microsoft Edge WebView2」,遊戲要靠它顯示畫面。\n\n按「確定」打開 Microsoft 的下載頁,裝好後再打開遊戲。", "無人機農場", MessageBoxButtons.OKCancel, MessageBoxIcon.Information) == DialogResult.OK)
                Process.Start("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
            saved = true;
            Close();
            return;
        } catch (Exception e) {
            MessageBox.Show("遊戲畫面打不開。\n\n" + e.Message, "無人機農場", MessageBoxButtons.OK, MessageBoxIcon.Error);
            saved = true;
            Close();
            return;
        }
        CoreWebView2 c = web.CoreWebView2;
        c.Settings.AreDevToolsEnabled = false;
        c.Settings.AreBrowserAcceleratorKeysEnabled = false;
        c.Settings.IsStatusBarEnabled = false;
        c.Settings.IsGeneralAutofillEnabled = false;
        c.Settings.IsPasswordAutosaveEnabled = false;
        c.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        c.WebResourceRequested += delegate(object s, CoreWebView2WebResourceRequestedEventArgs e) { // 只有遊戲頁面本身,其他一律擋下
            if (CanReach(e.Request.Uri)) return;
            bool page = e.Request.Uri == Origin;
            e.Response = c.Environment.CreateWebResourceResponse(page ? new MemoryStream(Program.Resource("index.html")) : null, page ? 200 : 403, page ? "OK" : "Blocked", "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store");
        };
        c.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e) { if (e.Uri != Origin) e.Cancel = true; };
        c.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
        c.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e) { if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) c.Reload(); };
        c.WebMessageReceived += Message;
        await c.AddScriptToExecuteOnDocumentCreatedAsync(Bridge);
        c.Navigate(Origin);
        web.Focus();
    }

    static bool CanReach(string url) {
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
#if TEST
        if (u.Scheme == "http" && u.Host == "127.0.0.1") return true;
#endif
        return u.Scheme == "https" && (Array.IndexOf(Cloud, u.Host) >= 0 || u.Host.EndsWith(".workers.dev")); // workers.dev:AI 顧問的轉接站,確切網址由頁面的 CSP 限制
    }

    async void Message(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        if (e.Source != Origin) return;
        string[] m = e.TryGetWebMessageAsString().Split('\n');
        if (m[0] == "full") Full();
        else if (m[0] == "restart") { restart = true; Close(); }
        else if (m[0] == "browser") { if (Updater.Good(m[1])) Process.Start(Updater.Url(m[1])); }
        else if (m[0] == "check" && !checking) {
            checking = true;
            string text = null, error = null;
            try { text = await Task.Run(() => Updater.Latest()); } catch (Exception x) { error = x.GetType().Name + ": " + x.Message; }
            checking = false;
            Tell(text != null ? "info" : "offline", text ?? error);
        } else if (m[0] == "install" && !installing) {
            installing = true;
            string error = null;
            try {
                long size = long.Parse(m[3]);
                await Task.Run(() => Updater.Install(m[1], m[2], size, p => BeginInvoke((Action)(() => Tell("progress", p.ToString())))));
            } catch (Exception x) { error = x.GetType().Name + ": " + x.Message; }
            installing = false;
            Tell(error == null ? "ready" : "error", error ?? "");
        }
    }

    void Tell(string kind, string text) {
        if (IsDisposed || web.CoreWebView2 == null) return;
        web.CoreWebView2.ExecuteScriptAsync("window.onUpdater&&onUpdater(" + Quote(kind) + "," + Quote(text) + ")");
    }

    static string Quote(string s) {
        StringBuilder b = new StringBuilder("\"");
        foreach (char c in s) if (c == '"' || c == '\\' || c < ' ' || c > '~' || c == '<') b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c);
        return b.Append('"').ToString();
    }

    void Full() {
        full = !full;
        if (full) { before = WindowState; WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Maximized; }
        else { FormBorderStyle = FormBorderStyle.Sizable; WindowState = before; }
    }

    // 關閉之前先請頁面存檔,登入的話也存到雲端。視窗先藏起來,不用等
    protected override async void OnFormClosing(FormClosingEventArgs e) {
        base.OnFormClosing(e);
        if (saved || web.CoreWebView2 == null) return;
        if (e.CloseReason == CloseReason.WindowsShutDown) return; // 頁面每 5 秒也會自己存一次
        e.Cancel = true;
        saved = true;
        try {
            if (full) Full();
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            File.WriteAllText(place, string.Join(",", new object[] { r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized ? 1 : 0 }));
        } catch (IOException) { } catch (UnauthorizedAccessException) { }
        Hide();
        try { await Task.WhenAny(web.CoreWebView2.CallDevToolsProtocolMethodAsync("Runtime.evaluate", "{\"expression\":\"window.onQuit ? onQuit() : 0\",\"awaitPromise\":true}"), Task.Delay(6000)); } catch (Exception) { }
        Close();
    }

    protected override void OnFormClosed(FormClosedEventArgs e) {
        base.OnFormClosed(e);
        web.Dispose();
        if (restart) Process.Start(Application.ExecutablePath, "--wait=" + Process.GetCurrentProcess().Id + " \"--data=" + Program.Data.TrimEnd('\\') + "\"" + Updater.Extra());
    }

    protected override void WndProc(ref System.Windows.Forms.Message m) {
        if (m.Msg == (int)Program.ShowMessage && Program.ShowMessage != 0) { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); }
        base.WndProc(ref m);
    }
}

// 檢查和下載新版。只會連到這個遊戲在 GitHub 的發布頁,不會送出任何資料
static class Updater {
    const int MaxInfo = 256 * 1024, MaxExe = 64 * 1024 * 1024;

    public static bool Good(string name) { return Regex.IsMatch(name, "^[0-9]+(\\.[0-9]+){1,3}$"); }
    public static string Url(string name) { return Program.Base + "download/v" + name + "/drone-farm.exe"; }
    public static string Latest() { using (MemoryStream m = new MemoryStream()) { Copy(Program.Base + "latest/download/version.json", m, MaxInfo, 0, null); return Encoding.UTF8.GetString(m.ToArray()); } }
    public static string Extra() {
#if TEST
        return " \"--base=" + Program.Base + "\"";
#else
        return "";
#endif
    }

    /* 下載到同一個資料夾,核對內容後換上去。執行中的 exe 不能覆蓋,但可以改名,所以舊的先改名成 .old,下次打開時刪掉 */
    public static void Install(string name, string sha256, long size, Action<int> progress) {
        if (!Good(name) || !Regex.IsMatch(sha256, "^[0-9a-f]{64}$")) throw new IOException("bad version info");
        string me = Application.ExecutablePath, fresh = me + ".new", old = me + ".old";
        try {
            string sum;
            using (FileStream f = new FileStream(fresh, FileMode.Create, FileAccess.ReadWrite)) {
                Copy(Url(name), f, MaxExe, size, progress);
                f.Position = 0;
                sum = Program.Hex(SHA256.Create().ComputeHash(f));
            }
            if (sum != sha256) throw new IOException("checksum mismatch");
            if (FileVersionInfo.GetVersionInfo(fresh).InternalName != FileVersionInfo.GetVersionInfo(me).InternalName) throw new IOException("unexpected program");
            File.Delete(old);
            File.Move(me, old);
            try { File.Move(fresh, me); } catch (Exception) { File.Move(old, me); throw; }
        } finally {
            try { File.Delete(fresh); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    public static void CleanUp() {
        foreach (string x in new[] { ".old", ".new" }) try { File.Delete(Application.ExecutablePath + x); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    static void Copy(string url, Stream to, int max, long size, Action<int> progress) {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        HttpWebRequest q = (HttpWebRequest)WebRequest.Create(url);
        q.Timeout = 8000;
        q.ReadWriteTimeout = 15000;
        q.UserAgent = "drone-farm";
        using (HttpWebResponse r = (HttpWebResponse)q.GetResponse()) {
#if !TEST
            if (r.ResponseUri.Scheme != "https") throw new IOException("not https");
#endif
            using (Stream s = r.GetResponseStream()) {
                byte[] b = new byte[16384];
                long done = 0;
                int last = -1;
                for (int n; (n = s.Read(b, 0, b.Length)) > 0; ) {
                    if ((done += n) > max) throw new IOException("too large");
                    to.Write(b, 0, n);
                    int now = size > 0 ? (int)Math.Min(100, done * 100 / size) : 0;
                    if (progress != null && now != last) progress(last = now);
                }
                if (size > 0 && done != size) throw new IOException("checksum mismatch");
            }
        }
    }
}
