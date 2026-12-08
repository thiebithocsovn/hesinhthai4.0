import React, { lazy, Suspense, useState } from 'react';
import { ArrowRight, BookOpen, Brain, FileText, House, Layers3, Lightbulb, Loader2, Sparkles } from 'lucide-react';

const TeacherDocumentAssistant = lazy(() => import('./ai/TeacherDocumentAssistant'));
const SchoolCounselingAssistant = lazy(() => import('./ai/SchoolCounselingAssistant'));
const StructuredDraftAssistant = lazy(() => import('./ai/StructuredDraftAssistant'));
const LessonPlanAgent = lazy(() => import('./ai/LessonPlanAgent'));

type Area = 'home' | 'lesson' | 'integration' | 'innovation' | 'counseling';
type LessonKind = 'lesson-plan-agent' | 'ai-lesson-plan';

const AREAS = [
  { id: 'lesson', title: 'Soạn giảng', description: 'Xây dựng kế hoạch bài dạy từ Phụ lục III hoặc soạn giáo án, chuyên đề AI.', icon: BookOpen },
  { id: 'integration', title: 'Tích hợp hồ sơ', description: 'Năng lực số, năng lực AI, hòa nhập, tích hợp tổng hợp và bảng NL AI riêng.', icon: Layers3 },
  { id: 'innovation', title: 'Sáng kiến kinh nghiệm', description: 'Xây dựng dự thảo SKKN từ thực trạng, giải pháp và minh chứng thực tế.', icon: Lightbulb },
  { id: 'counseling', title: 'Tư vấn học đường', description: 'Trao đổi và tham khảo hướng hỗ trợ học sinh an toàn, phù hợp.', icon: Brain },
] as const;

function ModuleLoading() {
  return <div role="status" className="flex min-h-[280px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-600">
    <Loader2 className="h-5 w-5 animate-spin text-indigo-600" /> Đang mở không gian làm việc…
  </div>;
}

export default function AIChatbot() {
  const [area, setArea] = useState<Area>('home');
  const [lesson, setLesson] = useState<LessonKind>('lesson-plan-agent');
  const [edited, setEdited] = useState(false);
  const current = AREAS.find(item => item.id === area);

  function canLeave() {
    return !edited || window.confirm('Chuyển công việc? Nội dung chưa xuất hoặc chưa lưu trong công việc hiện tại có thể bị mất.');
  }
  function openArea(next: Area) {
    if (next === area || !canLeave()) return;
    setArea(next);
    setEdited(false);
  }
  function openLesson(next: LessonKind) {
    if (next === lesson || !canLeave()) return;
    setLesson(next);
    setEdited(false);
  }
  const navClass = (active: boolean) => 'flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-indigo-500 ' +
    (active ? 'bg-indigo-50 text-indigo-800 ring-1 ring-inset ring-indigo-200' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900');

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden text-slate-900 lg:flex-row lg:gap-4" data-teacher-ai-workspace>
      <aside className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 lg:flex lg:w-64 lg:flex-col lg:p-3">
        <div className="hidden items-center gap-3 px-2 py-3 lg:flex">
          <div className="rounded-xl bg-indigo-600 p-2.5 text-white"><Sparkles className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">Edu AI</p><p className="text-xs text-slate-500">Không gian giáo viên</p></div>
        </div>
        <nav aria-label="Công việc AI giáo viên" className="flex gap-1 overflow-x-auto pb-1 lg:mt-3 lg:flex-col lg:overflow-visible lg:pb-0">
          <button type="button" aria-current={area === 'home' ? 'page' : undefined} onClick={() => openArea('home')} className={navClass(area === 'home')}><House className="h-4 w-4 shrink-0" /> Tổng quan</button>
          {AREAS.map(item => <button type="button" key={item.id} aria-current={area === item.id ? 'page' : undefined} onClick={() => openArea(item.id)} className={navClass(area === item.id)}>
            <item.icon className="h-4 w-4 shrink-0" /><span className="whitespace-nowrap lg:whitespace-normal">{item.title}</span>
          </button>)}
        </nav>
        <div className="mt-auto hidden border-t border-slate-100 px-2 pt-4 text-xs leading-5 text-slate-500 lg:block">AI hỗ trợ soạn thảo. Giáo viên kiểm tra nội dung và quyết định kết quả cuối cùng.</div>
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-5 lg:p-6">
        <div className="mx-auto max-w-[1280px]">
          <header className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">Edu AI / {current?.title ?? 'Tổng quan'}</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">{current?.title ?? 'Không gian làm việc AI'}</h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">{current?.description ?? 'Chọn công việc cần thực hiện. Tất cả công cụ chuyên môn trong cùng một không gian.'}</p>
          </header>

          {area === 'home' ? (
            <section className="space-y-5">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 sm:p-5">
                <p className="text-sm font-semibold text-indigo-700">Bắt đầu công việc</p>
                <h3 className="mt-1 text-lg font-bold text-slate-900">Xây dựng kế hoạch bài dạy</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">Tải Phụ lục III, bổ sung giáo án cũ nếu có, để AI hỗ trợ soạn và kiểm định trước khi xuất Word.</p>
                <button type="button" onClick={() => { setLesson('lesson-plan-agent'); openArea('lesson'); }} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Soạn bài ngay <ArrowRight className="h-4 w-4" /></button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {AREAS.map(item => <button type="button" key={item.id} onClick={() => openArea(item.id)} className="group flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 focus-visible:outline-2 focus-visible:outline-indigo-500">
                  <div className="rounded-lg bg-indigo-50 p-2.5 text-indigo-700"><item.icon className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1"><h3 className="font-bold">{item.title}</h3><p className="mt-1 text-sm leading-5 text-slate-600">{item.description}</p></div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 group-hover:text-indigo-600" />
                </button>)}
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-bold">Quy trình làm việc với hồ sơ</h3>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {['Cung cấp tài liệu', 'AI xử lý', 'Giáo viên duyệt', 'Xuất kết quả'].map((step, index) => <div className="flex items-center gap-2 text-slate-700" key={step}><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-semibold text-indigo-700">{index + 1}</span>{step}</div>)}
                </div>
              </div>
            </section>
          ) : (
            <div onChangeCapture={() => setEdited(true)} onInputCapture={() => setEdited(true)}>
              {area === 'lesson' && <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
                <button type="button" aria-pressed={lesson === 'lesson-plan-agent'} onClick={() => openLesson('lesson-plan-agent')} className={navClass(lesson === 'lesson-plan-agent')}><BookOpen className="h-4 w-4" /> Kế hoạch bài dạy</button>
                <button type="button" aria-pressed={lesson === 'ai-lesson-plan'} onClick={() => openLesson('ai-lesson-plan')} className={navClass(lesson === 'ai-lesson-plan')}><FileText className="h-4 w-4" /> Giáo án / Chuyên đề AI</button>
              </div>}
              <Suspense fallback={<ModuleLoading />}>
                {area === 'lesson' && (lesson === 'lesson-plan-agent' ? <LessonPlanAgent key="lesson-plan-agent" /> : <StructuredDraftAssistant key="ai-lesson-plan" kind="ai-lesson-plan" />)}
                {area === 'integration' && <TeacherDocumentAssistant unifiedWorkspace initialMode="integrated" heading="Tích hợp hồ sơ chuyên môn" description="Dùng chung một hồ sơ Word. Chọn nội dung tích hợp hoặc xuất bảng NL AI riêng." />}
                {area === 'innovation' && <StructuredDraftAssistant key="skkn" kind="skkn" />}
                {area === 'counseling' && <SchoolCounselingAssistant />}
              </Suspense>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
