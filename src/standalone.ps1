# Lists the titles of the Electron message windows on this desktop (read-only, nothing else).
# Every Electron app holds a message-only window of class Chrome_MessageWindow titled with its
# settings folder (userData) for as long as it runs - the host compares those with the standalone
# overlays' folders to tell whether one is running (services/standalone.js).
# Keep this file ASCII: Windows PowerShell 5.1 reads a BOM-less script in the system code page.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class AddonMsgWins {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  public static string[] Titles() {
    var list = new List<string>();
    IntPtr h = IntPtr.Zero;
    IntPtr HWND_MESSAGE = new IntPtr(-3);
    for (int i = 0; i < 4096; i++) {
      h = FindWindowExW(HWND_MESSAGE, h, "Chrome_MessageWindow", null);
      if (h == IntPtr.Zero) break;
      var sb = new StringBuilder(1024);
      GetWindowTextW(h, sb, sb.Capacity);
      if (sb.Length > 0) list.Add(sb.ToString());
    }
    return list.ToArray();
  }
}
'@

$t = [AddonMsgWins]::Titles()
ConvertTo-Json -Compress -InputObject @($t)
