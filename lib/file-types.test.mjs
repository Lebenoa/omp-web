import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  return import("./file-types.ts");
}

test("detects image, audio, video, and document preview paths", async () => {
  const {
    getAudioMime,
    getDocumentMime,
    getImageMime,
    getVideoMime,
    isAudioPath,
    isDocumentPreviewPath,
    isImagePath,
    isVideoPath,
  } = await loadSubject();

  assert.equal(getImageMime("/tmp/screenshot.PNG"), "image/png");
  assert.equal(getAudioMime("C:\\Users\\me\\voice.OPUS"), "audio/ogg");
  assert.equal(getDocumentMime("/tmp/report.docx"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(getDocumentMime("/tmp/books.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(getDocumentMime("/tmp/deck.pptx"), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.equal(getVideoMime("/tmp/clip.mp4"), "video/mp4");
  assert.equal(getVideoMime("/tmp/movie.MOV"), "video/quicktime");
  assert.equal(getVideoMime("/tmp/sound.mp3"), null);
  assert.equal(isImagePath("/tmp/screenshot.PNG"), true);
  assert.equal(isAudioPath("C:\\Users\\me\\voice.OPUS"), true);
  assert.equal(isVideoPath("/tmp/clip.mp4"), true);
  assert.equal(isDocumentPreviewPath("/tmp/report.pdf"), true);
  assert.equal(isDocumentPreviewPath("/tmp/books.xlsx"), true);
  assert.equal(isDocumentPreviewPath("/tmp/deck.pptx"), true);
  assert.equal(isDocumentPreviewPath("/tmp/report.txt"), false);
});

test("extracts extensions from mixed path styles", async () => {
  const { documentPreviewKind, getFileExt } = await loadSubject();

  assert.equal(getFileExt("/tmp/archive.tar.gz"), "gz");
  assert.equal(getFileExt("C:\\Users\\me\\photo.AVIF"), "avif");
  assert.equal(documentPreviewKind("/tmp/manual.PDF"), "pdf");
  assert.equal(documentPreviewKind("/tmp/books.XLSX"), "xlsx");
  assert.equal(documentPreviewKind("/tmp/deck.PPTX"), "pptx");
  assert.equal(documentPreviewKind("/tmp/manual.md"), null);
});
