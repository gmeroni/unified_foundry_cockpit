'use client';

// /admin inside the same top bar as every other page. It used to be a bare
// <main> with a "Back to the cockpit" link, which made the one page where you
// decide who sees which workspace the one page without the workspace switcher.
//
// ADMIN IMPLIES EVERY LINK. The layout renders this only behind
// `<Guarded required="admin">`, and an admin holds edit on every page
// (server/auth/page-access.ts), so the bar offers both workspaces in full. The
// perms are hints, as everywhere: each page re-checks.

import type { ReactNode } from 'react';
import { ShellFrame } from '@/components/topnav/ShellFrame';
import { ALL_EDIT } from '@/domain/pages';

export function AdminFrame({ children }: { children: ReactNode }) {
  return <ShellFrame perms={{ pages: ALL_EDIT, admin: true }}>{children}</ShellFrame>;
}
