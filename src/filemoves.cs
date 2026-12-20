// Loaded directly by Windows PowerShell's Add-Type. Input: a mode and count,
// then UTF-8 tab-separated paths and stamps. No user text in the command.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class FileBatch {
    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        public uint Attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
        public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll")]
    static extern bool GetFileInformationByHandle(SafeFileHandle file, out Info info);
    [DllImport("kernel32.dll")]
    static extern bool SetFileTime(SafeFileHandle file, ref System.Runtime.InteropServices.ComTypes.FILETIME created, IntPtr access, IntPtr written);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder name, uint size, uint flags);
    [DllImport("kernel32.dll")]
    static extern bool SetFileInformationByHandle(SafeFileHandle file, int type, byte[] data, uint length);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern uint GetFileAttributes(string name);

    static string Check(SafeFileHandle file, string path, bool directory) {
        Info info;
        var actual = new StringBuilder(1024);
        uint n = GetFinalPathNameByHandle(file, actual, 1024, 0);
        if (n == 0 || n >= 1024 || actual.ToString() != @"\\?\" + path ||
            !GetFileInformationByHandle(file, out info) ||
            (info.Attributes & 0x400) != 0 || ((info.Attributes & 16) != 0) != directory ||
            (!directory && (info.Links != 1 || (info.Attributes & 6) != 0)))
            throw new IOException();
        var id = String.Join(".", info.Volume, info.IndexHigh, info.IndexLow, info.Created.dwHighDateTime, info.Created.dwLowDateTime);
        return directory ? id : id + "." + String.Join(".", info.Written.dwHighDateTime, info.Written.dwLowDateTime, info.SizeHigh, info.SizeLow);
    }

    // Pin each existing parent from the drive down without sharing delete.
    // Never follow a reparse point. Neither side may enter a Git checkout.
    static Dictionary<string,string> parents = new Dictionary<string,string>();
    static List<SafeFileHandle> held = new List<SafeFileHandle>();
    static SafeFileHandle Open(string path, bool directory, bool move) {
        var file = CreateFile(path, move ? 0x10180u : 0x80u, directory ? 3u : 1u, IntPtr.Zero,
                              3, 0x02200000, IntPtr.Zero); // OPEN_EXISTING, BACKUP_SEMANTICS | OPEN_REPARSE_POINT
        if (file.IsInvalid) throw new IOException();
        held.Add(file);
        return file;
    }
    static bool Absent(string path) {
        return GetFileAttributes(path) == UInt32.MaxValue && Marshal.GetLastWin32Error() == 2;
    }
    static string Parent(string path) {
        if (path.Length == 3) return "";
        if (!parents.ContainsKey(path)) {
            string chain = Parent(Path.GetDirectoryName(path));
            string id = Check(Open(path, true, false), path, true);
            if (!Absent(Path.Combine(path, ".git"))) throw new IOException();
            parents.Add(path, chain + "/" + id);
        }
        return parents[path];
    }

    // FILE_RENAME_INFO, ReplaceIfExists = FALSE, RootDirectory = NULL.
    // Move the exact open file, with no copy, replace or delete fallback.
    static void Rename(SafeFileHandle file, string to) {
        byte[] name = Encoding.Unicode.GetBytes(to);
        int offset = 2 * IntPtr.Size;
        byte[] data = new byte[offset + 4 + name.Length + 2];
        BitConverter.GetBytes(name.Length).CopyTo(data, offset);
        name.CopyTo(data, offset + 4);
        if (!SetFileInformationByHandle(file, 3, data, (uint)data.Length)) throw new IOException();
    }
    class Row {
        public string From, To, Stamp;
        public SafeFileHandle File;
        public Info Original;
        // NTFS may reuse a recently deleted destination's creation time.
        // Keep the original date through the same handle, in either direction.
        public void KeepDate() {
            Info current;
            if (!GetFileInformationByHandle(File, out current)) throw new IOException();
            if (current.Created.dwHighDateTime != Original.Created.dwHighDateTime ||
                current.Created.dwLowDateTime != Original.Created.dwLowDateTime) {
                if (!SetFileTime(File, ref Original.Created, IntPtr.Zero, IntPtr.Zero)) throw new IOException();
            }
        }
        public void Verify(bool moved) {
            if (!Absent(moved ? From : To) || Check(File, moved ? To : From, false) != Stamp)
                throw new IOException();
        }
    }
    public static void Run() {
        bool apply = Console.ReadLine() == "apply";
        int count = Int32.Parse(Console.ReadLine());
        var batch = new List<Row>();
        bool valid = true;
        string line;
        try {
            while ((line = Console.ReadLine()) != null) {
                var fields = line.Split('\t');
                var row = new Row { From = fields[0], To = fields[1] };
                try {
                    var a = Parent(Path.GetDirectoryName(row.From));
                    var b = Parent(Path.GetDirectoryName(row.To));
                    if (!Absent(row.To)) {
                        if (!apply) Console.WriteLine("occupied");
                        valid = false;
                        continue;
                    }
                    row.File = Open(row.From, false, apply);
                    row.Stamp = Check(row.File, row.From, false);
                    if (!GetFileInformationByHandle(row.File, out row.Original)) throw new IOException();
                    string stamp = a + "|" + b + "|" + row.Stamp;
                    if (!apply) Console.WriteLine(stamp);
                    else if (fields[2] != stamp) valid = false;
                    batch.Add(row);
                } catch {
                    if (!apply) Console.WriteLine("unavailable");
                    valid = false;
                }
            }
            if (!apply) return;
            if (!valid || batch.Count != count || count < 1) { Console.WriteLine("changed"); return; }
            int moved = 0;
            try {
                foreach (Row row in batch) {
                    row.Verify(false);
                    Rename(row.File, row.To);
                    moved++;
                    row.KeepDate();
                    row.Verify(true);
                }
                foreach (Row row in batch) row.Verify(true);
                Console.WriteLine("verified");
            } catch {
                var pending = new List<int>();
                while (moved > 0) {
                    Row row = batch[--moved];
                    try {
                        // The handle still identifies our file even when
                        // restoring its date failed. Never replace a new source.
                        if (!Absent(row.From)) throw new IOException();
                        Rename(row.File, row.From);
                        row.KeepDate();
                        row.Verify(false);
                    } catch { pending.Add(moved); }
                }
                Console.WriteLine(pending.Count == 0 ? "restored" : "inspect " + String.Join(",", pending));
            }
        } finally {
            foreach (var file in held) file.Dispose();
        }
    }
}
