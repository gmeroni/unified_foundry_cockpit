// "Print / Export PDF…" (RQ-0013, design.md §4.9): the browser's own print, with
// the document title swapped for the file name while the dialog is open.
//
// WHY THE TITLE. Chromium and Edge offer `document.title` as the file name when
// the destination is "Save as PDF", so the PDF is "<board> - yyyy-mm-dd" and not
// "<board> · Project Planning · Unified Foundry". Firefox and Safari ignore it;
// the dialog still lets the person name the file.
//
// THE SCREEN TITLE COMES BACK on `afterprint` (Chromium fires it before `print()`
// returns), and never twice: a later rename sets its own title in BoardPage.

export function printWithTitle(title: string, win: Window = window): void {
  const doc = win.document;
  const before = doc.title;
  const restore = (): void => {
    win.removeEventListener('afterprint', restore);
    doc.title = before;
  };
  win.addEventListener('afterprint', restore);
  doc.title = title;
  win.print();
}
