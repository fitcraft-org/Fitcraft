/**
 * The app shows companion replies as plain text, so Markdown the model adds
 * anyway would reach the member as stray symbols ("**4 walks**"). This
 * removes emphasis, headings and code marks, and turns "* " bullets into
 * "- ". Words, numbers, line breaks and "- " lists are left as they are.
 */
export function toPlainText(text: string): string {
  return text
    .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '$1')
    .replace(/__(?=\S)([^_\n]*?\S)__/g, '$1')
    .replace(/(?<![\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)[*+][ \t]+/gm, '$1- ')
    .replace(/`([^`\n]+)`/g, '$1');
}
