// Releases the Android app the cheapest way that works. Run from mobile/:  node scripts/release.mjs
//
//   - Phones already have an app with the same native code → send an update. It installs itself.
//   - The native code changed (a library, permission, icon…)   → start a new build, to install by hand.
//
// "Same native code" is the fingerprint runtime version (app.json). --build always starts a build.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const CHANNEL = 'production'; // also the build profile in eas.json
const EAS = ['--yes', 'eas-cli@28'];
// Upload the folder itself: .easignore then decides what goes, and google-services.json isn't in git.
const env = { ...process.env, EAS_NO_VCS: '1' };

const run = (args, show = false) =>
  execFileSync('npx', args, { env, encoding: 'utf8', stdio: ['ignore', show ? 'inherit' : 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 }) ?? '';

function say(text) {
  console.log(`\n${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
}

const { runtimeVersion } = JSON.parse(run(['expo-updates', 'runtimeversion:resolve', '--platform', 'android']));
if (!runtimeVersion) throw new Error('No runtime version: check "runtimeVersion" in app.json');

const builds = JSON.parse(
  run([...EAS, 'build:list', '--platform', 'android', '--channel', CHANNEL, '--runtime-version', runtimeVersion, '--limit', '20', '--json', '--non-interactive']),
);
const usable = builds.find((b) => !['ERRORED', 'CANCELED'].includes(b.status));

if (usable && !process.argv.includes('--build')) {
  const message = (process.env.RELEASE_MESSAGE || 'Update').split('\n')[0].slice(0, 120);
  run([...EAS, 'update', '--channel', CHANNEL, '--environment', 'production', '--platform', 'android', '--message', message, '--non-interactive'], true);
  say(`**App update sent** to phones with build ${usable.appBuildVersion ?? usable.id}. It installs itself the next times the app is opened.`);
} else {
  const started = JSON.parse(run([...EAS, 'build', '--platform', 'android', '--profile', CHANNEL, '--non-interactive', '--no-wait', '--json']));
  const build = Array.isArray(started) ? started[0] : started;
  const why = usable ? 'Asked for a new build.' : 'The native part of the app changed, so an update is not enough.';
  say(`**New Android build started.** ${why} When it finishes, install it on the phones:\nhttps://expo.dev/accounts/${build.app.ownerAccount.name}/projects/${build.app.slug}/builds/${build.id}`);
}
