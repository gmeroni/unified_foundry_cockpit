// The full-viewport frame every state page sits in, as a <main> landmark.
//
// These pages (404, refusals, route errors that replace the shell, boot failure)
// render OUTSIDE AppShell, so nothing above them supplies a <main>: a screen-
// reader user had no landmark to jump to and no "skip to content" target. The
// frame is that landmark.
//
// `landmark={false}` renders a plain <div> for the two places a <main> is
// already an ancestor -- the /states catalogue, which draws several of these
// side by side inside its own <main>, and nothing else. A second <main> in one
// document is invalid and makes the landmark list lie.

import type { ReactNode } from 'react';

export function StatePage({
  children,
  className = 'state-page',
  landmark = true,
}: {
  children: ReactNode;
  className?: string;
  landmark?: boolean;
}) {
  const Frame = landmark ? 'main' : 'div';
  return <Frame className={className}>{children}</Frame>;
}
