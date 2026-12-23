'use client';

// The commercial panel (design §3.6): a 640px Drawer holding the burn-up, every
// figure with its label, the linked quotations with work orders per quarter, the
// delivery group this board shares, and the plan-side figures.
//
// WRITERS GET Unlink AND "Link a quotation". Unlink applies at once and the
// status line offers Undo, as the copy deck says; the picker itself is the
// frame's dialog, reached through `onLink`.

import { useState } from 'react';
import type { TlCommercial } from '@/domain/timelines';
import type { DateFormat } from '@/features/timelines/engine';
import { Button } from '@/components/ui';
import { useBoardApi } from '@/features/timelines/state';
import { Drawer } from '../ui/Drawer';
import { useJsonResource } from '../activity/useJsonResource';
import { BurnUpChart } from './BurnUpChart';
import {
  DASH,
  groupNote,
  headline,
  mdText,
  missingText,
  panelFigures,
  woText,
} from './commercialModel';

export interface CommercialPanelProps {
  open: boolean;
  onClose(): void;
  data: TlCommercial;
  today: string;
  format: DateFormat;
  canLink: boolean;
  onLink?: () => void;
}

interface BoardLine {
  id: string;
  name: string;
}

export function CommercialPanel({
  open,
  onClose,
  data,
  today,
  format,
  canLink,
  onLink,
}: CommercialPanelProps) {
  const api = useBoardApi();
  const [message, setMessage] = useState<{ text: string; undo: (() => void) | null } | null>(null);
  const others = data.group.otherBoardIds;
  const names = useJsonResource<BoardLine[] | { boards: BoardLine[] }>(
    open && others.length > 0 ? '/api/timelines/boards' : null,
  );
  const nameOf = (id: string): string => {
    const list = Array.isArray(names.data) ? names.data : (names.data?.boards ?? []);
    return list.find((b) => b.id === id)?.name ?? 'Another board';
  };

  const h = headline(data, format);
  const figs = panelFigures(data, format);

  const unlink = (projectId: string, name: string) => {
    const res = api.getState().unlinkQuotation(projectId);
    if (!res.ok) {
      setMessage({ text: res.reason, undo: null });
      return;
    }
    setMessage({
      text: `Unlinked ${name || 'the quotation'}.`,
      undo: () => {
        api.getState().linkQuotation(projectId);
        setMessage({ text: `Linked ${name || 'the quotation'} again.`, undo: null });
      },
    });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      label="Burn-up"
      eyebrow="Burn-up"
      title={
        <h1 className="tl-drawer__h1">
          {h.slip === null ? (
            h.text
          ) : (
            <>
              {h.text.slice(0, h.text.indexOf(h.slip))}
              <span className={h.tone === 'late' ? 'tl-late' : 'tl-early'}>{h.slip}</span>
              {h.text.slice(h.text.indexOf(h.slip) + h.slip.length)}
            </>
          )}
        </h1>
      }
      status={
        message ? (
          <>
            <span>{message.text}</span>
            {message.undo ? (
              <Button variant="ghost" size="sm" onClick={message.undo}>
                Undo
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      <section className="tl-cp__sec" aria-labelledby="tl-cp-burn">
        <h2 id="tl-cp-burn" className="tl-cp__h2">
          Burn-up
        </h2>
        {data.burn ? (
          <BurnUpChart burn={data.burn} today={today} format={format} />
        ) : (
          <p className="tl-cp__note">
            No DevOps extract is imported yet, so there is no burn-up. The plan figures below still
            apply.
          </p>
        )}
      </section>

      <section className="tl-cp__sec" aria-labelledby="tl-cp-fig">
        <h2 id="tl-cp-fig" className="tl-cp__h2">
          Figures
        </h2>
        <dl className="tl-cp__figs">
          {figs.map((f) => (
            <div key={f.label} className="tl-cp__fig">
              <dt>{f.label}</dt>
              <dd>
                {f.value === DASH ? (
                  <>
                    <span aria-hidden="true">{DASH}</span>
                    <span className="tl-sr">{f.reason ?? 'not available'}</span>
                  </>
                ) : (
                  f.value
                )}
                {f.note ? <span className="tl-cp__fignote">{f.note}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
        {data.plan.missingEstimates > 0 ? (
          <p className="tl-cp__note">{missingText(data.plan.missingEstimates)}</p>
        ) : null}
      </section>

      <section className="tl-cp__sec" aria-labelledby="tl-cp-q">
        <h2 id="tl-cp-q" className="tl-cp__h2">
          Linked quotations
        </h2>
        {data.quotations.length === 0 ? (
          <p className="tl-cp__note">No quotation is linked to this board.</p>
        ) : (
          <table className="tl-cp__table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Work order by quarter</th>
                <th scope="col" className="tl-num">
                  Quoted MD
                </th>
                <th scope="col">State</th>
                {canLink ? (
                  <th scope="col">
                    <span className="tl-sr">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {data.quotations.map((q) => {
                const state = q.missing
                  ? 'Quotation removed'
                  : q.archived
                    ? 'Archived'
                    : q.descoped
                      ? 'Descoped'
                      : null;
                return (
                  <tr key={q.id}>
                    <th scope="row">{q.missing ? DASH : q.name}</th>
                    <td>{woText(q.woByQuarter)}</td>
                    <td className="tl-num">
                      {q.quotedMd === null ? (
                        <>
                          <span aria-hidden="true">{DASH}</span>
                          <span className="tl-sr">not priced yet</span>
                        </>
                      ) : (
                        mdText(q.quotedMd)
                      )}
                    </td>
                    <td>{state ? <span className="chip chip--quiet">{state}</span> : null}</td>
                    {canLink ? (
                      <td>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => unlink(q.id, q.name)}
                          aria-label={`Unlink ${q.missing ? 'removed quotation' : q.name}`}
                        >
                          Unlink
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {canLink && onLink ? (
          <div className="tl-cp__link">
            <Button variant="secondary" size="sm" onClick={onLink}>
              Link a quotation
            </Button>
          </div>
        ) : null}
      </section>

      {others.length > 0 || data.group.otherProjectIds.length > 0 ? (
        <section className="tl-cp__sec" aria-labelledby="tl-cp-g">
          <h2 id="tl-cp-g" className="tl-cp__h2">
            Also in this delivery group
          </h2>
          <ul className="tl-cp__group">
            {others.map((id) => (
              <li key={id}>
                <a href={`/timelines/${encodeURIComponent(id)}`}>{nameOf(id)}</a>
              </li>
            ))}
            {data.group.otherProjectIds.length > 0 ? (
              <li>
                {data.group.otherProjectIds.length}{' '}
                {data.group.otherProjectIds.length === 1 ? 'other quotation' : 'other quotations'}
              </li>
            ) : null}
          </ul>
          {others.length > 0 ? <p className="tl-cp__note">{groupNote(others.length)}</p> : null}
        </section>
      ) : null}
    </Drawer>
  );
}
