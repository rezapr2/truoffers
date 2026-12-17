/**
 * Draws the website's cuisine illustrations (components/CuisineArt.tsx) as Android vector drawables, one
 * res/drawable/cuisine_<key>.xml per illustration.
 *
 *   npm run cuisine-art:android                                (from frontend/)
 *   npm run cuisine-art:android -- --preview sheet.html        (also an HTML sheet of every illustration)
 *
 * The component is compiled with TypeScript and rendered with react-dom/server; the SVG it renders is turned into
 * vector paths: circles, ellipses and rounded rectangles become paths, rotations become groups, and stroke, fill
 * and opacity are carried down from the groups that set them. As in SVG, an element without a fill is filled black.
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(FRONTEND, 'components', 'CuisineArt.tsx');
const OUT = path.resolve(FRONTEND, '..', 'android', 'app', 'src', 'main', 'res', 'drawable');

// Compile the component next to frontend/node_modules, so its imports of react resolve
const compiled = ts.transpileModule(readFileSync(SOURCE, 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const cache = path.join(FRONTEND, 'node_modules', '.cache', 'cuisine-art');
mkdirSync(cache, { recursive: true });
const modulePath = path.join(cache, 'CuisineArt.mjs');
writeFileSync(modulePath, compiled);

const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { default: CuisineArt, CUISINE_ART_KEYS } = await import(`${pathToFileURL(modulePath).href}?t=${Date.now()}`);

// ---- A small parser for the markup react-dom renders: elements and attributes, no text ----

function parse(markup) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const tag = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:-]+="[^"]*")*)\s*(\/?)>/g;
  for (let m; (m = tag.exec(markup)); ) {
    const [, closing, name, rawAttrs, selfClosing] = m;
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = Object.fromEntries([...rawAttrs.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v.replace(/&quot;/g, '"').replace(/&amp;/g, '&')]));
    const node = { tag: name, attrs, children: [] };
    stack.at(-1).children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root.children[0];
}

// ---- SVG to vector drawable ----

const num = (n) => String(Math.round(n * 1000) / 1000);

function shapePath(tag, a) {
  const f = (k) => Number(a[k] ?? 0);
  if (tag === 'path') return a.d;
  if (tag === 'circle' || tag === 'ellipse') {
    const [cx, cy] = [f('cx'), f('cy')];
    const [rx, ry] = tag === 'circle' ? [f('r'), f('r')] : [f('rx'), f('ry')];
    return `M${num(cx - rx)},${num(cy)} a${num(rx)},${num(ry)} 0 1,0 ${num(2 * rx)},0 a${num(rx)},${num(ry)} 0 1,0 ${num(-2 * rx)},0 Z`;
  }
  if (tag === 'rect') {
    const [x, y, w, h] = [f('x'), f('y'), f('width'), f('height')];
    const rx = Math.min(a.rx !== undefined ? f('rx') : f('ry'), w / 2);
    const ry = Math.min(a.ry !== undefined ? f('ry') : rx, h / 2);
    if (!rx) return `M${num(x)},${num(y)} H${num(x + w)} V${num(y + h)} H${num(x)} Z`;
    const arc = (ex, ey) => `A${num(rx)},${num(ry)} 0 0,1 ${num(ex)},${num(ey)}`;
    return [
      `M${num(x + rx)},${num(y)} H${num(x + w - rx)}`,
      arc(x + w, y + ry),
      `V${num(y + h - ry)}`,
      arc(x + w - rx, y + h),
      `H${num(x + rx)}`,
      arc(x, y + h - ry),
      `V${num(y + ry)}`,
      arc(x + rx, y),
      'Z',
    ].join(' ');
  }
  throw new Error(`No vector path for <${tag}>`);
}

const STYLE = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'];

function rotation(transform) {
  if (!transform) return null;
  const m = /^rotate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+))?\s*\)$/.exec(transform.trim());
  if (!m) throw new Error(`Only rotate() transforms are supported, not "${transform}"`);
  return { angle: m[1], x: m[2] ?? '0', y: m[3] ?? '0' };
}

function convert(node, inherited, indent, lines) {
  const style = { ...inherited };
  for (const k of STYLE) if (node.attrs[k] !== undefined) style[k] = node.attrs[k];
  if (node.attrs.opacity !== undefined) style.opacity = (inherited.opacity ?? 1) * Number(node.attrs.opacity);

  const rotate = rotation(node.attrs.transform);
  const pad = '    '.repeat(indent);
  if (rotate) lines.push(`${pad}<group android:rotation="${rotate.angle}" android:pivotX="${rotate.x}" android:pivotY="${rotate.y}">`);
  const inner = rotate ? indent + 1 : indent;

  if (node.tag === 'g' || node.tag === 'svg') {
    for (const child of node.children) convert(child, style, inner, lines);
  } else {
    const p = '    '.repeat(inner);
    const fill = style.fill && style.fill !== 'none' ? style.fill : null;
    const stroke = style.stroke && style.stroke !== 'none' ? style.stroke : null;
    const attrs = [`android:pathData="${shapePath(node.tag, node.attrs)}"`];
    if (fill) attrs.push(`android:fillColor="${fill}"`);
    if (stroke) {
      attrs.push(`android:strokeColor="${stroke}"`, `android:strokeWidth="${style['stroke-width'] ?? 1}"`);
      if (style['stroke-linecap']) attrs.push(`android:strokeLineCap="${style['stroke-linecap']}"`);
      if (style['stroke-linejoin']) attrs.push(`android:strokeLineJoin="${style['stroke-linejoin']}"`);
    }
    if (style.opacity !== undefined && style.opacity !== 1) {
      if (fill) attrs.push(`android:fillAlpha="${num(style.opacity)}"`);
      if (stroke) attrs.push(`android:strokeAlpha="${num(style.opacity)}"`);
    }
    if (fill || stroke) lines.push(`${p}<path\n${attrs.map((a) => `${p}    ${a}`).join('\n')} />`);
  }
  if (rotate) lines.push(`${pad}</group>`);
}

function drawable(key, svg) {
  const lines = [];
  const [, , width, height] = svg.attrs.viewBox.split(/\s+/);
  convert(svg, { fill: '#000000' }, 1, lines);
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<!-- Generated from frontend/components/CuisineArt.tsx (${key}); regenerate rather than editing by hand. -->`,
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    `    android:width="${width}dp"`,
    `    android:height="${height}dp"`,
    `    android:viewportWidth="${width}"`,
    `    android:viewportHeight="${height}">`,
    ...lines,
    '</vector>',
    '',
  ].join('\n');
}

const sheet = [];
for (const key of CUISINE_ART_KEYS) {
  const markup = renderToStaticMarkup(createElement(CuisineArt, { art: key, className: '' }));
  writeFileSync(path.join(OUT, `cuisine_${key}.xml`), drawable(key, parse(markup)));
  sheet.push(`<figure>${markup.replace('<svg', '<svg width="96" height="96"')}<svg width="40" height="40"${markup.slice(4)}<figcaption>${key}</figcaption></figure>`);
}
console.log(`${CUISINE_ART_KEYS.length} drawables written to ${path.relative(process.cwd(), OUT)}`);

const preview = process.argv.indexOf('--preview');
if (preview > 0 && process.argv[preview + 1]) {
  const style = 'body{font:12px sans-serif;display:flex;flex-wrap:wrap;gap:12px;padding:12px;background:#fff}figure{margin:0;padding:10px;background:#EEF6E8;border-radius:16px;text-align:center;width:150px}';
  writeFileSync(process.argv[preview + 1], `<!doctype html><meta charset="utf-8"><style>${style}</style>${sheet.join('')}`);
}
