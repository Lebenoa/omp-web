import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";

const { decodeXmlText, pptxSlideOrder, pptxSlideParagraphs } = await import("./office-preview.ts");

function slideXml(text) {
  return `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>${text}</p:spTree></p:cSld></p:sld>`;
}

function run(paragraphs) {
  // A paragraph = <a:p> with <a:r><a:t>…</a:t></a:r> runs.
  return `<a:p>${paragraphs.map((t) => `<a:r><a:t>${t}</a:t></a:r>`).join("")}</a:p>`;
}

test("decodes XML escapes in slide text runs", () => {
  assert.equal(decodeXmlText("AT&amp;T &lt;beta&gt; &quot;x&quot;"), "AT&T <beta> \"x\"");
});

test("extracts one paragraph per a:p block, stripping markup", () => {
  const xml = slideXml(
    run(["Title &amp; bullets", 'A nice "quote" &lt;em&gt;'])
      + run(["Second paragraph", "with a <b>bold</b> run"]),
  );
  // Escaped fragments inside a:t runs decode; sibling tags are stripped.
  assert.deepEqual(pptxSlideParagraphs(xml), [
    "Title & bullets A nice \"quote\" <em>",
    "Second paragraph with a bold run",
  ]);
});

test("ignores slides without text and normalizes whitespace", () => {
  assert.deepEqual(pptxSlideParagraphs(slideXml("<a:p><a:r><a:t>\n  spaced   out  \n</a:t></a:r></a:p>")), ["spaced out"]);
  assert.deepEqual(pptxSlideParagraphs(slideXml("")), []);
});

test("orders slide entries numerically", () => {
  assert.deepEqual(
    pptxSlideOrder(["ppt/slides/slide10.xml", "ppt/slides/slide2.xml", "ppt/slides/slide1.xml", "ppt/notesSlides/notesSlide1.xml", "ppt/slideMasters/slideMaster1.xml"]),
    ["ppt/slides/slide1.xml", "ppt/slides/slide2.xml", "ppt/slides/slide10.xml"],
  );
});

test("parses a real jszip-built pptx into ordered slide paragraphs", async () => {
  const zip = new JSZip();
  zip.file("ppt/slides/slide1.xml", slideXml(run(["Intro"]) + run(["Landed"])));
  zip.file("ppt/slides/slide2.xml", slideXml(run(["Deep dive &amp; numbers"])));
  zip.file("[Content_Types].xml", "<Types/>");
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  const loaded = await JSZip.loadAsync(buf);
  const slides = pptxSlideOrder(Object.keys(loaded.files));
  assert.deepEqual(slides, ["ppt/slides/slide1.xml", "ppt/slides/slide2.xml"]);
  const texts = [];
  for (const name of slides) {
    texts.push(pptxSlideParagraphs(await loaded.files[name].async("string")));
  }
  assert.deepEqual(texts, [["Intro", "Landed"], ["Deep dive & numbers"]]);
});