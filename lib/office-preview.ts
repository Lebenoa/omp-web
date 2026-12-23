/**
 * Office preview helpers shared by the /api/files preview endpoint.
 *
 * PPTX is a zip of XML; we extract slide text without positioning so a
 * presentation previews as a readable slide list in the same HTML shell as
 * DOCX/XLSX. XLSX conversion happens inline in the route via SheetJS.
 */

/** Decodes the XML escapes used in slide text runs (`<a:t>`). */
export function decodeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Slide XML -> paragraph texts (the `<a:t>` runs of each `</a:p>` block). */
export function pptxSlideParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  for (const block of xml.split("</a:p>")) {
    if (!/<a:t\b/.test(block)) continue;
    const text = block
      .replace(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g, (_m, run: string) => run)
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) paragraphs.push(decodeXmlText(text));
  }
  return paragraphs;
}

/** Sorted slide entry names (`ppt/slides/slideN.xml`, N numeric). */
export function pptxSlideOrder(fileNames: string[]): string[] {
  return fileNames
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/.exec(a)?.[1]);
      const nb = Number(/slide(\d+)\.xml$/.exec(b)?.[1]);
      return na - nb;
    });
}