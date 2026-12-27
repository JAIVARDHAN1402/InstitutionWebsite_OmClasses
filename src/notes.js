// Study notes: file checks shared by the admin and student routes.
const express = require('express');
const { get } = require('./db');

const MAX_FILE_BYTES = 4 * 1024 * 1024; // Vercel accepts request bodies up to 4.5 MB
const PROGRAMS = ['school', 'foundation', 'jee', 'neet'];

// Allowed file types, with the bytes each file must start with, so a renamed
// file (for example a program called notes.pdf) is refused.
const ZIP = [0x50, 0x4b, 0x03, 0x04];       // docx, pptx, xlsx
const OLE = [0xd0, 0xcf, 0x11, 0xe0];       // old doc, ppt, xls
const TYPES = {
  pdf: { mime: 'application/pdf', magic: [[0x25, 0x50, 0x44, 0x46]] },
  jpg: { mime: 'image/jpeg', magic: [[0xff, 0xd8, 0xff]] },
  jpeg: { mime: 'image/jpeg', magic: [[0xff, 0xd8, 0xff]] },
  png: { mime: 'image/png', magic: [[0x89, 0x50, 0x4e, 0x47]] },
  webp: { mime: 'image/webp', magic: [[0x52, 0x49, 0x46, 0x46]] },
  doc: { mime: 'application/msword', magic: [OLE] },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: [ZIP] },
  ppt: { mime: 'application/vnd.ms-powerpoint', magic: [OLE] },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', magic: [ZIP] },
  xls: { mime: 'application/vnd.ms-excel', magic: [OLE] },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: [ZIP] },
  txt: { mime: 'text/plain; charset=utf-8', magic: null },
};

/** Cleans an uploaded file name: no folders, no control characters, max 120 chars. */
function safeName(raw) {
  let name = '';
  try { name = decodeURIComponent(String(raw || '')); } catch { name = String(raw || ''); }
  name = name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '').trim();
  if (name.length > 120) {
    const dot = name.lastIndexOf('.');
    name = dot > 0 ? name.slice(0, 110 - (name.length - dot)) + name.slice(dot) : name.slice(0, 120);
  }
  return name;
}

/** Returns { name, ext, mime } if the file is allowed, otherwise an error message string. */
function checkFile(rawName, buf) {
  const name = safeName(rawName);
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  const type = ext && TYPES[ext];
  if (!name || !type) return 'Allowed files: PDF, Word, PowerPoint, Excel, images (JPG, PNG, WEBP) and text files.';
  if (!buf || !buf.length) return 'The file is empty.';
  if (buf.length > MAX_FILE_BYTES) return 'The file is too large. The limit is 4 MB.';
  if (type.magic && !type.magic.some((m) => m.every((b, i) => buf[i] === b))) return `This file does not look like a real .${ext} file.`;
  if (ext === 'webp' && buf.slice(8, 12).toString('latin1') !== 'WEBP') return 'This file does not look like a real .webp file.';
  return { name, ext, mime: type.mime };
}

/** Reads the raw file body of an upload request (sent as application/octet-stream). */
const readUpload = express.raw({ type: 'application/octet-stream', limit: MAX_FILE_BYTES + 1024 });

/** Sends a note's file as a download. */
async function sendNoteFile(res, note) {
  const row = await get('SELECT data FROM note_files WHERE note_id=?', note.id);
  if (!row || !note.file_name) return res.status(404).json({ error: 'This note has no file.' });
  const data = Buffer.from(row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : row.data);
  const ascii = note.file_name.replace(/[^\x20-\x7e]/g, '_');
  res.setHeader('Content-Type', note.file_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(note.file_name)}`);
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('Content-Length', data.length);
  res.end(data);
}

module.exports = { MAX_FILE_BYTES, PROGRAMS, checkFile, readUpload, sendNoteFile, safeName };
