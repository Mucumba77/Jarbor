using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Security.Principal;
using System.Threading;

// Framework 4.x service host. No listening control socket or PID-based process termination.
sealed class DepotService : ServiceBase
{
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    readonly ManualResetEvent signal = new ManualResetEvent(false);
    readonly AutoResetEvent indexing = new AutoResetEvent(false);
    readonly object logLock = new object();
    readonly bool console;
    Process child;
    volatile bool stopping;
    volatile bool started;
    string logPath;

    DepotService(bool test)
    {
        ServiceName = "Depot";
        CanShutdown = true;
        console = test;
    }

    void Record(object sender, DataReceivedEventArgs line)
    {
        if (line.Data == null) return;
        if (line.Data == "DEPOT_SERVICE_READY") { started = true; signal.Set(); }
        if (line.Data == "DEPOT_MAVEN_INDEX_PROGRESS") { indexing.Set(); return; }
        lock (logLock)
        {
            try
            {
                if (File.Exists(logPath) && new FileInfo(logPath).Length >= 8388608)
                {
                    File.Delete(logPath + ".1");
                    File.Move(logPath, logPath + ".1");
                }
                File.AppendAllText(logPath, line.Data + Environment.NewLine);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    static extern uint GetShortPathName(string path, System.Text.StringBuilder result, uint length);

    static string PostgresHome(string path)
    {
        // initdb embeds its installation path in UTF-8 SQL using the Windows ANSI code page.
        var shorter = new System.Text.StringBuilder(32768);
        uint n = GetShortPathName(path, shorter, (uint)shorter.Capacity);
        return n > 0 && n < shorter.Capacity ? shorter.ToString() : path;
    }

    protected override void OnStart(string[] args)
    {
        string data = console ? Environment.GetEnvironmentVariable("DEPOT_DATA") :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Depot", "data");
        if (String.IsNullOrEmpty(data) || !Directory.Exists(data))
            throw new DirectoryNotFoundException("Jarbor data directory unavailable");
        logPath = Path.Combine(data,"service.log");
        using (File.Open(logPath, FileMode.Append, FileAccess.Write, FileShare.Read)) { }
        var start = new ProcessStartInfo(Path.Combine(root,"runtime","bin","java.exe"),"-Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -jar depot.jar");
        start.WorkingDirectory = root;
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardInput = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.StandardOutputEncoding = System.Text.Encoding.UTF8;
        start.StandardErrorEncoding = System.Text.Encoding.UTF8;
        start.EnvironmentVariables["DEPOT_SERVICE"] = "windows-service";
        start.EnvironmentVariables["DEPOT_DATA"] = data;
        start.EnvironmentVariables.Remove("DEPOT_SERVICE_ADMINS");
        if (!console)
        {
            var admins = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
            start.EnvironmentVariables["DEPOT_SERVICE_ADMINS"] = admins.Translate(typeof(NTAccount)).Value;
        }
        start.EnvironmentVariables["DEPOT_PG_HOME"] = PostgresHome(Path.Combine(root,"postgres"));
        child = new Process();
        child.StartInfo = start;
        child.EnableRaisingEvents = true;
        child.OutputDataReceived += Record;
        child.ErrorDataReceived += Record;
        child.Exited += delegate {
            signal.Set();
            if (started && !stopping) Environment.Exit(1);
        };
        child.Start();
        child.BeginOutputReadLine();
        child.BeginErrorReadLine();
        // A large catalog upgrade can span several normal startup windows.
        // Renew the timeout only when the child confirms another completed batch.
        int result;
        do
        {
            if (!console) RequestAdditionalTime(95000);
            result = WaitHandle.WaitAny(new WaitHandle[] { signal, indexing }, 90000);
        } while (result == 1);
        if (result != 0 || !started || child.HasExited)
        {
            if (!console) RequestAdditionalTime(95000);
            ShutdownChild();
            throw new InvalidOperationException("Jarbor startup failed. See service.log.");
        }
    }

    void ShutdownChild()
    {
        stopping = true;
        if (child == null || child.HasExited) return;
        try { child.StandardInput.WriteLine("stop"); child.StandardInput.Close(); }
        catch (IOException) { }
        if (!child.WaitForExit(90000)) throw new System.TimeoutException("Jarbor shutdown pending. Check service.log.");
        // Do not wait indefinitely on a pipe inherited by a separate PostgreSQL process.
    }

    protected override void OnStop()
    {
        RequestAdditionalTime(95000);
        ShutdownChild();
    }
    protected override void OnShutdown() { ShutdownChild(); }

    static int Main(string[] args)
    {
        if (args.Length == 0) { ServiceBase.Run(new DepotService(false)); return 0; }
        if (args.Length != 1 || args[0] != "--console-test" ||
            Environment.GetEnvironmentVariable("DEPOT_QA_FIXTURE") != "1") return 2;
        var test = new DepotService(true);
        try
        {
            test.OnStart(args);
            Console.WriteLine("Jarbor service host ready");
            Console.ReadLine();
            test.ShutdownChild();
            return test.child.ExitCode;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
    }
}
