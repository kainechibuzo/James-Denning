import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ATTACHMENT_BYTES,
  validateAttachmentFile,
  attachmentKind,
  formatBytes,
  buildAttachmentIds,
  attachmentsBlocking,
  isBackendUnavailableError,
  attachmentExtension,
} from "../src/chat/chat-attachments.mjs";

test("validateAttachmentFile accepts common documents and images", () => {
  for (const name of ["brief.pdf", "notes.md", "data.csv", "deck.pptx", "photo.png", "app.zip", "report.xlsx", "README.txt"]) {
    const result = validateAttachmentFile({ name, size: 1024, type: "" });
    assert.equal(result.ok, true, `${name} should be accepted`);
  }
});

test("validateAttachmentFile rejects oversized, empty and unsupported files", () => {
  assert.equal(validateAttachmentFile({ name: "big.pdf", size: MAX_ATTACHMENT_BYTES + 1 }).ok, false);
  assert.equal(validateAttachmentFile({ name: "empty.pdf", size: 0 }).ok, false);
  assert.equal(validateAttachmentFile({ name: "evil.exe", size: 1024 }).ok, false);
  assert.equal(validateAttachmentFile({ name: "no-extension", size: 1024 }).ok, false);
  assert.equal(validateAttachmentFile({}).ok, false);
});

test("attachmentKind classifies by MIME with extension fallback", () => {
  assert.equal(attachmentKind("image/png", "x.png"), "image");
  assert.equal(attachmentKind("application/pdf", "x.pdf"), "pdf");
  assert.equal(attachmentKind("", "budget.csv"), "sheet");
  assert.equal(attachmentKind("", "letter.docx"), "doc");
  assert.equal(attachmentKind("text/plain", "notes.txt"), "text");
  assert.equal(attachmentKind("", "bundle.zip"), "archive");
  assert.equal(attachmentKind("", "mystery.bin"), "file");
});

test("formatBytes formats sizes for display", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(formatBytes(undefined), "");
});

test("buildAttachmentIds only returns confirmed backend ids", () => {
  const attachments = [
    { status: "ready", attachmentId: "a1" },
    { status: "uploading", attachmentId: undefined },
    { status: "error", attachmentId: undefined },
    { status: "ready", attachmentId: "a2" },
  ];
  assert.deepEqual(buildAttachmentIds(attachments), ["a1", "a2"]);
  assert.equal(attachmentsBlocking(attachments), true); // an error chip blocks send
  assert.equal(attachmentsBlocking([{ status: "ready", attachmentId: "a1" }]), false);
});

test("attachmentExtension extracts lowercased extensions", () => {
  assert.equal(attachmentExtension("File.PDF"), "pdf");
  assert.equal(attachmentExtension("archive.tar.gz"), "gz");
  assert.equal(attachmentExtension("noext"), "");
  assert.equal(attachmentExtension(".gitignore"), "gitignore"); // dotfile — not an accepted extension, so validation still rejects it
});

test("isBackendUnavailableError recognises unknown-action style failures", () => {
  assert.equal(isBackendUnavailableError({ message: "Unknown action: chat.attachment.prepare" }), true);
  assert.equal(isBackendUnavailableError({ message: "Not implemented" }), true);
  assert.equal(isBackendUnavailableError({ message: "404 Not Found" }), true);
  assert.equal(isBackendUnavailableError({ message: "Microphone access was blocked" }), false);
  assert.equal(isBackendUnavailableError(null), false);
});
