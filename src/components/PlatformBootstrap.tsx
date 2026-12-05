import React, { lazy, Suspense, useEffect, useState } from 'react';
import EduPublicLanding from './EduPublicLanding';

const ProductTrialController = lazy(() => import('./ProductTrialController'));
const QuestionStudioLibraryPortal = lazy(() => import('./QuestionStudioLibraryPortal'));

const LEGACY_AI_LABELS: Record<string, string> = {
  'AI Phân tích tâm lý': 'AI Giáo viên',
  'AI Phân tích tâm lý bạo lực học đường': 'AI Giáo viên',
};

function normalizeLegacyAiTextNode(node: Node): void {
  if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue) return;
  const current = node.nodeValue.trim();
  const replacement = LEGACY_AI_LABELS[current];
  if (!replacement) return;
  node.nodeValue = node.nodeValue.replace(current, replacement);
}

function normalizeLegacyAiLabels(root: Node): void {
  normalizeLegacyAiTextNode(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) normalizeLegacyAiTextNode(walker.currentNode);
}

function readStoredView(): string {
  try {
    const saved = sessionStorage.getItem('currentView');
    return saved ? String(JSON.parse(saved) || '') : '';
  } catch {
    return '';
  }
}

function runtimeRequiredImmediately(): boolean {
  const params = new URLSearchParams(window.location.search);
  if (params.has('auth') || params.has('app')) return true;
  const stored = readStoredView();
  return Boolean(stored && stored !== 'landing');
}

function hasFirebaseSessionHint(): boolean {
  try {
    return Object.keys(localStorage).some(key => key.startsWith('firebase:authUser:'));
  } catch {
    return false;
  }
}

function storeView(view: string): void {
  sessionStorage.setItem('currentView', JSON.stringify(view));
}

export default function PlatformBootstrap() {
  const [runtimeActive, setRuntimeActive] = useState(runtimeRequiredImmediately);

  useEffect(() => {
    if (runtimeActive) return;

    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    const browser = window as typeof window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const inspectSession = async () => {
      if (!hasFirebaseSessionHint()) { if (!cancelled) setRuntimeActive(true); return; }
      try {
        const [{ auth }, { onAuthStateChanged }] = await Promise.all([
          import('../firebase'),
          import('firebase/auth'),
        ]);
        if (cancelled) return;
        unsubscribe = onAuthStateChanged(auth, user => {
          if (!cancelled) setRuntimeActive(true);
        });
      } catch (error) {
        console.info('Không thể khôi phục phiên Firebase trong Fast Landing.', error);
        if (!cancelled) setRuntimeActive(true);
      }
    };

    let idleId: number | undefined;
    let timerId: number | undefined;
    if (browser.requestIdleCallback) idleId = browser.requestIdleCallback(() => void inspectSession(), { timeout: 1800 });
    else timerId = window.setTimeout(() => void inspectSession(), 900);

    return () => {
      cancelled = true;
      unsubscribe?.();
      if (idleId !== undefined) browser.cancelIdleCallback?.(idleId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [runtimeActive]);

  useEffect(() => {
    if (!runtimeActive || !document.body) return;

    normalizeLegacyAiLabels(document.body);
    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') {
          normalizeLegacyAiTextNode(mutation.target);
          continue;
        }
        mutation.addedNodes.forEach(normalizeLegacyAiLabels);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [runtimeActive]);

  const activate = (view: string) => {
    storeView(view);
    setRuntimeActive(true);
  };

  const openAuth = (mode: 'login' | 'register') => {
    const url = new URL(import.meta.env.BASE_URL, window.location.origin);
    url.searchParams.set('auth', mode);
    window.history.replaceState(window.history.state, '', url.toString());
    activate('landing');
  };

  // The legacy timetable module has been retired. Never mount its workspace or viewer.
  const params = new URLSearchParams(window.location.search);
  if (params.has('tkb') || params.get('app') === 'smart-timetable' || readStoredView() === 'smart-timetable') {
    return <main className="min-h-screen flex flex-col items-center justify-center gap-5 p-8 text-center bg-slate-50"><h1 className="text-2xl font-bold">Ứng dụng thời khóa biểu cũ đã ngừng hoạt động</h1><button type="button" className="rounded-xl bg-indigo-700 px-5 py-3 text-white" onClick={() => { try { storeView('landing'); } catch { /* unavailable storage */ } window.location.replace(new URL(import.meta.env.BASE_URL, window.location.origin).toString()); }}>Về hệ sinh thái Edu AI</button></main>;
  }

  if (!runtimeActive) {
    return (
      <>
        <EduPublicLanding
          onTeacherLogin={() => openAuth('login')}
          onTeacherRegister={() => openAuth('register')}
          onStudentLogin={() => activate('student_exam')}
        />
      </>
    );
  }

  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">Đang mở chức năng...</div>}>
      <ProductTrialController />
      <QuestionStudioLibraryPortal />
    </Suspense>
  );
}
