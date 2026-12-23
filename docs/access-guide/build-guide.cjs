// Builds Cockpit-Access-Guide.docx from the screenshots folder.
//   npm run guide:build
const fs = require('fs');
const path = require('path');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  ExternalHyperlink,
  Table,
  TableRow,
  TableCell,
  AlignmentType,
  HeadingLevel,
  LevelFormat,
  BorderStyle,
  ShadingType,
  WidthType,
  Footer,
  PageNumber,
  TabStopType,
  PageBreak,
  VerticalAlign,
  Tab,
} = require('docx');

// This file's own folder: screenshots in, the docx out. Both are gitignored.
const ROOT = __dirname;
const SHOTS = path.join(ROOT, 'screenshots');
const OUT = path.join(ROOT, 'Cockpit-Access-Guide.docx');

const APP_URL = 'https://unified-foundry-cockpit.vercel.app';
const ADMIN_URL = `${APP_URL}/admin`;
const CONTACT = '[Contact]';

// App palette (src/styles/tokens.css)
const INK = '0D253D';
const MUTED = '273951';
const INDIGO = '533AFD';
const INDIGO_WEAK = 'EAE7FF';
const RED = 'A8113F';
const RED_WEAK = 'FBE9EE';
const LINE = 'D7DCE5';
const FONT = 'Calibri';

const CONTENT_DXA = 11906 - 2 * 1440; // A4, 1" margins

// ---------- helpers ----------
const t = (text, o = {}) => new TextRun({ text, font: FONT, ...o });
const b = (text, o = {}) => t(text, { bold: true, ...o });
const ui = (text) => t(text, { bold: true, color: INK });

function p(children, o = {}) {
  return new Paragraph({
    children: Array.isArray(children) ? children : [t(children)],
    spacing: { after: 120, line: 288 },
    ...o,
  });
}

function bullet(children, o = {}) {
  return new Paragraph({
    numbering: { reference: 'bullets', level: 0 },
    children: Array.isArray(children) ? children : [t(children)],
    spacing: { after: 80, line: 276 },
    ...o,
  });
}

function callout(kind, title, lines) {
  const color = kind === 'warn' ? RED : INDIGO;
  const fill = kind === 'warn' ? RED_WEAK : INDIGO_WEAK;
  const border = {
    left: { style: BorderStyle.SINGLE, size: 24, color, space: 10 },
    top: { style: BorderStyle.SINGLE, size: 4, color: fill, space: 6 },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: fill, space: 6 },
    right: { style: BorderStyle.SINGLE, size: 4, color: fill, space: 10 },
  };
  const shading = { type: ShadingType.CLEAR, color: 'auto', fill };
  const paras = [
    new Paragraph({
      children: [b(title, { color })],
      border,
      shading,
      keepNext: true,
      keepLines: true,
      spacing: { before: 120, after: 40 },
      indent: { left: 200, right: 200 },
    }),
  ];
  lines.forEach((runs, i) => {
    paras.push(
      new Paragraph({
        children: Array.isArray(runs) ? runs : [t(runs)],
        border,
        shading,
        keepNext: i < lines.length - 1,
        keepLines: true,
        spacing: { after: i === lines.length - 1 ? 200 : 40, line: 276 },
        indent: { left: 200, right: 200 },
      }),
    );
  });
  return paras;
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  return { buf, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** Image sized either by max height (portrait cards) or by width (wide screens). */
function shot(name, { width, height, caption }) {
  const { buf, w, h } = pngSize(path.join(SHOTS, name));
  let W = width,
    H = height;
  if (height && !width) W = Math.round((w / h) * height);
  if (width && !height) H = Math.round((h / w) * width);
  const out = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: !!caption,
      spacing: { before: 120, after: caption ? 60 : 240 },
      children: [
        new ImageRun({
          type: 'png',
          data: buf,
          transformation: { width: W, height: H },
          outline: { type: 'solidFill', solidFillType: 'rgb', value: LINE },
          altText: { title: name, description: caption || name, name },
        }),
      ],
    }),
  ];
  if (caption) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        children: [t(caption, { italics: true, size: 18, color: MUTED })],
      }),
    );
  }
  return out;
}

let stepNo = 0;
function step(title, body) {
  stepNo += 1;
  return [
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [t(`Step ${stepNo}  `, { color: INDIGO }), t(title)],
    }),
    ...body,
  ];
}

const link = (href, text = href) =>
  new ExternalHyperlink({
    link: href,
    children: [t(text, { style: 'Hyperlink', color: INDIGO, underline: {} })],
  });

function cell(children, width, o = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    margins: { top: 100, bottom: 100, left: 140, right: 140 },
    verticalAlign: VerticalAlign.TOP,
    children: (Array.isArray(children) ? children : [children]).map((c) =>
      c instanceof Paragraph
        ? c
        : new Paragraph({
            children: Array.isArray(c) ? c : [t(c)],
            spacing: { after: 60, line: 264 },
          }),
    ),
    ...o,
  });
}

function table(cols, header, rows) {
  const border = { style: BorderStyle.SINGLE, size: 4, color: LINE };
  const borders = {
    top: border,
    bottom: border,
    left: border,
    right: border,
    insideHorizontal: border,
    insideVertical: border,
  };
  return new Table({
    width: { size: CONTENT_DXA, type: WidthType.DXA },
    columnWidths: cols,
    borders,
    rows: [
      new TableRow({
        tableHeader: true,
        children: header.map((h, i) =>
          cell([[b(h, { color: INK })]], cols[i], {
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: INDIGO_WEAK },
          }),
        ),
      }),
      ...rows.map(
        (r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, cols[i])) }),
      ),
    ],
  });
}

const CARD_H = 330; // px height for the portrait Auth0 cards
const WIDE_W = 600; // px width for full-width screens

/** Instructions on the left, a portrait screenshot on the right, no borders. */
function beside(textParas, name, { height = CARD_H, caption } = {}) {
  const { buf, w, h } = pngSize(path.join(SHOTS, name));
  const W = Math.round((w / h) * height);
  const RIGHT = 3700;
  const LEFT = CONTENT_DXA - RIGHT;
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const borders = {
    top: none,
    bottom: none,
    left: none,
    right: none,
    insideHorizontal: none,
    insideVertical: none,
  };
  const left = [...textParas];
  if (caption)
    left.push(
      new Paragraph({
        spacing: { before: 120 },
        children: [t(caption, { italics: true, size: 18, color: MUTED })],
      }),
    );
  return [
    new Table({
      width: { size: CONTENT_DXA, type: WidthType.DXA },
      columnWidths: [LEFT, RIGHT],
      borders,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: LEFT, type: WidthType.DXA },
              borders,
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 0, bottom: 0, left: 0, right: 280 },
              children: left,
            }),
            new TableCell({
              width: { size: RIGHT, type: WidthType.DXA },
              borders,
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 0, bottom: 0, left: 0, right: 0 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: buf,
                      transformation: { width: W, height },
                      outline: { type: 'solidFill', solidFillType: 'rgb', value: LINE },
                      altText: { title: name, description: caption || name, name },
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 120 }, children: [] }),
  ];
}

// ---------- content ----------
const intro = [
  new Paragraph({
    heading: HeadingLevel.TITLE,
    children: [t('Get access to the Unified Foundry Cockpit')],
  }),
  p(
    [
      t(
        'Create your account with a passkey, then ask an administrator to let you in. It takes about 5 minutes.',
        { size: 26, color: MUTED },
      ),
    ],
    { spacing: { after: 360 } },
  ),

  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [t('Before you start')] }),
  p([b('You need:')], { keepNext: true }),
  bullet([
    t('A '),
    b('Windows laptop with Windows Hello'),
    t(' — the PIN, fingerprint or face you use to unlock it.'),
  ]),
  bullet([b('Microsoft Edge'), t(' or '), b('Google Chrome'), t('.')]),
  bullet([t('Your '), b('work email address'), t('.')]),
  bullet([t('This link: '), link(APP_URL)]),
  p(
    [
      t('Not sure you have a Windows PIN? Open '),
      ui('Start'),
      t(' → '),
      ui('Settings'),
      t(' → '),
      ui('Accounts'),
      t(' → '),
      ui('Sign-in options'),
      t('. Under '),
      ui('PIN (Windows Hello)'),
      t(' it should say it is set up. If it is not, click it and follow the steps.'),
    ],
    { spacing: { before: 120, after: 200 } },
  ),

  ...callout('info', 'Good to know', [
    [
      b('There is no password. '),
      t('You sign in with a '),
      b('passkey'),
      t(
        ': instead of typing a password, Windows asks for your PIN (or fingerprint or face). Your PIN never leaves your laptop.',
      ),
    ],
    [
      b('The sign-in pages show strange names '),
      t(
        '— “icfg-flzc9xgfjx3q8amnnog1pav6” and “client-erin-island”. That is normal: it is the Cockpit’s sign-in service.',
      ),
    ],
    [
      b('Creating an account does not give you access yet. '),
      t('An administrator has to approve you first (Part 2).'),
    ],
  ]),

  p([b('In this guide')], { spacing: { before: 200, after: 80 }, keepNext: true }),
  bullet([b('Part 1'), t(' — Create your account and passkey (Steps 1–5)')]),
  bullet([b('Part 2'), t(' — Ask for access (Steps 6–9)')]),
  bullet([b('Part 3'), t(' — Signing in next time')]),
  bullet([b('If something goes wrong')]),
  bullet([b('For administrators'), t(' — how to approve a new user')]),
];

const part1 = [
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [t('Part 1 — Create your account and passkey')],
  }),

  ...step('Open the Cockpit link', [
    p([t('Click this link, or copy it into Edge or Chrome: '), link(APP_URL)], { keepNext: true }),
    p('The sign-in page opens. It says Welcome at the top.'),
  ]),

  ...step('Click “Sign up”', [
    ...beside(
      [
        p([
          t('Below the blue '),
          ui('Continue'),
          t(' button, next to “Don’t have an account?”, click '),
          ui('Sign up'),
          t(' (1).'),
        ]),
        p([
          t(
            'Do not type your email on this page yet — this page is for people who already have an account.',
          ),
        ]),
      ],
      '01-login-signup-link.png',
    ),
  ]),

  ...step('Type your work email and click “Continue”', [
    ...beside(
      [
        p([t('The page now says '), ui('Create Your Account'), t('.')]),
        p([t('Type your work email in the '), ui('Email address'), t(' box (1).')]),
        p([t('Then click '), ui('Continue'), t(' (2).')]),
      ],
      '02-signup-email.png',
      { caption: 'The example address is only for illustration — use your own work email.' },
    ),
  ]),

  ...step('Click “Create a passkey”', [
    ...beside(
      [
        p([
          t('The page says '),
          ui('Create a passkey for client-erin-island on this device'),
          t('.'),
        ]),
        p([t('Click the blue '), ui('Create a passkey'), t(' button (1).')]),
      ],
      '03-create-passkey.png',
    ),
    ...callout('warn', 'Do not click “Continue without passkeys” (✕)', [
      'That creates a password instead of a passkey, and the Cockpit does not accept passwords.',
      [
        t('If you clicked it by mistake, stop and contact '),
        b(CONTACT),
        t(' — your account has to be reset before you can try again.'),
      ],
    ]),
  ]),

  ...step('Confirm with Windows Hello', [
    p([t('A '), ui('Windows Security'), t(' window opens on top of the browser.')], {
      keepNext: true,
    }),
    bullet(
      [
        t('If it asks '),
        b('where to save the passkey'),
        t(', choose '),
        b('this Windows device'),
        t(' (your laptop) — not a phone or a security key.'),
      ],
      { keepNext: true },
    ),
    bullet(
      [
        t('When it asks you to confirm it is you, '),
        b('enter your Windows PIN'),
        t(' — the same PIN you use to unlock your laptop — or use your fingerprint or face.'),
      ],
      { keepNext: true },
    ),
    bullet([t('If there is an '), ui('OK'), t(' button, click it.')], { keepNext: true }),
    p(
      [
        t(
          'The window closes and the browser moves on by itself. Your passkey is now saved on this laptop, and you go on to Part 2.',
        ),
      ],
      { spacing: { before: 80, after: 200 } },
    ),
    ...beside(
      [
        p([b('If the Welcome page appears again')]),
        p([
          t(
            'Some new accounts are asked to sign in once more, straight after creating the passkey. That is expected.',
          ),
        ]),
        p([
          t('Click '),
          ui('Continue with a passkey'),
          t(
            ' (1) at the bottom, then enter your Windows PIN again (or use your fingerprint or face).',
          ),
        ]),
        p([t('Do not click '), ui('Sign up'), t(' again — your account already exists.')]),
      ],
      '06-login-with-passkey.png',
    ),
  ]),
];

const part2 = [
  new Paragraph({
    heading: HeadingLevel.HEADING_1,
    keepNext: true,
    children: [t('Part 2 — Ask for access')],
  }),

  ...step('Check you see “Awaiting approval”', [
    p(
      [
        t('The page says '),
        ui('AWAITING APPROVAL'),
        t(' and '),
        ui('You are signed in, and not yet let in'),
        t('.'),
      ],
      { keepNext: true },
    ),
    p(
      [
        t(
          'This means your account and passkey work. An administrator now has to decide what you can see.',
        ),
      ],
      { keepNext: true },
    ),
    ...shot('05-awaiting-approval.png', {
      width: 540,
      caption: 'Your identifier will be different from the one in this picture.',
    }),
  ]),

  ...step('Copy your identifier', [
    p(
      [
        t('Under '),
        ui('GIVE AN ADMINISTRATOR THIS IDENTIFIER'),
        t(' there is a box (1) with a line that starts with '),
        b('auth0|'),
        t('.'),
      ],
      { keepNext: true },
    ),
    bullet([b('Triple-click'), t(' the line to select all of it.')], { keepNext: true }),
    bullet([t('Press '), b('Ctrl + C'), t(' to copy it.')], { keepNext: true }),
    p(
      [
        t(
          'The identifier is not secret. It simply tells the administrator which account is yours.',
        ),
      ],
      { spacing: { before: 80, after: 200 } },
    ),
  ]),

  ...step(`Send it to ${CONTACT}`, [
    p([t('Send an email or Teams message to '), b(CONTACT), t('. You can copy this text:')], {
      keepNext: true,
    }),
    ...callout('info', 'Message to send', [
      [t(`Hi ${CONTACT},`)],
      [
        t('I have created my account for the Unified Foundry Cockpit. Please give me '),
        b('[view only / view and edit]'),
        t(' access.'),
      ],
      [t('My identifier is: '), b('auth0|…'), t('  (paste it here with Ctrl + V)')],
      [t('Thanks, [your name]')],
    ]),
    p([
      b('View only'),
      t(' means you can read every page. '),
      b('View and edit'),
      t(' means you can also change data. Ask for what your role needs.'),
    ]),
  ]),

  ...step('Open the link again once you are approved', [
    p(
      [
        t('When the administrator tells you it is done, open '),
        link(APP_URL),
        t(' again — or press '),
        b('F5'),
        t(' on the Awaiting approval page.'),
      ],
      { keepNext: true },
    ),
    p([t('You now see the Cockpit. You are in.')], { keepNext: true }),
    ...shot('30-cockpit-viewer.png', {
      width: WIDE_W,
      caption: 'The Cockpit home page (sample data shown).',
    }),
  ]),
];

const part3 = [
  new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [t('Part 3 — Signing in next time')],
  }),
  p('Every time after that, signing in takes three clicks:', { keepNext: true }),
  new Paragraph({
    numbering: { reference: 'numbers', level: 0 },
    children: [t('Open '), link(APP_URL), t('.')],
    spacing: { after: 80 },
    keepNext: true,
  }),
  new Paragraph({
    numbering: { reference: 'numbers', level: 0 },
    children: [
      t('On the '),
      ui('Welcome'),
      t(' page, click '),
      ui('Continue with a passkey'),
      t(' (pictured at the end of Step 5).'),
    ],
    spacing: { after: 80 },
    keepNext: true,
  }),
  new Paragraph({
    numbering: { reference: 'numbers', level: 0 },
    children: [t('Enter your Windows PIN (or use your fingerprint or face).')],
    spacing: { after: 200 },
  }),
  ...callout('info', 'Use the same laptop', [
    'Your passkey lives on the laptop where you created it. On a different or new computer it will not be found — see “If something goes wrong”.',
  ]),
];

const T1 = 3300;
const T2 = CONTENT_DXA - T1;
const trouble = [
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [t('If something goes wrong')] }),
  table(
    [T1, T2],
    ['What you see', 'What to do'],
    [
      [
        [[ui('This deployment requires a passkey')]],
        [
          [
            t('You signed in without a passkey (for example with a password). Click '),
            ui('Sign out'),
            t(', then '),
            ui('Continue with a passkey'),
            t(' and enter your Windows PIN.'),
          ],
        ],
      ],
      [
        [[t('I clicked '), ui('Continue without passkeys'), t(' or set a password')]],
        [
          [
            t('Contact '),
            b(CONTACT),
            t('. Your account has to be reset; then start again from Step 1.'),
          ],
        ],
      ],
      [
        [[t('Still '), ui('Awaiting approval'), t(' after you were told you are approved')]],
        [
          [
            t('Press '),
            b('F5'),
            t('. If nothing changes, check with '),
            b(CONTACT),
            t(' that they approved the exact identifier you sent.'),
          ],
        ],
      ],
      [
        [[ui('Your access to this deployment was revoked')]],
        [
          [
            t(
              'An administrator removed your access. Signing in again will not change it. Contact ',
            ),
            b(CONTACT),
            t('.'),
          ],
        ],
      ],
      [
        [[t('An error from the sign-in page, such as “The state parameter is invalid”')]],
        [
          [
            t('Close the tab and open '),
            link(APP_URL),
            t(' again. Always start from that link — not from a bookmark of the sign-in page.'),
          ],
        ],
      ],
      [
        [[t('Windows says Windows Hello or a PIN is not set up')]],
        [
          [
            t('Set up a PIN: '),
            ui('Settings'),
            t(' → '),
            ui('Accounts'),
            t(' → '),
            ui('Sign-in options'),
            t(' → '),
            ui('PIN (Windows Hello)'),
            t('. Then start again from Step 1.'),
          ],
        ],
      ],
      [
        [[t('New or replaced laptop, or the passkey is not found')]],
        [
          [
            t('The passkey stays on the laptop where you created it. Ask '),
            b(CONTACT),
            t(' to reset your account, then sign up again on the new laptop.'),
          ],
        ],
      ],
    ],
  ),
];

const A1 = 1800;
const A2 = CONTENT_DXA - A1;
const admin = [
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [t('For administrators — approve a new user')],
  }),
  p(
    'A new user cannot see anything until an administrator gives them a role. They will send you their identifier (Part 2).',
  ),

  new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [t('1  ', { color: INDIGO }), t('Find the new user')],
  }),
  p(
    [
      t('Open '),
      link(ADMIN_URL),
      t(' and sign in with your passkey. The page is titled '),
      ui('Who may use this cockpit'),
      t('.'),
    ],
    { keepNext: true },
  ),
  p(
    [
      t('Find the row whose '),
      ui('IDENTITY'),
      t(' matches the identifier the user sent. A new user’s '),
      ui('ROLE'),
      t(' is '),
      b('pending'),
      t(' — “Nothing at all, yet”.'),
    ],
    { keepNext: true },
  ),
  ...shot('20-admin-users.png', {
    width: 530,
    caption: 'Test accounts shown; your list shows real users.',
  }),

  new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [t('2  ', { color: INDIGO }), t('Choose their role')],
  }),
  p(
    [
      t('In that row, open the role list (1 above), choose '),
      b('viewer'),
      t(' or '),
      b('editor'),
      t(', then click '),
      ui('Apply'),
      t(' (2) next to the list. Nothing is saved until you click Apply.'),
    ],
    { keepNext: true },
  ),
  ...shot('21-admin-role-changed.png', {
    width: 530,
    caption: 'The same row with viewer chosen, about to click Apply (2).',
  }),

  new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [t('3  ', { color: INDIGO }), t('Tell the user')],
  }),
  p(
    'Let them know they can open the link again (or press F5). Access applies on their next click.',
  ),

  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [t('What each role can do')] }),
  table(
    [A1, A2],
    ['Role', 'Can'],
    [
      [[[b('pending')]], [[t('Nothing at all, yet')]]],
      [[[b('viewer')]], [[t('Reads every view')]]],
      [[[b('editor')]], [[t('Reads and edits')]]],
      [[[b('admin')]], [[t('Reads, edits, and the administration page')]]],
    ],
  ),

  ...callout('info', 'Good to know', [
    [
      b('Revoke'),
      t(
        ' shuts an account out on its very next click and survives signing in again. You can undo it with ',
      ),
      b('Restore'),
      t('.'),
    ],
    [
      b('Delete does not work yet'),
      t(' — use '),
      b('Revoke'),
      t(
        '. To remove an account completely, delete it in the Auth0 dashboard (User Management → Users).',
      ),
    ],
  ]),
];

// ---------- document ----------
const doc = new Document({
  creator: 'Unified Foundry Cockpit',
  title: 'Get access to the Unified Foundry Cockpit',
  description: 'Step-by-step guide: create an account with a passkey and request access.',
  styles: {
    default: { document: { run: { font: FONT, size: 22, color: INK } } },
    paragraphStyles: [
      {
        id: 'Title',
        name: 'Title',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font: FONT, size: 48, bold: true, color: INK },
        paragraph: { spacing: { before: 0, after: 120 }, keepNext: true },
      },
      {
        id: 'Heading1',
        name: 'Heading 1',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font: FONT, size: 32, bold: true, color: INDIGO },
        paragraph: {
          spacing: { before: 240, after: 160 },
          keepNext: true,
          outlineLevel: 0,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: INDIGO_WEAK, space: 4 } },
        },
      },
      {
        id: 'Heading2',
        name: 'Heading 2',
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        run: { font: FONT, size: 26, bold: true, color: INK },
        paragraph: {
          spacing: { before: 320, after: 100 },
          keepNext: true,
          keepLines: true,
          outlineLevel: 1,
        },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: 'bullets',
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: '•',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 540, hanging: 270 } }, run: { color: INDIGO } },
          },
        ],
      },
      {
        reference: 'numbers',
        levels: [
          {
            level: 0,
            format: LevelFormat.DECIMAL,
            text: '%1.',
            alignment: AlignmentType.LEFT,
            style: {
              paragraph: { indent: { left: 540, hanging: 300 } },
              run: { bold: true, color: INDIGO },
            },
          },
        ],
      },
    ],
  },
  sections: [
    {
      properties: { page: { margin: { top: 1300, bottom: 1300, left: 1440, right: 1440 } } },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_DXA }],
              border: { top: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 6 } },
              children: [
                t('Unified Foundry Cockpit · Access guide · December 2026', {
                  size: 16,
                  color: MUTED,
                }),
                new TextRun({ children: [new Tab()] }),
                new TextRun({
                  children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
                  font: FONT,
                  size: 16,
                  color: MUTED,
                }),
              ],
            }),
          ],
        }),
      },
      children: [...intro, ...part1, ...part2, ...part3, ...trouble, ...admin],
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log(`wrote ${OUT} (${(buf.length / 1024).toFixed(0)} KB, ${stepNo} steps)`);
});
