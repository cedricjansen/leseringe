import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { Target } from './targets.ts';

/** On Windows, the system OpenSSH talks to the Windows ssh-agent that holds the deploy key. */
function binary(name: 'ssh' | 'scp'): string {
  if (process.platform === 'win32') {
    const system = `C:\\Windows\\System32\\OpenSSH\\${name}.exe`;
    if (existsSync(system)) return system;
  }
  return name;
}

/**
 * Options for every connection (NFR-DEP-005): only the pinned host key is accepted, keys come
 * from the ssh-agent, and there is never a password prompt.
 */
export function sshOptions(target: Pick<Target, 'knownHosts'>): string[] {
  return [
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `UserKnownHostsFile=${target.knownHosts}`,
    '-o', `GlobalKnownHostsFile=${target.knownHosts}`,
    '-o', 'UpdateHostKeys=no',
    '-o', 'PasswordAuthentication=no',
    '-o', 'KbdInteractiveAuthentication=no',
    '-o', 'ConnectTimeout=20',
  ];
}

export function remote(target: Pick<Target, 'user' | 'host'>): string {
  return `${target.user}@${target.host}`;
}

/** Runs a shell script on the server. Input, if given, is sent on stdin (used for secrets). */
export function ssh(target: Target, script: string, options: { input?: string; capture?: boolean } = {}): string {
  const spawnOptions: SpawnSyncOptions = {
    encoding: 'utf8',
    stdio: [options.input === undefined ? 'inherit' : 'pipe', options.capture ? 'pipe' : 'inherit', 'inherit'],
    ...(options.input === undefined ? {} : { input: options.input }),
  };
  const result = spawnSync(binary('ssh'), [...sshOptions(target), remote(target), script], spawnOptions);
  if (result.status !== 0) throw new Error(`The command on ${target.host} failed (exit ${String(result.status)}).`);
  return typeof result.stdout === 'string' ? result.stdout : '';
}

export function scp(target: Target, localFile: string, remotePath: string): void {
  const result = spawnSync(binary('scp'), [...sshOptions(target), '-q', localFile, `${remote(target)}:${remotePath}`], {
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error(`Uploading to ${target.host} failed.`);
}

/** Quotes a value for the remote POSIX shell. */
export function sh(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
