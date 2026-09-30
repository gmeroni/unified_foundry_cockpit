// Temporary generator for design/mockups/03-estimates.html. Deleted after use.
import { writeFileSync } from 'node:fs';

const CHEVRON = `<svg focusable="false" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" fill="currentColor" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 11L3 6 3.7 5.3 8 9.6 12.3 5.3 13 6z"></path></svg>`;

// quarter chips. state: on | pipe | off | out
function q(label, state) {
  const cls = {
    on: 'cds--tag cds--tag--gray',
    pipe: 'cds--tag cds--tag--outline hatch q--pipe',
    off: 'cds--tag cds--tag--outline q--off',
    out: 'cds--tag cds--tag--outline q--out',
  }[state];
  const title = {
    on: 'on a Work Order',
    pipe: 'estimated, not contracted',
    off: 'no effort in this quarter',
    out: 'descoped from this quarter',
  }[state];
  return `<span class="${cls}" title="${label}: ${title}"><span class="cds--tag__label">${label}</span></span>`;
}
const QS = ['Q2.26', 'Q3.26', 'Q4.26', 'Q1.27', 'Q2.27'];
const quarters = (states) => `<span class="proj__qs">${QS.map((l, i) => q(l, states[i])).join('')}</span>`;
const fund = (codes) =>
  `<span class="proj__cod">${codes
    .map((c) => `<span class="cds--tag cds--tag--outline"><span class="cds--tag__label">${c}</span></span>`)
    .join('')}</span>`;

function card(name, money, codes, states, id) {
  return `            <article class="cds--tile cds--tile--expandable cds--tile--expandable--interactive proj">
              <div class="proj__row">
                <span class="proj__n">${name}</span>
                <span class="proj__v${money === '—' ? ' proj__v--none' : ''}">${money}</span>
                ${fund(codes)}
                ${quarters(states)}
              </div>
              <button class="cds--tile__chevron cds--tile__chevron--interactive" type="button" aria-expanded="false" aria-label="Expand ${name}">${CHEVRON}</button>
            </article>`;
}

const ROLES = [
  ['Solution lead', 'Solution Architect', 'Auto', '€800', 'base', ['0.5', '0.5', '0.5'], '0.5'],
  ['Platform build', 'Platform Engineer', 'Auto', '€800', 'base', ['1.5', '1.5', '2'], '1.67'],
  ['Data migration', 'Data Engineer', 'Pinned flat', '€900', 'pin', ['1', '1', '1.5'], '1.17'],
  ['Integration squad', 'Senior Engineer', 'Auto', '€800', 'base', ['1', '1.5', '1.5'], '1.33'],
  ['Regression testing', 'Test Engineer', 'Auto', '€800', 'base', ['0', '0.5', '1'], '0.5'],
];

const roleRows = ROLES.map(([role, skill, rateK, rateV, tier, m, avg], i) => {
  const cells = m
    .map(
      (v, j) =>
        `<td class="n mon"><input class="cds--text-input mo-in" type="text" value="${v}" aria-label="${role}, ${['July', 'August', 'September'][j]} 2026"${
          i === 1 && j === 2 ? ' data-autofocus' : ''
        } /></td>`
    )
    .join('\n                        ');
  return `                      <tr>
                        <td class="role">
                          <input class="cds--text-input role-in" type="text" value="${role}" aria-label="Role name" />
                          <span class="role__m">${skill}</span>
                        </td>
                        <td class="n rate">
                          <span class="rate__k">${rateK}</span>
                          <span class="rate__v rate__v--${tier}">${rateV}</span>
                        </td>
                        ${cells}
                        <td class="n col-sum">${avg}</td>
                      </tr>`;
}).join('\n');

const RAIL = [
  ['Senior Engineer', '2.9', '2', '−0.9', 'short'],
  ['Engineer', '3.8', '3', '−0.8', 'short'],
  ['Demand Analyst', '0.6', '0', '−0.6', 'short'],
  ['Data Engineer', '1.4', '0.96', '−0.4', 'in'],
  ['Test Engineer', '1.2', '0.88', '−0.3', 'in'],
  ['Solution Architect', '1.2', '0.96', '−0.2', 'in'],
  ['Squad Coordinator', '0.9', '1', '0.1', 'in'],
  ['Platform Engineer', '1.7', '2', '0.3', 'in'],
  ['Junior Engineer', '0.6', '1', '0.4', 'in'],
];
const railRows = RAIL.map(
  ([s, need, have, gap, k]) => `                  <tr>
                    <td>${s}</td>
                    <td class="n">${need}</td>
                    <td class="n">${have}</td>
                    <td class="n ${k === 'short' ? 'c-def' : 'c-in'}">${gap}</td>
                  </tr>`
).join('\n');

const html = `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Q3.26 project estimates — Unified Foundry</title>
    <!-- carbon.css is compiled from @carbon/styles: real components, real anatomy. -->
    <link rel="stylesheet" href="carbon.css" />
    <link rel="stylesheet" href="app.css" />
    <style>
      /* Carbon's grid is a PAGE grid: it caps at max-inline-size 99rem and
         adds a 1.5rem margin. Inside an app frame that already pads, that
         throws the headline 48px right of its own breadcrumb at 1920 and
         1100px right of it at 3440. --full-width, --narrow and Carbon's own
         --cds-grid-margin knob put the two back on one edge. */
      .pagehead {
        --cds-grid-margin: 0rem;
      }

      /* This screen. Everything Carbon owns — the shell, tiles, the data
         table, tags, form controls, the grid — comes from carbon.css; what
         follows is only this product's own semantics and this page's layout. */

      /* Cards stay ONE PER ROW at every width. The width reclaimed at 2560
         becomes a second region — a sticky demand rail that answers "what does
         all of this ask the team for" — never a second column of cards. */
      .est {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 2rem;
        align-items: start;
      }
      @media (min-width: 2560px) {
        .est {
          grid-template-columns: minmax(0, 1800px) minmax(420px, 1fr);
        }
        .est__rail {
          position: sticky;
          inset-block-start: 4rem;
        }
      }
      .est__main {
        min-inline-size: 0;
      }

      /* The toolbar. Carbon's cds--table-toolbar is not in this build, so this
         is a row of real Carbon form items; each keeps an explicit basis so it
         cannot spread to fill the row. */
      .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 1.5rem;
        margin-bottom: 2rem;
      }
      .tools__grp {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 0.5rem;
      }
      .tools__f {
        flex: 0 0 auto;
      }
      .tools__f--q {
        inline-size: 16rem;
      }
      .tools__f--pick {
        inline-size: 12rem;
      }
      .tools__f--sort {
        inline-size: 15rem;
      }
      .tools__n {
        align-self: center;
        padding-block-end: 0.25rem;
        color: var(--cds-text-secondary);
        font-family: 'IBM Plex Mono', monospace;
        font-size: 0.75rem;
        white-space: nowrap;
      }
      .tools__sp {
        margin-inline-start: auto;
      }
      .tools .cds--btn {
        flex: 0 0 auto;
        inline-size: auto;
      }

      /* A section: heading, count, one line saying what the section means. */
      .sec {
        margin-bottom: 2.5rem;
      }
      .sec__h {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 0.5rem 0.75rem;
        padding-block-end: 0.75rem;
        margin-block-end: 1rem;
        border-block-end: 1px solid var(--cds-border-subtle);
      }
      .sec__d {
        flex: 1 1 18rem;
        min-inline-size: 0;
        color: var(--cds-text-secondary);
        font-size: 0.875rem;
      }
      .sec__l {
        display: grid;
        gap: 1px;
      }

      /* The card. Carbon's expandable tile parks its chevron bottom-right in a
         3rem square, so the row reserves that much on the end. */
      .proj {
        --cds-layout-density-padding-inline: 1rem;
      }
      .proj__row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.5rem 1rem;
        padding-inline-end: 2.5rem;
        min-block-size: 2rem;
      }
      .proj__n {
        flex: 1 1 12rem;
        min-inline-size: 0;
        font-size: 1rem;
        font-weight: 600;
      }
      .proj__v {
        flex: 0 0 auto;
        font-family: 'IBM Plex Mono', monospace;
        font-variant-numeric: tabular-nums lining-nums;
        font-size: 1rem;
        min-inline-size: 6.5rem;
        text-align: right;
      }
      .proj__v--none {
        color: var(--cds-text-helper);
      }
      .proj__cod,
      .proj__qs {
        display: flex;
        flex: 0 0 auto;
        gap: 0.25rem;
      }
      .proj__qs .cds--tag {
        min-inline-size: 4.25rem;
        justify-content: center;
      }
      /* Colour is never the only channel, and it is not this one at all: the
         quarter strip carries meaning in fill, hatch and rule only, so IBM
         Blue keeps meaning "interactive" and nothing else. */
      .q--off .cds--tag__label {
        color: var(--cds-text-helper);
      }
      .q--out .cds--tag__label {
        text-decoration: line-through;
        text-decoration-thickness: 1px;
      }
      .q--pipe {
        border-color: var(--cds-border-strong);
      }

      /* the expanded card */
      .proj--open {
        max-block-size: none;
      }
      .proj--open .cds--tile-content__below-the-fold {
        opacity: 1;
        visibility: inherit;
      }
      .proj--open .cds--tile__chevron svg {
        transform: rotate(180deg);
      }
      .proj__edit {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 1rem;
        padding-block: 1.25rem 1.25rem;
        margin-block-start: 1rem;
        border-block-start: 1px solid var(--cds-border-subtle);
      }
      .proj__edit .cds--form-item {
        flex: 0 0 auto;
      }
      /* The five Work Order pickers are one decision, so they wrap as one
         block and never leave two of themselves on the line below. */
      .wos {
        display: flex;
        flex: 0 0 auto;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      .wo {
        inline-size: 8.5rem;
      }
      .wo-name {
        inline-size: 18rem;
      }
      .wo-fund {
        inline-size: 13rem;
      }

      /* the role grid */
      .estgrid {
        inline-size: 100%;
      }
      .estgrid td.role {
        padding-block: 0.375rem;
      }
      .role-in {
        --cds-layout-size-height: 1.5rem;
        --cds-layout-density-padding-inline: 0.5rem;
        max-inline-size: 18rem;
      }
      .role__m {
        display: block;
        padding-inline-start: 0.5rem;
        color: var(--cds-text-helper);
        font-size: 0.75rem;
        letter-spacing: 0.32px;
        text-transform: uppercase;
      }
      .mo-in {
        --cds-layout-size-height: 1.5rem;
        --cds-layout-density-padding-inline: 0.5rem;
        display: block;
        max-inline-size: 5rem;
        margin-inline-start: auto;
        font-family: 'IBM Plex Mono', monospace;
        font-variant-numeric: tabular-nums lining-nums;
        text-align: right;
      }
      /* Rate TIER is rule weight under the figure, never a hue: a rate from the
         card is underlined once, a pinned flat rate carries no rule at all. */
      .rate {
        white-space: nowrap;
      }
      .rate__k {
        display: block;
        color: var(--cds-text-helper);
        font-size: 0.75rem;
        letter-spacing: 0.32px;
        text-transform: uppercase;
      }
      .rate__v {
        display: inline-block;
        font-family: 'IBM Plex Mono', monospace;
      }
      .rate__v--base {
        border-block-end: 1px solid var(--cds-border-strong);
      }
      .rate__v--pin {
        font-weight: 600;
      }
      .money {
        font-family: 'IBM Plex Mono', monospace;
        font-variant-numeric: tabular-nums lining-nums;
      }
      .estgrid tfoot tr:last-child td {
        border-block-start: 0;
        background: var(--cds-layer-accent-01);
        font-weight: 400;
      }

      /* The money band. Auto layout hands every spare pixel to the widest
         column, which at 1920 made "Quarter" twice the width of a month;
         a fixed layout keeps the three months reading as a set. */
      .band table {
        table-layout: fixed;
        inline-size: 100%;
      }
      .band col.c-k {
        inline-size: 26%;
      }
      .band col.c-m {
        inline-size: 15%;
      }
      .band col.c-q {
        inline-size: 29%;
      }
      .band .c-var td {
        color: var(--deficit);
        font-weight: 600;
      }
      .band__sub {
        display: block;
        color: var(--cds-text-helper);
        font-family: 'IBM Plex Sans', system-ui, sans-serif;
        font-size: 0.75rem;
        font-weight: 400;
        letter-spacing: 0.32px;
      }

      .est__rail h2 {
        margin-block-end: 0.5rem;
      }
      .est__rail p {
        color: var(--cds-text-secondary);
        margin: 0 0 1rem;
        max-width: 54ch;
      }
      .est__rail > * {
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
            SAVED&nbsp;09:47&nbsp;·&nbsp;REV&nbsp;<b style="color: #42be65">E</b>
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
          <a class="cds--side-nav__link" href="02-capacity.html"><span class="cds--side-nav__link-text">Team capacity</span></a>
        </li>
        <li class="cds--side-nav__item">
          <a class="cds--side-nav__link cds--side-nav__link--current" href="03-estimates.html" aria-current="page">
            <span class="cds--side-nav__link-text">Project estimates</span>
          </a>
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
      <div class="app-pagehead">
        <nav class="cds--breadcrumb cds--breadcrumb--no-trailing-slash" aria-label="Breadcrumb">
          <div class="cds--breadcrumb-item"><a class="cds--link" href="index.html">Unified Foundry</a></div>
          <div class="cds--breadcrumb-item"><a class="cds--link" href="#">Q3 2026</a></div>
          <div class="cds--breadcrumb-item cds--breadcrumb-item--current"><span class="cds--link">Project estimates</span></div>
        </nav>

        <div class="cds--css-grid cds--css-grid--full-width cds--css-grid--narrow pagehead" style="margin-top: 1rem">
          <div class="cds--css-grid-column cds--col-span-100 cds--lg:col-span-8">
            <h1 class="cds--type-fluid-heading-05" style="font-weight: 300">
              One project is doing all of the unsigned work
            </h1>
            <p class="cds--type-body-01" style="color: var(--cds-text-secondary); margin: 0.75rem 0 0; max-width: 60ch">
              Eight projects, €891,450 of estimate, and €78,400 of it has no Work Order behind
              it. All of that gap is Girder Refresh, which means one signature closes it.
            </p>
          </div>

          <div class="cds--css-grid-column cds--col-span-100 cds--lg:col-span-8">
            <div class="cds--css-grid cds--subgrid cds--subgrid--wide">
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi"><span class="kpi__k">Quarter estimate</span><span class="kpi__v">€891.5k</span><span class="kpi__u">6 of 8 priced</span></div>
              </div>
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi">
                  <span class="kpi__k">On a Work Order</span><span class="kpi__v">€813.1k</span>
                  <span class="kpi__u">91% of the estimate</span>
                  <div class="cds--progress-bar cds--progress-bar--big cds--progress-bar--indented" style="margin-top: 0.25rem">
                    <div class="cds--progress-bar__track"><div class="cds--progress-bar__bar" style="transform: scaleX(0.912); background: var(--surplus)"></div></div>
                  </div>
                </div>
              </div>
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi kpi--deficit">
                  <span class="kpi__k">Estimated, unsigned</span><span class="kpi__v">€78.4k</span>
                  <span class="kpi__u">1 project · Girder Refresh</span>
                </div>
              </div>
              <div class="cds--css-grid-column cds--col-span-4 cds--lg:col-span-2">
                <div class="kpi"><span class="kpi__k">Demand created</span><span class="kpi__v">14.3</span><span class="kpi__u">FTE / month · 2.5 short</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ══ Carbon's own notification, not a bespoke banner ══ -->
      <div class="cds--inline-notification cds--inline-notification--warning" role="status" style="max-width: none; margin-bottom: 2rem">
        <div class="cds--inline-notification__details">
          <svg class="cds--inline-notification__icon" width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M10,1c-5,0-9,4-9,9s4,9,9,9s9-4,9-9S15,1,10,1z M9.2,5h1.5v7H9.2V5z M10,16c-0.6,0-1-0.4-1-1s0.4-1,1-1 s1,0.4,1,1S10.6,16,10,16z"/>
          </svg>
          <div class="cds--inline-notification__text-wrapper">
            <p class="cds--inline-notification__title">Girder Refresh runs to Q1.27 on no Work Order</p>
            <p class="cds--inline-notification__subtitle">
              Three quarters of estimated effort, none of it contracted. It is the entire
              variance on this page.
            </p>
          </div>
        </div>
        <a class="cds--inline-notification__action-button cds--btn cds--btn--ghost cds--btn--sm" href="05-contract.html">Open the contract</a>
      </div>

      <div class="est">
        <div class="est__main">
          <!-- ══ toolbar ══ -->
          <div class="tools">
            <div class="tools__grp">
              <div class="cds--form-item tools__f tools__f--q">
                <label class="cds--label" for="q">Search</label>
                <div class="cds--search cds--layout--size-sm" role="search">
                  <svg class="cds--search-magnifier-icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M15,14.3L10.7,10c1.9-2.3,1.6-5.8-0.7-7.7S4.2,0.7,2.3,3S0.7,8.8,3,10.7c2,1.7,5,1.7,7,0l4.3,4.3L15,14.3z M6.5,11C4,11,2,9,2,6.5S4,2,6.5,2S11,4,11,6.5S9,11,6.5,11z"/>
                  </svg>
                  <input id="q" class="cds--search-input" type="text" placeholder="Project or role" />
                  <button class="cds--search-close cds--search-close--hidden" type="button" aria-label="Clear search">
                    <svg width="16" height="16" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M24 9.4L22.6 8 16 14.6 9.4 8 8 9.4 14.6 16 8 22.6 9.4 24 16 17.4 22.6 24 24 22.6 17.4 16 24 9.4z"/></svg>
                  </button>
                </div>
              </div>
              <div class="cds--form-item tools__f tools__f--pick">
                <label class="cds--label" for="f">Funding</label>
                <div class="cds--select">
                  <div class="cds--select-input__wrapper">
                    <select id="f" class="cds--select-input cds--layout--size-sm">
                      <option selected>All funding</option>
                      <option>EOS Core</option>
                      <option>EOS Growth</option>
                      <option>EOS Value</option>
                      <option>D&amp;A</option>
                    </select>
                    <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
                  </div>
                </div>
              </div>
              <div class="cds--form-item tools__f tools__f--sort">
                <label class="cds--label" for="s">Sort</label>
                <div class="cds--select">
                  <div class="cds--select-input__wrapper">
                    <select id="s" class="cds--select-input cds--layout--size-sm">
                      <option selected>Estimate, high to low</option>
                      <option>Name, A to Z</option>
                      <option>Funding source</option>
                      <option>Unsigned first</option>
                    </select>
                    <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
                  </div>
                </div>
              </div>
              <span class="tools__n">8 OF 8</span>
            </div>

            <div class="tools__grp tools__sp">
              <button class="cds--btn cds--btn--ghost cds--layout--size-sm" type="button">Collapse all</button>
              <button class="cds--btn cds--btn--ghost cds--layout--size-sm" type="button">Expand all</button>
              <button class="cds--btn cds--btn--tertiary cds--layout--size-sm" type="button">Export</button>
              <button class="cds--btn cds--btn--primary cds--layout--size-sm" type="button">Add project</button>
            </div>
          </div>

          <!-- ══ the money band ══ -->
          <section class="sec" aria-labelledby="band-t">
            <div class="sec-head">
              <div>
                <h2 class="cds--type-heading-03" id="band-t">Estimate runs €78,400 ahead of contract</h2>
                <p class="cds--type-body-01" style="color: var(--cds-text-secondary); margin: 0.5rem 0 0; max-width: 70ch">
                  Estimate is what the team costed. Actual is what the Work Orders carry. The
                  variance is Girder Refresh, and it is the whole of it.
                </p>
              </div>
            </div>

            <div class="cds--data-table-container band">
              <div class="cds--data-table-content">
                <table class="cds--data-table cds--data-table--sm" aria-label="Q3.26 estimate against contract">
                  <colgroup>
                    <col class="c-k" /><col class="c-m" /><col class="c-m" /><col class="c-m" /><col class="c-q" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col"><span class="cds--table-header-label">Q3.26</span></th>
                      <th scope="col" class="n"><span class="cds--table-header-label">Jul 26</span></th>
                      <th scope="col" class="n"><span class="cds--table-header-label">Aug 26</span></th>
                      <th scope="col" class="n"><span class="cds--table-header-label">Sep 26</span></th>
                      <th scope="col" class="n col-sum"><span class="cds--table-header-label">Quarter</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Estimate</td>
                      <td class="n">€283,500</td>
                      <td class="n">€300,300</td>
                      <td class="n">€307,650</td>
                      <td class="n col-sum">€891,450<span class="band__sub">6 projects priced</span></td>
                    </tr>
                    <tr>
                      <td>On a Work Order</td>
                      <td class="n">€258,300</td>
                      <td class="n">€275,100</td>
                      <td class="n">€279,650</td>
                      <td class="n col-sum">€813,050<span class="band__sub">SOW-A1 + SOW-B2</span></td>
                    </tr>
                    <tr class="c-var">
                      <td>Variance</td>
                      <td class="n">−€25,200</td>
                      <td class="n">−€25,200</td>
                      <td class="n">−€28,000</td>
                      <td class="n col-sum">−€78,400<span class="band__sub">Girder Refresh</span></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <!-- ══════════════════════════════════════════════ CONTRACTED ══ -->
          <section class="sec" aria-labelledby="sec-con">
            <div class="sec__h">
              <h2 class="cds--type-heading-03" id="sec-con">Contracted</h2>
              <span class="cds--tag cds--tag--gray"><span class="cds--tag__label">5 projects · €813,050</span></span>
              <span class="sec__d">On a Work Order for this quarter.</span>
            </div>

            <div class="sec__l">
              <!-- ── the one expanded card ── -->
              <article class="cds--tile cds--tile--expandable cds--tile--expandable--interactive cds--tile--is-expanded proj proj--open">
                <div class="proj__row">
                  <span class="proj__n">Atlas Consolidation</span>
                  <span class="proj__v">€267,750</span>
                  ${fund(['CO'])}
                  ${quarters(['on', 'on', 'on', 'off', 'off'])}
                </div>
                <button class="cds--tile__chevron cds--tile__chevron--interactive" type="button" aria-expanded="true" aria-label="Collapse Atlas Consolidation">${CHEVRON}</button>

                <div class="cds--tile-content__below-the-fold">
                  <div class="proj__edit">
                    <div class="cds--form-item wo-name">
                      <label class="cds--label" for="p1">Project</label>
                      <div class="cds--text-input-wrapper">
                        <div class="cds--text-input__field-wrapper">
                          <input id="p1" class="cds--text-input cds--layout--size-sm" type="text" value="Atlas Consolidation" />
                        </div>
                      </div>
                    </div>
                    <div class="cds--form-item wo-fund">
                      <label class="cds--label" for="p1f">Funding</label>
                      <div class="cds--select">
                        <div class="cds--select-input__wrapper">
                          <select id="p1f" class="cds--select-input cds--layout--size-sm">
                            <option selected>EOS Core — CO</option>
                            <option>EOS Growth — GR</option>
                            <option>EOS Value — VA</option>
                            <option>D&amp;A — DA</option>
                          </select>
                          <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
                        </div>
                      </div>
                    </div>
                    <div class="wos">
${['Q2.26', 'Q3.26', 'Q4.26', 'Q1.27', 'Q2.27']
  .map(
    (qq, i) => `                    <div class="cds--form-item wo">
                      <label class="cds--label" for="wo${i}">${qq}</label>
                      <div class="cds--select">
                        <div class="cds--select-input__wrapper">
                          <select id="wo${i}" class="cds--select-input cds--layout--size-sm" aria-label="Work Order for ${qq}">
                            ${i < 3 ? '<option selected>SOW-B2</option><option>SOW-A1</option><option>—</option>' : '<option selected>—</option><option>SOW-A1</option><option>SOW-B2</option>'}
                          </select>
                          <svg class="cds--select__arrow" width="10" height="6" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true"><path d="M5 6L0 1 0.7 0.3 5 4.6 9.3 0.3 10 1z"/></svg>
                        </div>
                      </div>
                    </div>`
  )
  .join('\n')}
                    </div>
                  </div>

                  <div class="cds--data-table-container">
                    <div class="cds--data-table-content">
                      <table class="cds--data-table cds--data-table--sm estgrid" aria-label="Atlas Consolidation estimate by role and month">
                        <caption class="cds--visually-hidden">Five roles against three months. The rate comes from the card unless a flat rate is pinned on the row.</caption>
                        <thead>
                          <tr>
                            <th scope="col"><span class="cds--table-header-label">Role · skill it draws on</span></th>
                            <th scope="col" class="n"><span class="cds--table-header-label">Rate</span></th>
                            <th scope="col" class="n"><span class="cds--table-header-label">Jul 26</span></th>
                            <th scope="col" class="n"><span class="cds--table-header-label">Aug 26</span></th>
                            <th scope="col" class="n"><span class="cds--table-header-label">Sep 26</span></th>
                            <th scope="col" class="n col-sum"><span class="cds--table-header-label">Avg FTE</span></th>
                          </tr>
                        </thead>
                        <tbody>
${roleRows}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td>Total FTE</td>
                            <td class="n"></td>
                            <td class="n">4</td>
                            <td class="n">5</td>
                            <td class="n">6.5</td>
                            <td class="n col-sum">5.17</td>
                          </tr>
                          <tr>
                            <td>Run rate</td>
                            <td class="n money" style="color: var(--cds-text-helper); font-size: 0.75rem">21 MD/mo</td>
                            <td class="n money">€69,300</td>
                            <td class="n money">€86,100</td>
                            <td class="n money">€112,350</td>
                            <td class="n col-sum money">€267,750<span class="band__sub">the quarter, not an average</span></td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    <div class="key">
                      <span class="key__i"><span class="key__s" style="background: var(--cds-field)"></span>editable — Carbon text input</span>
                      <span class="key__i"><span class="key__s" style="outline: 2px solid var(--cds-focus); outline-offset: -2px; border-color: transparent"></span>focus</span>
                      <span class="key__i"><span class="key__s" style="border: 0; border-bottom: 1px solid var(--cds-border-strong); height: 12px"></span>rate card, €800 a day</span>
                      <span class="key__i"><b style="font-family: 'IBM Plex Mono', monospace">€900</b> pinned flat, no tier</span>
                      <span class="key__i"><span class="key__s col-sum"></span>computed, read-only</span>
                    </div>
                  </div>
                </div>
              </article>

${card('Beacon Rollout', '€184,800', ['GR'], ['on', 'on', 'off', 'off', 'off'])}
${card('Cinder Migration', '€142,100', ['CO'], ['off', 'on', 'on', 'on', 'off'])}
${card('Fathom Analytics', '€121,800', ['DA'], ['on', 'on', 'on', 'on', 'off'])}
${card('Delta Reporting', '€96,600', ['VA', 'CO'], ['on', 'on', 'off', 'off', 'off'])}
            </div>
          </section>

          <!-- ══════════════════════════════════════════════════ PIPELINE ══ -->
          <section class="sec" aria-labelledby="sec-pipe">
            <div class="sec__h">
              <h2 class="cds--type-heading-03" id="sec-pipe">Pipeline</h2>
              <span class="cds--tag cds--tag--gray"><span class="cds--tag__label">1 project · €78,400</span></span>
              <span class="sec__d">Estimated for this quarter and not yet on a Work Order. The hatch carries that, so no hue has to.</span>
            </div>
            <div class="sec__l">
${card('Girder Refresh', '€78,400', ['GR'], ['off', 'pipe', 'pipe', 'pipe', 'off'])}
            </div>
          </section>

          <!-- ══════════════════════════════════════════════════ DESCOPED ══ -->
          <section class="sec" aria-labelledby="sec-out">
            <div class="sec__h">
              <h2 class="cds--type-heading-03" id="sec-out">Descoped</h2>
              <span class="cds--tag cds--tag--gray"><span class="cds--tag__label">1 project</span></span>
              <span class="sec__d">Was on SOW-B2, taken out of Q3.26. It comes back in Q4.</span>
            </div>
            <div class="sec__l">
${card('Ember Gateway', '—', ['CO'], ['on', 'out', 'on', 'off', 'off'])}
            </div>
          </section>

          <!-- ═══════════════════════════════════════════ NOT YET PRICED ══ -->
          <section class="sec" aria-labelledby="sec-new">
            <div class="sec__h">
              <h2 class="cds--type-heading-03" id="sec-new">Not yet priced</h2>
              <span class="cds--tag cds--tag--gray"><span class="cds--tag__label">1 project</span></span>
              <span class="sec__d">No estimate entered, so it carries nothing into the quarter total. Not priced is an em dash, never €0.</span>
            </div>
            <div class="sec__l">
${card('Harbour Onboarding', '—', ['VA'], ['off', 'pipe', 'off', 'off', 'off'])}
            </div>
          </section>
        </div>

        <!-- ══ at 2560 the reclaimed width becomes this rail, and it sticks ══ -->
        <aside class="est__rail" aria-labelledby="rail-t">
          <h2 class="cds--type-heading-03" id="rail-t">These estimates outrun the team by 2.5 FTE</h2>
          <p class="cds--type-body-01">
            Every role row above lands on a skill. Three of them cannot absorb what has been
            estimated; the rest sit inside ±0.5 FTE and are left unmarked, so every figure
            drawn in red here is one you have to act on.
          </p>

          <div class="cds--data-table-container">
            <div class="cds--data-table-content">
              <table class="cds--data-table cds--data-table--sm cds--data-table--zebra" aria-label="Demand created by these estimates, against supply">
                <thead>
                  <tr>
                    <th scope="col"><span class="cds--table-header-label">Skill</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">Need</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">Have</span></th>
                    <th scope="col" class="n"><span class="cds--table-header-label">Gap</span></th>
                  </tr>
                </thead>
                <tbody>
${railRows}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Q3.26</td>
                    <td class="n">14.3</td>
                    <td class="n">11.8</td>
                    <td class="n c-def">−2.5</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <p class="cds--type-body-01" style="margin-top: 1rem">
            Adding a senior engineer row to any card moves the top line of this table before
            the card is saved.
          </p>

          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.5rem">
            <span class="cds--tag cds--tag--red">3 skills short</span>
            <span class="cds--tag cds--tag--outline">SOW-B2 · 5 projects</span>
          </div>

          <a class="cds--btn cds--btn--primary app-cta" href="02-capacity.html" style="margin-top: 1.5rem">
            Staff the shortfall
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

writeFileSync(new URL('./mockups/03-estimates.html', import.meta.url), html);
console.log('03-estimates.html written,', html.split('\n').length, 'lines');
