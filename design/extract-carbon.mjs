/*
 * extract-carbon.mjs — pull the real IBM design language out of the packages.
 *
 * The Carbon docs site truncates; the portfolio case study has no spec. The
 * authoritative values are in @carbon/* themselves, so read those. This is the
 * "extract a design system from a reference" step, done against the source of
 * record rather than a screenshot of it.
 */
import { white, g100 } from '@carbon/themes';
import * as colors from '@carbon/colors';
import { spacing } from '@carbon/layout';
import motionPkg from '@carbon/motion';
const { easings, durations } = motionPkg;

const KEYS = [
  'background',
  'backgroundHover',
  'backgroundInverse',
  'layer01',
  'layer02',
  'layer03',
  'layerHover01',
  'layerAccent01',
  'field01',
  'field02',
  'borderSubtle01',
  'borderSubtle02',
  'borderStrong01',
  'borderInverse',
  'textPrimary',
  'textSecondary',
  'textHelper',
  'textOnColor',
  'textInverseTextPrimary',
  'textInverse',
  'linkPrimary',
  'interactive',
  'focus',
  'supportError',
  'supportSuccess',
  'supportWarning',
  'supportInfo',
  'supportErrorInverse',
  'supportSuccessInverse',
];

const dump = (name, theme) => {
  console.log(`\n### ${name}`);
  for (const k of KEYS) {
    if (theme[k]) console.log(`  ${k.padEnd(24)} ${theme[k]}`);
  }
};
dump('white (light)', white);
dump('g100 (dark)', g100);

console.log('\n### IBM colour ramps (the swatches the Plex site is built from)');
for (const ramp of [
  'blue',
  'red',
  'green',
  'yellow',
  'purple',
  'teal',
  'magenta',
  'gray',
  'coolGray',
]) {
  const r = colors[ramp];
  if (!r) continue;
  const picks = [20, 40, 50, 60, 70, 80, 90].map((s) => `${s}:${r[s] ?? '-'}`).join(' ');
  console.log(`  ${ramp.padEnd(10)} ${picks}`);
}

console.log('\n### spacing (the 2x grid step)');
console.log('  ' + spacing.join('  '));

console.log('\n### motion');
console.log('  durations ' + JSON.stringify(durations));
console.log('  easings   ' + Object.keys(easings).join(', '));
console.log('  productive/standard ' + JSON.stringify(easings.standard));
console.log('  expressive/entrance ' + JSON.stringify(easings.entrance));
