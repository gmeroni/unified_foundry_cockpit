'use client';

// Focus (and select) a field when its dialog opens. The `autoFocus` attribute is
// banned by jsx-a11y because it can fire on page load; here the field lives in a
// dialog the person just opened, so moving focus into it is the point. Called from
// the component that renders the Modal, so its effect runs AFTER the Modal's own
// (which focuses the panel): the field wins.

import { useEffect } from 'react';
import type { RefObject } from 'react';

export function useFocusOnMount(ref: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [ref]);
}
