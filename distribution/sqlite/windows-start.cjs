'use strict';

const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

function errorText(result) {
  if (result.status === 0) return '';
  const lines = (result.stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const reported = lines.find(s => s.startsWith('Fastighetssystem: '));
  const detail = reported || lines.find(s => /^\w*Error: /.test(s)) || lines[0];
  return (detail || 'Kunde inte starta Fastighetssystem.').replace(/^Fastighetssystem: /, '').slice(0, 1500);
}

function runHidden(root, run = spawnSync) {
  const result = run(process.execPath, ['--no-warnings', path.join(root, 'fastighet-start.cjs')], {
    cwd: root, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'],
  });
  const message = errorText(result);
  if (!message) return;

  // Keep the command fixed. Delayed expansion treats the message as text, even
  // if it contains a filename with shell metacharacters.
  const cmd = path.join(process.env.SystemRoot, 'System32', 'cmd.exe');
  run(cmd, ['/d', '/c', 'start "Fastighetssystem" /wait "%ComSpec%" /d /v:on /c "chcp 65001 >nul & echo(!FASTIGHET_ERROR! & pause >nul"'], {
    env: { ...process.env, ComSpec: cmd, FASTIGHET_ERROR: message },
    windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore',
  });
}

if (require.main === module) {
  if (process.argv[2] === '--worker') {
    runHidden(path.dirname(__dirname));
  } else {
    // Let Explorer close the original batch window before the server starts.
    const child = spawn(process.execPath, [__filename, '--worker'], {
      detached: true, windowsHide: true, stdio: 'ignore',
    });
    child.once('error', () => {
      console.error('Det gick inte att starta bakgrundsprocessen.');
      process.exitCode = 1;
    });
    child.once('spawn', () => child.unref());
  }
}
module.exports = { errorText, runHidden };
