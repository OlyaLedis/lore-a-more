// Interactive inserts inside a story's text: a line of its own holding only a marker such as
// {{flag-shots}}, the same in every language version. The story page and reading mode show the insert
// there (src/inserts/); everywhere else the text is read without it: search, excerpts and feeds (`bodyOf`),
// and the text shown while recording or listening (`readingScenes`). Shared by the server and the browser.

// A marker line: lower-case letters, digits and hyphens between double braces, alone on its line.
const MARKER_LINE = /^[ \t]*\{\{([a-z0-9-]+)\}\}[ \t]*$/gm;

// The insert a paragraph stands for, or null for ordinary text.
export function insertName(paragraph: string): string | null {
  const m = /^\{\{([a-z0-9-]+)\}\}$/.exec(paragraph.trim());
  return m ? m[1] : null;
}

// The text with every marker on a paragraph of its own, so it's never joined to the words around it.
export function separateInserts(text: string) {
  return text.replace(MARKER_LINE, "\n\n{{$1}}\n\n");
}

// The text without its markers (and without the blank lines they leave).
export function stripInserts(text: string) {
  return text
    .replace(MARKER_LINE, "")
    .replace(/\n\s*\n(\s*\n)+/g, "\n\n")
    .trim();
}

export function insertsIn(text: string) {
  return [...text.matchAll(MARKER_LINE)].map((m) => m[1]);
}
