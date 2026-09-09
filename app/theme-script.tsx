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
// AppShell then derives the SAME value the same way when it mounts, so the two
// agree and there is nothing to correct. It is duplicated logic, deliberately:
// one copy has to be a string in the document, and the other has to be the React
// state the toggle button drives.

const SET_THEME = `(function(){try{var s=localStorage.getItem('ufrm:theme');document.documentElement.dataset.theme=(s==='light'||s==='dark')?s:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){document.documentElement.dataset.theme='light'}})()`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: SET_THEME }} />;
}
