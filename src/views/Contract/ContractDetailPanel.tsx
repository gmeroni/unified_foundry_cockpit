// The Contract drill-in detail, rendered INLINE as another card (below the
// hero, above the by-quarter strip). Hosts a segmented Contracted | Pipeline
// toggle so the reader can flip sides in place:
//   • Contracted → the Work-Orders table (SowTable, unchanged).
//   • Pipeline   → the by-quarter breakdown (PipelineBreakdown).

import { PipelineBreakdown } from './PipelineBreakdown';
import { SowTable } from './SowTable';
import './ContractDetailPanel.css';

export type ContractDetailView = 'contracted' | 'pipeline';

interface ContractDetailPanelProps {
  view: ContractDetailView;
  onView: (view: ContractDetailView) => void;
}

const VIEWS: { id: ContractDetailView; label: string }[] = [
  { id: 'contracted', label: 'Contracted' },
  { id: 'pipeline', label: 'Pipeline' },
];

export function ContractDetailPanel({ view, onView }: ContractDetailPanelProps) {
  return (
    <section className="contract-detail-card glass" aria-label="Contract detail">
      <div className="contract-detail-card__head">
        <span className="contract-detail-card__eyebrow">
          {view === 'contracted' ? 'Contracted — Work Orders' : 'Pipeline — by quarter'}
        </span>
        <div className="contract-detail-seg" role="group" aria-label="Switch view">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={'contract-detail-seg__btn' + (v.id === view ? ' is-active' : '')}
              aria-pressed={v.id === view}
              onClick={() => onView(v.id)}
            >
              <span
                className={`contract-detail-seg__dot contract-detail-seg__dot--${v.id}`}
                aria-hidden="true"
              />
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="contract-detail-card__body">
        {view === 'contracted' ? <SowTable /> : <PipelineBreakdown />}
      </div>
    </section>
  );
}

export default ContractDetailPanel;
