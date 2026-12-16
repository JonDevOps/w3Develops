// Inline Markdown tokens for the member article renderer (Markdown.tsx):
// `code`, **bold**, *italic* and [links](https://... or /path). Every branch
// is linear: bold is "**, then no asterisks, then **" (links inside bold are
// found again when its contents are rendered), so no input can make matching
// backtrack exponentially. Link targets must be https:// or a same-site path;
// "//host" and "/\host" (which browsers treat as another host) are refused,
// as are backslashes anywhere in the target.
export const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\((?:https:\/\/|\/(?![/\\]))[^)\s\\]*\))/g;
