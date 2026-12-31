'use client';

// A menu button: one trigger, a popover of COMMANDS, real focus inside it.
//
// ---------------------------------------------------------------------------
// WHY NOT QuarterPicker, WHICH IS THE ONLY OTHER POPOVER IN THIS REPO
// ---------------------------------------------------------------------------
//
// QuarterPicker is a LISTBOX driven by `aria-activedescendant`, and its own
// comments say what that design is for: the list "spans several years", so
// tabbing through it was the defect being fixed, and its arrows CLAMP rather
// than wrap because falling off the end of a chronology is meaningless. Four
// command rows have neither problem, so copying the pattern would import its
// costs for nothing.
//
// Three things follow from being a menu rather than a listbox:
//
//   * A listbox announces "option, 2 of 4, not selected" and wants
//     `aria-selected` on every row. "Shift months" has no selected state.
//   * Archive is a TOGGLE, and `role="menuitemcheckbox"` + `aria-checked` is the
//     direct translation of the `aria-pressed` button it replaces. The listbox
//     family has no equivalent for a toggled command.
//   * Real focus gives the app's shared focus ring (styles/recipes.css) and
//     scroll-into-view for free. Activedescendant draws no ring, which is why
//     QuarterPicker hand-rolls ~20 lines of highlight CSS and its own
//     scrollIntoView call.
//
// The cost of real focus is that focus lives inside a subtree that unmounts on
// close, so EVERY close path has to hand it back deliberately. They are
// enumerated in `close()` and in the keydown switch rather than left implicit.
//
// ---------------------------------------------------------------------------
// WHY THE POPOVER IS PORTALLED, WHICH IS NOT A TIDINESS DECISION
// ---------------------------------------------------------------------------
//
// `.card` (styles/app.css) sets `backdrop-filter`. That makes every card the
// containing block for `position: fixed` descendants AND its own stacking
// context. Modal.tsx's header documents the first half as a bug this repo
// already paid for and measured. The second half is what bites a popover: a
// `z-index` inside one card cannot lift it above the NEXT card, so a menu
// hanging past the bottom of a card paints underneath its neighbour.
//
// And it is mode-dependent, which is the part nobody finds by looking:
// `@media (prefers-reduced-transparency: reduce)` drops the backdrop-filter, the
// stacking context disappears, and `z-index` suddenly does escape. So the
// popover goes to `document.body` and is positioned from the trigger's rect,
// the same bargain Modal.tsx strikes.
//
// A FIXED POPOVER DOES NOT FOLLOW THE PAGE, so it closes on scroll and on
// resize rather than trying to keep up. Repositioning would need a positioning
// engine, and nothing here has one; a four-item action menu is dismissed in one
// click.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { ChevronIcon, MoreIcon } from './icons';

/** A command. `hint` becomes a visible second line AND its description. */
export interface MenuActionItem {
  kind?: 'action';
  id: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  /** Omit for the normal tone. `danger` reveals on hover or keyboard focus, not at rest. */
  tone?: 'danger';
  /** Sets `aria-haspopup="dialog"`, for an item that opens one. */
  opensDialog?: boolean;
  onSelect: () => void;
}

/** A command with an on/off state: `role="menuitemcheckbox"`. */
export interface MenuToggleItem {
  kind: 'toggle';
  id: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  checked: boolean;
  onSelect: () => void;
}

export interface MenuSeparatorItem {
  kind: 'separator';
  id: string;
}

export type MenuItem = MenuActionItem | MenuToggleItem | MenuSeparatorItem;

export interface MenuProps {
  items: MenuItem[];
  /** Accessible name for both the trigger and the menu. */
  label: string;
  /** Native tooltip on the trigger. */
  triggerTitle?: string;
  triggerIcon?: ReactNode;
  /**
   * A text trigger. Renders the secondary `Button` with this label and a down
   * chevron instead of the icon-only kebab, for a menu that is the ONLY path to
   * its commands and so must read as a control. Omit for the icon trigger.
   */
  triggerLabel?: string;
  /** Which edge of the trigger the popover lines up with. */
  align?: 'start' | 'end';
  /**
   * Non-interactive context under the items.
   *
   * Rendered as a SIBLING of the `role="menu"` element, never a child: a `<p>`
   * is not a permitted owned child of a menu, and that kind of quiet invalidity
   * is what makes a menu announce the wrong item count.
   */
  footer?: ReactNode;
  className?: string;
}

/** --dur-1 (the exit, Menu.css) plus the backstop margin. */
const EXIT_FALLBACK_MS = 170;

function canAnimate(): boolean {
  return typeof Element !== 'undefined' && typeof Element.prototype.getAnimations === 'function';
}

/** Gap between trigger and popover, and the viewport margin for the flip. */
const GAP = 8;

/**
 * Enough height to decide whether to flip, without measuring.
 *
 * A constant and not a measurement: measuring needs a layout effect and a
 * second paint, and a five-row menu has a knowable height. The CSS carries a
 * `max-height` as well, so being wrong here costs a scroll, not a clipped menu.
 */
const EST_HEIGHT = 240;

type Anchor = { left?: number; right?: number; top?: number; bottom?: number };

/** Whether an item can hold focus. Separators cannot, by construction. */
function isFocusable(item: MenuItem): item is MenuActionItem | MenuToggleItem {
  return item.kind !== 'separator';
}

export function Menu({
  items,
  label,
  triggerTitle = 'More actions',
  triggerIcon,
  triggerLabel,
  align = 'end',
  footer,
  className,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  // The popover stays in the tree for the length of its exit (`closing`), then
  // `mounted` drops. `open` is the logical state and drives focus, aria and the
  // listeners; `mounted` is only whether there is still something to see.
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const hintId = useId();

  // The focusable items, and where each sits in `items`. Derived rather than
  // queried from the DOM (Modal.tsx's FOCUSABLE_SELECTOR approach), so "a
  // separator is never a focus stop" is structural and cannot regress.
  const focusable = items.filter(isFocusable);
  const lastIndex = focusable.length - 1;

  /**
   * `returnFocus` is the whole difference between Escape and a click outside.
   * Escape is a deliberate dismissal, so focus goes back where it came from. A
   * click elsewhere has already moved the user's attention, and pulling focus
   * out from under them is hostile. QuarterPicker draws the same distinction.
   */
  const finishExit = useCallback(() => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
    setClosing(false);
    setMounted(false);
    setAnchor(null);
  }, []);

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  const close = useCallback(
    (returnFocus: boolean) => {
      setOpen(false);
      if (exitTimer.current) clearTimeout(exitTimer.current);
      if (canAnimate()) {
        // Exit plays; the anchor stays so the popover does not jump. Timer is
        // --dur-1 plus margin and the backstop for an animationend that never comes.
        setClosing(true);
        exitTimer.current = setTimeout(finishExit, EXIT_FALLBACK_MS);
      } else {
        setMounted(false);
        setAnchor(null);
      }
      // Optional-chained because the trigger may have unmounted with the thing the
      // command acted on — archiving a project takes its card off the page, menu
      // and all. Focus then falls to <body>, which is the pre-existing behaviour
      // of the icon buttons this menu replaces.
      if (returnFocus) triggerRef.current?.focus();
    },
    [finishExit],
  );

  /** Position from the trigger's rect, flipping up when it would overflow. */
  const openAt = useCallback(
    (index: number) => {
      const rect = triggerRef.current?.getBoundingClientRect();
      // jsdom returns all zeros and has no layout. Open anyway: a popover at
      // 0,0 is fine for everything a role-and-name assertion can see, and
      // gating on a non-zero rect would make the component untestable.
      const flip = rect != null && rect.bottom + EST_HEIGHT > window.innerHeight;
      setAnchor({
        ...(align === 'end'
          ? { right: Math.max(GAP, window.innerWidth - (rect?.right ?? 0)) }
          : { left: Math.max(GAP, rect?.left ?? 0) }),
        ...(flip
          ? { bottom: window.innerHeight - (rect?.top ?? 0) + GAP }
          : { top: (rect?.bottom ?? 0) + GAP }),
      });
      setActiveIndex(index);
      if (exitTimer.current) clearTimeout(exitTimer.current);
      setClosing(false);
      setMounted(true);
      setOpen(true);
    },
    [align],
  );

  // Move real focus to the active row. An effect only because focus is a DOM
  // side effect; `activeIndex` itself is only ever set from a handler, never
  // from an effect — this project's lint forbids that and QuarterPicker
  // explains why.
  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  // Outside click, scroll and resize.
  //
  // THE CHECK COVERS BOTH THE ROOT AND THE POPOVER, and that is the one bug in
  // this component that would pass every keyboard test while breaking every
  // mouse interaction: the popover is portalled, so it is NOT a DOM descendant
  // of the root, and QuarterPicker's single `root.contains(target)` check would
  // treat every click inside the menu as a click outside it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close(false);
    };
    const onViewportChange = () => close(false);
    // WHERE THE PAGE STOOD WHEN THE MENU OPENED. A scroll event is dispatched
    // on the next frame, so a scroll that finished BEFORE the click (the
    // browser bringing the trigger into view, a wheel flick just ending) can
    // arrive after the menu has opened. The popover was positioned from the
    // trigger's rect after that scroll, so the page has not moved away from
    // it; closing would throw away the click. Seen as a menu at the foot of a
    // long board list that opened and vanished in the same frame.
    const openedAtX = window.scrollX;
    const openedAtY = window.scrollY;
    // A scroll inside the menu's own list is not the page moving away from it.
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return;
      const isPage = event.target === document || event.target === document.documentElement;
      if (isPage && window.scrollX === openedAtX && window.scrollY === openedAtY) return;
      close(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    // Capture, so a scroll inside any ancestor closes it and not just the page.
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onViewportChange);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open, close]);

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault(); // or the page scrolls instead
      openAt(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openAt(lastIndex);
    }
  };

  const activate = (item: MenuActionItem | MenuToggleItem) => {
    // Close BEFORE the callback: several of these unmount the card the menu
    // lives in, and tearing down a popover whose owner has gone is how you get
    // a focus call on a detached node.
    close(true);
    item.onSelect();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        close(true);
        return;
      case 'Tab':
        // NO preventDefault. Closing and focusing the trigger lets the browser's
        // own Tab carry on from there, so one press leaves the menu and lands on
        // the next control — and focus never sits on a node about to unmount.
        close(true);
        return;
      case 'ArrowDown':
        event.preventDefault();
        // WRAPS, unlike QuarterPicker's clamp: this is four commands, not a
        // chronology, and wrapping is the APG default for a menu.
        setActiveIndex((i) => (i >= lastIndex ? 0 : i + 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((i) => (i <= 0 ? lastIndex : i - 1));
        return;
      case 'Home':
        event.preventDefault();
        setActiveIndex(0);
        return;
      case 'End':
        event.preventDefault();
        setActiveIndex(lastIndex);
        return;
      case 'Enter':
      case ' ': {
        // Both prevented: Space would scroll the page, and it can also reach
        // the trigger underneath and immediately re-open what it just closed.
        event.preventDefault();
        const item = focusable[activeIndex];
        if (item) activate(item);
        return;
      }
      default:
      // NO TYPEAHEAD, and that is a decision rather than an omission. APG lists
      // it as optional; these labels are multi-word phrases, so first-character
      // matching buys almost nothing. It would live here if it ever earned its
      // place.
    }
  };

  // Every row paired with its index into `focusable`, or -1 for a separator.
  //
  // Computed UP FRONT rather than with a counter incremented inside the map: a
  // variable reassigned during render is what `react-hooks/immutability` exists
  // to catch, and it is right to — the callback would read a value that depends
  // on how many times React has walked the list.
  // A plain loop and not a counter closed over by the map callback: the
  // difference is that this runs once, here, rather than whenever React chooses
  // to walk the children.
  const rows: { item: MenuItem; index: number }[] = [];
  for (const item of items) {
    rows.push({ item, index: isFocusable(item) ? rows.filter((r) => r.index >= 0).length : -1 });
  }

  return (
    <div className={['ui-menu', className ?? ''].filter(Boolean).join(' ')}>
      <Button
        ref={triggerRef}
        variant={triggerLabel ? 'secondary' : 'icon'}
        size="sm"
        className="ui-menu__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={triggerTitle}
        onClick={() => (open ? close(false) : openAt(0))}
        onKeyDown={onTriggerKeyDown}
      >
        {triggerLabel ? (
          <>
            {triggerLabel}
            <ChevronIcon dir="down" size={12} />
          </>
        ) : (
          (triggerIcon ?? <MoreIcon />)
        )}
      </Button>

      {mounted &&
        anchor &&
        createPortal(
          <div
            ref={popoverRef}
            className={
              closing
                ? 'ui-menu__popover panel panel--raised is-closing'
                : 'ui-menu__popover panel panel--raised'
            }
            style={anchor}
            inert={closing || undefined}
            onAnimationEnd={(e) => {
              if (closing && e.target === e.currentTarget) finishExit();
            }}
          >
            {/* The keys are handled HERE, on the element that carries the role,
                rather than on the popover wrapper: every key this menu cares
                about originates on a row inside it, and a bare <div> with an
                onKeyDown is a static element with an interaction handler. */}
            <div
              className="ui-menu__list"
              role="menu"
              id={menuId}
              aria-label={label}
              // Programmatically focusable, never a tab stop — the same
              // `tabIndex={-1}` QuarterPicker puts on its popover, and what an
              // element holding an interactive role and a key handler needs.
              tabIndex={-1}
              onKeyDown={onMenuKeyDown}
            >
              {rows.map(({ item, index }) => {
                if (item.kind === 'separator') {
                  return <div key={item.id} className="ui-menu__sep" role="separator" />;
                }
                const toggle = item.kind === 'toggle';
                const itemHintId = item.hint ? `${hintId}-${item.id}` : undefined;
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    type="button"
                    role={toggle ? 'menuitemcheckbox' : 'menuitem'}
                    {...(toggle ? { 'aria-checked': item.checked } : {})}
                    {...(!toggle && item.opensDialog ? { 'aria-haspopup': 'dialog' as const } : {})}
                    // The label ALONE is the accessible name, even though the
                    // hint is inside the button. Without this, name-from-content
                    // swallows the hint into the name ("Archive Archive — keep
                    // the project, take it out of every figure") and the visible
                    // label stops matching it, which is WCAG 2.5.3.
                    aria-label={item.label}
                    aria-describedby={itemHintId}
                    tabIndex={index === activeIndex ? 0 : -1}
                    className={[
                      'ui-menu__item',
                      !toggle && item.tone === 'danger' ? 'ui-menu__item--danger' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => activate(item)}
                    // Hover moves the ONE active index (and with it real focus),
                    // so the pointer and the keyboard never highlight two rows.
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    {item.icon && (
                      <span className="ui-menu__item-icon" aria-hidden="true">
                        {item.icon}
                      </span>
                    )}
                    <span className="ui-menu__item-text">
                      <span className="ui-menu__item-label">{item.label}</span>
                      {item.hint && (
                        <span className="ui-menu__item-hint" id={itemHintId}>
                          {item.hint}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {footer && <p className="ui-menu__footer">{footer}</p>}
          </div>,
          document.body,
        )}
    </div>
  );
}

export default Menu;
