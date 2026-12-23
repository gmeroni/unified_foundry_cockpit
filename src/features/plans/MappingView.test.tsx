// The Mapping view as an editor and a viewer meet it: the bands and the rail, the
// keyboard path to a rule (Connect -> names -> confirm -> Save), the confirm bar
// and Esc, Unlink and Undo, and the viewer's bare picture. Pixel lines are not
// tested (jsdom has no layout); the model's numbers are, in mappingModel.test.ts.

import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAP_MD, MAP_PROJECTS, mapModel } from './mappingFixtures';
import { MappingView } from './MappingView';

const md = new Map(Object.entries(MAP_MD));

function setup(over: { canEdit?: boolean; items?: Parameters<typeof mapModel>[0] } = {}) {
  const onSetRule = vi.fn();
  const onRemoveRule = vi.fn();
  const utils = render(
    <MappingView
      model={mapModel(over.items)}
      projects={MAP_PROJECTS}
      projectMD={md}
      canEdit={over.canEdit ?? true}
      onSetRule={onSetRule}
      onRemoveRule={onRemoveRule}
    />,
  );
  return { onSetRule, onRemoveRule, user: userEvent.setup(), ...utils };
}

const row = (tag: string) => screen.getByRole('button', { name: new RegExp(`^${tag}, `) });
const bar = () => screen.getByRole('group', { name: 'Confirm tag rule' });

afterEach(() => vi.restoreAllMocks());

// jsdom has no PointerEvent: a MouseEvent of that type carries the button and the coordinates.
const down = (el: Element, clientX: number, clientY: number) =>
  fireEvent(el, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX, clientY }));

describe('MappingView: the picture', () => {
  it('renders one band per name, the Not connected band, the set-aside node and the legend', () => {
    setup();
    const map = screen.getByRole('group', {
      name: 'DevOps tags and the project names they count under',
    });
    for (const name of ['Atlas', 'Basalt', 'Cinder', 'Echo']) {
      expect(within(map).getByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }
    expect(within(map).getByText('Not project work')).toBeInTheDocument();
    expect(within(map).getByRole('heading', { name: /^Not connected/ })).toHaveTextContent(
      'Not connected · 2 tags · 2 stories · 21 SP',
    );
    expect(
      within(map).getByText('1 story has no tag at all. Fix them in DevOps.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Name tag, locked')).toBeInTheDocument();
    expect(screen.getByText('Check: the name is gone')).toBeInTheDocument();
    // The Check band for the stale rule.
    expect(within(map).getByText('Gone Name')).toBeInTheDocument();
    expect(within(map).getByText('No project has this name')).toBeInTheDocument();
  });

  it('a name node shows its quotations and expands to list them', async () => {
    const { user } = setup();
    const atlas = screen.getByRole('button', { name: /^Atlas/ });
    expect(atlas).toHaveTextContent('2 quotations · 100 MD');
    expect(atlas).toHaveAttribute('aria-expanded', 'false');
    await user.click(atlas);
    expect(atlas).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Jan–Jun 2026')).toBeVisible();
    expect(screen.getByText('WO03, WO04')).toBeVisible();
    expect(screen.getByText('60 MD')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Echo/ })).toHaveTextContent('no DevOps work');
  });

  it('draws no line without a layout (jsdom), and never at 0,0', () => {
    setup();
    expect(document.querySelector('.mp-lines')).toBeNull();
  });

  it('ride-along tags are behind the switch', async () => {
    const { user } = setup();
    expect(screen.queryByText('Data Foundation')).not.toBeInTheDocument();
    const sw = screen.getByRole('switch', { name: /Show all tags/ });
    expect(sw).toHaveTextContent('1 ride along');
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Ride-along tags')).toBeInTheDocument();
    expect(screen.getByText('Data Foundation')).toBeInTheDocument();
  });

  it('the find box keeps the bands whose name or tag matches', async () => {
    const { user } = setup();
    await user.type(screen.getByRole('searchbox', { name: /Find a tag or project name/ }), 'recon');
    expect(screen.getByText('Recon Rework')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Atlas/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Contracts')).not.toBeInTheDocument();
  });

  it('puts only three short cards in the rail, with no claim card and no unmatched tag-set list', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Ambiguous stories' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Names with no DevOps work' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your tag rules' })).toBeInTheDocument();
    expect(screen.queryByText('Tags that match no project')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    const rules = screen.getByRole('region', { name: 'Your tag rules' });
    expect(
      within(rules).getByText(/No project has this name; the rule decides nothing/),
    ).toBeInTheDocument();
    expect(within(rules).getByText('Check')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Names with no DevOps work' })).getByText(
        '20 MD quoted',
      ),
    ).toBeInTheDocument();
  });

  it('with no extract, says so and still lists the names and the rules', () => {
    setup({ items: { items: null } });
    expect(screen.getByRole('heading', { name: 'No DevOps extract yet' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Project names' })).getByText('Atlas'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your tag rules' })).toBeInTheDocument();
  });
});

describe('MappingView: a viewer', () => {
  it('sees the same picture with no handles, buttons or hint', () => {
    setup({ canEdit: false });
    expect(screen.queryByRole('button', { name: /^Connect / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Unlink / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove the rule/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Drag a tag onto/)).not.toBeInTheDocument();
    expect(document.querySelector('[data-drag]')).toBeNull();
    // The tag names are text, not controls.
    expect(screen.queryByRole('button', { name: /^Recon Rework, / })).not.toBeInTheDocument();
    expect(screen.getByText('Recon Rework')).toBeInTheDocument();
    // The locks stay: they say why a row cannot change.
    expect(screen.getAllByText('Locked').length).toBeGreaterThan(0);
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
    // The rules are listed.
    expect(screen.getAllByText('Harbor Mobile').length).toBeGreaterThan(1);
  });

  it('cannot open the Connect box from the keyboard', async () => {
    const { user } = setup({ canEdit: false });
    await user.keyboard('c');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('MappingView: the keyboard path to a rule', () => {
  it('Enter opens the names, typing filters, Enter picks, the confirm bar has focus on Save, Save stores it', async () => {
    const { user, onSetRule } = setup();
    row('Recon Rework').focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Connect to a project name' });
    expect(within(dialog).getByRole('searchbox', { name: 'Find a project name' })).toHaveFocus();
    expect(within(dialog).getByText('Not project work')).toBeInTheDocument();

    await user.keyboard('atl');
    expect(within(dialog).queryByRole('button', { name: /^Basalt/ })).not.toBeInTheDocument();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bar()).toHaveTextContent(
      'Every story tagged “Recon Rework” counts under Atlas: 2 stories, 21 SP, in this extract and later extracts too.',
    );
    expect(bar()).toHaveTextContent('Atlas goes from 17 to 38 SP routed.');
    const save = within(bar()).getByRole('button', { name: 'Save rule' });
    expect(save).toHaveFocus();
    expect(onSetRule).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Recon Rework', 'Atlas');
    expect(screen.queryByRole('group', { name: 'Confirm tag rule' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Rule saved. “Recon Rework” counts under Atlas.',
    );
  });

  it('"c" on a row opens the same box; arrow keys move between rows and through the list', async () => {
    const { user } = setup();
    row('Recon Rework').focus();
    await user.keyboard('{ArrowDown}');
    expect(row('Contracts')).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(row('Recon Rework')).toHaveFocus();

    await user.keyboard('c');
    const dialog = screen.getByRole('dialog');
    await user.keyboard('{ArrowDown}');
    expect(within(dialog).getByRole('button', { name: /^Atlas/ })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(within(dialog).getByRole('button', { name: /^Basalt/ })).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(within(dialog).getByRole('searchbox')).toHaveFocus();
  });

  it('the Connect… button opens it too', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Connect Contracts to a project name' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Count/)).toHaveTextContent('Count “Contracts” under');
  });

  it('picking "Not project work" saves a rule with a null project name', async () => {
    const { user, onSetRule } = setup();
    await user.click(
      screen.getByRole('button', { name: 'Connect Recon Rework to a project name' }),
    );
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /^Not project work/ }),
    );
    expect(bar()).toHaveTextContent(
      'set aside as not project work: 2 stories, 21 SP are counted nowhere',
    );
    expect(bar()).toHaveTextContent('Nothing is added to any project.');
    await user.click(within(bar()).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Recon Rework', null);
    expect(screen.getByRole('status')).toHaveTextContent('counts as not project work');
  });

  it('a rule row can be moved: the box marks its current target, and moving says where from', async () => {
    const { user, onSetRule } = setup();
    await user.click(row('Harbor Mobile'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /^Cinder/ })).toHaveTextContent('current');
    await user.click(within(dialog).getByRole('button', { name: /^Basalt/ }));
    expect(bar()).toHaveTextContent('Moves from Cinder.');
    await user.click(within(bar()).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Harbor Mobile', 'Basalt');
  });

  it('picking the current target changes nothing', async () => {
    const { user } = setup();
    await user.click(row('Harbor Mobile'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Cinder/ }));
    expect(screen.queryByRole('group', { name: 'Confirm tag rule' })).not.toBeInTheDocument();
    expect(row('Harbor Mobile')).toHaveFocus();
  });
});

describe('MappingView: confirm, cancel and Esc', () => {
  async function pend(user: ReturnType<typeof userEvent.setup>) {
    await user.click(
      screen.getByRole('button', { name: 'Connect Recon Rework to a project name' }),
    );
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Atlas/ }));
    expect(bar()).toBeInTheDocument();
  }

  it('Esc cancels a pending rule and puts focus back on its row', async () => {
    const { user, onSetRule } = setup();
    await pend(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Confirm tag rule' })).not.toBeInTheDocument();
    expect(onSetRule).not.toHaveBeenCalled();
    expect(row('Recon Rework')).toHaveFocus();
  });

  it('Cancel does the same', async () => {
    const { user, onSetRule } = setup();
    await pend(user);
    await user.click(within(bar()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Confirm tag rule' })).not.toBeInTheDocument();
    expect(onSetRule).not.toHaveBeenCalled();
    expect(row('Recon Rework')).toHaveFocus();
  });

  it('Esc in the names box closes only the box', async () => {
    const { user } = setup();
    row('Recon Rework').focus();
    await user.keyboard('c');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(row('Recon Rework')).toHaveFocus();
  });

  it('a second pick replaces the first', async () => {
    const { user } = setup();
    await pend(user);
    await user.click(screen.getByRole('button', { name: 'Connect Contracts to a project name' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Basalt/ }));
    expect(screen.getAllByRole('group', { name: 'Confirm tag rule' })).toHaveLength(1);
    expect(bar()).toHaveTextContent('“Contracts” counts under Basalt');
  });
});

describe('MappingView: unlink and undo', () => {
  it('Unlink applies at once and the bar offers Undo, which puts the rule back', async () => {
    const { user, onSetRule, onRemoveRule } = setup();
    await user.click(screen.getByRole('button', { name: 'Unlink the rule for Harbor Mobile' }));
    expect(onRemoveRule).toHaveBeenCalledExactlyOnceWith('Harbor Mobile');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Rule removed. Stories tagged “Harbor Mobile” no longer count under Cinder.',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Harbor Mobile', 'Cinder');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('undoing the removal of a rule to not project work restores null', async () => {
    const { user, onSetRule } = setup();
    await user.click(screen.getByRole('button', { name: 'Unlink the rule for Legacy' }));
    expect(screen.getByRole('status')).toHaveTextContent('count again where a name matches');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Legacy', null);
  });

  it('a stale rule can be unlinked from its row', async () => {
    const { user, onRemoveRule } = setup();
    await user.click(screen.getByRole('button', { name: 'Unlink the rule for Stale Tag' }));
    expect(onRemoveRule).toHaveBeenCalledExactlyOnceWith('Stale Tag');
  });

  it('Undo after a save of a first rule removes it', async () => {
    const { user, onSetRule, onRemoveRule } = setup();
    await user.click(screen.getByRole('button', { name: 'Connect Contracts to a project name' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Cinder/ }));
    await user.click(within(bar()).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Contracts', 'Cinder');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onRemoveRule).toHaveBeenCalledExactlyOnceWith('Contracts');
  });

  it('Remove in the rail unlinks and offers Undo too', async () => {
    const { user, onRemoveRule, onSetRule } = setup();
    const rules = screen.getByRole('region', { name: 'Your tag rules' });
    await user.click(
      within(rules).getByRole('button', { name: 'Remove the rule for Harbor Mobile' }),
    );
    expect(onRemoveRule).toHaveBeenCalledExactlyOnceWith('Harbor Mobile');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Harbor Mobile', 'Cinder');
  });

  it('Dismiss closes the bar and keeps the change', async () => {
    const { user, onSetRule } = setup();
    await user.click(screen.getByRole('button', { name: 'Unlink the rule for Legacy' }));
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(onSetRule).not.toHaveBeenCalled();
  });
});

describe('MappingView: dragging a tag onto a name', () => {
  function stubHit(over: string | null) {
    const target = over ? document.querySelector(`[data-drop="${over}"]`) : null;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => target,
    });
    return () => Reflect.deleteProperty(document, 'elementFromPoint');
  }

  it('dropping on a name opens the confirm bar, and Save stores the rule', async () => {
    const { user, onSetRule } = setup();
    const restore = stubHit('n:atlas');
    const rowEl = document.querySelector('[data-tagrow="recon rework"]') as HTMLElement;
    down(rowEl, 10, 10);
    fireEvent(window, new MouseEvent('pointermove', { clientX: 60, clientY: 60 }));
    // The ghost follows, the nodes show a dashed edge, the one under the pointer a solid one.
    expect(document.querySelector('.mp-ghost')).toHaveTextContent('Recon Rework');
    expect(document.querySelector('[data-node="n:atlas"]')).toHaveClass('is-over');
    expect(document.querySelector('[data-node="n:basalt"]')).toHaveClass('is-target');
    fireEvent(window, new MouseEvent('pointerup', { clientX: 60, clientY: 60 }));
    restore();

    expect(bar()).toHaveTextContent('counts under Atlas: 2 stories, 21 SP');
    expect(document.querySelector('.mp-ghost')).toBeNull();
    await user.click(within(bar()).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Recon Rework', 'Atlas');
  });

  it('dropping on Not project work saves a null rule; dropping on nothing does nothing', async () => {
    const { user, onSetRule } = setup();
    const rowEl = document.querySelector('[data-tagrow="contracts"]') as HTMLElement;

    let restore = stubHit(null);
    down(rowEl, 0, 0);
    fireEvent(window, new MouseEvent('pointermove', { clientX: 50, clientY: 50 }));
    fireEvent(window, new MouseEvent('pointerup', { clientX: 50, clientY: 50 }));
    restore();
    expect(screen.queryByRole('group', { name: 'Confirm tag rule' })).not.toBeInTheDocument();

    restore = stubHit('aside');
    down(rowEl, 0, 0);
    fireEvent(window, new MouseEvent('pointermove', { clientX: 50, clientY: 50 }));
    fireEvent(window, new MouseEvent('pointerup', { clientX: 50, clientY: 50 }));
    restore();
    await user.click(within(bar()).getByRole('button', { name: 'Save rule' }));
    expect(onSetRule).toHaveBeenCalledExactlyOnceWith('Contracts', null);
  });

  it('Esc during a drag cancels it', () => {
    const { onSetRule } = setup();
    const restore = stubHit('n:atlas');
    const rowEl = document.querySelector('[data-tagrow="contracts"]') as HTMLElement;
    down(rowEl, 0, 0);
    fireEvent(window, new MouseEvent('pointermove', { clientX: 50, clientY: 50 }));
    expect(document.querySelector('.mp-ghost')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent(window, new MouseEvent('pointerup', { clientX: 50, clientY: 50 }));
    restore();
    expect(document.querySelector('.mp-ghost')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Confirm tag rule' })).not.toBeInTheDocument();
    expect(onSetRule).not.toHaveBeenCalled();
  });

  it('a name tag cannot be dragged', () => {
    setup();
    expect(document.querySelector('[data-tagrow="atlas"]')).not.toHaveAttribute('data-drag');
    expect(document.querySelector('[data-tagrow="basalt edge"]')).not.toHaveAttribute('data-drag');
    expect(document.querySelector('[data-tagrow="contracts"]')).toHaveAttribute('data-drag');
  });
});
