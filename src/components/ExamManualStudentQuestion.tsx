import { useRef, useState } from 'react';
import { FileUp, Hand, LoaderCircle, Paperclip, Trash2 } from 'lucide-react';
import {
  formatFileSize,
  practicalPartFiles, practicalPartLabel, practicalCriterionIndex, readPracticalPrompt,
  formatPoints,
  isSubmittedPracticalFile,
  PRACTICAL_FILE_PRESETS,
  readPracticalFile, isPowerPointFile,
  type GradableQuestion,
} from '../lib/examManualGrading';

import { uploadPowerPoint, type PracticalUploadContext } from '../lib/examPowerPointStorage';
import { examQuestionHtml } from '../lib/examQuestionContent';

interface Props {
  question: GradableQuestion;
  answer: unknown;
  onChange: (value: unknown) => void;
  uploadContext?: PracticalUploadContext;
  onUploadBusy?: (delta: number) => void;
}

const ESSAY_LIMIT = 5000;

/** Student input for essay (tự luận) and practical (thực hành) questions. */
export default function ExamManualStudentQuestion({ question, answer, onChange, uploadContext, onUploadBusy }: Props) {
  const filesRef = useRef(practicalPartFiles(answer));
  filesRef.current = practicalPartFiles(answer);
  if (question.type !== 'practical' || !question.practicalParts?.length) {
    return <SingleManualStudentQuestion question={question} answer={answer} onChange={onChange} uploadContext={uploadContext} onUploadBusy={onUploadBusy} />;
  }
  const prompt = readPracticalPrompt(question.text || '');
  return <div className="space-y-4">
    {question.practicalParts.map((part, index) => (
      <section key={part.id} className="space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="font-bold text-teal-800">Ý {practicalPartLabel(index)}</h4>
        <div className="break-words [&_img]:max-w-full" dangerouslySetInnerHTML={{ __html: examQuestionHtml(prompt.parts.find(p => p.id === part.id)?.html || '') }} />
        <SingleManualStudentQuestion question={{ ...question, practicalParts: [], practicalMode: part.mode, acceptedFiles: part.acceptedFiles, rubric: (question.rubric || []).filter(item => practicalCriterionIndex(item.text) === index) }} answer={filesRef.current[part.id]} uploadContext={uploadContext} onUploadBusy={onUploadBusy} onChange={value => {
          const next = { ...filesRef.current };
          if (isSubmittedPracticalFile(value)) next[part.id] = value;
          else delete next[part.id];
          filesRef.current = next;
          onChange({ kind: 'practical-parts', files: next });
        }} />
      </section>
    ))}
    {(question.rubric || []).some(item => practicalCriterionIndex(item.text) < 0) && <div className="rounded-xl bg-slate-50 p-3 text-sm"><b>Yêu cầu chung</b>{(question.rubric || []).filter(item => practicalCriterionIndex(item.text) < 0).map(item => <p key={item.id}>{item.text} · {formatPoints(item.points)}đ</p>)}</div>}
    <p className="text-xs text-slate-500">Tệp mỗi ý được lưu riêng. PowerPoint hỗ trợ tệp đến 5 MB; các tệp khác vẫn có giới hạn dung lượng.</p>
  </div>;
}
function SingleManualStudentQuestion({ question, answer, onChange, uploadContext, onUploadBusy }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const criteria = question.rubric || [];

  if (question.type === 'essay') {
    const text = typeof answer === 'string' ? answer : '';
    return (
      <div className="flex flex-col gap-2">
        <textarea
          value={text}
          onChange={event => onChange(event.target.value.slice(0, ESSAY_LIMIT))}
          rows={7}
          className="w-full rounded-xl border border-slate-300 px-4 py-3 leading-7 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
          placeholder="Em viết câu trả lời vào đây…"
          aria-label="Bài làm tự luận"
        />
        <p className="text-right text-xs text-slate-500">{text.length}/{ESSAY_LIMIT} ký tự</p>
      </div>
    );
  }

  const preset = PRACTICAL_FILE_PRESETS.find(item => item.id === question.acceptedFiles) || PRACTICAL_FILE_PRESETS[0];
  const file = isSubmittedPracticalFile(answer) ? answer : null;

  return (
    <div className="flex flex-col gap-4">
      {criteria.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="mb-2 text-sm font-bold text-emerald-800">Yêu cầu cần đạt</p>
          <ul className="space-y-1.5 text-sm text-slate-700">
            {criteria.map(item => <li key={item.id} className="flex justify-between gap-3"><span>• {item.text}</span><span className="shrink-0 font-semibold text-emerald-700">{formatPoints(item.points)}đ</span></li>)}
          </ul>
        </div>
      )}
      {question.practicalMode === 'observe' ? (
        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          <Hand className="mt-0.5 h-5 w-5 shrink-0" />
          <p>Em làm bài thực hành trên máy tính theo yêu cầu. Giáo viên sẽ quan sát và chấm trực tiếp tại lớp, em không cần nộp tệp.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={preset.accept || undefined}
            className="hidden"
            onChange={async event => {
              const selected = event.target.files?.[0];
              event.target.value = '';
              if (!selected) return;
              setBusy(true); setError(''); onUploadBusy?.(1);
              try { onChange(isPowerPointFile(selected.name) && uploadContext ? await uploadPowerPoint(selected, uploadContext) : await readPracticalFile(selected)); }
              catch (reason) { setError(reason instanceof Error ? reason.message : 'Không đọc được tệp.'); }
              finally { setBusy(false); onUploadBusy?.(-1); }
            }}
          />
          {file ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-300 bg-white p-3">
              {file.type.startsWith('image/') ? <img src={file.dataUrl} alt="" className="h-14 w-14 rounded-lg object-cover" /> : <Paperclip className="h-6 w-6 shrink-0 text-emerald-600" />}
              <div className="min-w-0 flex-1"><p className="truncate font-semibold text-slate-800">{file.name}</p><p className="text-xs text-slate-500">{formatFileSize(file.size)} · đã sẵn sàng nộp</p></div>
              <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="rounded-lg px-3 py-2 text-sm font-semibold text-blue-600 hover:bg-blue-50">Đổi tệp</button>
              <button type="button" disabled={busy} onClick={() => onChange(undefined)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-500" aria-label="Bỏ tệp đã chọn"><Trash2 className="h-4 w-4" /></button>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 px-4 py-6 font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60">
              {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <FileUp className="h-5 w-5" />}
              {busy ? 'Đang tải tệp lên máy chủ…' : `Chọn tệp bài làm (${preset.label})`}
            </button>
          )}
          <p className="text-xs text-slate-500">Lưu bài trên máy trước, rồi chọn tệp để nộp cùng bài thi. {uploadContext ? 'PowerPoint (.ppt, .pptx) tối đa 5 MB/tệp; các tệp khác tối đa 500 KB.' : 'Tệp tối đa 500 KB.'}</p>
          {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}
