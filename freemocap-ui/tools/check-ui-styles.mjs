/** Source guard: declarations anywhere in src and exact-case icon paths.
 *  Colour literals are a rule of tools/check_ui_style.py at the repository root (decision UI-STYLE), with a ratchet baseline. */
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const files = fs.readdirSync(path.join(root, 'src'), {recursive:true}).map(f => f.split(path.sep).join('/')).filter(f => /\.(css|tsx?|jsx?)$/.test(f) && !f.startsWith('player/')).sort();
// player/ is the copy of the skellycam player (tools/player_copy.py). The style of skellycam applies to it.
const sources = files.map(f => [f, fs.readFileSync(path.join(root,'src',f),'utf8').replace(/\/\*[\s\S]*?\*\//g,'')]);
// The shared tokens and icons are in @skellycam/style (ADR-9KFC).
const styles = path.join(root, 'node_modules/@skellycam/style/styles');
const shared = fs.readdirSync(styles).filter(f => f.endsWith('.css')).map(f => fs.readFileSync(path.join(styles, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g,''));
const declarations = new Set();
for (const text of [...sources.map(([,t]) => t), ...shared]) {
  for (const m of text.matchAll(/(--[\w-]+)\s*['"]?\s*:/g)) declarations.add(m[1]);
  for (const m of text.matchAll(/setProperty\(\s*['"](--[\w-]+)['"]/g)) declarations.add(m[1]);
}
const errors = [];
for (const [file,text] of sources) {
  for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) if (!declarations.has(m[1])) errors.push(`${file}: undefined ${m[1]}`);
}
const icons = fs.readFileSync(path.join(styles,'icons.css'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
for (const m of icons.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/g)) {
  if (/^(data:|https?:)/.test(m[1])) continue;
  const target = m[1].split(/[?#]/)[0];
  const absolute = target.startsWith('/') ? path.join(root,'public',target) : path.resolve(styles,target);
  let current=path.parse(absolute).root;
  for(const part of absolute.slice(current.length).split(path.sep)) {
    if (!fs.existsSync(current) || !fs.readdirSync(current).includes(part)) {errors.push(`icons.css: missing or wrong filename case: ${target}`); break;}
    current=path.join(current,part);
  }
}
console.log(JSON.stringify({files:files.length,declarations:declarations.size,errors:[...new Set(errors)]},null,2));
process.exitCode=errors.length ? 1 : 0;
