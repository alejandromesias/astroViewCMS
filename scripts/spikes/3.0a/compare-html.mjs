// Compares the saved HTML of results/html: main vs shared worker vs fresh worker, after masking the
// site's own random ids; the baseline (main vs main, no worker) is masked the same way.
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(import.meta.dirname, 'results/html');
const mask = (s) =>
  s.replace(/(astro-swiper-|faq-|svc-)[a-z0-9]{5,12}/g, '$1#');
const diffCount = (a, b) => {
  const x = a.split(/(?<=>)/),
    y = b.split(/(?<=>)/);
  let n = x.length === y.length ? 0 : 1000;
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) n++;
  return n;
};
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const files = fs.readdirSync(dir);
const rows = [];
for (const f of files.filter(
  (x) => x.endsWith('.main.html') && !x.includes('.base'),
)) {
  const stem = f.replace('.main.html', '');
  const m = read(f);
  const sw = read(`${stem}.sharedworker.html`);
  const fw = read(`${stem}.freshworker.html`);
  rows.push({
    page: stem,
    rawMainVsShared: diffCount(m, sw),
    maskedMainVsShared: diffCount(mask(m), mask(sw)),
    rawMainVsFresh: diffCount(m, fw),
    maskedMainVsFresh: diffCount(mask(m), mask(fw)),
  });
}
console.table(rows);
const base = files.filter((x) => x.includes('.base0-'));
console.log('baseline (main vs main, one node):');
for (const f of base) {
  const g = f.replace('.base0-', '.base1-');
  console.log(
    f.replace('.main.html', ''),
    'raw chunks differing:',
    diffCount(read(f), read(g)),
    'masked:',
    diffCount(mask(read(f)), mask(read(g))),
  );
}
