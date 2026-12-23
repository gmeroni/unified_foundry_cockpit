'use client';

// The Mapping view of Delivery plans: which DevOps tag counts under which
// project name, as two columns joined by lines, and the way to change it. Built
// from the approved comp (design/mockups/10-mapping-stripi.html); the decisions
// about what a tag is live in mappingModel.ts, the lines' geometry in
// mappingGeometry.ts, and this file holds the state and the gestures.
//
// THE MAP IS BANDS, NOT TWO FREE COLUMNS. One band per project name: the name
// node on the left, the tags that count under it stacked on the right, and a
// short curve in the gutter between them. A tag has one target and sits inside
// its target's band, so LINES CANNOT CROSS, by construction and at any number of
// tags. First band: "Not connected", the tags on stories that match no project,
// with no left node (nothing to draw until the editor decides). Last: stale
// rules ("Check"), "Not project work", and, only on request, the ride-along tags.
//
// A RULE IS CONFIRMED, NOT UNDONE, WHEN IT IS MADE. Dropping a tag on a name (or
// picking one in "Connect to...") opens the docked confirm bar with the engine's
// own numbers; Save stores it (`onSetRule`), Cancel or Esc drops it. Unlinking is
// the other way round: it applies at once (`onRemoveRule`) and the bar offers
// Undo, which puts the previous rule back. Saving offers Undo too.
//
// THREE WAYS TO ONE RULE, one confirm bar:
//   drag     pointer events, no library. A ghost chip follows the pointer, the
//            nodes that can take it show a dashed edge, the one under the
//            pointer a solid one, and a preview line runs from the row to it.
//            The page scrolls itself near the top and bottom edge. Esc cancels.
//   Connect  the button on the row, or Enter or "c" on the row's name: a box of
//            names with a filter (MappingMenu.tsx).
//   rail     "Remove" in the rule list unlinks.
// A VIEWER sees the same picture and none of the handles, buttons or hints.
//
// HOW THE LINES FIND THEIR ENDS: after every change that can move a row (the
// model, the find box, the switch, an expansion) a layout effect measures every
// `[data-node]` and `[data-tagrow]` against the map's own box, and a
// ResizeObserver on the map does it again when the width changes. jsdom has no
// layout, where the measurement answers null and no line is drawn.
//
// FOCUS goes back to the tag's row after a save, a cancel, an unlink or an undo
// (`landRef`, applied after the render that the change causes, so a row that
// moved band is found in its new place). The page head and the claim are the
// shell's (`mappingHead`); this view renders none.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { SearchIcon } from '@/components/ui';
import type { ID } from '@/domain/types';
import type { QuotedProject } from '@/domain/monitor';
import { projectNameKey } from '@/domain/projectNames';
import { ConfirmBar, UndoBar } from './MappingBar';
import { MapLines } from './MappingLines';
import { MappingMenu } from './MappingMenu';
import {
  AsideNode,
  CheckNode,
  Legend,
  NameNode,
  TagList,
  TagRow,
  type RowGroup,
} from './MappingParts';
import { MappingRail } from './MappingRail';
import { measureMap, toMap, type MapGeometry } from './mappingGeometry';
import {
  ASIDE_NODE,
  NOT_PROJECT_WORK,
  buildMapping,
  connectPreview,
  formatSp,
  isRelated,
  matchesFind,
  nameNodeId,
  visibleTags,
  type Hot,
  type MapTag,
} from './mappingModel';
import type { PlansModel } from './plansModel';

export interface MappingViewProps {
  model: PlansModel;
  projects: QuotedProject[];
  projectMD: Map<ID, number>;
  /** A hint from the server page; the endpoints decide. */
  canEdit: boolean;
  /** `null` = not project work. */
  onSetRule: (tag: string, projectName: string | null) => void;
  onRemoveRule: (tag: string) => void;
}

interface Pending {
  key: string;
  tag: string;
  /** The name as the list spells it; null = not project work. */
  target: string | null;
}

interface Toast {
  text: string;
  /** What undo puts back: the previous rule's target, `null` = not project work, undefined = no rule. */
  undo: { tag: string; prev: string | null | undefined };
}

interface Drag {
  key: string;
  over: string | null;
  cx: number;
  cy: number;
  px: number;
  py: number;
}

interface DragRef {
  key: string;
  x: number;
  y: number;
  cx: number;
  cy: number;
  started: boolean;
  over: string | null;
  update: () => void;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const nodeOfTarget = (target: string | null): string =>
  target === null ? ASIDE_NODE : nameNodeId(projectNameKey(target));

export function MappingView({
  model,
  projects,
  projectMD,
  canEdit,
  onSetRule,
  onRemoveRule,
}: MappingViewProps) {
  const mapping = useMemo(
    () => buildMapping(model, projects, projectMD),
    [model, projects, projectMD],
  );

  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [hot, setHot] = useState<Hot>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [menu, setMenu] = useState<{ key: string; at: { top: number; left: number } } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [geo, setGeo] = useState<MapGeometry | null>(null);

  const mapRef = useRef<HTMLDivElement>(null);
  const landRef = useRef<string | null>(null);
  const dragRef = useRef<DragRef | null>(null);
  const suppressRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const dragging = drag !== null;

  // ---- the lines' geometry ------------------------------------------------
  // Measured after every change that can move a row, and whenever the map's box
  // changes size. The ResizeObserver is absent in jsdom, where nothing measures.
  useLayoutEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    let live = true;
    const run = () => {
      if (live) setGeo(measureMap(el));
    };
    run();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(run);
    ro?.observe(el);
    // A web font that lands late re-wraps the rows.
    void document.fonts?.ready.then(run);
    return () => {
      live = false;
      ro?.disconnect();
    };
  }, [mapping, query, showAll, expanded, canEdit]);

  // ---- focus returns to the row it left ------------------------------------
  useEffect(() => {
    const key = landRef.current;
    if (key === null) return;
    landRef.current = null;
    const row = [...(mapRef.current?.querySelectorAll<HTMLElement>('[data-tagrow]') ?? [])].find(
      (r) => r.dataset.tagrow === key,
    );
    if (!row) return;
    const target = row.querySelector<HTMLElement>('[data-main]') ?? row.querySelector('button');
    target?.focus({ preventScroll: true });
    const r = row.getBoundingClientRect();
    if (r.top < 80 || r.bottom > (globalThis.innerHeight ?? 0) - 140) {
      row.scrollIntoView({ block: 'center' });
    }
    row.classList.add('is-flash');
    row.addEventListener('animationend', () => row.classList.remove('is-flash'), { once: true });
  }, [mapping, pending, toast, menu]);

  // ---- Esc cancels a drag, then a pending rule -----------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Escape in a text field clears that field; it does not cancel a rule.
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if (dragRef.current?.started) {
        cleanupRef.current?.();
        cleanupRef.current = null;
        dragRef.current = null;
        setDrag(null);
      } else if (pending) {
        landRef.current = pending.key;
        setPending(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending]);

  // ---- a drag: body class, auto-scroll, listeners on unmount ----------------
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add('mp-is-dragging');
    let raf = 0;
    const step = () => {
      const st = dragRef.current;
      if (st?.started) {
        const h = globalThis.innerHeight ?? 0;
        const dy = st.cy < 90 ? -16 : st.cy > h - 90 ? 16 : 0;
        if (dy !== 0) {
          window.scrollBy(0, dy);
          st.update();
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      document.body.classList.remove('mp-is-dragging');
    };
  }, [dragging]);
  useEffect(
    () => () => {
      cleanupRef.current?.();
    },
    [],
  );

  // ---- what the page shows, after the find box ------------------------------
  const q = query.trim();
  const openTags = visibleTags(null, mapping.open.tags, q);
  const bands = mapping.bands
    .filter((b) => q === '' || matchesFind(b.name, q) || b.tags.some((t) => matchesFind(t.tag, q)))
    .map((band) => ({ band, tags: visibleTags(band.name, band.tags, q) }));
  const checks = mapping.check
    .filter((c) => q === '' || matchesFind(c.name, q) || c.tags.some((t) => matchesFind(t.tag, q)))
    .map((band) => ({ band, tags: visibleTags(band.name, band.tags, q) }));
  const asideTags = visibleTags(NOT_PROJECT_WORK, mapping.aside, q);
  const rideTags = showAll ? visibleTags(null, mapping.ride, q) : [];

  const ruleOf = (key: string) => model.rules.find((r) => projectNameKey(r.tag) === key);
  const preview = useMemo(
    () => (pending ? connectPreview(model, mapping, pending.tag, pending.target) : null),
    [model, mapping, pending],
  );

  // ---- gestures --------------------------------------------------------------
  const openPending = (tag: MapTag, target: string | null) => {
    setMenu(null);
    setToast(null);
    setPending({ key: tag.key, tag: tag.tag, target });
  };

  const sameTarget = (tag: MapTag, target: string | null): boolean =>
    tag.kind === 'rule' && tag.target === (target ?? NOT_PROJECT_WORK);

  const connect = (tag: MapTag, anchor: HTMLElement) => {
    if (!canEdit || suppressRef.current) return;
    if (menu?.key === tag.key) {
      closeMenu();
      return;
    }
    const r = anchor.getBoundingClientRect();
    const h = globalThis.innerHeight ?? 800;
    const top =
      r.bottom + 6 + 420 > h ? Math.max(12, r.top - 6 - Math.min(420, h * 0.7)) : r.bottom + 6;
    setMenu({ key: tag.key, at: { top, left: r.right - 300 } });
  };

  const closeMenu = () => {
    if (menu) landRef.current = menu.key;
    setMenu(null);
  };

  const pick = (tag: MapTag, target: string | null) => {
    if (sameTarget(tag, target)) {
      closeMenu();
      return;
    }
    openPending(tag, target);
  };

  const save = () => {
    if (!pending) return;
    const prev = ruleOf(pending.key);
    onSetRule(pending.tag, pending.target);
    setPending(null);
    setToast({
      text: `Rule saved. “${pending.tag}” counts ${pending.target === null ? 'as not project work' : `under ${pending.target}`}.`,
      undo: { tag: prev?.tag ?? pending.tag, prev: prev ? prev.projectName : undefined },
    });
    landRef.current = pending.key;
  };

  const cancel = () => {
    if (!pending) return;
    landRef.current = pending.key;
    setPending(null);
  };

  const unlinkRule = (tag: string, key: string) => {
    const prev = ruleOf(key);
    if (!prev) return;
    onRemoveRule(tag);
    setPending(null);
    setMenu(null);
    setToast({
      text: `Rule removed. Stories tagged “${tag}” ${
        prev.projectName === null
          ? 'count again where a name matches.'
          : `no longer count under ${prev.projectName}.`
      }`,
      undo: { tag: prev.tag, prev: prev.projectName },
    });
    landRef.current = key;
  };

  const undo = () => {
    if (!toast) return;
    const { tag, prev } = toast.undo;
    if (prev === undefined) onRemoveRule(tag);
    else onSetRule(tag, prev);
    setToast(null);
    landRef.current = projectNameKey(tag);
  };

  const toggle = (key: string) =>
    setExpanded((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));

  // ---- drag ---------------------------------------------------------------------
  const dropOn = (tag: MapTag, over: string) => {
    const target =
      over === ASIDE_NODE
        ? null
        : (mapping.bands.find((b) => nameNodeId(b.key) === over)?.name ?? undefined);
    if (target === undefined) return;
    if (!sameTarget(tag, target)) openPending(tag, target);
  };

  const onRowPointerDown = (e: ReactPointerEvent<HTMLElement>, tag: MapTag) => {
    if (!canEdit || e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button.mp-mb')) return;
    cleanupRef.current?.();
    const st: DragRef = {
      key: tag.key,
      x: e.clientX,
      y: e.clientY,
      cx: e.clientX,
      cy: e.clientY,
      started: false,
      over: null,
      update: () => {},
    };
    st.update = () => {
      const el = document.elementFromPoint?.(st.cx, st.cy);
      st.over = el?.closest('[data-drop]')?.getAttribute('data-drop') ?? null;
      const p = mapRef.current ? toMap(mapRef.current, st.cx, st.cy) : { x: 0, y: 0 };
      setDrag({ key: st.key, over: st.over, cx: st.cx, cy: st.cy, px: p.x, py: p.y });
    };
    dragRef.current = st;

    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancelDrag);
      cleanupRef.current = null;
    };
    const move = (ev: PointerEvent) => {
      st.cx = ev.clientX;
      st.cy = ev.clientY;
      if (!st.started) {
        if (Math.hypot(st.cx - st.x, st.cy - st.y) < 5) return;
        st.started = true;
      }
      st.update();
    };
    const up = () => {
      stop();
      dragRef.current = null;
      setDrag(null);
      if (!st.started) return;
      suppressRef.current = true;
      setTimeout(() => {
        suppressRef.current = false;
      }, 0);
      if (st.over !== null) dropOn(tag, st.over);
    };
    const cancelDrag = () => {
      stop();
      dragRef.current = null;
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancelDrag);
    cleanupRef.current = stop;
  };

  // ---- hover and focus light a pair -----------------------------------------------
  const hotFrom = (el: EventTarget | null): Hot => {
    if (!(el instanceof Element)) return null;
    const node = el.closest('[data-node]')?.getAttribute('data-node');
    if (node) return { kind: 'node', id: node };
    const row = el.closest('[data-tagrow]')?.getAttribute('data-tagrow');
    return row ? { kind: 'tag', key: row } : null;
  };
  const lightUp = (el: EventTarget | null) => {
    if (dragging) return;
    const next = hotFrom(el);
    setHot((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
  };

  // ---- render ----------------------------------------------------------------------
  const tagRel = (t: MapTag) => isRelated(hot, t);
  const nodeProps = (id: string) => {
    const related =
      hot !== null &&
      (hot.kind === 'node' ? hot.id === id : mapping.byKey.get(hot.key)?.node === id);
    return {
      related,
      target: dragging,
      over: drag?.over === id,
      pending: pending !== null && nodeOfTarget(pending.target) === id,
    };
  };
  const rows = (tags: MapTag[], group: RowGroup) =>
    tags.map((t) => (
      <TagRow
        key={t.key}
        tag={t}
        group={group}
        canEdit={canEdit}
        related={tagRel(t)}
        pending={pending?.key === t.key}
        dragging={drag?.key === t.key}
        onConnect={connect}
        onUnlink={(tag) => unlinkRule(tag.tag, tag.key)}
        onPointerDown={onRowPointerDown}
      />
    ));

  const menuTag = menu ? mapping.byKey.get(menu.key) : undefined;
  const ghostTag = drag ? mapping.byKey.get(drag.key) : undefined;
  const pendingNode = pending ? nodeOfTarget(pending.target) : null;
  const filtering = q !== '';

  const rail = (
    <aside className="mp-aside">
      <div className="layout__rail mp-rail">
        <MappingRail
          mapping={mapping}
          canEdit={canEdit}
          onRemove={(tag) => unlinkRule(tag, projectNameKey(tag))}
        />
      </div>
    </aside>
  );

  if (!mapping.hasExtract) {
    return (
      <div className="layout page-inset mp-layout">
        <div className="mp-col">
          <div className="mp-empty">
            <h3>No DevOps extract yet</h3>
            <p>
              The {plural(mapping.bands.length, 'project name')} below{' '}
              {mapping.bands.length === 1 ? 'is' : 'are'} ready. Import a DevOps extract and every
              tag it carries appears here, with the name it counts under or a place in the not
              connected group.
            </p>
            {mapping.bands.length > 0 ? (
              <ul className="mp-chips" aria-label="Project names">
                {mapping.bands.map((b) => (
                  <li key={b.key}>{b.name}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
        {rail}
      </div>
    );
  }

  return (
    <div className="layout page-inset mp-layout">
      <div className="mp-col">
        <Legend />

        <div className="mp-tools">
          <label className="mp-search">
            <SearchIcon size={14} />
            <span className="mp-sr">Find a tag or project name</span>
            <input
              type="search"
              placeholder="Find a tag or project name"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {mapping.ride.length > 0 ? (
            <button
              type="button"
              role="switch"
              aria-checked={showAll}
              className="mp-sw"
              onClick={() => setShowAll((v) => !v)}
            >
              <span className="mp-sw__t" aria-hidden="true" />
              <span>
                Show all tags
                {showAll ? (
                  ''
                ) : (
                  <span className="mp-sw__n"> · {mapping.ride.length} ride along</span>
                )}
              </span>
            </button>
          ) : null}
          <span className="mp-tools__sp" />
          {canEdit ? null : (
            <span className="mp-ro">
              Read-only. Editors connect tags; you see the same picture.
            </span>
          )}
        </div>
        {/* The handlers only read which node or row the pointer or focus is on. */}
        <div
          ref={mapRef}
          className="mp-map"
          data-map=""
          role="group"
          aria-label="DevOps tags and the project names they count under"
          onMouseOver={(e) => lightUp(e.target)}
          onFocus={(e) => lightUp(e.target)}
          onMouseLeave={() => !dragging && setHot(null)}
          onBlur={() => !dragging && setHot(null)}
        >
          <div className="mp-mh">
            <div className="mp-mh__l">
              <b>Project names</b>
              {mapping.bands.length}
            </div>
            <div className="mp-mh__r">
              <b>DevOps tags</b>
              <span>Stories</span>
              <span>SP</span>
              <span />
            </div>
          </div>

          {openTags.length > 0 || (mapping.untagged > 0 && !filtering) ? (
            <div className="mp-bd mp-bd--todo" id="mp-not-connected">
              <div className="mp-bd__l">
                {canEdit && openTags.length > 0 ? (
                  <p className="mp-hint">Drag a tag onto a project name, or use Connect…</p>
                ) : null}
              </div>
              <div className="mp-bd__r">
                {mapping.open.tags.length > 0 ? (
                  <h3 className="mp-grp">
                    Not connected
                    <span className="num">
                      {' '}
                      · {plural(mapping.open.tags.length, 'tag')} ·{' '}
                      {plural(mapping.open.stories, 'story', 'stories')} ·{' '}
                      {formatSp(mapping.open.sp)} SP
                    </span>
                  </h3>
                ) : null}
                {openTags.length > 0 ? <TagList>{rows(openTags, 'open')}</TagList> : null}
                {mapping.untagged > 0 ? (
                  <p className="mp-more">
                    {plural(mapping.untagged, 'story', 'stories')}{' '}
                    {mapping.untagged === 1 ? 'has' : 'have'} no tag at all. Fix them in DevOps.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {bands.map(({ band, tags }) => (
            <div className="mp-bd" key={band.key}>
              <div className="mp-bd__l">
                <NameNode
                  band={band}
                  open={expanded.includes(band.key)}
                  onToggle={toggle}
                  {...nodeProps(nameNodeId(band.key))}
                />
              </div>
              <div className="mp-bd__r">
                <TagList>{rows(tags, 'by')}</TagList>
              </div>
            </div>
          ))}

          {checks.map(({ band, tags }) => (
            <div className="mp-bd" key={band.node}>
              <div className="mp-bd__l">
                <CheckNode band={band} related={nodeProps(band.node).related} />
              </div>
              <div className="mp-bd__r">
                <TagList>{rows(tags, 'by')}</TagList>
              </div>
            </div>
          ))}

          <div className="mp-bd">
            <div className="mp-bd__l">
              <AsideNode {...nodeProps(ASIDE_NODE)} />
            </div>
            <div className="mp-bd__r">
              <TagList>{rows(asideTags, 'by')}</TagList>
            </div>
          </div>

          {showAll && rideTags.length > 0 ? (
            <div className="mp-bd mp-bd--ride">
              <div className="mp-bd__l">
                <p className="mp-hint">
                  Ride along on stories a name tag already matches. Nothing to do.
                </p>
              </div>
              <div className="mp-bd__r">
                <h3 className="mp-grp">
                  Ride-along tags <span className="num">· {plural(rideTags.length, 'tag')}</span>
                </h3>
                <TagList>{rows(rideTags, 'ride')}</TagList>
              </div>
            </div>
          ) : null}

          <MapLines
            geo={geo}
            byKey={mapping.byKey}
            hot={dragging ? null : hot}
            pending={pending && pendingNode ? { key: pending.key, node: pendingNode } : null}
            drag={drag}
          />
        </div>

        {pending && preview ? (
          <ConfirmBar
            key={`${pending.key}:${pending.target ?? ''}`}
            preview={preview}
            onSave={save}
            onCancel={cancel}
          />
        ) : toast ? (
          <UndoBar text={toast.text} onUndo={undo} onDismiss={() => setToast(null)} />
        ) : null}
      </div>

      {rail}

      {menu && menuTag ? (
        <MappingMenu
          tag={menuTag}
          at={menu.at}
          bands={mapping.bands}
          onPick={(target) => pick(menuTag, target)}
          onClose={closeMenu}
        />
      ) : null}

      {drag && ghostTag ? (
        <div
          className="mp-ghost"
          aria-hidden="true"
          style={{ transform: `translate(${drag.cx + 14}px, ${drag.cy + 10}px)` }}
        >
          {ghostTag.tag}
          <small className="num">
            {plural(ghostTag.stories, 'story', 'stories')} · {formatSp(ghostTag.sp)} SP
          </small>
        </div>
      ) : null}
    </div>
  );
}
