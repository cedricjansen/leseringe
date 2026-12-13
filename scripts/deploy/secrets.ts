import { writeUnit, listSecrets } from './server.ts';
import { ssh, sh } from './ssh.ts';
import { loadTarget, type Target } from './targets.ts';
import { SECRET_NAME } from './unit.ts';

/**
 * Manages a target's secrets (NFR-DEP-005, NFR-CFG-004). Values are encrypted on the server with
 * systemd-creds and never stored on this PC, in the repository, in arguments or in logs.
 *
 *   npm run secrets -- list <target>
 *   npm run secrets -- generate <target> NAME   random value made on the server; nobody sees it
 *   npm run secrets -- set <target> NAME        asks for the value without showing it
 *   npm run secrets -- remove <target> NAME
 *
 * The service restarts afterwards, if it is running, so the change takes effect.
 */

function readHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return new Promise((resolve) => {
      let data = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (chunk: string) => (data += chunk));
      stdin.on('end', () => resolve(data.replace(/\r?\n$/, '')));
    });
  }
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let value = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') process.exit(130);
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on('data', onData);
  });
}

function applyChange(target: Target): void {
  writeUnit(target);
  ssh(target, `systemctl --user try-restart ${sh(target.service)}`);
}

const [command, targetName, name] = process.argv.slice(2);
try {
  const target = loadTarget(targetName ?? '');
  const file = name ? `~/${target.credentials}/${name}.cred` : '';
  if (command !== 'list' && (!name || !SECRET_NAME.test(name))) {
    throw new Error('Give the secret a name in capitals, e.g. AUTH_SECRET.');
  }
  const encrypt = `set -eu; umask 077; systemd-creds --user encrypt --name=${sh(name ?? '')} - ${file}.tmp; mv ${file}.tmp ${file}`;
  if (command === 'list') {
    const names = listSecrets(target);
    console.log(names.length > 0 ? names.join('\n') : `No secrets for ${target.name}.`);
  } else if (command === 'generate') {
    ssh(target, `set -eu; umask 077; head -c 32 /dev/urandom | base64 -w0 | systemd-creds --user encrypt --name=${sh(name ?? '')} - ${file}.tmp; mv ${file}.tmp ${file}`);
    applyChange(target);
    console.log(`${name ?? ''} generated and stored encrypted for ${target.name}.`);
  } else if (command === 'set') {
    const value = await readHidden(`Value for ${name ?? ''} (${target.name}, not shown): `);
    if (value.length === 0) throw new Error('Empty value: nothing changed.');
    ssh(target, encrypt, { input: value });
    applyChange(target);
    console.log(`${name ?? ''} stored encrypted for ${target.name}.`);
  } else if (command === 'remove') {
    ssh(target, `rm -f ${file}`);
    applyChange(target);
    console.log(`${name ?? ''} removed from ${target.name}.`);
  } else {
    throw new Error('Usage: npm run secrets -- list|generate|set|remove <staging|production> [NAME]');
  }
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
