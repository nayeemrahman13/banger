import { mkdir, writeFile } from 'node:fs/promises';
import { SHORTCUT_TEMPLATES } from '../src/shortcut-templates.mjs';

const apiUrl = process.env.BANGER_API_URL;
if (!apiUrl) throw new Error('Set BANGER_API_URL to the exact Worker origin before exporting shortcuts for signing');
const outDir = new URL('../dist/signing/', import.meta.url);
await mkdir(outDir, { recursive: true });

for (const service of ['spotify', 'apple']) {
  const xml = SHORTCUT_TEMPLATES[service]
    .replaceAll('__BANGER_API_URL__', apiUrl)
    .replaceAll('__BANGER_INSTALL_TOKEN__', '')
    .replaceAll('__BANGER_PLAYLIST_NAME__', 'Banger');
  const name = service === 'spotify' ? 'Banger for Spotify.shortcut' : 'Banger for Apple Music.shortcut';
  await writeFile(new URL(name, outDir), xml);
  console.log(new URL(name, outDir).pathname);
}
