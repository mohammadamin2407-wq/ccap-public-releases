import { cp, copyFile, mkdir, rm } from 'node:fs/promises';

await rm('public', { recursive: true, force: true });
await mkdir('public/icons', { recursive: true });
await mkdir('public/scripts', { recursive: true });
for (const file of ['sw.js', 'signal-performance.js', 'manifest.webmanifest']) {
  await copyFile(file, 'public/' + file);
}
await copyFile('scripts/bitunix-spot-market.js', 'public/scripts/bitunix-spot-market.js');
await copyFile('scripts/grid-agent-live.js', 'public/scripts/grid-agent-live.js');
await cp('icons', 'public/icons', { recursive: true });
