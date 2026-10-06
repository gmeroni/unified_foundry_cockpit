// EmptyState — "there is nothing here", said in the product language.
//
// NO `icon` PROP, AND IT IS A DELETION RATHER THAN AN OMISSION. It shipped
// with one and none of the six call sites in src/ or app/ ever passed it, so
// the badge it drew had never rendered in this application. Two arguments for
// removing it rather than leaving it dormant:
//
//   * THE BADGE SPENT THE ONE INDIGO ON SOMETHING NON-INTERACTIVE.
//     DESIGN.md's colour strategy gives this system exactly one chrome hue and
//     it means INTERACTIVE and nothing else. A 48px --c-accent-weak disc with
//     an --c-accent glyph in it, above a sentence, is the loudest thing on an
//     empty screen and it is not a control. The one real affordance an empty
//     state has is its `action` button, and the badge outranked it.
//   * A DORMANT PROP IS A SPECIFICATION NOBODY HAS RENDERED. This repo has
//     been bitten by that twice in this phase — the shell's unexercised
//     ultrawide branch broke on first contact, and `.layout` broke on its
//     first consumer. An API nothing calls is an API nothing has checked.

import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, hint, action }: EmptyStateProps) {
  return (
    <div className="ui-empty">
      <div className="ui-empty__title">{title}</div>
      {hint && <div className="ui-empty__hint">{hint}</div>}
      {action && <div className="ui-empty__action">{action}</div>}
    </div>
  );
}

export default EmptyState;
