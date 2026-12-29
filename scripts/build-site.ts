// Bundles the site into dist/. On Vercel, it also writes the relay functions in the format Vercel expects.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { build } from 'esbuild';

import { SECURITY_HEADERS } from '../relay/headers.ts';

const shared = { bundle: true, minify: true, format: 'esm', logLevel: 'warning' } as const;

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const file of ['style.css', 'mole.svg', 'host-grotesk.woff2']) cpSync(`web/${file}`, `dist/${file}`);
const PAGES = ['index', 'report', 'partner', 'team'];
for (const page of PAGES) {
  // What several pages share is written once, in web/parts.
  const html = readFileSync(`web/${page}.html`, 'utf8').replace(/^ *<!-- part: (\w+) -->\r?\n/gm, (_, part) =>
    readFileSync(`web/parts/${part}.html`, 'utf8'),
  );
  writeFileSync(`dist/${page}.html`, html);
}
await build({
  ...shared,
  entryPoints: ['main', 'report', 'partner', 'team', 'zama-worker'].map((page) => `web/src/${page}.ts`),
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
  for (const action of ['relay', 'trap', 'report', 'settle', 'zcash', 'reward', 'funded']) {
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
      // The page report.html answers at /report, and so on.
      overrides: Object.fromEntries(PAGES.slice(1).map((page) => [`${page}.html`, { path: page }])),
      routes: [{ src: '/(.*)', headers: SECURITY_HEADERS, continue: true }, { handle: 'filesystem' }],
    }),
  );
  console.log('Relay built in .vercel/output/');
}
