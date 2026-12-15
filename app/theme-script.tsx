// The theme, set before first paint.
//
// This is src/main.tsx's IIFE, moved. It has to run before the browser paints or
// the app shows the wrong palette and then corrects itself on every single load,
// which is the one visual bug users notice immediately. React renders an inline
// <script> where it stands rather than hoisting it, so as the first child of
// <body> it executes before any of the app's markup is parsed.
//
// Nothing else may go in here. It is unminified source in the HTML of every
// response, it runs before React exists, and an exception in it is unhandled --
// hence the try/catch the IIFE did not have. `localStorage` throws outright in
// some privacy modes, and an uncaught throw here would leave <html> with no
// data-theme at all.
//
// AppShell then reads the SAME stored choice when it mounts, so the two agree
// and there is nothing to correct. It is duplicated logic, deliberately: one
// copy has to be a string in the document, and the other has to be the React
// state the three-way control (System / Light / Dark) drives.
//
// THE NONCE IS NOT OPTIONAL DECORATION. Phase 3 added a Content-Security-Policy
// whose `script-src` is `'nonce-…' 'strict-dynamic'` (server/auth/gate.ts), and
// an inline script without the request's nonce is a script the browser refuses
// to run. Next attaches the nonce to its OWN scripts automatically, by parsing
// the CSP off the request; it cannot do that for a `dangerouslySetInnerHTML`
// script this repo wrote, so app/layout.tsx reads `x-nonce` and passes it here.
//
// WHAT BREAKS IF IT IS DROPPED, measured rather than assumed: the script is
// blocked, `<html>` gets no `data-theme`, and tokens.css's
// `@media (prefers-color-scheme: dark)` block styles the page from the OS
// preference instead -- which is correct (that block had drifted from the
// `[data-theme]` one and was fixed in 95125f1). A user whose saved explicit
// choice DIFFERS from their OS setting then sees the OS palette until AppShell mounts
// and corrects it, which is the flash this file exists to prevent. So it
// degrades rather than breaks, and that is not a reason to rely on it.
//
// `nonce` is OPTIONAL, and the type says so on purpose. A missing header must
// render a script with no nonce -- blocked, degraded, visible -- rather than one
// with the string "undefined" in the attribute, which is a nonce that matches
// nothing and reads like a nonce that does.

// data-theme is set ONLY when an explicit choice is stored. With none ("System")
// the attribute is absent and tokens.css's `prefers-color-scheme` block styles
// the page, so the palette follows the OS live instead of being frozen at the
// value it had on the first visit. The catch sets nothing for the same reason:
// no stored choice is readable, so the OS preference is the right answer.
const SET_THEME = `(function(){try{var s=localStorage.getItem('ufrm:theme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}catch(e){}})()`;

export function ThemeScript({ nonce }: { nonce?: string }) {
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SET_THEME }} />;
}
