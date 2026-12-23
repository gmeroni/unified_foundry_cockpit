'use client';

// The quotation picker (cockpit writers only): search the quotations, link one to
// this board. GET /api/timelines/quotations?q= answers only to cockpit writers, so
// the dialog is only ever opened for them; a 403 still lands as an error line.
//
// THE QUERY IS APPLIED ON SUBMIT-FREE TYPING with a short debounce held in a ref,
// so each keystroke does not fetch. An already-linked quotation is shown but not
// offered. Linking applies at once through `linkQuotation` and closes the dialog.

import { useRef, useState } from 'react';
import { useFocusOnMount } from '../hooks/useFocusOnMount';
import { Field, Modal } from '@/components/ui';
import type { TlQuotation } from '@/domain/timelines';
import { useBoardApi } from '@/features/timelines/state';
import { useJsonGet } from '../hooks/useJsonGet';
import { useTlToasts } from '../ui/toastContext';

export interface QuotationDialogProps {
  linkedIds: readonly string[];
  onClose(): void;
}

export function QuotationDialog({ linkedIds, onClose }: QuotationDialogProps) {
  const api = useBoardApi();
  const toasts = useTlToasts();
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const timer = useRef<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useFocusOnMount(input);
  const result = useJsonGet<TlQuotation[]>(
    `/api/timelines/quotations?q=${encodeURIComponent(query)}`,
  );

  const onType = (value: string) => {
    setTyped(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setQuery(value.trim()), 250);
  };

  const link = (q: TlQuotation) => {
    const r = api.getState().linkQuotation(q.id);
    if (!r.ok) {
      toasts.push({ key: 'link-failed', tone: 'info', message: r.reason });
      return;
    }
    onClose();
  };

  const linked = new Set(linkedIds);
  const items = result.data ?? [];

  return (
    <Modal open onClose={onClose} title="Link a quotation">
      <div className="tl-root tl-quotes">
        <Field
          type="search"
          label="Find a quotation"
          value={typed}
          ref={input}
          block
          onChange={(e) => onType(e.target.value)}
        />
        {result.status === 'error' ? (
          <p className="tl-form__error" role="alert">
            Quotations did not load. Nothing was changed.{' '}
            <button type="button" className="tl-linkbtn" onClick={result.reload}>
              Retry
            </button>
          </p>
        ) : null}
        <ul className="tl-quotes__list" aria-busy={result.status === 'loading' || undefined}>
          {items.map((q) => (
            <li key={q.id} className="tl-quotes__item">
              <span className="tl-quotes__name">
                {q.name}
                {q.archived ? <span className="tl-chip tl-chip--quiet">Archived</span> : null}
                {q.woCurrentQuarter ? <span className="tl-chip">{q.woCurrentQuarter}</span> : null}
              </span>
              <button
                type="button"
                className="ui-btn ui-btn--secondary ui-btn--sm"
                disabled={linked.has(q.id)}
                aria-label={linked.has(q.id) ? `${q.name}, already linked` : `Link ${q.name}`}
                onClick={() => link(q)}
              >
                {linked.has(q.id) ? 'Linked' : 'Link'}
              </button>
            </li>
          ))}
        </ul>
        {result.status === 'ready' && items.length === 0 ? (
          <p className="tl-form__help">No quotation matches. Check the spelling.</p>
        ) : null}
      </div>
    </Modal>
  );
}
