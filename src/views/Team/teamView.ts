// The Team page's two views and how the URL names them.
//
// `?view=roster` is the roster; anything else — absent, empty, a typo, a view
// from a future build — is the gap. The default has to be total because the
// value comes from an address bar, and a page that renders nothing for
// `?view=rooster` is a page whose bookmarks rot.

export type TeamView = 'gap' | 'roster';

export const TEAM_VIEWS: { value: TeamView; label: string }[] = [
  { value: 'gap', label: 'Gap by skill' },
  { value: 'roster', label: 'Weekly roster' },
];

export function parseTeamView(raw: string | null | undefined): TeamView {
  return raw === 'roster' ? 'roster' : 'gap';
}
