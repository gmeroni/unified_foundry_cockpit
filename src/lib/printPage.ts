// "Print / Save as PDF" for a view: the browser's own print, with the document
// title swapped for the file name while the dialog is open (Chromium and Edge
// offer `document.title` as the PDF name). The screen title comes back on
// `afterprint`. The page is shaped for paper by src/styles/print.css.
// (The Timelines board has its own, features/timelines/board/printBoard.ts.)

export function printPage(title: string, win: Window = window): void {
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
