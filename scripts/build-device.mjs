import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'dist');
const stage = join(out, 'device');

async function bundleSdk() {
  try {
    return await import('esbuild');
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    throw new Error('Run npm install to fetch the BridgeThing SDK and device build tools.');
  }
}

const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
if (manifest.version !== pkg.version) throw new Error('The package and device manifest versions must match.');
const { build } = await bundleSdk();
const result = await build({
  absWorkingDir: root,
  entryPoints: ['web/src/device.js'],
  outfile: join(stage, 'app.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'chrome114',
  minify: true,
  legalComments: 'eof',
  write: false,
});
const settingsBundle = await build({
  absWorkingDir: root,
  entryPoints: ['web/src/settings.js'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'safari18',
  minify: true,
  legalComments: 'eof',
  write: false,
});
const settingsHtml = (await readFile(join(root, 'web/settings.html'), 'utf8')).replace(
  '<script type="module" src="./src/settings.js"></script>',
  () => '<script>' + settingsBundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>',
);
if (Buffer.byteLength(settingsHtml) > 1024 * 1024) throw new Error('BridgeThing settings exceeds 1 MiB.');

await mkdir(stage, { recursive: true });
for (const file of result.outputFiles) await writeFile(file.path, file.contents);
const html = (await readFile(join(root, 'web/index.html'), 'utf8')).replace('./src/preview.js', './app.js');
await writeFile(join(stage, 'index.html'), html);
await writeFile(join(stage, manifest.settings), settingsHtml);
await copyFile(join(root, 'web/device.css'), join(stage, 'device.css'));
await copyFile(join(root, 'manifest.json'), join(stage, 'manifest.json'));
const files = ['index.html', 'device.css', 'manifest.json', manifest.settings, ...result.outputFiles.map(file => basename(file.path))];
const licenseFile = 'BRIDGETHING-LICENSE.txt';
try {
  await copyFile(join(root, 'node_modules/@bridgething/client/LICENSE'), join(stage, licenseFile));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await copyFile(join(root, 'licenses/BridgeThing-MIT.txt'), join(stage, licenseFile));
}
files.push(licenseFile);

const zip = join(out, 'roadline-' + manifest.version + '.zip');
const zipTemp = zip + '.' + process.pid + '.building.zip';
try {
  const options = { cwd: stage, windowsHide: true, stdio: 'inherit' };
  const archive = process.platform === 'linux'
    ? spawnSync('zip', ['-q', zipTemp, ...files], options)
    : spawnSync('tar', ['-a', '-cf', zipTemp, ...files], options);
  if (archive.error) throw archive.error;
  if (archive.status !== 0) throw new Error('Could not produce the Roadline application ZIP.');
  const bytes = await readFile(zipTemp);
  const digest = createHash('sha256').update(bytes).digest('hex');
  await rename(zipTemp, zip);
  await writeFile(zip + '.sha256', digest + '  ' + basename(zip) + '\n');
} finally {
  await unlink(zipTemp).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
}
console.log('BridgeThing application · ' + zip);
