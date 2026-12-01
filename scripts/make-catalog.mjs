import { createHash } from 'node:crypto';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const base = new URL(process.argv[2] || 'https://invalid.invalid/');
if (!process.argv[2] || base.protocol !== 'https:' || base.hostname.endsWith('.invalid') ||
    base.username || base.password || base.search || base.hash) {
  throw new Error('Provide the HTTPS directory that will host the catalog and ZIP.');
}
if (!base.pathname.endsWith('/')) base.pathname += '/';

const source = new URL(process.argv[3] || 'https://github.com/alueth1/roadline-catalog');
if (source.protocol !== 'https:' || source.username || source.password) {
  throw new Error('Provide an HTTPS URL for the Roadline release repository.');
}

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
const listing = JSON.parse(await readFile(new URL('../catalog.json', import.meta.url), 'utf8'));
const appListing = listing.apps.find(app => app.id === manifest.id);
if (!appListing?.description) throw new Error('Add a store description to catalog.json.');
const screenshotFiles = (appListing.screenshots ?? []).map(url => basename(new URL(url).pathname));
const releaseNotes = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const notesByVersion = new Map(releaseNotes.split(/^## /m).slice(1).map(section => {
  const [version, ...lines] = section.split(/\r?\n/);
  return [version.trim(), lines.join('\n').trim()];
}));
const latestNotes = notesByVersion.get(manifest.version);
if (!latestNotes) throw new Error('Add release notes to CHANGELOG.md for version ' + manifest.version + '.');
const dist = new URL('../dist/', import.meta.url);
const filename = 'roadline-' + manifest.version + '.zip';
const zip = await readFile(new URL(filename, dist));
const iconFilename = 'roadline-icon.svg';
const icon = new URL(iconFilename, base).href;
const releasedAt = new Date().toISOString();
const catalog = {
  schema: 'catalog.v1',
  updated_at: releasedAt,
  repo: {
    name: 'Roadline',
    description: 'Roadline for Spotify Car Thing',
    homepage: source.href,
    icon,
  },
  apps: [{
    id: manifest.id,
    name: manifest.name,
    description: appListing.description,
    author: 'Roadline',
    icon,
    screenshots: screenshotFiles.map(filename => new URL(filename, base).href),
    categories: ['music'],
    homepage: source.href,
    source: source.href,
    versions: [{
      version: manifest.version,
      released_at: releasedAt,
      download: {
        url: new URL(filename, base).href,
        size: zip.length,
        sha256: createHash('sha256').update(zip).digest('hex'),
      },
      permissions: manifest.permissions ?? [],
      min_libbridgething_version: '0.17.0',
      changelog: latestNotes,
    }],
  }],
  recommended_sources: [],
};
await copyFile(new URL('../web/' + iconFilename, import.meta.url), new URL(iconFilename, dist));
for (const filename of screenshotFiles) {
  await copyFile(new URL('../' + filename, import.meta.url), new URL(filename, dist));
}
await writeFile(new URL('catalog.json', dist), JSON.stringify(catalog, null, 2) + '\n');
console.log('Catalog created. Source URL after hosting: ' + new URL('catalog.json', base).href);
