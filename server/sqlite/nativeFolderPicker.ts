import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
let open = false;

// A detached Windows launcher has no foreground console. Own the native dialog
// with a visible, topmost WinForms window so it cannot hide behind the browser.
export function windowsFolderPickerArgs(): string[] {
  const script = [
    '$ErrorActionPreference = "Stop"',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.Text = "Fastighetssystem – välj mapp"',
    '$owner.ShowInTaskbar = $false',
    '$owner.TopMost = $true',
    '$owner.StartPosition = "CenterScreen"',
    '$owner.Size = [System.Drawing.Size]::new(1,1)',
    '$owner.Opacity = 0.01',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$d.Description = "Välj mapp för Fastighetssystem"',
    '$d.ShowNewFolderButton = $false',
    'try { $owner.Show(); $owner.Activate(); if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath } } finally { $d.Dispose(); $owner.Close(); $owner.Dispose() }',
  ].join('; ');
  return ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

/** Shows the native chooser on the computer running the local Fastighetssystem server. */
export async function pickNativeFolder(signal?: AbortSignal): Promise<string | null> {
  if (open) throw new Error('En mappväljare är redan öppen.');
  open = true;
  try {
    let output: string;
    const options = { timeout: 90000, signal, windowsHide: true };
    if (process.platform === 'win32') {
      output = (await run('powershell.exe', windowsFolderPickerArgs(), options)).stdout;
    } else if (process.platform === 'linux') {
      try {
        output = (await run('zenity', ['--file-selection', '--directory', '--title=Välj mapp för Fastighetssystem'], options)).stdout;
      } catch (error) {
        if (signal?.aborted) throw error;
        const code = (error as NodeJS.ErrnoException).code;
        if (String(code) === '1') return null;
        if (code !== 'ENOENT') throw error;
        try {
          output = (await run('kdialog', ['--getexistingdirectory', '', '--title', 'Välj mapp för Fastighetssystem'], options)).stdout;
        } catch (fallback) {
          if (String((fallback as NodeJS.ErrnoException).code) === '1') return null;
          throw new Error('Ingen lokal mappväljare kunde öppnas.');
        }
      }
    } else {
      throw new Error('Systemets mappväljare stöds på Windows och Linux.');
    }
    const selected = output.trim();
    if (!selected) return null;
    const directory = await realpath(selected);
    if (!(await stat(directory)).isDirectory()) throw new Error('Den valda sökvägen är inte en mapp.');
    return directory;
  } finally { open = false; }
}
