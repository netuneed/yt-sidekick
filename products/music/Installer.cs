using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

class Installer {
    [STAThread]
    static int Main(string[] args) {
        bool silent = Array.IndexOf(args, "--quiet") >= 0;
        try {
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YT Sidekick");
            Directory.CreateDirectory(root);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload"))
            using (var archive = new ZipArchive(stream)) {
                foreach (var item in archive.Entries) {
                    var path = Path.GetFullPath(Path.Combine(root,item.FullName));
                    if (!path.StartsWith(root + Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    if (item.Name.Length > 0) item.ExtractToFile(path,true);
                }
            }
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Edge\NativeMessagingHosts\com.ytsidekick.music")) {
                key.SetValue("",Path.Combine(root,"native.json"));
            }
            if (!silent) {
                string folder = Path.Combine(root,"extension");
                Clipboard.SetText(folder);
                MessageBox.Show("The desktop helper is ready.\n\nIn Edge, open edge://extensions, turn on Developer mode and click Load unpacked. Paste the copied folder path and click Select Folder.\n\n" + folder + "\n\nReload YouTube and click Music accounts to connect a service.","YT Sidekick");
            }
            return 0;
        } catch(Exception e) {
            if (!silent) MessageBox.Show(e.Message,"YT Sidekick installation failed");
            return 1;
        }
    }
}
