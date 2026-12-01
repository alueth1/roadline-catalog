import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const pages = new URL('pages/', dist);
const catalog = JSON.parse(await readFile(new URL('catalog.json', dist), 'utf8'));
const app = catalog.apps[0];
const release = app.versions[0];
const bundle = `roadline-${release.version}.zip`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

await mkdir(pages, { recursive: true });

// Keep the downloads already tracked by the catalog repository available after migration.
const existingFiles = await readdir(root, { withFileTypes: true });
for (const file of existingFiles) {
  if (file.isFile() && /^roadline-\d+\.\d+\.\d+\.zip$/.test(file.name)) {
    await copyFile(new URL(file.name, root), new URL(file.name, pages));
  }
}

// If this version was already published manually, validate and keep its original ZIP and checksum.
if (existingFiles.some(file => file.isFile() && file.name === bundle)) {
  const previousCatalog = JSON.parse(await readFile(new URL('catalog.json', root), 'utf8'));
  const previousRelease = previousCatalog.apps.find(app => app.id === catalog.apps[0].id)
    ?.versions.find(version => version.version === release.version);
  const bytes = await readFile(new URL(bundle, pages));
  if (!previousRelease || previousRelease.download.size !== bytes.length || previousRelease.download.sha256 !== hash(bytes)) {
    throw new Error(`The existing ${bundle} does not match the tracked catalog. Bump the version to publish a new bundle.`);
  }
  release.released_at = previousRelease.released_at;
  release.download.size = bytes.length;
  release.download.sha256 = previousRelease.download.sha256;
} else {
  await copyFile(new URL(bundle, dist), new URL(bundle, pages));
}

await copyFile(new URL('roadline-icon.svg', dist), new URL('roadline-icon.svg', pages));
for (const url of app.screenshots ?? []) {
  const filename = basename(new URL(url).pathname);
  await copyFile(new URL(filename, dist), new URL(filename, pages));
}
await writeFile(new URL('catalog.json', pages), JSON.stringify(catalog, null, 2) + '\n');
