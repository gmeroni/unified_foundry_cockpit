// Temporary generator for design/mockups/02-capacity.html. Deleted after use.
import { writeFileSync } from 'node:fs';

const WEEKS = [27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38];

// value, monthly averages, quarter average
const PLATFORM = [
  { skill: 'Solution Architect', name: 'Ada Whitfield', w: [1, 1, 1, 1, 1, 1, 1, 0.5, 1, 1, 1, 1], m: [1, 0.88, 1], q: 0.96 },
  { skill: 'Senior Engineer', name: 'Hugo Marchetti', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
  { skill: 'Engineer', name: 'Kira Svensson', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1, hover: true },
  { skill: 'Data Engineer', name: 'Farid Lindqvist', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.5], m: [1, 1, 0.88], q: 0.96 },
  { skill: 'Platform Engineer', name: 'Clara Nyberg', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
  { skill: null, name: 'Elena Okonkwo', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
];
const PLATFORM_TOTAL = { w: [6, 6, 6, 6, 6, 6, 6, 5.5, 6, 6, 6, 5.5], m: [6, 5.88, 5.88], q: 5.92 };

const DELIVERY = [
  { skill: 'Senior Engineer', name: 'Bruno Castellan', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
  { skill: 'Engineer', name: 'Dmitri Halloran', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
  {
    skill: null,
    name: 'Greta Basile',
    w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1.4, 1, 1],
    m: [1, 1, 1],
    q: 1,
    invalid: 9, // W36 — typed above 1 FTE, rejected
  },
  { skill: 'Test Engineer', name: 'Ines Delacroix', w: [1, 1, 1, 1, 0, 0.6, 1, 1, 1, 1, 1, 1], m: [1, 0.65, 1], q: 0.88, focus: 5 },
  { skill: 'Junior Engineer', name: 'Janek Oyelaran', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
  { skill: 'Squad Coordinator', name: 'Luca Fontaine', w: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], m: [1, 1, 1], q: 1 },
];
const DELIVERY_TOTAL = { w: [6, 6, 6, 6, 5, 5.6, 6, 6, 6, 6, 6, 6], m: [6, 5.65, 6], q: 5.88 };

const INVALID_ICON = `<svg class="cds--text-input__invalid-icon" focusable="false" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" fill="currentColor" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8,1C4.2,1,1,4.2,1,8s3.2,7,7,7s7-3.1,7-7S11.9,1,8,1z M7.5,4h1v5h-1C7.5,9,7.5,4,7.5,4z M8,12.2c-0.4,0-0.8-0.4-0.8-0.8s0.3-0.8,0.8-0.8c0.4,0,0.8,0.4,0.8,0.8S8.4,12.2,8,12.2z"></path><path d="M7.5,4h1v5h-1C7.5,9,7.5,4,7.5,4z M8,12.2c-0.4,0-0.8-0.4-0.8-0.8s0.3-0.8,0.8-0.8c0.4,0,0.8,0.4,0.8,0.8S8.4,12.2,8,12.2z" data-icon-path="inner-path" opacity="0"></path></svg>`;

function cell(person, i, area) {
  const id = `${area}-${person.name.split(' ')[1].toLowerCase()}-w${WEEKS[i]}`;
  const label = `${person.name}, week ${WEEKS[i]}`;
  if (person.invalid === i) {
    return `<td class="wk">
                  <div class="cds--text-input-wrapper">
                    <div class="cds--text-input__field-wrapper" data-invalid>
                      ${INVALID_ICON}
                      <input id="${id}" class="cds--text-input cds--text-input--invalid wk-in" type="text" value="${person.w[i]}" data-invalid aria-label="${label}" aria-invalid="true" />
                    </div>
                  </div>
                </td>`;
  }
  const focus = person.focus === i ? ' data-autofocus' : '';
  return `<td class="wk"><input id="${id}" class="cds--text-input wk-in" type="text" value="${person.w[i]}" aria-label="${label}"${focus} /></td>`;
}

function body(rows, area) {
  let out = '';
  for (const p of rows) {
    if (p.skill) {
      out += `                <tr class="band"><th class="band__c" colspan="17" scope="colgroup">${p.skill}</th></tr>\n`;
    }
    out += `                <tr${p.hover ? ' class="is-hover"' : ''}>\n`;
    out += `                  <th class="who" scope="row">${p.name}</th>\n`;
    for (let i = 0; i < 12; i++) {
      out += `                  ${cell(p, i, area)}\n`;
      if (i % 4 === 3) out += `                  <td class="n col-sum">${p.m[(i - 3) / 4]}</td>\n`;
    }
    out += `                  <td class="n col-sum col-q">${p.q}</td>\n`;
    out += `                </tr>\n`;
  }
  return out;
}

function foot(t) {
  let out = `                  <th class="who" scope="row">Area FTE</th>\n`;
  for (let i = 0; i < 12; i++) {
    out += `                  <td class="n">${t.w[i]}</td>\n`;
    if (i % 4 === 3) out += `                  <td class="n col-sum">${t.m[(i - 3) / 4]}</td>\n`;
  }
  out += `                  <td class="n col-sum col-q">${t.q}</td>\n`;
  return out;
}

function head(areaLabel) {
  let sub = `                    <th class="who" scope="col"><span class="cds--table-header-label">FTE per week</span></th>\n`;
  for (let i = 0; i < 12; i++) {
    sub += `                    <th class="n" scope="col"><span class="cds--table-header-label">W${WEEKS[i]}</span></th>\n`;
    if (i % 4 === 3) sub += `                    <th class="n col-sum" scope="col"><span class="cds--table-header-label">Avg</span></th>\n`;
  }
  sub += `                    <th class="n col-sum col-q" scope="col"><span class="cds--table-header-label">Avg</span></th>\n`;
  return `                  <tr>
                    <th class="who" scope="col"><span class="cds--table-header-label">${areaLabel}</span></th>
                    <th class="mo" colspan="5" scope="colgroup"><span class="cds--table-header-label">Jul 2026</span></th>
                    <th class="mo" colspan="5" scope="colgroup"><span class="cds--table-header-label">Aug 2026</span></th>
                    <th class="mo" colspan="5" scope="colgroup"><span class="cds--table-header-label">Sep 2026</span></th>
                    <th class="n col-sum col-q" scope="col"><span class="cds--table-header-label">Q3.26</span></th>
                  </tr>
${sub}`;
}

function table(area, areaKey, title, description, meta, rows, total) {
  return `          <section class="cds--css-grid-column cds--col-span-100 cap-area" aria-labelledby="area-${areaKey}">
            <div class="cds--data-table-container">
              <div class="cds--data-table-header sec-head">
                <div>
                  <h2 class="cds--data-table-header__title" id="area-${areaKey}">${title}</h2>
                  <p class="cds--data-table-header__description">${description}</p>
                </div>
                <div class="tally">${meta}</div>
              </div>
              <div class="cds--data-table-content">
                <table class="cds--data-table cds--data-table--xs capgrid" aria-label="${area} weekly FTE by person, Q3.26">
                  <caption class="cds--visually-hidden">Weekly FTE per person for ${area}. Twelve editable week cells per person; the monthly and quarterly averages compute.</caption>
                  <colgroup>
                    <col class="c-who" />
                    <col span="4" class="c-wk" /><col class="c-avg" />
                    <col span="4" class="c-wk" /><col class="c-avg" />
                    <col span="4" class="c-wk" /><col class="c-avg" />
                    <col class="c-q" />
                  </colgroup>
                  <thead>
${head(area + ' roster')}                  </thead>
                  <tbody>
${body(rows, areaKey)}                  </tbody>
                  <tfoot>
                    <tr>
${foot(total)}                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </section>`;
}

const ROLL = [
  ['Solution Architect', 1, 1, 0.88, 1, 0.96],
  ['Senior Engineer', 2, 2, 2, 2, 2],
  ['Engineer', 3, 3, 3, 3, 3],
  ['Junior Engineer', 1, 1, 1, 1, 1],
  ['Data Engineer', 1, 1, 1, 0.88, 0.96],
  ['Platform Engineer', 2, 2, 2, 2, 2],
  ['Test Engineer', 1, 1, 0.65, 1, 0.88],
  ['Squad Coordinator', 1, 1, 1, 1, 1],
  ['Demand Analyst', 0, 0, 0, 0, 0],
];
const rollRows = ROLL.map(([s, people, jul, aug, sep, q]) => {
  const d = s === 'Demand Analyst' ? ' c-def' : '';
  return `                  <tr>
                    <td class="${d.trim()}">${s}</td>
                    <td class="n${d}">${people}</td>
                    <td class="n${d}">${jul}</td>
                    <td class="n${d}">${aug}</td>
                    <td class="n${d}">${sep}</td>
                    <td class="n col-sum${d}">${q}</td>
                  </tr>`;
}).join('\n');

const html = `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Q3.26 team capacity — Unified Foundry</title>
    <!-- carbon.css is compiled from @carbon/styles: real components, real anatomy. -->
    <link rel="stylesheet" href="carbon.css" />
    <link rel="stylesheet" href="app.css" />
    <style>
      /* ═══ 1. State pins, for the screenshot only ═══
         Carbon has no hover state for a text input — inside a data table the
         hover affordance is the ROW, \`.cds--data-table tbody tr:hover\`. A
         static capture cannot hold a real :hover, so one row repeats Carbon's
         own declaration under a class. Focus is not pinned: a three-line script
         at the end of the body calls .focus(), so that outline is the real one. */
      .cds--data-table tbody tr.is-hover td,
      .cds--data-table tbody tr.is-hover th {
        background-color: var(--cds-layer-hover);
        border-block-end: 1px solid var(--cds-layer-hover);
        border-block-start: 1px solid var(--cds-layer-hover);
        color: var(--cds-text-primary);
      }

      /* ═══ 2. This screen ═══ */

      /* Carbon's grid is a PAGE grid: it caps at max-inline-size 99rem and
         adds a 1.5rem margin. Inside an app frame that already pads, that
         throws the headline 48px right of its own breadcrumb at 1920 and
         1100px right of it at 3440. --full-width, --narrow and Carbon's own
         --cds-grid-margin knob put the two back on one edge. */
      .pagehead {
        --cds-grid-margin: 0rem;
      }

      /* Carbon's grid caps at 99rem and adds a 1.5rem page margin. Both are
         right for a marketing page and wrong inside an app frame that already
         pads; --cds-grid-margin is Carbon's own knob for it. */
      .cap-areas {
        --cds-grid-margin: 0rem;
        max-inline-size: 100%;
        row-gap: 2rem;
        margin-bottom: 2rem;
      }
      /* THE ULTRAWIDE MOVE: reclaimed width is a second region — the two
         rosters side by side so they can be read against each other — never a
         wider grid. Carbon's largest breakpoint is 99rem, so 2560 is ours. */
      @media (min-width: 2560px) {
        .cap-area {
          grid-column: span 8 / span 8;
        }
      }

      /* Density. Carbon's data table pads cells 1rem inline, which is correct
         for six columns and impossible for seventeen: at 1280 it forces the
         quarter average off the right edge, and losing that column is losing
         the answer. The week columns are tightened; the name column is not. */
      .capgrid td.wk,
      .capgrid td.n,
      .capgrid th.n {
        padding-inline: 0.25rem;
      }
      .capgrid th.who,
      .capgrid td.who {
        padding-inline-end: 0.5rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* Seventeen columns only fit at 1280 if they are told to. A colgroup and
         a fixed layout put the quarter average on screen at every width; with
         auto layout it was 15px off the right edge and the answer was lost. */
      .capgrid {
        table-layout: fixed;
        inline-size: 100%;
      }
      .capgrid col.c-who {
        inline-size: 15%;
      }
      .capgrid col.c-wk {
        inline-size: 5.2%;
      }
      .capgrid col.c-avg {
        inline-size: 5.4%;
      }
      .capgrid col.c-q {
        inline-size: 6.4%;
      }
      /* A month bounds its four weeks and their average, so the rule runs the
         whole height of the table, not just the head. */
      .capgrid th.mo,
      .capgrid tbody td:nth-child(2),
      .capgrid tbody td:nth-child(7),
      .capgrid tbody td:nth-child(12),
      .capgrid tfoot td:nth-child(2),
      .capgrid tfoot td:nth-child(7),
      .capgrid tfoot td:nth-child(12),
      .capgrid thead tr:last-child th:nth-child(2),
      .capgrid thead tr:last-child th:nth-child(7),
      .capgrid thead tr:last-child th:nth-child(12) {
        border-left: 1px solid var(--cds-border-strong);
      }
      .capgrid th.mo,
      .capgrid th.mo .cds--table-header-label {
        text-align: center;
      }

      /* The editable week cell. A real Carbon text input, sized xs and
         condensed, right-aligned on the same tabular figures as every other
         number on the page. */
      .wk-in {
        --cds-layout-size-height: 1.5rem;
        --cds-layout-density-padding-inline: 0.25rem;
        font-family: 'IBM Plex Mono', monospace;
        font-variant-numeric: tabular-nums lining-nums;
        text-align: right;
        display: block;
        /* at 3440 a column is 160px wide; a field holding "0.5" should not be */
        max-inline-size: 4.5rem;
        margin-inline-start: auto;
      }
      /* Carbon parks the invalid icon 1rem from the edge, which in a 50px cell
         sits on top of the figure. Moved in, and the field padded past it. */
      .cds--text-input--invalid.wk-in {
        padding-inline-end: 1rem;
      }
      .capgrid .cds--text-input__invalid-icon {
        inline-size: 0.75rem;
        block-size: 0.75rem;
        inset-inline-end: 0.125rem;
      }
      .capgrid td.wk {
        vertical-align: middle;
      }

      /* A skill band: a sectioning rule across the table. Not a Carbon
         component — Carbon's grouped-row table is not in this build. */
      .band__c {
        background: var(--cds-layer-accent-01);
        color: var(--cds-text-secondary);
        font-size: 0.75rem;
        font-weight: 600;
        letter-spacing: 0.32px;
        text-align: left !important;
        text-transform: uppercase;
      }
      .cds--data-table--xs tbody tr.band th {
        block-size: 1.5rem;
      }

      .tally {
        flex: 0 0 auto;
        color: var(--cds-text-secondary);
        font-size: 0.75rem;
        letter-spacing: 0.32px;
        white-space: nowrap;
      }
      .cds--data-table-header.sec-head {
        align-items: flex-end;
        margin-bottom: 0;
      }

      /* The toolbar. Carbon's cds--table-toolbar is not in this build, so this
         is a row of real Carbon form items: each control keeps an explicit
         basis so it cannot spread to fill the row. */
      .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 1.5rem;
        margin-bottom: 2rem;
      }
      /* Each job is a group, so the row wraps between jobs and never inside
         one: at 1280 "Copy roster from" would otherwise be orphaned from its
         own button on the line above. */
      .tools__grp {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 0.5rem;
      }
      .tools__grp + .tools__grp {
        padding-inline-start: 1.5rem;
        border-inline-start: 1px solid var(--cds-border-subtle);
      }
      .tools__f {
        flex: 0 0 auto;
      }
      .tools__f--name {
        inline-size: 14rem;
      }
      .tools__f--pick {
        inline-size: 11rem;
      }
      .tools__sp {
        margin-inline-start: auto;
        align-self: center;
        color: var(--cds-text-secondary);
        font-family: 'IBM Plex Mono', monospace;
        font-size: 0.75rem;
        white-space: nowrap;
      }
      .tools .cds--btn {
        flex: 0 0 auto;
        inline-size: auto;
      }

      .chg {
        display: grid;
        grid-template-columns: auto 1fr auto;
        gap: 0.5rem 1rem;
        align-items: baseline;
        padding: 0.625rem 1rem;
        border-bottom: 1px solid var(--cds-border-subtle);
        font-size: 0.875rem;
      }
      .chg:last-child {
        border-bottom: 0;
      }
      .chg__r {
        font-family: 'IBM Plex Mono', monospace;
        font-size: 0.75rem;
        color: var(--cds-text-helper);
      }
      .chg__t {
        font-family: 'IBM Plex Mono', monospace;
        font-size: 0.75rem;
        color: var(--cds-text-helper);
      }
      .note p {
        color: var(--cds-text-secondary);
        margin: 0 0 0.75rem;
        max-width: 62ch;
      }
      /* Below 2560 the aside is the full page width; a six-row change log
         stretched to 1600px puts its timestamps in another postcode. */
      .cap-aside > * {
        max-inline-size: 46rem;
      }
    </style>
  </head>
  <body>
    <!-- ══ UI Shell: Carbon's header, with global actions ══ -->
    <header class="cds--header cds--g100" aria-label="Unified Foundry">
      <a class="cds--header__name" href="index.html">
        <span class="cds--header__name--prefix">Unified Foundry&nbsp;</span>
        Resource &amp; contract
      </a>
      <nav class="cds--header__nav" aria-label="Scope">
        <ul class="cds--header__menu-bar">
          <li><a class="cds--header__menu-item cds--header__menu-item--current" href="#">Q3.26</a></li>
          <li><a class="cds--header__menu-item" href="04-roadmap.html">Full horizon</a></li>
        </ul>
      </nav>
      <div class="cds--header__global">
        <div class="cds--header__action" style="width:auto;flex:none;padding:0 1rem;display:flex;align-items:center;white-space:nowrap;cursor:default">
          <span style="font-size: 0.75rem; font-family: 'IBM Plex Mono', monospace">
            SAVED&nbsp;09:42&nbsp;·&nbsp;REV&nbsp;<b style="color: #42be65">F</b>
          </span>
        </div>
        <button class="cds--header__action" type="button" aria-label="Change quarter">
          <svg width="20" height="20" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
            <path d="M26 4h-4V2h-2v2h-8V2h-2v2H6a2 2 0 00-2 2v20a2 2 0 002 2h20a2 2 0 002-2V6a2 2 0 00-2-2zm0 22H6V12h20zm0-16H6V6h4v2h2V6h8v2h2V6h4z"/>
          </svg>
        </button>
        <button class="cds--header__action" type="button" aria-label="Data and settings">
          <svg width="20" height="20" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
            <path d="M27 16.76v-1.53l1.92-1.68A2 2 0 0029.3 11l-2.36-4a2 2 0 00-1.73-1 2 2 0 00-.64.1l-2.43.82a11.35 11.35 0 00-1.31-.75l-.51-2.52a2 2 0 00-2-1.61h-4.68a2 2 0 00-2 1.61l-.51 2.52a11.48 11.48 0 00-1.32.75l-2.38-.82a2 2 0 00-.64-.1 2 2 0 00-1.73 1L2.7 11a2 2 0 00.41 2.51L5 15.24v1.53L3.11 18.45A2 2 0 002.7 21l2.36 4a2 2 0 001.73 1 2 2 0 00.64-.1l2.43-.82a11.35 11.35 0 001.31.75l.51 2.52a2 2 0 002 1.61h4.72a2 2 0 002-1.61l.51-2.52a11.48 11.48 0 001.32-.75l2.42.82a2 2 0 00.64.1 2 2 0 001.73-1l2.28-4a2 2 0 00-.41-2.51zM16 22a6 6 0 116-6 6 6 0 01-6 6z"/>
          </svg>
        </button>
      </div>
    </header>

    <!-- ══ Side nav ══ -->
    <nav class="cds--side-nav cds--side-nav--fixed cds--side-nav--expanded cds--g10" aria-label="Sections">
      <ul class="cds--side-nav__items">
        <li class="cds--side-nav__item">
          <div class="cds--side-nav__title" style="padding: 1rem 1rem 0.25rem; font-size: 0.75rem; letter-spacing: 0.32px; color: var(--cds-text-helper)">
            This quarter
          </div>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link" href="01-overview.html"><span class="cds--side-nav__link-text">Overview</span></a>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link cds--side-nav__link--current" href="02-capacity.html" aria-current="page">
            <span class="cds--side-nav__link-text">Team capacity</span>
          </a>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link" href="03-estimates.html"><span class="cds--side-nav__link-text">Project estimates</span></a>
        </li>
        <li class="cds--side-nav__item">
          <div class="cds--side-nav__title" style="padding: 1.5rem 1rem 0.25rem; font-size: 0.75rem; letter-spacing: 0.32px; color: var(--cds-text-helper)">
            Full horizon
          </div>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link" href="04-roadmap.html"><span class="cds--side-nav__link-text">Roadmap</span></a>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link" href="05-contract.html"><span class="cds--side-nav__link-text">Contract &amp; SOW</span></a>
        </li>
        <li class="cds--side-nav__item">
          <div class="cds--side-nav__title" style="padding: 1.5rem 1rem 0.25rem; font-size: 0.75rem; letter-spacing: 0.32px; color: var(--cds-text-helper)">
            Setup
          </div>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link" href="06-data.html"><span class="cds--side-nav__link-text">Data &amp; settings</span></a>
        </li>
      </ul>
    </nav>

    <main class="cds--content app-content">
      <!-- ══ page header: breadcrumb, the claim, the four figures ══ -->
      <div class="app-pagehead">
        <nav class="cds--breadcrumb cds--breadcrumb--no-trailing-slash" aria-label="Breadcrumb">
          <div class="cds--breadcrumb-item"><a class="cds--link" href="index.html">Unified Foundry</a></div>
          <div class="cds--breadcrumb-item"><a class="cds--link" href="#">Q3 2026</a></div>
          <div class="cds--breadcrumb-item cds--breadcrumb-item--current"><span class="cds--link">Team capacity</span></div>
        </nav>

        <div class="cds--css-grid cds--css-grid--full-width cds--css-grid--narrow pagehead" style="margin-top: 1rem">
          <div class="cds--css-grid-column cds--col-span-100 cds--lg:col-span-8">
            <h1 class="cds--type-fluid-heading-05" style="font-weight: 300">
              Nobody on this roster is a demand analyst
            </h1>
            <p class="cds--type-body-01" style="color: var(--cds-text-secondary); margin: 0.75rem 0 0; max-width: 60ch">
              Twelve people cover eight of the nine skills Q3 needs. The ninth has no one
              against it, so every hour of that demand is unstaffed. August takes another
              half an FTE out on top, through two absences.
            </p>
          </div>

          <div class="cds--css-grid-column cds--col-span-100 cds--lg:col-span-8">
            <div class="cds--css-grid cds--subgrid cds--subgrid--wide">
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi"><span class="kpi__k">On the roster</span><span class="kpi__v">12</span><span class="kpi__u">people · 2 areas</span></div>
              </div>
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi"><span class="kpi__k">Team FTE</span><span class="kpi__v">11.8</span><span class="kpi__u">Q3 average</span></div>
              </div>
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi"><span class="kpi__k">Thinnest month</span><span class="kpi__v">11.53</span><span class="kpi__u">August · 0.47 under July</span></div>
              </div>
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi kpi--deficit"><span class="kpi__k">Skills with nobody</span><span class="kpi__v">1</span><span class="kpi__u">of 9 · Demand Analyst</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ══ the rejected cell, named. Carbon's own notification, not a banner ══ -->
      <div class="cds--inline-notification cds--inline-notification--error" role="status" style="max-width: none; margin-bottom: 2rem">
        <div class="cds--inline-notification__details">
          <svg class="cds--inline-notification__icon" width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M10,1c-5,0-9,4-9,9s4,9,9,9s9-4,9-9S15,1,10,1z M13.5,14.5l-8-8l1-1l8,8L13.5,14.5z"/>
          </svg>
          <div class="cds--inline-notification__text-wrapper">
            <p class="cds--inline-notification__title">Greta Basile, W36 is above 1 FTE</p>
            <p class="cds--inline-notification__subtitle">
              A person cannot be more than one full-time equivalent. The averages below still
              show the last saved value, 1.
            </p>
          </div>
        </div>
        <button class="cds--inline-notification__action-button cds--btn cds--btn--ghost cds--btn--sm" type="button">Go to cell</button>
      </div>

      <!-- ══ toolbar: the two things this screen exists to do ══ -->
      <div class="tools">
        <div class="tools__grp">
        <div class="cds--form-item tools__f tools__f--name">
          <label class="cds--label" for="new-name">Add a person</label>
          <div class="cds--text-input-wrapper">
            <div class="cds--text-input__field-wrapper">
              <input id="new-name" class="cds--text-input cds--layout--size-sm" type="text" placeholder="Full name" />
            </div>
          </div>
        </div>
        <div class="cds--form-item tools__f tools__f--pick">
          <label class="cds--label" for="new-skill">Skill</label>
          <div class="cds--select">
            <div class="cds--select-input__wrapper">
              <select id="new-skill" class="cds--select-input cds--layout--size-sm">
                <option>Solution Architect</option>
                <option>Senior Engineer</option>
                <option>Engineer</option>
                <option>Junior Engineer</option>
                <option>Data Engineer</option>
                <option>Platform Engineer</option>
                <option>Test Engineer</option>
                <option>Squad Coordinator</option>
                <option selected>Demand Analyst</option>
              </select>
              <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
            </div>
          </div>
        </div>
        <div class="cds--form-item tools__f tools__f--pick">
          <label class="cds--label" for="new-area">Area</label>
          <div class="cds--select">
            <div class="cds--select-input__wrapper">
              <select id="new-area" class="cds--select-input cds--layout--size-sm">
                <option>Platform</option>
                <option selected>Delivery</option>
              </select>
              <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
            </div>
          </div>
        </div>
        <button class="cds--btn cds--btn--primary cds--layout--size-sm" type="button">Add to roster</button>
        </div>

        <div class="tools__grp">
        <div class="cds--form-item tools__f tools__f--pick">
          <label class="cds--label" for="copy-from">Copy roster from</label>
          <div class="cds--select">
            <div class="cds--select-input__wrapper">
              <select id="copy-from" class="cds--select-input cds--layout--size-sm">
                <option selected>Q2.26</option>
                <option>Q1.26</option>
                <option>Q4.25</option>
              </select>
              <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
            </div>
          </div>
        </div>
        <button class="cds--btn cds--btn--tertiary cds--layout--size-sm" type="button">Copy 12 people</button>
        <button class="cds--btn cds--btn--ghost cds--layout--size-sm" type="button" disabled>Undo copy</button>
        </div>

        <span class="tools__sp">JUL – SEP 2026 · W27 – W38</span>
      </div>

      <!-- ══ the two rosters. At 2560 they sit side by side. ══ -->
      <div class="cds--css-grid cds--css-grid--full-width cds--css-grid--narrow cds--css-grid--with-row-gap cap-areas">
${table('Platform', 'platform', 'Platform holds 5.92 FTE through the quarter', 'Runs the foundry itself: ingestion, environments, the shared model. Twelve editable week cells per person; the averages compute.', '6 people · 5.92 FTE', PLATFORM, PLATFORM_TOTAL)}

${table('Delivery', 'delivery', 'Delivery loses a week and a half of testing in August', 'Ships against the Work Orders: build, test, coordination. Twelve editable week cells per person; the averages compute.', '6 people · 5.88 FTE', DELIVERY, DELIVERY_TOTAL)}
      </div>

      <div class="key" style="border-top: 0; padding-inline: 0; margin-bottom: 2rem">
        <span class="key__i"><span class="key__s" style="background: var(--cds-field)"></span>editable week — Carbon text input</span>
        <span class="key__i"><span class="key__s" style="background: var(--cds-layer-hover)"></span>row hover</span>
        <span class="key__i"><span class="key__s" style="outline: 2px solid var(--cds-focus); outline-offset: -2px; border-color: transparent"></span>focus</span>
        <span class="key__i"><span class="key__s" style="outline: 2px solid var(--deficit); outline-offset: -2px; border-color: transparent"></span>rejected — above 1 FTE</span>
        <span class="key__i"><span class="key__s col-sum"></span>computed, read-only</span>
      </div>

      <!-- ══ the roll-up, and the reading ══ -->
      <div class="app-cols">
        <section>
          <div class="sec-head">
            <div>
              <h2 class="cds--type-heading-03">Eight skills have a body against them, one has none</h2>
              <p class="cds--type-body-01" style="color: var(--cds-text-secondary); margin: 0.5rem 0 0; max-width: 70ch">
                Derived from the two rosters above, so it is read-only. The Demand Analyst row
                is the only figure on this page drawn in red, and it is zero in every month.
              </p>
            </div>
            <span class="cds--tag cds--tag--outline" style="flex: 0 0 auto">Recomputes on save</span>
          </div>

          <div class="cds--data-table-container">
            <div class="cds--data-table-content">
              <table class="cds--data-table cds--data-table--sm cds--data-table--zebra" aria-label="Supply in FTE by skill and month, Q3.26">
                <thead>
                  <tr>
                    <th scope="col"><span class="cds--table-header-label">Skill</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">People</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">Jul 26</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">Aug 26</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">Sep 26</span></th>
                    <th scope="col" class="n col-sum"><span class="cds--table-header-label">Q avg</span></th>
                  </tr>
                </thead>
                <tbody>
${rollRows}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total supply</td>
                    <td class="n">12</td>
                    <td class="n">12</td>
                    <td class="n">11.53</td>
                    <td class="n">11.88</td>
                    <td class="n col-sum">11.8</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </section>

        <aside class="cap-aside">
          <h2 class="cds--type-heading-03" style="margin-bottom: 1rem">What changed</h2>
          <div class="app-tile app-tile--flush">
            <div class="chg"><span class="chg__r">F</span><span>Delacroix W31 set to 0</span><span class="chg__t">09:42</span></div>
            <div class="chg"><span class="chg__r">E</span><span>Delacroix W32 set to 0.6</span><span class="chg__t">09:41</span></div>
            <div class="chg"><span class="chg__r">D</span><span>Lindqvist W38 set to 0.5</span><span class="chg__t">09:38</span></div>
            <div class="chg"><span class="chg__r">C</span><span>Whitfield W34 set to 0.5</span><span class="chg__t">09:36</span></div>
            <div class="chg"><span class="chg__r">B</span><span>Roster copied from Q2.26</span><span class="chg__t">09:12</span></div>
            <div class="chg"><span class="chg__r">A</span><span>Quarter opened</span><span class="chg__t">09:11</span></div>
          </div>

          <div class="note" style="margin-top: 1.5rem">
            <p class="cds--type-body-01">
              August is the thin month and it is two people, not a trend: the solution
              architect is out for week 34 and the test engineer for the whole of week 31
              and most of week 32.
            </p>
            <p class="cds--type-body-01">
              Nothing on this page fixes the demand analyst. That is a hire, and it is the
              one decision the quarter is waiting on.
            </p>
          </div>

          <div style="margin-top: 1.5rem; display: flex; gap: 0.5rem; flex-wrap: wrap">
            <span class="cds--tag cds--tag--red">1 skill unstaffed</span>
            <span class="cds--tag cds--tag--gray">2 absences in August</span>
          </div>

          <a class="cds--btn cds--btn--primary app-cta" href="03-estimates.html" style="margin-top: 1.5rem">
            See what the projects demand
            <svg class="cds--btn__icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8.5 3L7.44 4.06 10.63 7.25H1v1.5h9.63L7.44 11.94 8.5 13 14 7.5 8.5 3z"/>
            </svg>
          </a>
        </aside>
      </div>
    </main>

    <div class="mockbar">
      <button onclick="document.documentElement.dataset.theme='light'">White</button>
      <button onclick="document.documentElement.dataset.theme='dark'">Gray 100</button>
    </div>
    <!-- The focus ring in the capture is a real one, not a pinned class. -->
    <script>
      document.querySelector('[data-autofocus]').focus({ preventScroll: true });
    </script>
  </body>
</html>
`;

writeFileSync(new URL('./mockups/02-capacity.html', import.meta.url), html);
console.log('02-capacity.html written,', html.split('\n').length, 'lines');
