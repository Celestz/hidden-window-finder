// Starts an installed Chrome with a throwaway profile and talks to it over a pipe.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATHS = {
  win32: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
};

export async function launch(args = []) {
  const exe = process.env.CHROME_PATH ?? (PATHS[process.platform] ?? []).find(existsSync);
  if (!exe) throw new Error('Chrome not found. Set CHROME_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'hwf-'));
  const child = spawn(
    exe,
    [`--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
      '--no-first-run', '--no-default-browser-check', ...args, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const pending = new Map();
  let id = 0;
  let buffer = '';
  child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const m = JSON.parse(part);
      const p = pending.get(m.id);
      if (!p) continue;
      pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
  });
  child.stdio[3].on('error', () => {});
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  const attach = async (targetId) =>
    (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  const evaluate = async (sessionId, expression) => {
    const r = await send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    }
    return r.result.value;
  };
  const close = async () => {
    const gone = new Promise((r) => child.once('exit', r));
    send('Browser.close').catch(() => {});
    await Promise.race([gone, new Promise((r) => setTimeout(r, 8000))]);
    if (child.exitCode === null) child.kill();
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  };
  return { send, attach, evaluate, close };
}
