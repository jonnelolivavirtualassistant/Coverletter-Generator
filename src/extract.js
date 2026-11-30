// Reads a resume (PDF, .docx, .txt or .md) into plain text, entirely in the browser.
import { unzipSync, strFromU8 } from 'fflate';

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

export class ReadError extends Error {}

function kindOf(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'pdf';
  if (name.endsWith('.docx')) return 'docx';
  if (name.endsWith('.txt') || name.endsWith('.md')) return 'text';
  return null;
}

function tidy(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[​-‍﻿­]/g, '')
    .replace(/[‐-―]/g, '-')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function docxXmlToText(xml) {
  return tidy(
    xml
      .replace(/<w:tab\b[^>]*\/?>/g, ' ')
      .replace(/<w:br\b[^>]*\/?>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<\/w:tc>/g, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&'),
  );
}

async function readDocx(file) {
  let entries;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    entries = unzipSync(bytes, { filter: (entry) => entry.name === 'word/document.xml' });
  } catch {
    throw new ReadError('That .docx could not be opened. Try saving it again, or use a PDF.');
  }
  const xml = entries['word/document.xml'];
  if (!xml) throw new ReadError('That .docx has no document body. Try saving it again, or use a PDF.');
  return docxXmlToText(strFromU8(xml));
}

async function readPdf(file) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.min.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), disableFontFace: true });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    await task.destroy();
    throw new ReadError('That PDF could not be read. If it is password protected, remove the password first.');
  }
  try {
    const pages = Math.min(doc.numPages, 20);
    const lines = [];
    for (let n = 1; n <= pages; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = '';
        }
      }
      if (line) lines.push(line);
      page.cleanup();
    }
    const text = tidy(lines.join('\n'));
    if (!text) {
      throw new ReadError('That PDF has no selectable text - it is probably a scan. Type your experience instead, or use the .docx.');
    }
    return text;
  } finally {
    await task.destroy();
  }
}

export async function readResume(file) {
  const kind = kindOf(file);
  if (!kind) throw new ReadError('That file type is not supported. Use a PDF, a .docx, or a .txt.');
  if (file.size === 0) throw new ReadError('That file is empty.');
  if (file.size > MAX_FILE_BYTES) {
    throw new ReadError(`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. Keep it under 8 MB.`);
  }
  const text = kind === 'pdf' ? await readPdf(file) : kind === 'docx' ? await readDocx(file) : tidy(await file.text());
  if (text.trim().length < 40) throw new ReadError('There was almost no text in that file. Type your experience instead.');
  return text;
}
