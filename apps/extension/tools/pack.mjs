// Builds the company build of DBI Work Recorder for Chrome and Brave.
//
//   node tools/pack.mjs --server https://dbi.company.local:8443 --base https://dbi.company.local:8443/extension --out C:/DBI-Release
//
// --server  the DBI web address the extension may talk to (written into the manifest)
// --base    the HTTPS address where the .crx and update.xml will be hosted (the technicians' browsers read them from here)
// --out     the folder for the release (outside the repo)
// --key     the private key that gives the extension its ID. Created the first time, then KEEP IT SAFE: losing it means a new ID.
//
// Output: dbi-work-recorder.crx, update.xml, policy-chrome.reg, policy-brave.reg, and README-DEPLOY.txt.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'fs';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'crypto';
import { execFileSync } from 'child_process';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';

const here = dirname(fileURLToPath(import.meta.url));
const extDir = resolve(here, '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const server = arg('server');
const base = arg('base');
const out = resolve(arg('out', 'C:/DBI-Release'));
const keyPath = resolve(arg('key', 'C:/DBI-Keys/dbi-work-recorder.pem'));
if (!server || !base) { console.error('Give --server and --base (both https addresses). See the top of tools/pack.mjs.'); process.exit(2); }
const serverUrl = new URL(server);
const baseUrl = new URL(base);
if (serverUrl.protocol !== 'https:' || baseUrl.protocol !== 'https:') { console.error('Use https:// for both addresses.'); process.exit(2); }

// 1. the key (created once; the extension ID comes from it)
if (!existsSync(keyPath)) {
  mkdirSync(dirname(keyPath), { recursive: true });
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  writeFileSync(keyPath, privateKey);
  console.log(`Made a new key: ${keyPath}  (back it up somewhere safe, not on this machine only)`);
}
const pem = readFileSync(keyPath, 'utf8');

// 2. the extension ID, the same way Chrome derives it from the public key
const der = createPublicKey(createPrivateKey(pem)).export({ type: 'spki', format: 'der' });
const extId = [...createHash('sha256').update(der).digest().subarray(0, 16)].map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15))).join('');

// 3. a copy of the extension with the company addresses in the manifest
const stage = join(tmpdir(), 'dbi-ext-stage', 'dbi-work-recorder');
rmSync(join(tmpdir(), 'dbi-ext-stage'), { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ['background.js', 'content.js', 'offscreen.js', 'offscreen.html']) copyFileSync(join(extDir, f), join(stage, f));
const origin = `${serverUrl.protocol}//${serverUrl.host}/*`;
const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
manifest.host_permissions = [origin];
manifest.content_scripts[0].matches = [origin];
manifest.version = arg('version', manifest.version);
writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2));

// 4. pack with Chrome (the same tool Chrome itself uses). It writes the .crx next to the folder.
const keyStage = join(tmpdir(), 'dbi-ext-stage', 'key.pem');
writeFileSync(keyStage, pem);
execFileSync(CHROME, [`--pack-extension=${stage}`, `--pack-extension-key=${keyStage}`, '--no-message-box'], { stdio: 'ignore' });
const crxSrc = stage + '.crx';
if (!existsSync(crxSrc)) { console.error('Chrome did not make the .crx. Check that Chrome is installed and CHROME_PATH is right.'); process.exit(1); }

// 5. the release folder
mkdirSync(out, { recursive: true });
copyFileSync(crxSrc, join(out, 'dbi-work-recorder.crx'));
const crxUrl = `${baseUrl.origin}${baseUrl.pathname.replace(/\/$/, '')}/dbi-work-recorder.crx`;
writeFileSync(join(out, 'update.xml'),
  `<?xml version='1.0' encoding='UTF-8'?>\n<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>\n  <app appid='${extId}'>\n    <updatecheck codebase='${crxUrl}' version='${manifest.version}' />\n  </app>\n</gupdate>\n`);

const updateUrl = `${baseUrl.origin}${baseUrl.pathname.replace(/\/$/, '')}/update.xml`;
const reg = (browserKey) => `Windows Registry Editor Version 5.00\r\n\r\n[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${browserKey}\\ExtensionInstallForcelist]\r\n"1"="${extId};${updateUrl}"\r\n`;
writeFileSync(join(out, 'policy-chrome.reg'), reg('Google\\Chrome'));
writeFileSync(join(out, 'policy-brave.reg'), reg('BraveSoftware\\Brave'));
writeFileSync(join(out, 'policy-edge.reg'), reg('Microsoft\\Edge'));
writeFileSync(join(out, 'README-DEPLOY.txt'), [
  `DBI Work Recorder ${manifest.version}`,
  `Extension ID: ${extId}`,
  `Server allowed: ${origin}`,
  '',
  `1. Host these two files on HTTPS at ${baseUrl.origin}${baseUrl.pathname}:`,
  '     dbi-work-recorder.crx',
  '     update.xml',
  '   The address must be reachable from the technicians\' machines, and its certificate must be trusted there (company CA).',
  '2. Push the policy to the machines (one of):',
  '     - run policy-chrome.reg, policy-edge.reg and/or policy-brave.reg as administrator on a test machine, or',
  '     - Group Policy / Intune: the same value under ExtensionInstallForcelist (Chrome: Google\\Chrome, Edge: Microsoft\\Edge, Brave: BraveSoftware\\Brave).',
  '3. Restart Chrome/Brave on the machine. The extension appears by itself (it cannot be turned off by the user if the policy is kept).',
  '4. Keep the key file (' + keyPath + ') safe. Without it a new ID is needed and every machine must get the new policy.',
  '',
].join('\n'));

rmSync(join(tmpdir(), 'dbi-ext-stage'), { recursive: true, force: true });
console.log(`Done. Release folder: ${out}`);
console.log(`Extension ID: ${extId}`);
console.log(`Host dbi-work-recorder.crx and update.xml at: ${baseUrl.origin}${baseUrl.pathname}`);
