import * as esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const prod = process.argv.includes('--prod');
const common = {
  bundle: true,
  sourcemap: !prod,
  minify: prod,
  logLevel: prod ? 'warning' : 'info',
};

const targets = [
  {
    ...common,
    entryPoints: ['src/main/index.ts'],
    outfile: 'dist/main/index.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
  },
  {
    ...common,
    entryPoints: ['src/preload/ui.ts'],
    outfile: 'dist/preload/ui.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
  },
  ...['toolbar', 'panel', 'grid', 'settings'].map((name) => ({
    ...common,
    entryPoints: [`src/renderer/${name}/${name}.ts`],
    outfile: `dist/renderer/${name}/${name}.js`,
    platform: 'browser',
    format: 'iife',
    target: 'chrome130',
  })),
];

const notTs = (src) => !src.endsWith('.ts');

await rm('dist', { recursive: true, force: true });
await Promise.all(targets.map((t) => esbuild.build(t)));
await cp('src/renderer', 'dist/renderer', { recursive: true, filter: notTs });

const fonts = 'dist/renderer/common/fonts';
await mkdir(fonts, { recursive: true });
await cp('node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2', `${fonts}/PretendardVariable.woff2`);
await cp('node_modules/pretendard/dist/LICENSE.txt', `${fonts}/Pretendard-LICENSE.txt`);
