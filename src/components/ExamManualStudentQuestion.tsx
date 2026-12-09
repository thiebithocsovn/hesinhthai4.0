import { useRef, useState } from 'react';
import { FileUp, Hand, Link2, LoaderCircle, Paperclip, Trash2 } from 'lucide-react';
import {
  formatFileSize,
  practicalPartAnswers, practicalPartLabel, practicalCriterionIndex, readPracticalPrompt,
  formatPoints,
  isSubmittedPracticalFile, isSubmittedPracticalLink, isSubmittedPracticalAnswer, normalizePracticalLink,
  PRACTICAL_FILE_PRESETS,
  readPracticalFile,
  type GradableQuestion,
} from '../lib/examManualGrading';

import { examQuestionHtml } from '../lib/examQuestionContent';

interface Props {
  question: GradableQuestion;
  answer: unknown;
  onChange: (value: unknown) => void;
}

const ESSAY_LIMIT = 5000;

/** Student input for essay (tự luận) and practical (thực hành) questions. */
export default function ExamManualStudentQuestion({ question, answer, onChange }: Props) {
  const filesRef = useRef(practicalPartAnswers(answer));
  filesRef.current = practicalPartAnswers(answer);
  if (question.type !== 'practical' || !question.practicalParts?.length) {
    return <SingleManualStudentQuestion question={question} answer={answer} onChange={onChange} />;
  }
  const prompt = readPracticalPrompt(question.text || '');
  return <div className="space-y-4">
    {question.practicalParts.map((part, index) => (
      <section key={part.id} className="space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="font-bold text-teal-800">Ý {practicalPartLabel(index)}</h4>
        <div className="break-words [&_img]:max-w-full" dangerouslySetInnerHTML={{ __html: examQuestionHtml(prompt.parts.find(p => p.id === part.id)?.html || '') }} />
        <SingleManualStudentQuestion question={{ ...question, practicalParts: [], practicalMode: part.mode, acceptedFiles: part.acceptedFiles, rubric: (question.rubric || []).filter(item => practicalCriterionIndex(item.text) === index) }} answer={filesRef.current[part.id]} onChange={value => {
          const next = { ...filesRef.current };
          if (isSubmittedPracticalAnswer(value)) next[part.id] = value;
          else delete next[part.id];
          filesRef.current = next;
          onChange({ kind: 'practical-parts', files: next });
        }} />
      </section>
    ))}
    {(question.rubric || []).some(item => practicalCriterionIndex(item.text) < 0) && <div className="rounded-xl bg-slate-50 p-3 text-sm"><b>Yêu cầu chung</b>{(question.rubric || []).filter(item => practicalCriterionIndex(item.text) < 0).map(item => <p key={item.id}>{item.text} · {formatPoints(item.points)}đ</p>)}</div>}
    <p className="text-xs text-slate-500">Mỗi ý nộp riêng một tệp hoặc liên kết. Liên kết không chiếm dung lượng của tệp đính kèm.</p>
  </div>;
}
function SingleManualStudentQuestion({ question, answer, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [linkDraft, setLinkDraft] = useState(() => isSubmittedPracticalLink(answer) ? answer.url : '');
  const [linkError, setLinkError] = useState('');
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
  const link = isSubmittedPracticalLink(answer) ? answer : null;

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
          {question.practicalMode !== 'link' && <div className="flex flex-col gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={preset.accept || undefined}
            className="hidden"
            onChange={async event => {
              const selected = event.target.files?.[0];
              event.target.value = '';
              if (!selected) return;
              setBusy(true); setError('');
              try { onChange(await readPracticalFile(selected)); setLinkDraft(''); setLinkError(''); }
              catch (reason) { setError(reason instanceof Error ? reason.message : 'Không đọc được tệp.'); }
              finally { setBusy(false); }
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
              {busy ? 'Đang đọc tệp…' : `Chọn tệp bài làm (${preset.label})`}
            </button>
          )}
          <p className="text-xs text-slate-500">Lưu bài trên máy trước, rồi chọn tệp để nộp cùng bài thi. Tệp tối đa 500 KB; nếu tệp quá nặng, em chụp ảnh màn hình bài làm và nộp ảnh.</p>
          {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
          </div>}
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-2">
            <p className="flex items-center gap-2 font-semibold text-sky-900"><Link2 className="h-4 w-4"/>{question.practicalMode === 'link' ? 'Nộp bài bằng liên kết' : 'Hoặc nộp bài bằng liên kết'}</p>
            <label className="block text-sm text-slate-700">Đường dẫn bài làm (HTTPS)
              <input type="url" inputMode="url" maxLength={2000} value={linkDraft} disabled={busy} onChange={event => { setLinkDraft(event.target.value); setLinkError(''); }} placeholder="https://drive.google.com/..." className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
            </label>
            <div className="flex flex-wrap gap-2 items-center">
              <button type="button" disabled={busy} onClick={() => {
                const url = normalizePracticalLink(linkDraft);
                if (!url) { setLinkError('Em hãy nhập liên kết HTTPS hợp lệ, không có tài khoản hoặc mật khẩu trong đường dẫn.'); return; }
                onChange({kind:'practical-link',url}); setLinkDraft(url); setLinkError(''); setError('');
              }} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50">Lưu liên kết{file ? ' thay tệp' : ''}</button>
              {link && <button type="button" disabled={busy} onClick={() => { onChange(undefined); setLinkDraft(''); setLinkError(''); }} className="rounded-lg px-3 py-2 text-sm text-red-600">Bỏ liên kết</button>}
            </div>
            {link && <p className="break-all text-sm font-medium text-emerald-800">✓ Đã ghi nhận liên kết: {link.url}</p>}
            {link && linkDraft.trim() !== link.url && <p className="text-xs text-amber-800">Liên kết mới chưa được lưu; bấm Lưu liên kết để thay thế.</p>}
            {linkError && <p role="alert" className="text-sm text-red-700">{linkError}</p>}
            <p className="text-xs text-slate-600">Dùng liên kết chia sẻ Google Drive, OneDrive, Canva hoặc sản phẩm trực tuyến. Cấp quyền xem cho giáo viên, không sửa bài sau khi nộp. Mỗi ý lưu một tệp hoặc một liên kết; lựa chọn mới thay lựa chọn cũ.</p>
          </div>
        </div>
      )}
    </div>
  );
}
