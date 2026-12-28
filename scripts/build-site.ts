// Bundles the site into dist/. On Vercel, it also writes the relay functions in the format Vercel expects.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

import { build } from 'esbuild';

import { SECURITY_HEADERS } from '../relay/headers.ts';

const shared = { bundle: true, minify: true, format: 'esm', logLevel: 'warning' } as const;

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const file of ['index.html', 'style.css', 'mole.svg']) cpSync(`web/${file}`, `dist/${file}`);
await build({
  ...shared,
  entryPoints: ['web/src/main.ts'],
  outdir: 'dist',
  splitting: true,
  target: 'es2022',
  // The Zama SDK also supports Node: these imports are never reached in a browser.
  external: ['node:*'],
});
console.log('Site built in dist/');

if (process.env.VERCEL) {
  const output = '.vercel/output';
  rmSync(output, { recursive: true, force: true });
  cpSync('dist', `${output}/static`, { recursive: true });
  for (const action of ['relay', 'trap', 'report', 'settle', 'zcash', 'reward']) {
    const folder = `${output}/functions/api/${action}.func`;
    await build({
      ...shared,
      entryPoints: ['relay/vercel.ts'],
      outfile: `${folder}/index.mjs`,
      platform: 'node',
      target: 'node22',
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    });
    writeFileSync(
      `${folder}/.vc-config.json`,
      JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: 60 }),
    );
  }
  writeFileSync(
    `${output}/config.json`,
    JSON.stringify({
      version: 3,
      routes: [{ src: '/(.*)', headers: SECURITY_HEADERS, continue: true }, { handle: 'filesystem' }],
    }),
  );
  console.log('Relay built in .vercel/output/');
}
