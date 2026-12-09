import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { isPowerPointFile, isSubmittedPracticalFile, MAX_POWERPOINT_FILE_BYTES, POWERPOINT_CHUNK_BYTES, type SubmittedPracticalFile } from './examManualGrading';

export interface PracticalUploadContext { sessionId: string; teacherId: string }
const encode = (bytes: Uint8Array) => {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
};
const hash = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
const typeOf = (name: string) => /\.pptx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'application/vnd.ms-powerpoint';
const chunkRef = (sessionId: string, fileId: string, index: number) => doc(db, 'exam_sessions', sessionId, 'practical_files', fileId + '_' + index);
export async function uploadPowerPoint(file: File, context: PracticalUploadContext): Promise<SubmittedPracticalFile> {
  if (!isPowerPointFile(file.name) || !file.size || file.size > MAX_POWERPOINT_FILE_BYTES) throw Error('Chọn tệp PowerPoint .ppt hoặc .pptx không quá 5 MB.');
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const fileId = crypto.randomUUID();
  const chunks = Math.ceil(bytes.length / POWERPOINT_CHUNK_BYTES);
  const sha256 = await hash(buffer);
  const batch = writeBatch(db);
  for (let index = 0; index < chunks; index++) {
    batch.set(chunkRef(context.sessionId, fileId, index), { teacherId: context.teacherId, fileId, index, count: chunks,
      data: encode(bytes.subarray(index * POWERPOINT_CHUNK_BYTES, (index + 1) * POWERPOINT_CHUNK_BYTES)) });
  }
  try { await batch.commit(); }
  catch { throw Error('Máy chủ chưa lưu được tệp PowerPoint. Kiểm tra kết nối hoặc báo giáo viên; tệp chưa được ghi nhận.'); }
  const extension = /\.pptx$/i.test(file.name) ? '.pptx' : '.ppt';
  const name = file.name.slice(0, -extension.length).slice(0, 150) + extension;
  return { kind: 'practical-file', name, type: typeOf(name), size: file.size, dataUrl: '', storage: { fileId, chunks, sha256 } };
}
export async function resolvePowerPoint(sessionId: string, submitted: SubmittedPracticalFile): Promise<SubmittedPracticalFile> {
  if (!submitted.storage) return submitted;
  if (!isSubmittedPracticalFile(submitted)) throw Error('Invalid file metadata');
  const { fileId, chunks, sha256 } = submitted.storage;
  const bytes = new Uint8Array(submitted.size);
  for (let start = 0; start < chunks; start += 6) {
    const docs = await Promise.all(Array.from({length: Math.min(6, chunks - start)}, (_, i) => getDocFromServer(chunkRef(sessionId, fileId, start + i))));
    for (let i = 0; i < docs.length; i++) {
      const index = start + i;
      const chunk = docs[i].data();
      if (!chunk || chunk.fileId !== fileId || chunk.index !== index || chunk.count !== chunks || typeof chunk.data !== 'string' || chunk.data.length > 262144) throw Error('Missing file chunk');
      const binary = atob(chunk.data);
      const offset = index * POWERPOINT_CHUNK_BYTES;
      if (binary.length !== Math.min(POWERPOINT_CHUNK_BYTES, bytes.length - offset)) throw Error('Invalid file chunk size');
      for (let j = 0; j < binary.length; j++) bytes[offset + j] = binary.charCodeAt(j);
    }
  }
  if (await hash(bytes.buffer) !== sha256) throw Error('File integrity check failed');
  return { ...submitted, dataUrl: 'data:' + typeOf(submitted.name) + ';base64,' + encode(bytes) };
}
export async function downloadPowerPoint(sessionId: string, submitted: SubmittedPracticalFile) {
  const file = await resolvePowerPoint(sessionId, submitted);
  const binary = atob(file.dataUrl.slice(file.dataUrl.indexOf(',') + 1));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], {type: typeOf(file.name)}));
  const a = document.createElement('a');
  a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
