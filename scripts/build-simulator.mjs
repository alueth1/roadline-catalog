import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const web = new URL('../web/', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
const read = name => readFile(new URL(name, web), 'utf8');
const moduleName = name => 'roadline/' + name;

// The simulator source uses named imports from sibling modules.
const localImport = /^import (\{[^}]*\} from )(['"])\.\/([\w-]+\.js)\2;/gm;

async function inlineModules(entry) {
  const imports = {};

  async function add(name) {
    const alias = moduleName(name);
    if (imports[alias]) return;
    const dependencies = new Set();
    const source = (await read('src/' + name)).replace(localImport, (_, bindings, quote, dependency) => {
      dependencies.add(dependency);
      return 'import ' + bindings + quote + moduleName(dependency) + quote + ';';
    });
    imports[alias] = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
    for (const dependency of dependencies) await add(dependency);
  }

  await add(entry);
  return '<script type="importmap">' + JSON.stringify({ imports }) + '</script>\n' +
    '<script type="module">import ' + JSON.stringify(moduleName(entry)) + ';</script>';
}

function attribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

async function page(html, css, entry) {
  const [markup, styles, scripts] = await Promise.all([read(html), read(css), inlineModules(entry)]);
  return markup
    .replace('<link rel="stylesheet" href="./' + css + '">', () => '<style>\n' + styles + '\n</style>')
    .replace('<script type="module" src="./src/' + entry + '"></script>', () => scripts);
}

const [simulator, display] = await Promise.all([
  page('simulator.html', 'simulator.css', 'simulator.js'),
  page('index.html', 'device.css', 'preview.js'),
]);
const portable = simulator.replace('src="./index.html"', () => 'srcdoc="' + attribute(display) + '"');
await mkdir(dist, { recursive: true });
const file = new URL('Roadline-Simulator.html', dist);
await writeFile(file, portable);
console.log(fileURLToPath(file));
