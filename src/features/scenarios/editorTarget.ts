// Where a link clicked inside the scenario editor goes.
//
// Inside: the editor's own pages, and the two cockpit pages the editors link to
// each other by (`/demand` is Quotations, `/` is Team), rewritten to their
// scenario twins so moving between them stays in the scenario. Outside:
// everything else, which ScenarioEditor reaches with a hard navigation after
// flushing the pending edit.

export const editorPath = (id: string) => `/scenarios/${encodeURIComponent(id)}/edit`;

/** Where a click on `href` goes from inside the editor: a scenario twin, or out. */
export function editorTarget(
  id: string,
  href: URL,
  origin: string,
): { kind: 'inside'; path: string } | { kind: 'outside'; url: string } {
  if (href.origin !== origin) return { kind: 'outside', url: href.href };
  const base = editorPath(id);
  if (href.pathname === base || href.pathname.startsWith(`${base}/`)) {
    return { kind: 'inside', path: href.pathname + href.search + href.hash };
  }
  if (href.pathname === '/demand') return { kind: 'inside', path: base + href.search + href.hash };
  if (href.pathname === '/')
    return { kind: 'inside', path: `${base}/team${href.search}${href.hash}` };
  return { kind: 'outside', url: href.href };
}
