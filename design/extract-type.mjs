import * as type from '@carbon/type';

const want = [
  'label01',
  'label02',
  'helperText01',
  'helperText02',
  'legal01',
  'bodyCompact01',
  'bodyCompact02',
  'body01',
  'body02',
  'headingCompact01',
  'headingCompact02',
  'heading01',
  'heading02',
  'heading03',
  'heading04',
  'heading05',
  'heading06',
  'heading07',
  'code01',
  'code02',
];
console.log('### type sets');
for (const k of want) {
  const t = type[k];
  if (!t) continue;
  const px = (v) =>
    typeof v === 'string' && v.endsWith('rem') ? ` (${parseFloat(v) * 16}px)` : '';
  console.log(
    `  ${k.padEnd(18)} size ${String(t.fontSize).padEnd(9)}${px(t.fontSize).padEnd(9)} lh ${String(t.lineHeight).padEnd(9)} w ${String(t.fontWeight).padEnd(4)} ls ${String(t.letterSpacing ?? '-').padEnd(9)} ${t.fontFamily ?? ''}`,
  );
}
console.log('\n### families');
for (const k of ['fontFamilies']) if (type[k]) console.log(JSON.stringify(type[k], null, 1));
console.log('\n### weights');
if (type.fontWeights) console.log(JSON.stringify(type.fontWeights));
