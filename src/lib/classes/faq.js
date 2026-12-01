// Turns rendered Markdown where each question is an <h3> into click-to-open
// <details> items, so src/content/classes-faq.md can stay plain Markdown.
export function faqToDetails(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '') // the editing notes at the top of the file
    .split(/(?=<h3[\s>])/)
    .map((part) => {
      const match = part.match(/^<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*)$/);
      return match ? `<details><summary>${match[1]}</summary>${match[2].trim()}</details>\n` : part;
    })
    .join('');
}
