// Bundles the site into dist/. On Vercel, it also writes the relay functions in the format Vercel expects.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { build } from 'esbuild';

import { SECURITY_HEADERS } from '../relay/headers.ts';

const shared = { bundle: true, minify: true, format: 'esm', logLevel: 'warning' } as const;

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const file of ['style.css', 'mole.svg', 'share.jpg', 'host-grotesk.woff2']) cpSync(`web/${file}`, `dist/${file}`);
const PAGES = ['index', 'report', 'partner', 'team'];
for (const page of PAGES) {
  // What several pages share is written once, in web/parts.
  const html = readFileSync(`web/${page}.html`, 'utf8').replace(/^ *<!-- part: (\w+) -->\r?\n/gm, (_, part) =>
    readFileSync(`web/parts/${part}.html`, 'utf8'),
  );
  writeFileSync(`dist/${page}.html`, html);
}
const { metafile } = await build({
  ...shared,
  metafile: true,
  entryPoints: ['main', 'report', 'partner', 'team', 'zama-worker'].map((page) => `web/src/${page}.ts`),
  outdir: 'dist',
  splitting: true,
  target: 'es2022',
  // The Zama SDK also supports Node: these imports are never reached in a browser.
  external: ['node:*'],
});
// The licences of the libraries inside these files, and of the font: they ask to come with every copy.
const used = new Set(Object.keys(metafile.inputs).flatMap((file) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file) ?? []));
const licences = [...used].sort().map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(`${folder}/package.json`, 'utf8'));
  const text = ['LICENSE', 'LICENCE', 'LICENSE.md', 'LICENSE.txt'].map((file) => `${folder}/${file}`).find((file) => existsSync(file));
  return `${name} ${version}: ${license}\n\n${text ? readFileSync(text, 'utf8').trim() : 'No licence file in the package.'}\n`;
});
licences.push(`Host Grotesk, the font: OFL-1.1\n\n${readFileSync('web/host-grotesk-OFL.txt', 'utf8').trim()}\n`);
writeFileSync('dist/licenses.txt', [...new Set(licences)].join(`\n${'-'.repeat(60)}\n\n`));
console.log('Site built in dist/');

if (process.env.VERCEL) {
  const output = '.vercel/output';
  rmSync(output, { recursive: true, force: true });
  cpSync('dist', `${output}/static`, { recursive: true });
  const wallet = '@zcashlabs/zcash.js';
  for (const action of ['relay', 'trap', 'report', 'settle', 'zcash', 'reward', 'funded', 'practice']) {
    const folder = `${output}/functions/api/${action}.func`;
    await build({
      ...shared,
      entryPoints: ['relay/vercel.ts'],
      outfile: `${folder}/index.mjs`,
      platform: 'node',
      target: 'node22',
      external: [wallet],
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    });
    // The Zcash library starts workers from its own files: it cannot be bundled. Only one function pays.
    const pays = action === 'practice';
    if (pays) cpSync(`node_modules/${wallet}`, `${folder}/node_modules/${wallet}`, { recursive: true });
    writeFileSync(
      `${folder}/.vc-config.json`,
      JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: pays || action === 'zcash' ? 300 : 60 }),
    );
  }
  writeFileSync(
    `${output}/config.json`,
    JSON.stringify({
      version: 3,
      // The page report.html answers at /report, and so on.
      overrides: Object.fromEntries(PAGES.slice(1).map((page) => [`${page}.html`, { path: page }])),
      // Payments that arrive while nobody opens the site.
      crons: [{ path: '/api/zcash', schedule: '0 5 * * *' }],
      routes: [{ src: '/(.*)', headers: SECURITY_HEADERS, continue: true }, { handle: 'filesystem' }],
    }),
  );
  console.log('Relay built in .vercel/output/');
}
