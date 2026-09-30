/*
 * contrast.mjs — measure the pair the USER READS, not the pair the token file suggests.
 *
 * The previous palette shipped a header comment claiming zero failures while three
 * semantic fills sat under 4.5:1, because the audit measured hue-on-surface and a
 * heat cell paints hue-on-tint. Every pair this app actually renders is enumerated
 * below, on purpose, including the derived tints.
 *
 *   node design/contrast.mjs
 */
const hex = (h) => { const s = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)); };
const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(typeof a === 'string' ? hex(a) : a), lum(typeof b === 'string' ? hex(b) : b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const mix = (x, g, p) => hex(x).map((v, i) => Math.round(v * p + hex(g)[i] * (1 - p)));

const THEMES = {
  light: {
    bg: '#ffffff', layer01: '#f4f4f4', layerAccent: '#e0e0e0',
    textPrimary: '#161616', textSecondary: '#525252', textHelper: '#6f6f6f',
    borderSubtle: '#e0e0e0', borderSubtle01: '#c6c6c6', borderStrong: '#8d8d8d',
    interactive: '#0f62fe', link: '#0f62fe',
    deficit: '#da1e28', surplus: '#198038', warn: '#8e6a00', neutral: '#525252',
    pipelineInk: '#525252', flex: '#6f6f6f',
    fundCore: '#6929c4', fundGrowth: '#005d5d', fundValue: '#9f1853', fundDa: '#684e00',
    textOnColor: '#ffffff',
  },
  dark: {
    bg: '#161616', layer01: '#262626', layerAccent: '#393939',
    textPrimary: '#f4f4f4', textSecondary: '#c6c6c6', textHelper: '#a8a8a8',
    borderSubtle: '#393939', borderSubtle01: '#525252', borderStrong: '#6f6f6f',
    interactive: '#4589ff', link: '#78a9ff',
    deficit: '#fa4d56', surplus: '#42be65', warn: '#f1c21b', neutral: '#a8a8a8',
    pipelineInk: '#a8a8a8', flex: '#a8a8a8',
    fundCore: '#be95ff', fundGrowth: '#08bdba', fundValue: '#ff7eb6', fundDa: '#d2a106',
    textOnColor: '#ffffff',
  },
};

const TEXT = 4.5;
const NON_TEXT = 3;
let fails = 0;

for (const [name, t] of Object.entries(THEMES)) {
  console.log(`\n=== ${name} ===`);
  const rows = [];
  const add = (label, fg, bg, need) => rows.push([label, ratio(fg, bg), need]);

  // text on the two surfaces it is set on
  for (const surface of ['bg', 'layer01']) {
    for (const ink of ['textPrimary', 'textSecondary', 'textHelper', 'link', 'deficit', 'surplus', 'warn', 'neutral', 'pipelineInk', 'flex', 'fundCore', 'fundGrowth', 'fundValue', 'fundDa']) {
      add(`${ink} on ${surface}`, t[ink], t[surface], TEXT);
    }
    // rules and the focus ring are non-text
    // borderSubtle is a DECORATIVE divider, not a component boundary: Carbon ships
    // it below 3:1 deliberately and uses borderStrong wherever a boundary must be
    // perceivable. Holding it to 1.4.11 would be measuring the wrong thing.
    add(`borderStrong on ${surface}`, t.borderStrong, t[surface], NON_TEXT);
    add(`interactive on ${surface}`, t.interactive, t[surface], NON_TEXT);
  }
  // THE PAIR THAT WAS MISSED LAST TIME: hue on its own tint
  for (const k of ['deficit', 'surplus', 'warn']) {
    // the mix differs per theme: 6% on white, 12% on near-black. Measure what ships.
    add(`${k} on tint-${k}`, t[k], mix(t[k], t.bg, name === 'light' ? 0.06 : 0.12), TEXT);
  }
  // a primary button: label on the interactive fill
  add('textOnColor on button-primary', t.textOnColor, '#0f62fe', TEXT);

  for (const [label, r, need] of rows) {
    const ok = r >= need;
    if (!ok) fails++;
    if (!ok || r < need + 0.4) {
      console.log(`  ${ok ? 'tight' : 'FAIL '} ${label.padEnd(30)} ${r.toFixed(2)}  (need ${need})`);
    }
  }
  const worst = rows.reduce((a, b) => (b[1] / b[2] < a[1] / a[2] ? b : a));
  console.log(`  worst margin: ${worst[0]} at ${worst[1].toFixed(2)} against ${worst[2]}`);
}
console.log(`\n${fails} failure(s).`);
process.exit(fails ? 1 : 0);
