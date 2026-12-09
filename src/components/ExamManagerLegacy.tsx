import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Plus, Trash2, Edit2, Play, CheckCircle, Clock, Users, FileText, LogOut, ChevronRight, ChevronLeft, Save, PlayCircle, StopCircle, Calendar, Upload, X, Download, Shuffle, Activity, ArrowRight, Camera, GraduationCap, BookOpen, Bell, ShieldCheck, UserRound, KeyRound, CalendarClock, Loader2, Printer, Eye, Search } from 'lucide-react';
import { RichTextEditor } from './RichTextEditor';
import TeacherExamNavigation, { type TeacherWorkspaceView } from './TeacherExamNavigation';
import TeacherExamOverview from './TeacherExamOverview';
import TeacherExamOperations from './TeacherExamOperations';
import TeacherExamClassAttendance from './TeacherExamClassAttendance';
import { formatStudentName } from '../lib/studentNameNormalization';
import { buildTeacherRecovery, encryptTeacherRecovery } from '../lib/examTeacherRecovery';
import TeacherExamCouncil from './TeacherExamCouncil';
import type { CouncilPlan } from '../lib/examCouncil';
import { type ExamOperationsPlan, eligibleRoster, makeRooms, normalizeLevel, summarizeRoomSessions } from '../lib/examOperations';
import TeacherQuestionBank, { type BankSelection } from './TeacherQuestionBank';
import TeacherExamCalendar from './TeacherExamCalendar';
import TeacherExamAnalytics from './TeacherExamAnalytics';
import { assessExamReadiness } from '../lib/examReadiness';
import { EXAM_PROFILES, isExamProfile, questionGroup, type ExamProfile } from '../lib/examCandidateWorkspace';
import { filterTeacherExams, summarizeTeacherExams, type TeacherExamStatusFilter } from '../lib/teacherExamWorkspace';
import OMRScanner from './OMRScanner';
import ExamReceiptDialog from './ExamReceiptDialog';
import TeacherExamPrintStation from './TeacherExamPrintStation';
import { loadExamRosterMetadata } from '../lib/examRoster';
import { gradeSubmittedExam, type TeacherPrintState } from '../lib/teacherExamPrinting';
import { buildClosedExamResult } from '../lib/examCloseout';
import UnifiedStudentExamRunner from './UnifiedStudentExamRunner';
import { buildExamReceiptHtml, DEFAULT_EXAM_RECEIPT_SETTINGS, getExamReceiptSettings, getReceiptStudentClassId, receiptReadyToSign, receiptSignTiming, type ExamReceiptSettings } from '../lib/examReceipt';
import * as XLSX from 'xlsx';
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, query, where, getDoc, getDocFromServer, getDocsFromServer, writeBatch, runTransaction, deleteField } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { describeExamAccessError } from '../lib/examAccessError';
import ExamManualGradingPanel from './ExamManualGradingPanel';
import ExamSubmissionReview from './ExamSubmissionReview';
import ExamResultsDeleteDialog from './ExamResultsDeleteDialog';
import ExamClassReceiptsDialog from './ExamClassReceiptsDialog';
import { deleteExamResultBatches } from '../lib/examResultDeletion';
import type { QuestionDefinition } from '../lib/questionEngine';
import { choiceQuestionEntries, synchronizeExamVersions } from '../lib/examQuestionLayout';
import {
  examHasManualQuestions,
  examPointBreakdown,
  examUsesWeightedScoring,
  formatPoints,
  isManualQuestion,
  canTeacherGradeQuestion,
  isShortAnswerQuestion,
  versionQuestions,
  newRubricItem,
  PRACTICAL_FILE_PRESETS,
  questionMaxPoints,
  stripTeacherOnlyFields,
  summarizeExamScore,
  type ManualGrade,
  type PracticalMode,
  type RubricItem,
} from '../lib/examManualGrading';
import { receiptAnswerText, receiptQuestionIsCorrect } from '../lib/examReceipt';
import { autoCheckOption, autoCheckOptionsFor } from '../lib/practicalFileCheck';
import { buildStudentExamSchedule, canStudentEnterExam, formatExamScheduleDate, getExamScheduleState } from '../lib/examSchedule';
import {
  createExamAccessDocumentId,
  createPublicExamSchedule,
  createPublicExamScheduleId,
  createSecureExamAccessCode,
  openProtectedExamAccess,
  protectExamForAccess,
  PUBLIC_EXAM_ACCESS_COLLECTION,
  PUBLIC_EXAM_SCHEDULES_COLLECTION,
  type ProtectedExamAccess,
  type PublicExamSchedule,
} from '../lib/examPrivacy';
import {
  canAccessTeacherOwnedRecord,
  createStudentRosterLookupKey,
  createTeacherStorageKey,
  filterTeacherOwnedRecords,
  isValidTeacherUid,
  resolveTeacherAccessScope,
  type PrivateStudentRosterEntry,
} from '../lib/teacherIsolation';

interface Question {
  id: string;
  text: string;
  options: string[];
  correctAnswer: number;
  type?: 'multiple_choice' | 'short_answer' | 'matching' | 'essay' | 'practical' | 'question_engine';
  engineQuestion?: QuestionDefinition;
  correctTextAnswer?: string;
  matchingPairs?: { id: string; left: string; right: string }[];
  shuffledRight?: { id: string; right: string }[];
  /** Weight of the question; essay and practical questions use the sum of their rubric. */
  points?: number;
  rubric?: RubricItem[];
  /** Teacher-only marking guide; removed from the payload students receive. */
  sampleAnswer?: string;
  practicalMode?: PracticalMode;
  acceptedFiles?: string;
  practicalParts?: import('../lib/examManualGrading').PracticalPartConfig[];
}

// Subparts are kept in question HTML, preserving the existing exam storage and student/receipt views.
type PracticalPart = { id: string; html: string };
const partLabel = (index: number) => String.fromCharCode(97 + index) + ')';
const partPrefix = /^Ý ([a-z])\) — /;
function partIndex(text: string) {
  const match = partPrefix.exec(text);
  return match ? match[1].charCodeAt(0) - 97 : -1;
}
function partCriterion(text: string, index: number) {
  return (index >= 0 ? 'Ý ' + partLabel(index) + ' — ' : '') + text.replace(partPrefix, '');
}
function readPracticalPrompt(html: string): { main: string; parts: PracticalPart[] } {
  if (!html.includes('data-exam-practical-part=')) return { main: html, parts: [] };
  const template = document.createElement('template');
  template.innerHTML = html;
  const parts: PracticalPart[] = [];
  for (const node of Array.from(template.content.children)) {
    const id = node.getAttribute('data-exam-practical-part');
    const body = Array.from(node.children).find(child => child.hasAttribute('data-exam-practical-body'));
    if (!id || !/^[a-zA-Z0-9-]+$/.test(id) || !body || parts.some(part => part.id === id)) continue;
    parts.push({ id, html: body.innerHTML });
    node.remove();
  }
  return { main: template.innerHTML, parts };
}
function writePracticalPrompt(main: string, parts: PracticalPart[]): string {
  return main + parts.map((part, index) =>
    '<div data-exam-practical-part="' + part.id + '"><p><strong>' + partLabel(index) +
    '</strong></p><div data-exam-practical-body="1">' + part.html + '</div></div>'
  ).join('');
}

interface Exam {
  id: string;
  title: string;
  durationMinutes: number;
  questions: Question[];
  status: 'draft' | 'published' | 'closed';
  createdAt: string;
  startTime?: string;
  isShuffled?: boolean;
  versionCodes?: string[];
  shuffledVersions?: {
    code: string;
    questions: Question[];
  }[];
  teacherId?: string;
  studentDirectory?: Record<string, PrivateStudentRosterEntry>;
  receiptSettings?: Partial<ExamReceiptSettings>;
  classNames?: Record<string, string>;
  selfEnrollmentClassIds?: string[];
  accessVersionCode?: string;
  roundScoreToInteger?: boolean;
  examProfile?: ExamProfile;
  operationsPlan?: ExamOperationsPlan;
  councilPlan?: CouncilPlan;
}

interface StudentClass {
  id: string;
  name: string;
  teacherId?: string;
}

interface StudentAccount {
  id: string;
  code: string;
  name: string;
  classId?: string;
  teacherId?: string;
  examId?: string;
  selfEnrolled?: boolean;
  enrollmentExcluded?: boolean;
}

interface ExamResult {
  id: string;
  examId: string;
  studentId: string;
  score: number;
  totalQuestions: number;
  submittedAt: string;
  teacherGradedAt?: string;
  answers?: Record<string, any>;
  cheatEvents?: {
    rightClicks: number;
    tabChanges: number;
    windowResizes: number;
  };
  examVersion?: string;
  teacherId?: string;
  manualGrades?: Record<string, ManualGrade>;
  manualGradedAt?: string;
  receiptPrintedAt?: string;
  teacherPrint?: TeacherPrintState;
}

interface ExamSession {
  id: string;
  examId: string;
  studentId: string;
  startTime: string;
  lastActive: string;
  status: 'taking' | 'submitted';
  teacherId?: string;
  examVersion?: string;
  draftAnswers?: Record<string, unknown>;
  draftCheatEvents?: { rightClicks: number; tabChanges: number; windowResizes: number };
}

interface ExamManagerProps {
  onBack: () => void;
  initialMode?: 'landing' | 'teacher' | 'student';
  currentUser?: any;
}

const EXAM_SESSION_HEARTBEAT_INTERVAL_MS = 60_000;
const EXAM_SESSION_ONLINE_WINDOW_MS = 90_000;

async function synchronizeExamPublication(exam: Exam, previousExam: Exam = exam, savePrivateExam = true): Promise<void> {
  if (!isValidTeacherUid(exam.teacherId)) {
    throw new Error('Kỳ thi chưa được gắn với tài khoản giáo viên hợp lệ.');
  }

  if (exam.status === 'published') {
    exam = { ...exam, ...await loadExamRosterMetadata(db, exam.teacherId, exam.id) };
  }

  // Save the private exam, all access codes and its notice in one transaction.
  // A denied public write must never leave the teacher UI showing an open exam.
  const batch = writeBatch(db);
  if (savePrivateExam) batch.set(doc(db, 'exams', exam.id), exam);
  else if (exam.status === 'published') {
    // Refresh only enrollment metadata for old already-open exams. The access
    // payload and private allowlist commit together, never overwrite questions.
    batch.update(doc(db, 'exams', exam.id), {classNames: exam.classNames || {}, selfEnrollmentClassIds: exam.selfEnrollmentClassIds || []});
  }
  const previousCodes = [previousExam.id, ...(previousExam.shuffledVersions || []).map(version => version.code)];
  if (exam.status !== 'published') {
    if (previousExam.status === 'published') {
      batch.delete(doc(db, PUBLIC_EXAM_SCHEDULES_COLLECTION,
        await createPublicExamScheduleId(exam.teacherId, previousExam.id)));
      for (const code of previousCodes) {
        batch.delete(doc(db, PUBLIC_EXAM_ACCESS_COLLECTION, await createExamAccessDocumentId(code)));
      }
    }
    await batch.commit();
    return;
  }

  const authorizedExams: { code: string; exam: Exam }[] = [{ code: exam.id, exam }];
  for (const version of exam.shuffledVersions || []) {
    const selectedVersion: Exam = { ...exam, questions: version.questions, accessVersionCode: version.code };
    delete selectedVersion.shuffledVersions;
    delete selectedVersion.versionCodes;
    authorizedExams.push({ code: version.code, exam: selectedVersion });
  }
  for (const authorized of authorizedExams) {
    // The shared sanitizer strips all teacher-only metadata before encryption.
    batch.set(doc(db, PUBLIC_EXAM_ACCESS_COLLECTION, await createExamAccessDocumentId(authorized.code)),
      await protectExamForAccess(stripTeacherOnlyFields(authorized.exam), authorized.code));
  }
  const schedule = await createPublicExamSchedule(exam);
  batch.set(doc(db, PUBLIC_EXAM_SCHEDULES_COLLECTION, schedule.id), schedule);
  const activeCodes = new Set(authorizedExams.map(authorized => authorized.code));
  for (const code of previousCodes.filter(code => !activeCodes.has(code))) {
    batch.delete(doc(db, PUBLIC_EXAM_ACCESS_COLLECTION, await createExamAccessDocumentId(code)));
  }
  await batch.commit();
}

export default function ExamManager({ onBack, initialMode = 'landing', currentUser }: ExamManagerProps) {
  const [appMode, setAppMode] = useState<'landing' | 'teacher' | 'student'>(initialMode);
  // The overview reuses the existing 'exams' subscription. No extra roster/result reads.
  const [teacherTab, setTeacherTab] = useState<'exams' | 'students' | 'monitoring' | 'results' | 'scanning'>('exams');
  const [examPage, setExamPage] = useState<'overview' | 'list' | 'calendar' | 'bank' | 'council'>('overview');
  const [studentsPage, setStudentsPage] = useState<'roster' | 'operations'>('roster');
  const [studentsServerReady,setStudentsServerReady] = useState(false);
  const [classesServerReady,setClassesServerReady] = useState(false);
  const [resultsPage, setResultsPage] = useState<'list' | 'analytics'>('list');
  const [examSearch, setExamSearch] = useState('');
  const [examStatusFilter, setExamStatusFilter] = useState<TeacherExamStatusFilter>('all');

  // --- Mock Data & State ---
  const [exams, setExams] = useState<Exam[]>([]);
  // Pure presentation filtering; persisted exam IDs, states and query scopes are untouched.
  const visibleExams = filterTeacherExams(exams, examSearch, examStatusFilter);
  const workspaceCounts = summarizeTeacherExams(exams, Date.now());
  const [students, setStudents] = useState<StudentAccount[]>([]);
  const [classes, setClasses] = useState<StudentClass[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [resultsReady, setResultsReady] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [resultsNotice, setResultsNotice] = useState('');
  const [isResultsDeleteOpen, setIsResultsDeleteOpen] = useState(false);
  const [classReceiptExamId, setClassReceiptExamId] = useState<string | null>(null);
  const [classReceiptSessions, setClassReceiptSessions] = useState<ExamSession[]>([]);
  const [classReceiptSessionsLoading, setClassReceiptSessionsLoading] = useState(false);
  const [classReceiptSessionsError, setClassReceiptSessionsError] = useState('');
  const [activeSessions, setActiveSessions] = useState<ExamSession[]>([]);
  const [recoveryBusy,setRecoveryBusy]=useState(false);
  const [recoveryNotice,setRecoveryNotice]=useState('');
  const [recoveryPacket,setRecoveryPacket]=useState<{name:string;code:string;encrypted:string}|null>(null);
  const issueRecovery=async(session:ExamSession)=>{
    if(recoveryBusy||!sessionsServerReady)return;
    if(!window.confirm('Xác nhận học sinh đã thoát khỏi máy cũ. Cấp gói tiếp tục bài thi, giữ nguyên thời gian và bản nháp; không tạo lượt thi mới?'))return;
    setRecoveryBusy(true);setRecoveryNotice('');setRecoveryPacket(null);
    try{
      const scope=resolveTeacherAccessScope(currentUser,auth.currentUser?.uid);
      if(!isValidTeacherUid(session.teacherId)||!canAccessTeacherOwnedRecord(scope,session))throw Error('Không có quyền đối với phiên thi này.');
      const [e,st,ss,result]=await Promise.all([
        getDocFromServer(doc(db,'exams',session.examId)),getDocFromServer(doc(db,'students',session.studentId)),
        getDocFromServer(doc(db,'exam_sessions',session.id)),getDocsFromServer(query(collection(db,'results'),where('teacherId','==',session.teacherId),where('examId','==',session.examId),where('studentId','==',session.studentId))),
      ]);
      if(!e.exists()||!st.exists()||!ss.exists())throw Error('Thiếu dữ liệu phiên thi.');
      const exam={...e.data(),id:e.id} as Exam;
      const student={...st.data(),id:st.id} as StudentAccount;
      const live={...ss.data(),id:ss.id} as ExamSession;
      if(![exam,student,live].every(row=>canAccessTeacherOwnedRecord(scope,row)))throw Error('Dữ liệu không thuộc phạm vi quản lý.');
      const recovery=buildTeacherRecovery(exam,student,live,!result.empty);
      const packet=await encryptTeacherRecovery(recovery);
      setRecoveryPacket({...packet,name:recovery.student.name});
      setRecoveryNotice('Đã tạo gói khôi phục từ bản nháp máy chủ, có hiệu lực sử dụng trong 10 phút và không kéo dài thời gian thi.');
    }catch(error){setRecoveryNotice(error instanceof Error?error.message:'Không thể tạo gói khôi phục.');}
    finally{setRecoveryBusy(false);}
  };
  const downloadRecovery=()=>{
    if(!recoveryPacket)return;
    const url=URL.createObjectURL(new Blob([recoveryPacket.encrypted],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='khoi-phuc-bai-thi.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const [sessionsServerReady,setSessionsServerReady] = useState(false);
  const [sessionsError,setSessionsError] = useState('');
  const [monitorNow,setMonitorNow] = useState(Date.now());
  useEffect(() => {
    if (teacherTab !== 'monitoring') return;
    setMonitorNow(Date.now());
    const id = window.setInterval(() => setMonitorNow(Date.now()),10000);
    return () => window.clearInterval(id);
  },[teacherTab]);
  const restoredPublishedExamIds = useRef(new Set<string>());
  const [publicationError, setPublicationError] = useState('');
  const [publicationRetry, setPublicationRetry] = useState(0);
  const [gradingExamId, setGradingExamId] = useState<string | null>(null);
  const [reviewResultId, setReviewResultId] = useState<string | null>(null);

  useEffect(() => {
    if (appMode !== 'teacher') return;
    const accessScope = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    setExams([]);
    setStudents([]);
    setClasses([]);
    setStudentsServerReady(false);
    setClassesServerReady(false);
    setResults([]);
    setResultsReady(false);
    setResultsError('');
    setResultsNotice('');
    setIsResultsDeleteOpen(false);
    setClassReceiptExamId(null);
    setActiveSessions([]);
    setSessionsServerReady(false);
    setSessionsError('');
    if (accessScope.role === 'guest') {
      return;
    }

    let examsQuery: any = collection(db, 'exams');
    let studentsQuery: any = collection(db, 'students');
    let classesQuery: any = collection(db, 'classes');
    let resultsQuery: any = collection(db, 'results');
    let sessionsQuery: any = collection(db, 'exam_sessions');

    if (accessScope.role === 'teacher') {
      examsQuery = query(collection(db, 'exams'), where('teacherId', '==', accessScope.ownerUid));
      studentsQuery = query(collection(db, 'students'), where('teacherId', '==', accessScope.ownerUid));
      classesQuery = query(collection(db, 'classes'), where('teacherId', '==', accessScope.ownerUid));
      resultsQuery = query(collection(db, 'results'), where('teacherId', '==', accessScope.ownerUid));
      sessionsQuery = query(collection(db, 'exam_sessions'), where('teacherId', '==', accessScope.ownerUid));
    }

    const subscriptions: (() => void)[] = [];
    subscriptions.push(onSnapshot(examsQuery, { includeMetadataChanges: true }, (snapshot: any) => {
      if (snapshot.metadata.hasPendingWrites) return;
      setExams(filterTeacherOwnedRecords(accessScope,
        snapshot.docs.map((item: any) => ({ id: item.id, ...item.data() } as Exam))));
    }, () => setExams([])));

    if (teacherTab !== 'exams') {
      subscriptions.push(onSnapshot(studentsQuery, {includeMetadataChanges:true}, (snapshot: any) => {
        setStudents(filterTeacherOwnedRecords(accessScope,
          snapshot.docs.map((item: any) => ({ id: item.id, ...item.data() } as StudentAccount))));
        setStudentsServerReady(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      }, () => {setStudents([]);setStudentsServerReady(false);}));
      subscriptions.push(onSnapshot(classesQuery, {includeMetadataChanges:true}, (snapshot: any) => {
        setClasses(filterTeacherOwnedRecords(accessScope,
          snapshot.docs.map((item: any) => ({ id: item.id, ...item.data() } as StudentClass))));
        setClassesServerReady(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      }, () => {setClasses([]);setClassesServerReady(false);}));
    }

    if (teacherTab === 'results') {
      subscriptions.push(onSnapshot(resultsQuery, { includeMetadataChanges: true }, (snapshot: any) => {
        setResults(filterTeacherOwnedRecords(accessScope,
          snapshot.docs.map((item: any) => ({ ...item.data(), id: item.id } as ExamResult))));
        setResultsReady(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
        setResultsError('');
      }, () => {
        setResults([]);
        setResultsReady(false);
        setResultsError('Không thể tải kết quả thi. Hãy kiểm tra kết nối và quyền tài khoản giáo viên.');
      }));
    }

    let pendingSessions: ExamSession[] | null = null;
    let pendingSessionsReady = false;
    let sessionUpdateTimer: NodeJS.Timeout | null = null;

    if (teacherTab === 'monitoring') {
      subscriptions.push(onSnapshot(sessionsQuery, {includeMetadataChanges:true}, (snapshot: any) => {
        pendingSessionsReady = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
        pendingSessions = filterTeacherOwnedRecords(accessScope,
          snapshot.docs.map((item: any) => ({ id: item.id, ...item.data() } as ExamSession)));
        if (!sessionUpdateTimer) {
          sessionUpdateTimer = setTimeout(() => {
            if (pendingSessions) {
              setActiveSessions(pendingSessions);
              setSessionsServerReady(pendingSessionsReady);
              setSessionsError('');
            }
            sessionUpdateTimer = null;
          }, 2000);
        }
      }, () => {
        if (sessionUpdateTimer) clearTimeout(sessionUpdateTimer);
        sessionUpdateTimer = null;pendingSessions = null;
        setActiveSessions([]);setSessionsServerReady(false);setSessionsError('Không thể tải phiên thi. Kiểm tra kết nối và quyền tài khoản.');
      }));
    }

    return () => {
      subscriptions.forEach(unsubscribe => unsubscribe());
      if (sessionUpdateTimer) clearTimeout(sessionUpdateTimer);
    };
  }, [currentUser, appMode, teacherTab]);

  const classReceiptExam = exams.find(exam => exam.id === classReceiptExamId);
  useEffect(() => {
    setClassReceiptSessions([]);
    setClassReceiptSessionsError('');
    if (!classReceiptExamId) { setClassReceiptSessionsLoading(false); return; }
    const access = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    if (!classReceiptExam || !canAccessTeacherOwnedRecord(access, classReceiptExam)) return;
    if (!isValidTeacherUid(classReceiptExam.teacherId)) {
      setClassReceiptSessionsLoading(false);
      setClassReceiptSessionsError('Kỳ thi chưa có thông tin giáo viên để tra cứu giờ bắt đầu. Các ô thiếu thông tin sẽ để trống.');
      return;
    }
    let cancelled = false;
    setClassReceiptSessionsLoading(true);
    const sessionsQuery = query(collection(db, 'exam_sessions'), where('teacherId', '==', classReceiptExam.teacherId), where('examId', '==', classReceiptExamId));
    void getDocsFromServer(sessionsQuery).then(snapshot => {
      if (!cancelled) setClassReceiptSessions(filterTeacherOwnedRecords(access,
        snapshot.docs.map(item => ({ ...item.data(), id: item.id } as ExamSession))));
    }).catch(() => {
      if (!cancelled) setClassReceiptSessionsError('Chưa tải được giờ bắt đầu làm bài. Các ô thiếu thông tin sẽ để trống trong biên bản.');
    }).finally(() => { if (!cancelled) setClassReceiptSessionsLoading(false); });
    return () => { cancelled = true; };
  }, [classReceiptExamId, classReceiptExam?.teacherId, currentUser]);

  useEffect(() => {
    if (appMode !== 'teacher') return;
    const accessScope = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    if (accessScope.role === 'guest') return;

    for (const exam of exams) {
      if (exam.status !== 'published' || exam.teacherId !== accessScope.ownerUid ||
          restoredPublishedExamIds.current.has(exam.id)) continue;
      restoredPublishedExamIds.current.add(exam.id);
      // Repair both the notice and encrypted access, including partially published older exams.
      void synchronizeExamPublication(exam, exam, false).catch(error => {
        setPublicationError(describeExamAccessError(error, 'publish'));
        console.error('Không thể khôi phục lịch thi và đề thi bảo mật:', error);
      });
    }
  }, [appMode, currentUser, exams, publicationRetry]);

  // --- Teacher State ---
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [selectedExamIdForScan, setSelectedExamIdForScan] = useState<string>('');
  
  // --- Student State ---
  const [currentStudent, setCurrentStudent] = useState<StudentAccount | null>(() => {
    const saved = sessionStorage.getItem('currentStudent');
    return saved ? JSON.parse(saved) : null;
  });
  const [studentCodeInput, setStudentCodeInput] = useState('');
  const [examCodeInput, setExamCodeInput] = useState('');
  const [activeExam, setActiveExam] = useState<Exam | null>(() => {
    const saved = sessionStorage.getItem('activeExam');
    return saved ? JSON.parse(saved) : null;
  });
  const [examVersion, setExamVersion] = useState<string>(() => {
    const saved = sessionStorage.getItem('examVersion');
    return saved ? saved : 'Gốc';
  });
  const [studentAnswers, setStudentAnswers] = useState<Record<string, any>>({});
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
  const [examStatus, setExamStatus] = useState<'login' | 'waiting' | 'taking' | 'finished'>('login');
  const [studentScore, setStudentScore] = useState<{score: number, total: number} | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [publishedStudentExams, setPublishedStudentExams] = useState<PublicExamSchedule[]>([]);
  const [studentScheduleLoading, setStudentScheduleLoading] = useState(false);
  const [studentScheduleError, setStudentScheduleError] = useState('');
  const [scheduleNow, setScheduleNow] = useState(() => Date.now());
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [examToDelete, setExamToDelete] = useState<string | null>(null);
  const [resultToDelete, setResultToDelete] = useState<string | null>(null);
  const [historyToDeleteExamId, setHistoryToDeleteExamId] = useState<string | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [isStudentImportModalOpen, setIsStudentImportModalOpen] = useState(false);
  const [studentImportText, setStudentImportText] = useState('');
  const [selectedExamIdForResults, setSelectedExamIdForResults] = useState<string>('');
  const [selectedClassIdForResults, setSelectedClassIdForResults] = useState<string>('all');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [editingClass, setEditingClass] = useState<StudentClass | null>(null);
  const [classToDelete, setClassToDelete] = useState<string | null>(null);
  const [cheatEvents, setCheatEvents] = useState({ rightClicks: 0, tabChanges: 0, windowResizes: 0 });
  const [cheatWarning, setCheatWarning] = useState<string | null>(null);
  const [autoSubmitted, setAutoSubmitted] = useState(false);
  const [closingExamId, setClosingExamId] = useState<string | null>(null);
  const [receiptHtml, setReceiptHtml] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  const submissionRef = useRef(false);
  const startedAtRef = useRef('');

  useEffect(() => {
    if (appMode !== 'student' || examStatus !== 'login') return;

    setStudentScheduleLoading(true);
    setStudentScheduleError('');
    const publishedExamsQuery = query(collection(db, PUBLIC_EXAM_SCHEDULES_COLLECTION),
      where('status', '==', 'published'));

    const unsubscribe = onSnapshot(
      publishedExamsQuery,
      (snapshot: any) => {
        setPublishedStudentExams(snapshot.docs.map((examDoc: any) =>
          ({ id: examDoc.id, ...examDoc.data() } as PublicExamSchedule)));
        setStudentScheduleLoading(false);
      },
      (error) => {
        console.error('Error loading student exam schedule:', error);
        setPublishedStudentExams([]);
        setStudentScheduleError('Chưa thể tải lịch thi. Vui lòng kiểm tra kết nối và thử lại.');
        setStudentScheduleLoading(false);
      },
    );

    return unsubscribe;
  }, [appMode, examStatus]);

  useEffect(() => {
    if (appMode !== 'student' || examStatus !== 'login') return;
    setScheduleNow(Date.now());
    const timer = setInterval(() => setScheduleNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [appMode, examStatus]);

  const studentExamSchedule = buildStudentExamSchedule(publishedStudentExams, scheduleNow);

  // --- Teacher Functions ---
  const handleCreateExam = () => {
    const accessScope = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    if (accessScope.role === 'guest') return;
    setEditingExam({
      id: createSecureExamAccessCode(),
      title: 'Kỳ thi mới',
      examProfile: 'school',
      durationMinutes: 45,
      questions: [],
      status: 'draft',
      createdAt: new Date().toISOString(),
      startTime: new Date().toISOString().slice(0, 16),
      teacherId: accessScope.ownerUid,
      receiptSettings: { ...DEFAULT_EXAM_RECEIPT_SETTINGS, autoPrint: true },
    });
    setIsExamModalOpen(true);
  };

  // Reuse teacher-owned questions without changing source exams or writing a draft prematurely.
  const createDraftFromBank = (selected: readonly BankSelection[]) => {
    const access = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    if (access.role === 'guest' || !selected.length || selected.length > 100) return;
    const questions: Question[] = [];
    const visited = new Set<string>();
    for (const item of selected) {
      const key = JSON.stringify([item.examId, item.questionId]);
      if (visited.has(key)) continue;
      visited.add(key);
      const sourceExam = exams.find(exam => exam.id === item.examId);
      if (!sourceExam || !canAccessTeacherOwnedRecord(access, sourceExam)) return;
      const question = sourceExam.questions.find(q => q.id === item.questionId);
      if (!question) return;
      // Question/rubric subobjects are deep-cloned. A new ID prevents old result
      // answers from being associated with this entirely new draft exam.
      const copy = JSON.parse(JSON.stringify(question)) as Question;
      copy.id = crypto.randomUUID();
      if (copy.rubric) copy.rubric = copy.rubric.map(entry => ({ ...entry, id: crypto.randomUUID() }));
      questions.push(copy);
    }
    if (!questions.length) return;
    setEditingExam({
      id: createSecureExamAccessCode(),
      title: 'Đề tổng hợp từ ngân hàng câu hỏi',
      examProfile: 'school',
      durationMinutes: 45,
      questions,
      status: 'draft',
      createdAt: new Date().toISOString(),
      startTime: new Date().toISOString().slice(0, 16),
      teacherId: access.ownerUid,
      receiptSettings: { ...DEFAULT_EXAM_RECEIPT_SETTINGS, autoPrint: true },
    });
    setExamPage('list');
    setIsExamModalOpen(true);
  };

  const openExamFromWorkspace = (examId: string) => {
    setExamSearch(examId);
    setExamStatusFilter('all');
    setExamPage('list');
    setTeacherTab('exams');
  };

  const createExamOnDate = (dateKey: string) => {
    handleCreateExam();
    setEditingExam(previous => previous ? { ...previous, startTime: dateKey + 'T08:00' } : previous);
  };

  const saveOperationsPlan = async (id: string, plan: ExamOperationsPlan) => {
    const access = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    const source = exams.find(exam => exam.id === id);
    if (!source || !canAccessTeacherOwnedRecord(access, source) || source.status !== 'draft' || !source.teacherId || !studentsServerReady || !classesServerReady) {
      throw new Error('Chỉ lưu kế hoạch cho kỳ thi nháp thuộc quyền quản lý và khi dữ liệu lớp đã đồng bộ.');
    }
    const owner = source.teacherId;
    const [studentsSnapshot, classesSnapshot] = await Promise.all([
      getDocsFromServer(query(collection(db, 'students'), where('teacherId','==',owner))),
      getDocsFromServer(query(collection(db, 'classes'), where('teacherId','==',owner))),
    ]);
    const freshStudents = studentsSnapshot.docs.map(item => ({...item.data(),id:item.id} as StudentAccount));
    const freshClasses = classesSnapshot.docs.map(item => ({...item.data(),id:item.id} as StudentClass));
    const selectedClassIds = [...new Set(plan.selectedClassIds)].filter(classId => freshClasses.some(c => c.id === classId && c.teacherId === owner));
    const rooms = makeRooms(eligibleRoster(freshStudents,freshClasses,owner,selectedClassIds),plan.capacity);
    if (JSON.stringify(rooms) !== JSON.stringify(plan.rooms) || selectedClassIds.length !== plan.selectedClassIds.length) throw new Error('Danh sách lớp đã thay đổi. Kiểm tra lại kế hoạch trước khi lưu.');
    await runTransaction(db, async transaction => {
      const examRef = doc(db,'exams',id);
      const snapshot = await transaction.get(examRef);
      if (!snapshot.exists()) throw new Error('Kỳ thi không còn tồn tại.');
      const fresh = {...snapshot.data(),id:snapshot.id} as Exam;
      const currentAccess = resolveTeacherAccessScope(currentUser,auth.currentUser?.uid);
      if (fresh.status !== 'draft' || fresh.teacherId !== owner || !canAccessTeacherOwnedRecord(currentAccess,fresh) ||
          currentAccess.ownerUid !== access.ownerUid || currentAccess.role !== access.role) throw new Error('Quyền truy cập hoặc trạng thái kỳ thi đã thay đổi.');
      if (JSON.stringify(fresh.questions.map(q=>q.id)) !== JSON.stringify(source.questions.map(q=>q.id))) throw new Error('Danh sách câu hỏi đã thay đổi; tải lại ma trận.');
      const levels = Object.fromEntries(fresh.questions.flatMap(q => {
        const level = normalizeLevel(plan.levels[q.id]);
        return level ? [[q.id,level]] : [];
      }));
      transaction.update(examRef,{operationsPlan:{version:1,selectedClassIds,capacity:plan.capacity,rooms,levels,updatedAt:new Date().toISOString()}});
    });
  };

  const handleExportExcel = () => {
    const examToExport = exams.find(e => e.id === (selectedExamIdForResults || exams[0]?.id));
    if (!examToExport) return;

    let examResults = results.filter(r => r.examId === examToExport.id);
    if (selectedClassIdForResults !== 'all') {
      examResults = examResults.filter(r => {
        const student = students.find(s => s.id === r.studentId);
        return getReceiptStudentClassId(exams.find(exam => exam.id === r.examId) || {}, student || { id: r.studentId }, r) === selectedClassIdForResults;
      });
    }
    
    // Deduplicate by studentId, keeping the latest submission
    const latestResultsMap = new Map<string, ExamResult>();
    examResults.forEach(r => {
      const existing = latestResultsMap.get(r.studentId);
      if (!existing || new Date(r.submittedAt).getTime() > new Date(existing.submittedAt).getTime()) {
        latestResultsMap.set(r.studentId, r);
      }
    });
    examResults = Array.from(latestResultsMap.values());

    // Sort alphabetically by student first name (last word)
    examResults.sort((a, b) => {
      const studentA = students.find(s => s.id === a.studentId)?.name || '';
      const studentB = students.find(s => s.id === b.studentId)?.name || '';
      
      const getFirstName = (fullName: string) => {
        const parts = fullName.trim().split(' ');
        return parts[parts.length - 1];
      };

      const firstNameA = getFirstName(studentA);
      const firstNameB = getFirstName(studentB);

      const compare = firstNameA.localeCompare(firstNameB, 'vi');
      if (compare !== 0) return compare;
      return studentA.localeCompare(studentB, 'vi');
    });

    const data = examResults.map((result, index) => {
      const student = students.find(s => s.id === result.studentId);
      const studentClass = classes.find(c => c.id === getReceiptStudentClassId(examToExport, student || { id: result.studentId }, result));
      const pendingTeacherGrade = getExamReceiptSettings(examToExport).autoPrint && !result.teacherGradedAt && !examUsesWeightedScoring(examToExport);
      const weightedSummary = examUsesWeightedScoring(examToExport) ? summarizeExamScore(examToExport, result, receiptQuestionIsCorrect) : null;
      const percentage = Math.round((result.score / result.totalQuestions) * 100);
      const calculatedScore = Math.round((result.score / result.totalQuestions) * 100) / 10;
      const rowData: any = {
        'STT': index + 1,
        'Họ tên': student?.name || 'Unknown',
        'Lớp': studentClass?.name || examToExport.classNames?.[getReceiptStudentClassId(examToExport, student || { id: result.studentId }, result) || ''] || 'Unknown',
        'Điểm': pendingTeacherGrade ? 'Chờ máy giáo viên chấm' : weightedSummary ? (weightedSummary.complete ? weightedSummary.score10 : `Chờ chấm ${weightedSummary.pendingManual} câu`) : calculatedScore,
        'Tỉ lệ %': pendingTeacherGrade ? '' : weightedSummary ? (weightedSummary.complete && weightedSummary.max ? `${Math.round(weightedSummary.earned / weightedSummary.max * 100)}%` : '') : `${percentage}%`,
        'Mã đề': result.examVersion || 'Gốc',
      };
      if (weightedSummary) {
        rowData['Điểm trắc nghiệm'] = `${formatPoints(weightedSummary.objectiveEarned)}/${formatPoints(weightedSummary.objectiveMax)}`;
        rowData['Điểm tự luận/thực hành'] = weightedSummary.manualCount ? `${formatPoints(weightedSummary.manualEarned)}/${formatPoints(weightedSummary.manualMax)}${weightedSummary.complete ? '' : ' (chưa chấm xong)'}` : '';
      }

      examToExport.questions.forEach((q, qIndex) => {
        const submittedQuestion = versionQuestions(examToExport, result.examVersion).find(item => item.id === q.id) || q;
        const answer = receiptAnswerText(submittedQuestion, result.answers?.[q.id]);
        const grade = canTeacherGradeQuestion(q) ? result.manualGrades?.[q.id] : undefined;
        rowData[`Q${qIndex + 1}`] = `${answer}${grade ? ` [${formatPoints(grade.points)}đ${grade.comment ? ` – ${grade.comment}` : ''}]` : isManualQuestion(q) ? ' [chờ chấm]' : ''}`;
      });

      rowData['Thời gian nộp bài'] = new Date(result.submittedAt).toLocaleString('vi-VN');
      
      let cheatStr = 'Không có';
      if (result.cheatEvents) {
        const parts = [];
        if (result.cheatEvents.rightClicks > 0) parts.push(`Chuột phải: ${result.cheatEvents.rightClicks}`);
        if (result.cheatEvents.tabChanges > 0) parts.push(`Đổi tab: ${result.cheatEvents.tabChanges}`);
        if (result.cheatEvents.windowResizes > 0) parts.push(`Đổi kích thước: ${result.cheatEvents.windowResizes}`);
        if (parts.length > 0) cheatStr = parts.join(', ');
      }
      rowData['Chống gian lận'] = cheatStr;
      rowData['Học sinh ký nộp bài'] = '';

      return rowData;
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Kết quả thi");
    XLSX.writeFile(workbook, `Ket_qua_thi_${examToExport.title.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`);
  };

  // Latest submission per student for one exam, honouring the class filter (same as the results table).
  const latestExamResults = (examId: string): ExamResult[] => {
    const latest = new Map<string, ExamResult>();
    results
      .filter(r => r.examId === examId)
      .filter(r => {
        if (selectedClassIdForResults === 'all') return true;
        const student = students.find(s => s.id === r.studentId);
        return getReceiptStudentClassId(exams.find(exam => exam.id === r.examId) || {}, student || { id: r.studentId }, r) === selectedClassIdForResults;
      })
      .forEach(r => {
        const existing = latest.get(r.studentId);
        if (!existing || new Date(r.submittedAt).getTime() > new Date(existing.submittedAt).getTime()) latest.set(r.studentId, r);
      });
    const lastName = (id: string) => (students.find(s => s.id === id)?.name || '').trim().split(' ').pop() || '';
    return [...latest.values()].sort((a, b) => lastName(a.studentId).localeCompare(lastName(b.studentId), 'vi') ||
      (students.find(s => s.id === a.studentId)?.name || '').localeCompare(students.find(s => s.id === b.studentId)?.name || '', 'vi'));
  };

  const handleDeleteResult = (resultId: string) => {
    setResultToDelete(resultId);
  };

  const handleDeleteResults = async (ids: string[], onProgress: (deleted: number, total: number) => void) => {
    const access = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
    const allowedIds = new Set(filterTeacherOwnedRecords(access, results).map(result => result.id));
    if (!resultsReady || access.role === 'guest' || !ids.length || ids.some(id => !allowedIds.has(id))) {
      throw new Error('Danh sách kết quả hoặc tài khoản đã thay đổi. Vui lòng tải lại danh sách trước khi xoá.');
    }
    setResultsNotice('');
    const deleted = await deleteExamResultBatches(ids, async batchIds => {
      const currentAccess = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
      if (currentAccess.role !== access.role || currentAccess.ownerUid !== access.ownerUid) {
        throw new Error('Tài khoản đã thay đổi. Vui lòng đăng nhập lại.');
      }
      const batch = writeBatch(db);
      for (const id of batchIds) batch.delete(doc(db, 'results', id));
      await batch.commit();
    }, onProgress);
    setReviewResultId(null);
    setGradingExamId(null);
    setResultsNotice(`Đã xoá ${deleted} lượt nộp trong phạm vi đã xác nhận.`);
  };

  const handleClearMonitoringHistory = async () => {
    if (!historyToDeleteExamId) return;

    try {
      const sessionsToDelete = activeSessions.filter(s => s.examId === historyToDeleteExamId);
      await Promise.all(sessionsToDelete.map(session => deleteDoc(doc(db, 'exam_sessions', session.id))));
      setHistoryToDeleteExamId(null);
    } catch (error) {
      console.error("Error clearing monitoring history:", error);
    }
  };

  const handleSaveExam = async () => {
    if (editingExam) {
      try {
        const accessScope = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
        if (!canAccessTeacherOwnedRecord(accessScope, editingExam)) {
          throw new Error('Bạn không có quyền thay đổi kỳ thi của giáo viên khác.');
        }
        const previousExam = exams.find(exam => exam.id === editingExam.id) || editingExam;
        const normalized = { ...editingExam, questions: editingExam.questions.map(q => {
          if (q.type !== 'practical') return q;
          const parts = readPracticalPrompt(q.text).parts;
          if (!parts.length) { const { practicalParts: _removed, ...rest } = q; return rest; }
          return { ...q, practicalParts: parts.map(part => q.practicalParts?.find(config => config.id === part.id) || { id: part.id, mode: q.practicalMode || 'file', acceptedFiles: q.acceptedFiles || 'any' }) };
        }) };
        const examToSave = synchronizeExamVersions(normalized, previousExam);
        await synchronizeExamPublication(examToSave, previousExam);
        setIsExamModalOpen(false);
        setEditingExam(null);
      } catch (error) {
        console.error("Error saving exam:", error);
        alert(describeExamAccessError(error, 'publish'));
      }
    }
  };

  const handleAddQuestion = () => {
    if (editingExam) {
      setEditingExam({
        ...editingExam,
        questions: [
          ...editingExam.questions,
          {
            id: Math.random().toString(36).substr(2, 9),
            text: 'Câu hỏi mới',
            options: ['Đáp án A', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
            correctAnswer: 0,
            type: 'multiple_choice'
          }
        ]
      });
    }
  };

  const handleAddTrueFalseQuestion = () => {
    if (editingExam) {
      setEditingExam({
        ...editingExam,
        questions: [
          ...editingExam.questions,
          {
            id: Math.random().toString(36).substr(2, 9),
            text: 'Câu hỏi Đúng/Sai mới',
            options: ['Đúng', 'Sai'],
            correctAnswer: 0,
            type: 'multiple_choice'
          }
        ]
      });
    }
  };

  const handleAddShortAnswerQuestion = () => {
    if (editingExam) {
      setEditingExam({
        ...editingExam,
        questions: [
          ...editingExam.questions,
          {
            id: Math.random().toString(36).substr(2, 9),
            text: 'Câu hỏi trả lời ngắn mới',
            options: [],
            correctAnswer: 0,
            type: 'short_answer',
            correctTextAnswer: ''
          }
        ]
      });
    }
  };

  const handleAddMatchingQuestion = () => {
    if (editingExam) {
      setEditingExam({
        ...editingExam,
        questions: [
          ...editingExam.questions,
          {
            id: Math.random().toString(36).substr(2, 9),
            text: 'Câu hỏi ghép nối mới',
            options: [],
            correctAnswer: 0,
            type: 'matching',
            matchingPairs: [
              { id: Math.random().toString(36).substr(2, 9), left: 'Vế trái 1', right: 'Vế phải 1' },
              { id: Math.random().toString(36).substr(2, 9), left: 'Vế trái 2', right: 'Vế phải 2' },
              { id: Math.random().toString(36).substr(2, 9), left: 'Vế trái 3', right: 'Vế phải 3' }
            ]
          }
        ]
      });
    }
  };

  const handleAddEssayQuestion = () => {
    if (!editingExam) return;
    setEditingExam({
      ...editingExam,
      questions: [...editingExam.questions, {
        id: Math.random().toString(36).substr(2, 9),
        text: 'Câu hỏi tự luận mới',
        options: [],
        correctAnswer: -1,
        type: 'essay',
        sampleAnswer: '',
        rubric: [newRubricItem('Ý 1: ', 0.5), newRubricItem('Ý 2: ', 0.5)],
      }],
    });
  };

  const handleAddPracticalQuestion = () => {
    if (!editingExam) return;
    setEditingExam({
      ...editingExam,
      questions: [...editingExam.questions, {
        id: Math.random().toString(36).substr(2, 9),
        text: 'Bài thực hành: mô tả nhiệm vụ học sinh cần làm trên máy tính',
        options: [],
        correctAnswer: -1,
        type: 'practical',
        practicalMode: 'file',
        acceptedFiles: 'word',
        rubric: [
          newRubricItem('Hoàn thành đúng nội dung yêu cầu', 1),
          newRubricItem('Trình bày đúng định dạng (chữ đậm, căn giữa…)', 1),
          newRubricItem('Lưu tệp đúng tên, đúng vị trí', 0.5),
        ],
      }],
    });
  };

  const handleUpdateRubric = (qId: string, change: (rubric: RubricItem[]) => RubricItem[]) => {
    setEditingExam(previous => previous ? {
      ...previous,
      questions: previous.questions.map(q => q.id === qId ? { ...q, rubric: change(q.rubric || []) } : q),
    } : previous);
  };

  const updatePractical = (qId: string, change: (q: Question) => Question) => {
    setEditingExam(previous => previous ? {
      ...previous,
      questions: previous.questions.map(q => q.id === qId && q.type === 'practical' ? change(q) : q),
    } : previous);
  };

  const removePracticalPart = (qId: string, id: string) => {
    if (!window.confirm('Xóa nội dung ý này? Tiêu chí của ý chuyển về tiêu chí chung; tổng điểm không đổi.')) return;
    updatePractical(qId, q => {
      const { main, parts } = readPracticalPrompt(q.text);
      const index = parts.findIndex(part => part.id === id);
      if (index < 0) return q;
      return { ...q, text: writePracticalPrompt(main, parts.filter(part => part.id !== id)), practicalParts: (q.practicalParts || []).filter(part => part.id !== id),
        rubric: (q.rubric || []).map(item => {
          const assigned = partIndex(item.text);
          return assigned < index || assigned >= parts.length ? item : { ...item, text: partCriterion(item.text, assigned === index ? -1 : assigned - 1) };
        }) };
    });
  };

  const handleUpdateQuestion = (qId: string, field: string, value: any, optionIndex?: number, matchingSide?: 'left' | 'right') => {
    if (editingExam) {
      setEditingExam({
        ...editingExam,
        questions: editingExam.questions.map(q => {
          if (q.id === qId) {
            if (field === 'options' && optionIndex !== undefined) {
              const newOptions = [...q.options];
              newOptions[optionIndex] = value;
              return { ...q, options: newOptions };
            }
            if (field === 'matchingPairs' && optionIndex !== undefined && matchingSide) {
              const newPairs = [...(q.matchingPairs || [])];
              newPairs[optionIndex] = { ...newPairs[optionIndex], [matchingSide]: value };
              return { ...q, matchingPairs: newPairs };
            }
            if (field === 'addMatchingPair') {
              const newPairs = [...(q.matchingPairs || []), { id: Math.random().toString(36).substr(2, 9), left: 'Vế trái mới', right: 'Vế phải mới' }];
              return { ...q, matchingPairs: newPairs };
            }
            if (field === 'removeMatchingPair' && optionIndex !== undefined) {
              const newPairs = [...(q.matchingPairs || [])];
              newPairs.splice(optionIndex, 1);
              return { ...q, matchingPairs: newPairs };
            }
            return { ...q, [field]: value };
          }
          return q;
        })
      });
    }
  };

  const handleDeleteQuestion = (qId: string) => {
    if (editingExam) {
      setEditingExam({
        ...editingExam,
        questions: editingExam.questions.filter(q => q.id !== qId)
      });
    }
  };

  const handleImportQuestions = () => {
    if (!importText.trim() || !editingExam) return;

    const newQuestions: Question[] = [];
    
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = importText;

    const stripPrefix = (html: string, regex: RegExp) => {
        const temp = document.createElement('div');
        temp.innerHTML = html;
        const walk = (node: Node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                if (regex.test(node.textContent || '')) {
                    node.textContent = (node.textContent || '').replace(regex, '');
                    return true;
                }
            } else {
                for (let i = 0; i < node.childNodes.length; i++) {
                    if (walk(node.childNodes[i])) return true;
                }
            }
            return false;
        };
        walk(temp);
        return temp.innerHTML.trim();
    };

    const tables = tempDiv.querySelectorAll('table');
    if (tables.length > 0) {
        tables.forEach(table => {
            const rows = table.querySelectorAll('tr');
            rows.forEach(row => {
                const cells = row.querySelectorAll('td, th');
                if (cells.length >= 3) {
                    let qText = stripPrefix(cells[0].innerHTML, /^\s*(Câu|Bài|Question)\s*\d+([:.]\s*|\s*)/i);
                    
                    const lastCellText = cells[cells.length - 1].textContent?.toUpperCase().trim() || '';
                    const isLastCellAnswer = /^[A-D]$/.test(lastCellText);
                    
                    const numOptions = isLastCellAnswer ? cells.length - 2 : cells.length - 1;
                    
                    if (numOptions >= 2) {
                        const options = [];
                        for (let i = 1; i <= numOptions; i++) {
                            options.push(stripPrefix(cells[i].innerHTML, /^\s*[A-D][.:]\s*/i));
                        }
                        
                        let correctAnswer = 0;
                        if (isLastCellAnswer) {
                            if (lastCellText === 'A') correctAnswer = 0;
                            if (lastCellText === 'B') correctAnswer = 1;
                            if (lastCellText === 'C') correctAnswer = 2;
                            if (lastCellText === 'D') correctAnswer = 3;
                        }
                        
                        newQuestions.push({
                          id: Math.random().toString(36).substr(2, 9),
                          text: qText,
                          options,
                          correctAnswer: correctAnswer < options.length ? correctAnswer : 0,
                          type: 'multiple_choice'
                        });
                    } else if (cells.length === 2) {
                        // Short answer format: Question | Answer
                        newQuestions.push({
                          id: Math.random().toString(36).substr(2, 9),
                          text: qText,
                          options: [],
                          correctAnswer: 0,
                          type: 'short_answer',
                          correctTextAnswer: cells[1].textContent?.trim() || ''
                        });
                    }
                }
            });
        });
    } else {
        let tempQText = '';
        let tempOptions: string[] = [];
        let tempCorrectAnswer = 0;
        let tempCorrectTextAnswer = '';
        let tempIsShortAnswer = false;
        
        const saveCurrentQuestion = () => {
            const validOptions = tempOptions.filter(opt => opt !== undefined);
            if (tempQText && (validOptions.length >= 2 || tempIsShortAnswer)) {
                newQuestions.push({
                    id: Math.random().toString(36).substr(2, 9),
                    text: tempQText,
                    options: validOptions,
                    correctAnswer: tempCorrectAnswer < validOptions.length ? tempCorrectAnswer : 0,
                    type: tempIsShortAnswer ? 'short_answer' : 'multiple_choice',
                    correctTextAnswer: tempCorrectTextAnswer
                });
            }
            tempQText = '';
            tempOptions = [];
            tempCorrectAnswer = 0;
            tempCorrectTextAnswer = '';
            tempIsShortAnswer = false;
        };

        const processHtmlNode = (html: string, text: string) => {
            if (/^\s*(Câu|Bài|Question)\s*\d+([:.]|\s)/i.test(text)) {
                saveCurrentQuestion();
                tempQText = stripPrefix(html, /^\s*(Câu|Bài|Question)\s*\d+([:.]\s*|\s*)/i);
            } else if (/^\s*[A-D][.:]\s*/i.test(text)) {
                const optionChar = text.match(/^\s*([A-D])/i)?.[1]?.toUpperCase();
                const optionIndex = optionChar === 'A' ? 0 : optionChar === 'B' ? 1 : optionChar === 'C' ? 2 : 3;
                
                const isBold = html.includes('<strong') || html.includes('<b') || text.includes('[[BOLD]]');
                
                tempOptions[optionIndex] = stripPrefix(html, /^\s*[A-D][.:]\s*/i);
                
                if (isBold) {
                    tempCorrectAnswer = optionIndex;
                }
            } else if (/^\s*(Đáp án|Correct|Answer)([:.]|\s)\s*[A-D]/i.test(text)) {
                const ansChar = text.match(/^\s*(Đáp án|Correct|Answer)([:.]|\s)\s*([A-D])/i)?.[3]?.toUpperCase();
                if (ansChar === 'A') tempCorrectAnswer = 0;
                if (ansChar === 'B') tempCorrectAnswer = 1;
                if (ansChar === 'C') tempCorrectAnswer = 2;
                if (ansChar === 'D') tempCorrectAnswer = 3;
            } else if (/^\s*(Đáp án|Correct|Answer)([:.]|\s)/i.test(text) && !/^\s*(Đáp án|Correct|Answer)([:.]|\s)\s*[A-D]/i.test(text)) {
                // Short answer format: Đáp án: [Nội dung]
                tempIsShortAnswer = true;
                tempCorrectTextAnswer = stripPrefix(html, /^\s*(Đáp án|Correct|Answer)([:.]\s*|\s*)/i);
            } else {
                if (tempOptions.length === 4 && !/^\s*(Đáp án|Correct|Answer)([:.]|\s)/i.test(text)) {
                    tempOptions[3] += '<br>' + html;
                } else if (tempOptions.length === 3) {
                    tempOptions[2] += '<br>' + html;
                } else if (tempOptions.length === 2) {
                    tempOptions[1] += '<br>' + html;
                } else if (tempOptions.length === 1) {
                    tempOptions[0] += '<br>' + html;
                } else if (tempIsShortAnswer) {
                    tempCorrectTextAnswer += '<br>' + html;
                } else if (tempQText) {
                    tempQText += '<br>' + html;
                }
            }
        };

        const htmlBlocks = tempDiv.innerHTML.split(/<p[^>]*>|<\/p>|<div[^>]*>|<\/div>|<li[^>]*>|<\/li>|<h[1-6][^>]*>|<\/h[1-6]>|<br\s*\/?>|\n/i);
        htmlBlocks.forEach(html => {
            const tempSpan = document.createElement('span');
            tempSpan.innerHTML = html;
            const text = tempSpan.textContent?.trim() || '';
            if (!text && !html.includes('<img') && !html.includes('<iframe')) return;
            processHtmlNode(html, text);
        });
        
        saveCurrentQuestion();
    }

    if (newQuestions.length > 0) {
      setEditingExam({
        ...editingExam,
        questions: [...editingExam.questions, ...newQuestions]
      });
      setIsImportModalOpen(false);
      setImportText('');
    } else {
      alert('Không tìm thấy câu hỏi nào hợp lệ. Vui lòng kiểm tra lại định dạng.');
    }
  };

  // Close first so student drafts are frozen on the server, then collect their last saved answers.
  // Retrying is safe: a received result is never overwritten.
  const finalizeClosedExamSessions = async (exam: Exam): Promise<{ finished: number; missing: number }> => {
    const [sessionSnapshot, resultSnapshot] = await Promise.all([
      getDocsFromServer(query(collection(db, 'exam_sessions'), where('teacherId', '==', exam.teacherId))),
      getDocsFromServer(query(collection(db, 'results'), where('teacherId', '==', exam.teacherId))),
    ]);
    const sessions = sessionSnapshot.docs.map(item => ({ ...item.data(), id: item.id } as ExamSession))
      .filter(item => item.examId === exam.id && item.teacherId === exam.teacherId && item.status === 'taking');
    const existingIds = new Set(resultSnapshot.docs.map(item => item.id));
    const missing = sessions.filter(session => !existingIds.has(session.id) && !session.draftAnswers).length;
    const recoverable = sessions.filter(session => existingIds.has(session.id) || Boolean(session.draftAnswers));
    let finished = 0;
    for (let offset = 0; offset < recoverable.length; offset += 200) {
      const batch = writeBatch(db);
      let createdInBatch = 0;
      for (const session of recoverable.slice(offset, offset + 200)) {
        const at = new Date().toISOString();
        if (!existingIds.has(session.id)) {
          batch.set(doc(db, 'results', session.id), buildClosedExamResult(exam, session, at));
          createdInBatch += 1;
        }
        batch.update(doc(db, 'exam_sessions', session.id), { status: 'submitted', lastActive: at });
      }
      await batch.commit();
      finished += createdInBatch;
    }
    return { finished, missing };
  };

  const toggleExamStatus = async (examId: string) => {
    const exam = exams.find(e => e.id === examId);
    if (!exam || closingExamId) return;
    const isClosing = exam.status === 'published';
    if (!isClosing && exam.status === 'draft') {
      const issues = assessExamReadiness(exam);
      const blockers = issues.filter(issue => issue.level === 'blocker');
      if (blockers.length) {
        window.alert('Chưa thể mở kỳ thi. Cần xử lý:\n' + blockers.map(issue => '• ' + issue.message).join('\n'));
        setEditingExam(exam);
        setIsExamModalOpen(true);
        return;
      }
      const warnings = issues.filter(issue => issue.level === 'warning');
      if (warnings.length && !window.confirm('Kỳ thi có cảnh báo cần kiểm tra:\n' + warnings.map(issue => '• ' + issue.message).join('\n') + '\nVẫn mở thi?')) return;
    }
    if (isClosing && !window.confirm('Đóng kỳ thi ngay? Học sinh đang làm sẽ bị khóa bài. Hệ thống thu bản lưu gần nhất và tự chấm trắc nghiệm; tự luận/thực hành vẫn do giáo viên chấm.')) return;
    setClosingExamId(examId);
    try {
      const nextExam: Exam = { ...exam, status: isClosing ? 'closed' : 'published' };
      await synchronizeExamPublication(nextExam, exam);
      if (isClosing) {
        try {
          const { finished, missing } = await finalizeClosedExamSessions(exam);
          alert(`Kỳ thi đã đóng. Đã tự thu ${finished} bài chưa nộp từ bản lưu gần nhất. ${missing ? `Có ${missing} phiên cũ không có bản lưu; chưa thể chấm, cần kiểm tra riêng. ` : ''}Xem ở Tổng hợp kết quả; tự luận/thực hành chờ chấm.`);
        } catch (error) {
          console.error('Không thể tổng hợp toàn bộ phiên đang làm:', error);
          alert('Kỳ thi đã đóng và học sinh không thể tiếp tục. Tổng hợp bài chưa nộp bị gián đoạn. Nhấn “Thu bài còn dang dở” để thử lại; kết quả đã nhận không bị thay đổi.');
        }
      }
    } catch (error) {
      console.error('Error updating exam status:', error);
      alert(describeExamAccessError(error, 'publish'));
    } finally {
      setClosingExamId(null);
    }
  };

  const handleShuffleExam = async (examId: string) => {
    const exam = exams.find(e => e.id === examId);
    if (!exam) return;

    try {
      if (exam.isShuffled) {
        // Turn off shuffle
        const nextExam = { ...exam, isShuffled: false, shuffledVersions: [], versionCodes: [] };
        await synchronizeExamPublication(nextExam, exam);
        alert('Đã tắt chế độ tự động trộn đề.');
      } else {
        // Turn on shuffle and generate 5 versions
        const versions = [];
        const versionCodes = [];
        for (let i = 0; i < 5; i++) {
          let code = createSecureExamAccessCode(10);
          while (code === exam.id || versionCodes.includes(code)) code = createSecureExamAccessCode(10);
          versionCodes.push(code);
          // Objective questions are shuffled; essay and practical tasks stay at the end in the teacher's order.
          const objectiveQuestions = exam.questions.filter(q => !isManualQuestion(q));
          const manualQuestions = exam.questions.filter(q => isManualQuestion(q));
          const shuffledQuestions = [...[...objectiveQuestions].sort(() => Math.random() - 0.5), ...manualQuestions].map(q => {
            if (isManualQuestion(q)) return q;
            const optionsWithIndex = q.options.map((opt, index) => ({ text: opt, isCorrect: index === q.correctAnswer }));
            const shuffledOptions = optionsWithIndex.sort(() => Math.random() - 0.5);
            const newCorrectAnswerIndex = shuffledOptions.findIndex(opt => opt.isCorrect);
            return {
              ...q,
              options: shuffledOptions.map(opt => opt.text),
              correctAnswer: newCorrectAnswerIndex
            };
          });
          versions.push({ code, questions: shuffledQuestions });
        }
        const nextExam = { ...exam, isShuffled: true, shuffledVersions: versions, versionCodes };
        await synchronizeExamPublication(nextExam, exam);
        alert(`Đã tạo 5 mã đề: ${versions.map(v => v.code).join(', ')}`);
      }
    } catch (error) {
      console.error("Error updating shuffle status:", error);
      alert(describeExamAccessError(error, 'publish'));
    }
  };

  const handleExportAnswers = (examId: string) => {
    const exam = exams.find(e => e.id === examId);
    if (!exam) return;

    let htmlContent = `
      <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
      <head>
        <meta charset='utf-8'>
        <title>Đáp án kỳ thi</title>
        <style>
          body { font-family: 'Times New Roman', serif; font-size: 14pt; }
          h1 { font-size: 16pt; text-align: center; text-transform: uppercase; margin-bottom: 20px; }
          h2 { font-size: 14pt; font-weight: bold; margin-top: 20px; text-decoration: underline; }
          p { margin: 5px 0; }
        </style>
      </head>
      <body>
        <h1>ĐÁP ÁN KỲ THI: ${exam.title}</h1>
    `;

    const formatQuestionAnswer = (q: Question, index: number) => {
      let ans = `<b>Câu ${index + 1}:</b> `;
      if (isManualQuestion(q)) {
        const guide = (q.rubric || []).map(item => `${item.text} (${formatPoints(item.points)}đ)`).join('; ');
        ans += `${q.type === 'essay' ? 'Tự luận' : 'Thực hành'} – ${formatPoints(questionMaxPoints(q))} điểm. ${guide}`;
        if (q.sampleAnswer) ans += `<br/><i>Gợi ý đáp án:</i> ${q.sampleAnswer}`;
        return `<p>${ans}</p>`;
      }
      if (q.type === 'short_answer') {
        ans += q.correctTextAnswer || '';
      } else if (q.type === 'matching') {
        ans += (q.matchingPairs || []).map(p => `${p.left} - ${p.right}`).join(' | ');
      } else {
        ans += String.fromCharCode(65 + q.correctAnswer);
      }
      return `<p>${ans}</p>`;
    };

    htmlContent += `<h2>MÃ ĐỀ: GỐC</h2>`;
    exam.questions.forEach((q, i) => {
      htmlContent += formatQuestionAnswer(q, i);
    });

    if (exam.isShuffled && exam.shuffledVersions) {
      exam.shuffledVersions.forEach(v => {
        htmlContent += `<h2>MÃ ĐỀ: ${v.code}</h2>`;
        v.questions.forEach((q, i) => {
          htmlContent += formatQuestionAnswer(q, i);
        });
      });
    }

    htmlContent += `</body></html>`;

    // \ufeff is the BOM (Byte Order Mark) to ensure Word reads it as UTF-8 correctly
    const blob = new Blob(['\ufeff', htmlContent], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Dap_an_${exam.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.doc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleAddStudent = async () => {
    if (!selectedClassId) {
      alert('Vui lòng chọn lớp trước khi thêm học sinh.');
      return;
    }
    const newCode = Math.floor(100000 + Math.random() * 900000).toString();
    const newStudent = {
      id: Math.random().toString(36).substr(2, 9),
      code: newCode,
      name: 'Học sinh mới',
      classId: selectedClassId,
      teacherId: resolveTeacherAccessScope(currentUser, auth.currentUser?.uid).ownerUid,
    };
    try {
      await setDoc(doc(db, 'students', newStudent.id), newStudent);
    } catch (error) {
      console.error("Error adding student:", error);
    }
  };

  const handleImportStudents = async () => {
    if (!studentImportText.trim() || !selectedClassId) return;

    const names = studentImportText.split('\n').map(formatStudentName).filter(n => n);
    const newStudents = names.map(name => ({
      id: Math.random().toString(36).substr(2, 9),
      code: Math.floor(100000 + Math.random() * 900000).toString(),
      name: name,
      classId: selectedClassId,
      teacherId: resolveTeacherAccessScope(currentUser, auth.currentUser?.uid).ownerUid,
    }));

    try {
      await Promise.all(newStudents.map(student => setDoc(doc(db, 'students', student.id), student)));
      setIsStudentImportModalOpen(false);
      setStudentImportText('');
    } catch (error) {
      console.error("Error importing students:", error);
    }
  };

  const handleCreateClass = async () => {
    if (!newClassName.trim()) return;
    try {
      if (editingClass) {
        await setDoc(doc(db, 'classes', editingClass.id), { ...editingClass, name: newClassName.trim() });
        setEditingClass(null);
      } else {
        const newClass = {
          id: Math.random().toString(36).substr(2, 9),
          name: newClassName.trim(),
          teacherId: resolveTeacherAccessScope(currentUser, auth.currentUser?.uid).ownerUid,
        };
        await setDoc(doc(db, 'classes', newClass.id), newClass);
        setSelectedClassId(newClass.id);
      }
      setNewClassName('');
      setIsClassModalOpen(false);
    } catch (error) {
      console.error("Error creating/updating class:", error);
    }
  };

  const handleDeleteClass = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setClassToDelete(id);
  };

  const handleUpdateStudent = async (id: string, name: string) => {
    const student = students.find(s => s.id === id);
    if (student) {
      try {
        await updateDoc(doc(db, 'students', id), { name: formatStudentName(name) });
      } catch (error) {
        console.error("Error updating student:", error);
      }
    }
  };

  const handleDeleteStudent = async (id: string) => {
    const student=students.find(s=>s.id===id);
    if(!student||!canAccessTeacherOwnedRecord(resolveTeacherAccessScope(currentUser,auth.currentUser?.uid),student))return;
    try {
      if(student.selfEnrolled){
        if(!window.confirm('Bỏ học sinh khỏi danh sách lớp? Bài thi và điểm cũ được giữ nguyên.'))return;
        await updateDoc(doc(db,'students',id),{classId:deleteField(),enrollmentExcluded:true});
        return;
      }
      await deleteDoc(doc(db, 'students', id));
    } catch (error) {
      console.error("Error deleting student:", error);
    }
  };

  // --- Student Functions ---
  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    const normalizedStudentName = formatStudentName(studentCodeInput);
    const normalizedExamCode = examCodeInput.trim();
    if (!normalizedStudentName || !normalizedExamCode) {
      setLoginError('Vui lòng nhập đầy đủ họ tên và mã kỳ thi.');
      return;
    }

    try {
      // Resolve exactly one encrypted exam payload without listing any teacher's private exams.
      const accessId = await createExamAccessDocumentId(normalizedExamCode);
      const encryptedExam = await getDoc(doc(db, PUBLIC_EXAM_ACCESS_COLLECTION, accessId));
      if (!encryptedExam.exists()) {
        setLoginError('Mã kỳ thi không hợp lệ hoặc kỳ thi chưa mở!');
        return;
      }

      const exam = await openProtectedExamAccess<Exam>(
        encryptedExam.data() as ProtectedExamAccess,
        normalizedExamCode,
      );
      let versionCode = exam.accessVersionCode || 'Gốc';
      let studentExam: Exam = { ...exam };

      if (!canStudentEnterExam(exam)) {
        setLoginError(`Kỳ thi chưa đến giờ mở. Thời gian dự kiến: ${formatExamScheduleDate(exam.startTime)}.`);
        return;
      }

      if (exam.isShuffled && exam.shuffledVersions && exam.shuffledVersions.length > 0 && versionCode === 'Gốc') {
        // Entered main code, but exam is shuffled. Pick a random version.
        const randomVersion = exam.shuffledVersions[Math.floor(Math.random() * exam.shuffledVersions.length)];
        studentExam = { ...exam, questions: randomVersion.questions };
        versionCode = randomVersion.code;
      }

      // Shuffle matching right side for student
      if (studentExam && studentExam.questions) {
        studentExam.questions = studentExam.questions.map(q => {
          if (q.type === 'matching' && q.matchingPairs) {
            const shuffledRight = [...q.matchingPairs].map(p => ({ id: p.id, right: p.right })).sort(() => Math.random() - 0.5);
            return { ...q, shuffledRight };
          }
          return q;
        });
      }

      // Resolve a roster entry without exposing names, student codes or the private roster.
      const teacherOwnerUid = exam.teacherId;
      if (!isValidTeacherUid(teacherOwnerUid)) {
        setLoginError('Kỳ thi chưa được gắn với tài khoản giáo viên hợp lệ.');
        return;
      }
      const rosterLookupKey = await createStudentRosterLookupKey(teacherOwnerUid, exam.id, normalizedStudentName);
      const rosterEntry = exam.studentDirectory?.[rosterLookupKey];
      let student: StudentAccount | undefined = rosterEntry
        ? {
          id: rosterEntry.id,
          code: '',
          name: normalizedStudentName,
          ...(rosterEntry.classId ? { classId: rosterEntry.classId } : {}),
          teacherId: teacherOwnerUid,
        }
        : undefined;
      
      if (!student) {
        // Auto-create student if not found to ensure they can take the exam
        const newStudent: StudentAccount = {
          id: Math.random().toString(36).substr(2, 9),
          code: Math.floor(100000 + Math.random() * 900000).toString(),
          name: normalizedStudentName,
          teacherId: teacherOwnerUid,
          examId: exam.id,
        };
        await setDoc(doc(db, 'students', newStudent.id), newStudent);
        student = newStudent;
      }

      // Students never need permission to read teachers' private result collections.
      const submittedExamKey = createTeacherStorageKey(
        `submitted_exam_${student.id}_${exam.id}`,
        exam.teacherId,
      );
      if (sessionStorage.getItem(submittedExamKey) === '1') {
        setLoginError('Bạn đã hoàn thành bài thi này rồi!');
        return;
      }

      setCurrentStudent(student);
      setActiveExam(studentExam);
      setExamVersion(versionCode);
      setExamStatus('waiting');
      sessionStorage.setItem('currentStudent', JSON.stringify(student));
      sessionStorage.setItem('activeExam', JSON.stringify(studentExam));
      sessionStorage.setItem('examVersion', versionCode);
    } catch (error) {
      console.error("Error during login:", error);
      setLoginError('Có lỗi xảy ra khi đăng nhập. Vui lòng thử lại.');
    }
  };

  const handleStartExam = async () => {
    if (activeExam && currentStudent) {
      setExamStatus('taking');
      startedAtRef.current = new Date().toISOString();
      submissionRef.current = false;
      setReceiptHtml('');
      setTimeRemaining(activeExam.durationMinutes * 60);
      setStudentAnswers({});
      
      try {
        const sessionId = `${currentStudent.id}_${activeExam.id}`;
        await setDoc(doc(db, 'exam_sessions', sessionId), {
          id: sessionId,
          examId: activeExam.id,
          studentId: currentStudent.id,
          startTime: startedAtRef.current,
          lastActive: new Date().toISOString(),
          status: 'taking',
          teacherId: activeExam.teacherId || '',
          examVersion: examVersion
        });
      } catch (error) {
        console.error("Error creating exam session:", error);
      }
    }
  };

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (examStatus === 'taking' && timeRemaining !== null && timeRemaining > 0) {
      timer = setInterval(() => {
        setTimeRemaining(prev => (prev !== null && prev > 0 ? prev - 1 : 0));
      }, 1000);
    } else if (examStatus === 'taking' && timeRemaining === 0) {
      setAutoSubmitted(true);
      handleSubmitExam();
    }
    return () => clearInterval(timer);
  }, [examStatus, timeRemaining]);

  useEffect(() => {
    let pingTimer: NodeJS.Timeout;
    if (examStatus === 'taking' && currentStudent && activeExam) {
      pingTimer = setInterval(() => {
        const sessionId = `${currentStudent.id}_${activeExam.id}`;
        setDoc(doc(db, 'exam_sessions', sessionId), { lastActive: new Date().toISOString() }, { merge: true }).catch(console.error);
      }, EXAM_SESSION_HEARTBEAT_INTERVAL_MS);
    }
    return () => clearInterval(pingTimer);
  }, [examStatus, currentStudent, activeExam]);

  useEffect(() => {
    if (examStatus !== 'taking') return;

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      setCheatEvents(prev => ({ ...prev, rightClicks: prev.rightClicks + 1 }));
      setCheatWarning('Cảnh báo: Không được phép sử dụng chuột phải trong khi làm bài!');
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setCheatEvents(prev => ({ ...prev, tabChanges: prev.tabChanges + 1 }));
        setCheatWarning('Cảnh báo: Không được phép chuyển tab hoặc ẩn cửa sổ trong khi làm bài!');
      }
    };

    const handleResize = () => {
      setCheatEvents(prev => ({ ...prev, windowResizes: prev.windowResizes + 1 }));
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', handleResize);
    };
  }, [examStatus]);

  const handleSubmitExam = async () => {
    if (submissionRef.current || examStatus !== 'taking') return;
    if (activeExam && currentStudent) {
      submissionRef.current = true;
      let score = 0;
      (getExamReceiptSettings(activeExam).autoPrint ? [] : activeExam.questions).forEach(q => {
        if (q.type === 'short_answer') {
          const studentAns = (studentAnswers[q.id] as string || '').trim().toLowerCase();
          const correctAns = (q.correctTextAnswer || '').trim().toLowerCase();
          if (studentAns === correctAns && correctAns !== '') {
            score++;
          }
        } else if (q.type === 'matching') {
          const studentAns = studentAnswers[q.id] || {};
          let isCorrect = true;
          if (!q.matchingPairs || q.matchingPairs.length === 0) isCorrect = false;
          else {
            for (const pair of q.matchingPairs) {
              if (studentAns[pair.id] !== pair.id) {
                isCorrect = false;
                break;
              }
            }
          }
          if (isCorrect) score++;
        } else {
          if (studentAnswers[q.id] === q.correctAnswer) {
            score++;
          }
        }
      });

      const newResult: ExamResult = {
        id: `${currentStudent.id}_${activeExam.id}`,
        examId: activeExam.id,
        studentId: currentStudent.id,
        score,
        totalQuestions: activeExam.questions.length,
        submittedAt: new Date().toISOString(),
        answers: studentAnswers,
        cheatEvents: { ...cheatEvents },
        examVersion: examVersion,
        teacherId: activeExam.teacherId || '',
      };

      try {
        await setDoc(doc(db, 'results', newResult.id), newResult);
        try { sessionStorage.setItem(createTeacherStorageKey(
          `submitted_exam_${currentStudent.id}_${activeExam.id}`,
          activeExam.teacherId,
        ), '1'); } catch { /* Result already saved. */ }
        
        const sessionId = `${currentStudent.id}_${activeExam.id}`;
        void setDoc(doc(db, 'exam_sessions', sessionId), { status: 'submitted', lastActive: newResult.submittedAt }, { merge: true }).catch(console.error);
        setReceiptHtml(buildExamReceiptHtml(activeExam, currentStudent, newResult, startedAtRef.current));

        setStudentScore({ score, total: activeExam.questions.length });
        setExamStatus('finished');
        setCheatEvents({ rightClicks: 0, tabChanges: 0, windowResizes: 0 }); // Reset for next exam
      } catch (error) {
        console.error("Error submitting exam:", error);
        submissionRef.current = false;
        setLoginError('Không thể nộp bài. Bài thi có thể đã được nộp hoặc kết nối vừa bị gián đoạn.');
      }
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Use the same actively monitored student runner from every entry point.
  if (appMode === 'student') return <UnifiedStudentExamRunner onBack={() => setAppMode('landing')} />;

  // --- Renderers ---
  if (appMode === 'landing') {
    return (
      <div className="flex-1 flex flex-col h-full bg-slate-50">
        <header className="bg-white border-b border-slate-200 px-4 md:px-8 py-4 md:py-5 flex items-center gap-4 shrink-0">
          <button onClick={onBack} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
            <ArrowLeft className="w-5 h-5 text-slate-600" />
          </button>
          <h1 className="text-xl md:text-2xl font-bold text-slate-800 flex items-center gap-2">
            <FileText className="w-6 h-6 text-teal-600" />
            Hệ thống Kỳ thi Trực tuyến
          </h1>
        </header>
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-2xl w-full grid grid-cols-1 md:grid-cols-2 gap-6">
            <div 
              onClick={() => setAppMode('teacher')}
              className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 hover:shadow-md transition-all cursor-pointer flex flex-col items-center text-center group hover:border-teal-500"
            >
              <div className="w-20 h-20 bg-teal-100 text-teal-600 rounded-full flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Users className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-bold text-slate-800 mb-2">Giáo viên</h2>
              <p className="text-slate-500">Tạo kỳ thi, quản lý học sinh và xem kết quả</p>
            </div>
            <div 
              onClick={() => setAppMode('student')}
              className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 hover:shadow-md transition-all cursor-pointer flex flex-col items-center text-center group hover:border-blue-500"
            >
              <div className="w-20 h-20 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <FileText className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-bold text-slate-800 mb-2">Học sinh</h2>
              <p className="text-slate-500">Đăng nhập và làm bài thi trực tuyến</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if ((appMode as string) === 'student') {
    return (
      <div className={`flex-1 flex flex-col h-full ${examStatus === 'login' ? 'bg-gradient-to-br from-blue-100 via-indigo-50 to-violet-100' : 'bg-slate-50'}`}>
        <header className={`relative z-20 px-4 md:px-8 py-4 flex items-center justify-between shrink-0 ${examStatus === 'login' ? 'bg-white/60 border-b border-blue-200/70 backdrop-blur-md' : 'bg-white border-b border-slate-200'}`}>
          <div className="flex items-center gap-4">
            {examStatus === 'login' && (
              <button 
                onClick={() => initialMode === 'student' ? onBack() : setAppMode('landing')} 
                className="p-2 hover:bg-slate-100 rounded-full transition-colors"
              >
                <ArrowLeft className="w-5 h-5 text-slate-600" />
              </button>
            )}
            <h1 className="text-lg md:text-2xl font-bold text-slate-900 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                {examStatus === 'login' ? <GraduationCap className="w-6 h-6" /> : <FileText className="w-6 h-6" />}
              </span>
              <span>
                <span className="block text-[10px] md:text-xs font-bold tracking-[0.18em] text-blue-600 uppercase">Hệ thống thi trực tuyến</span>
                Cổng thi Học sinh
              </span>
            </h1>
          </div>
          {currentStudent && (
            <div className="flex items-center gap-3">
              <span className="font-medium text-slate-700">{currentStudent.name}</span>
              {examStatus !== 'taking' && (
                <button 
                  onClick={() => {
                    setCurrentStudent(null);
                    setActiveExam(null);
                    setExamVersion('Gốc');
                    setExamStatus('login');
                    setAutoSubmitted(false);
                    sessionStorage.removeItem('currentStudent');
                    sessionStorage.removeItem('activeExam');
                    sessionStorage.removeItem('examVersion');
                  }}
                  className="p-2 text-slate-400 hover:text-red-500 rounded-full"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              )}
            </div>
          )}
        </header>

        <div className={`relative flex-1 overflow-auto flex flex-col items-center ${examStatus === 'login' ? 'p-3 md:p-8 lg:p-10' : 'p-4 md:p-8'}`}>
          {examStatus === 'login' && (
            <>
              <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                <div className="absolute -left-16 top-20 h-64 w-64 rounded-full border border-white/60" />
                <div className="absolute left-12 top-40 h-28 w-28 rotate-12 rounded-[32px] border border-blue-200/70" />
                <div className="absolute -right-20 bottom-10 h-80 w-80 rounded-full border border-white/70" />
                <div className="absolute right-24 top-20 h-24 w-24 rotate-45 rounded-3xl border border-indigo-200/70" />
                <div className="absolute bottom-20 left-[15%] h-px w-56 rotate-12 bg-white/70" />
                <div className="absolute right-[12%] top-[38%] h-px w-52 -rotate-45 bg-white/70" />
              </div>

              <div className="relative z-10 mb-5 flex w-full max-w-6xl items-center justify-center gap-3 text-center text-blue-900 md:mb-7">
                <BookOpen className="hidden h-9 w-9 text-blue-600 sm:block" />
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-600">Nền tảng lớp học thông minh 4.0</p>
                  <h2 className="mt-1 text-xl font-black uppercase tracking-tight md:text-3xl">Hệ thống thi và kiểm tra trực tuyến</h2>
                </div>
              </div>

              <section className="relative z-10 w-full max-w-6xl pb-8" aria-label="Đăng nhập và thông báo lịch thi">
                <div className="absolute inset-x-6 top-5 -bottom-1 rounded-[32px] bg-blue-300/80 shadow-[0_30px_70px_rgba(37,99,235,0.22)]" aria-hidden="true" />
                <div className="relative grid min-h-[520px] grid-cols-1 overflow-hidden rounded-[24px] border border-white/90 bg-white shadow-[0_24px_70px_rgba(30,64,175,0.20)] lg:grid-cols-2 lg:rounded-t-[44px] lg:rounded-b-[16px]">
                  <div className="relative px-6 py-8 md:px-12 md:py-12 lg:px-16">
                    <div className="absolute right-0 top-14 hidden h-[76%] w-px bg-gradient-to-b from-transparent via-slate-300 to-transparent lg:block" aria-hidden="true" />
                    <div className="mx-auto max-w-md">
                      <div className="mb-7">
                        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 lg:hidden">
                          <ShieldCheck className="h-6 w-6" />
                        </div>
                        <h3 className="text-2xl font-black text-slate-900">ĐĂNG NHẬP</h3>
                        <p className="mt-2 text-sm leading-6 text-slate-500">Nhập đúng họ tên trong danh sách lớp và mã kỳ thi do giáo viên cung cấp.</p>
                      </div>

                      <form onSubmit={handleStudentLogin} className="space-y-5">
                        <div>
                          <label htmlFor="student-exam-name" className="mb-2 block text-sm font-bold text-slate-700">Họ tên học sinh <span className="text-red-500">(*)</span></label>
                          <div className="relative">
                            <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                            <input
                              id="student-exam-name"
                              type="text"
                              required
                              autoComplete="name"
                              value={studentCodeInput}
                              onChange={e => setStudentCodeInput(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-11 pr-4 text-slate-800 outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
                              placeholder="Nhập đầy đủ họ và tên"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="student-exam-code" className="mb-2 block text-sm font-bold text-slate-700">Mã kỳ thi <span className="text-red-500">(*)</span></label>
                          <div className="relative">
                            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                            <input
                              id="student-exam-code"
                              type="text"
                              required
                              autoComplete="off"
                              inputMode="numeric"
                              value={examCodeInput}
                              onChange={e => setExamCodeInput(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-11 pr-4 font-mono font-bold tracking-wider text-slate-800 outline-none transition focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
                              placeholder="Nhập mã kỳ thi"
                            />
                          </div>
                        </div>

                        {loginError && (
                          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                            {loginError}
                          </div>
                        )}

                        <button
                          type="submit"
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3.5 font-bold text-white shadow-lg shadow-blue-700/20 transition hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-200"
                        >
                          <ShieldCheck className="h-5 w-5" />
                          Đăng nhập vào phòng thi
                        </button>
                      </form>

                      <div className="mt-6 flex items-start gap-2 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        Hệ thống chỉ cho phép làm bài đối với kỳ thi đã được giáo viên công bố.
                      </div>
                    </div>
                  </div>

                  <div className="relative border-t border-slate-200 bg-gradient-to-br from-white to-blue-50/60 px-6 py-8 md:px-10 md:py-12 lg:border-l-0 lg:border-t-0 lg:px-12">
                    <div className="mb-6 flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-blue-700">
                          <Bell className="h-5 w-5" />
                          <span className="text-xs font-black uppercase tracking-[0.18em]">Cập nhật trực tiếp</span>
                        </div>
                        <h3 className="mt-2 text-2xl font-black text-slate-900">THÔNG BÁO LỊCH THI</h3>
                        <p className="mt-2 text-sm leading-6 text-slate-500">Các kỳ thi đã được giáo viên công bố trên hệ thống.</p>
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-700">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                        Trực tuyến
                      </span>
                    </div>

                    <div className="max-h-[340px] space-y-3 overflow-y-auto pr-1" aria-live="polite">
                      {studentScheduleLoading && (
                        <div className="flex min-h-40 items-center justify-center rounded-2xl border border-dashed border-blue-200 bg-white/70 text-blue-700">
                          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                          Đang tải lịch thi...
                        </div>
                      )}

                      {!studentScheduleLoading && studentScheduleError && (
                        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm leading-6 text-red-700">
                          {studentScheduleError}
                        </div>
                      )}

                      {!studentScheduleLoading && !studentScheduleError && studentExamSchedule.length === 0 && (
                        <div className="flex min-h-44 flex-col items-center justify-center rounded-2xl border border-dashed border-blue-200 bg-white/70 p-6 text-center">
                          <CalendarClock className="mb-3 h-10 w-10 text-blue-300" />
                          <p className="font-bold text-slate-700">Chưa có kỳ thi được công bố</p>
                          <p className="mt-1 text-sm text-slate-500">Lịch thi sẽ tự động xuất hiện khi giáo viên mở kỳ thi.</p>
                        </div>
                      )}

                      {!studentScheduleLoading && !studentScheduleError && studentExamSchedule.map(exam => {
                        const scheduleState = getExamScheduleState(exam, scheduleNow);
                        const isUpcoming = scheduleState === 'upcoming';
                        return (
                          <article
                            key={exam.id}
                            className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="line-clamp-2 font-bold text-slate-900">{exam.title}</p>
                                <div className="mt-2 flex items-start gap-2 text-sm text-slate-600">
                                  <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                                  <span>{formatExamScheduleDate(exam.startTime)}</span>
                                </div>
                              </div>
                              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-black ${isUpcoming ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                {isUpcoming ? 'Sắp diễn ra' : 'Đang mở'}
                              </span>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                              <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{exam.durationMinutes} phút</span>
                              <span className="flex items-center gap-1.5"><FileText className="h-3.5 w-3.5" />{exam.questionCount} câu</span>
                              <span className="ml-auto font-bold text-blue-700">Mã thi do giáo viên cung cấp</span>
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    <div className="mt-5 flex items-start gap-2 border-t border-blue-100 pt-4 text-xs leading-5 text-slate-500">
                      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                      Danh sách được cập nhật tự động từ mục Tạo kỳ thi của giáo viên. Mã đăng nhập kỳ thi vẫn được giáo viên cung cấp riêng cho học sinh.
                    </div>
                  </div>
                </div>
                <div className="pointer-events-none absolute -bottom-3 left-1/2 hidden h-16 w-28 -translate-x-1/2 bg-white [clip-path:polygon(0_0,50%_100%,100%_0)] lg:block" aria-hidden="true" />
              </section>
            </>
          )}

          {examStatus === 'waiting' && activeExam && (
            <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 max-w-lg w-full mt-10 text-center">
              <div className="w-20 h-20 bg-blue-50 text-blue-500 rounded-full flex items-center justify-center mx-auto mb-6">
                <FileText className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-bold text-slate-800 mb-2">{activeExam.title}</h2>
              <div className="flex items-center justify-center gap-6 text-slate-600 mb-8">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5" />
                  <span>{activeExam.durationMinutes} phút</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-5 h-5" />
                  <span>{activeExam.questions.length} câu hỏi</span>
                </div>
              </div>
              <button 
                onClick={handleStartExam}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold transition-colors text-lg"
              >
                Bắt đầu làm bài
              </button>
            </div>
          )}

          {examStatus === 'taking' && activeExam && (
            <div className="max-w-3xl w-full flex flex-col h-full">
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 mb-4 flex items-center justify-between sticky top-0 z-10">
                <h2 className="font-bold text-slate-800">{activeExam.title}</h2>
                <div className={`flex items-center gap-2 font-mono text-xl font-bold px-4 py-2 rounded-lg ${timeRemaining && timeRemaining < 300 ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-700'}`}>
                  <Clock className="w-5 h-5" />
                  {timeRemaining !== null ? formatTime(timeRemaining) : '00:00'}
                </div>
              </div>

              <div className="flex-1 overflow-auto space-y-6 pb-20">
                {activeExam.questions.map((q, idx) => (
                  <div key={q.id} className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
                    <h3 className="text-lg font-medium text-slate-800 mb-4 flex gap-2">
                      <span className="font-bold shrink-0">Câu {idx + 1}:</span>
                      <div className="prose prose-sm max-w-none [&>p:first-child]:mt-0 [&>p:last-child]:mb-0" dangerouslySetInnerHTML={{ __html: q.text }} />
                    </h3>
                    <div className="space-y-3">
                      {q.type === 'short_answer' ? (
                        <div className="p-4 rounded-lg border border-slate-200 bg-white">
                          <input 
                            type="text"
                            value={studentAnswers[q.id] || ''}
                            onChange={(e) => setStudentAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                            placeholder="Nhập câu trả lời của bạn..."
                            className="w-full px-4 py-3 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                          />
                        </div>
                      ) : q.type === 'matching' ? (
                        <div className="p-4 rounded-lg border border-slate-200 bg-white">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <h4 className="font-medium text-slate-700 mb-2">Cột A</h4>
                              {q.matchingPairs?.map((pair, pIdx) => (
                                <div key={`left-${pair.id}`} className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-3">
                                  <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-sm font-bold shrink-0">{pIdx + 1}</span>
                                  <span className="text-slate-700">{pair.left}</span>
                                </div>
                              ))}
                            </div>
                            <div className="space-y-2">
                              <h4 className="font-medium text-slate-700 mb-2">Cột B (Chọn số tương ứng ở Cột A)</h4>
                              {(q.shuffledRight || q.matchingPairs)?.map((rightItem, pIdx) => {
                                // For matching, studentAnswers[q.id] is an object mapping right pair.id to left pair.id
                                const currentAnswers = studentAnswers[q.id] || {};
                                return (
                                  <div key={`right-${rightItem.id}`} className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-3">
                                    <select 
                                      className="w-16 px-2 py-1 border border-slate-300 rounded focus:ring-2 focus:ring-blue-500"
                                      value={currentAnswers[rightItem.id] || ''}
                                      onChange={(e) => {
                                        setStudentAnswers(prev => ({
                                          ...prev,
                                          [q.id]: {
                                            ...(prev[q.id] || {}),
                                            [rightItem.id]: e.target.value
                                          }
                                        }));
                                      }}
                                    >
                                      <option value="">-</option>
                                      {q.matchingPairs?.map((_, idx) => (
                                        <option key={idx} value={q.matchingPairs![idx].id}>{idx + 1}</option>
                                      ))}
                                    </select>
                                    <span className="text-slate-700">{rightItem.right}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ) : (
                        q.options.map((opt, optIdx) => (
                          <label 
                            key={optIdx} 
                            className={`flex items-start gap-3 p-4 rounded-lg border cursor-pointer transition-colors ${
                              studentAnswers[q.id] === optIdx 
                                ? 'border-blue-500 bg-blue-50' 
                                : 'border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <input 
                              type="radio" 
                              name={`question-${q.id}`}
                              checked={studentAnswers[q.id] === optIdx}
                              onChange={() => setStudentAnswers(prev => ({ ...prev, [q.id]: optIdx }))}
                              className="w-5 h-5 text-blue-600 mt-0.5 shrink-0"
                            />
                            <div className="prose prose-sm max-w-none text-slate-700 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0" dangerouslySetInnerHTML={{ __html: opt }} />
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 mt-4 flex justify-between items-center">
                <div className="text-slate-500">
                  Đã làm: <span className="font-bold text-slate-800">{Object.keys(studentAnswers).length}/{activeExam.questions.length}</span> câu
                </div>
                <button 
                  onClick={() => setShowSubmitConfirm(true)}
                  className="px-8 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold transition-colors"
                >
                  Nộp bài
                </button>
              </div>

              {/* Submit Confirmation Modal */}
              {showSubmitConfirm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
                  <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
                    <h3 className="text-xl font-bold text-slate-800 mb-2">Xác nhận nộp bài</h3>
                    <p className="text-slate-500 mb-6">Bạn có chắc chắn muốn nộp bài? Bạn sẽ không thể thay đổi đáp án sau khi nộp.</p>
                    <div className="flex items-center gap-3 justify-center">
                      <button 
                        onClick={() => setShowSubmitConfirm(false)}
                        className="px-6 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium transition-colors"
                      >
                        Hủy
                      </button>
                      <button 
                        onClick={() => {
                          setShowSubmitConfirm(false);
                          handleSubmitExam();
                        }}
                        className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
                      >
                        Nộp bài
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Cheat Warning Modal */}
              {cheatWarning && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-red-900/50 backdrop-blur-sm p-4">
                  <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center border-2 border-red-500">
                    <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                      <X className="w-8 h-8" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-800 mb-2">Cảnh báo vi phạm</h3>
                    <p className="text-slate-600 mb-6">{cheatWarning}</p>
                    <button 
                      onClick={() => setCheatWarning(null)}
                      className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-lg font-bold transition-colors"
                    >
                      Tôi đã hiểu
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {showReceipt && receiptHtml && <ExamReceiptDialog html={receiptHtml} onClose={() => setShowReceipt(false)} />}
          {examStatus === 'finished' && studentScore && (
            <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 max-w-md w-full mt-10 text-center">
              <div className="w-24 h-24 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-6">
                <CheckCircle className="w-12 h-12" />
              </div>
              <h2 className="text-3xl font-bold text-slate-800 mb-2">Hoàn thành!</h2>
              <p className="text-slate-500 mb-8">
                {autoSubmitted 
                  ? 'Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài của bạn.' 
                  : 'Bạn đã nộp bài thi thành công.'}
              </p>
              
              {activeExam && getExamReceiptSettings(activeExam).autoPrint ? <div className="mb-6 rounded-xl bg-blue-50 p-5 text-blue-800">Đã chuyển bài đến máy giáo viên để chấm và in phiếu. Em nhận phiếu từ giáo viên và ký xác nhận.</div> : <><div className="bg-slate-50 p-6 rounded-xl mb-8">
                <div className="text-sm text-slate-500 mb-1">Điểm số của bạn</div>
                <div className="text-5xl font-black text-blue-600">
                  {studentScore.score} <span className="text-2xl text-slate-400 font-medium">/ {studentScore.total}</span>
                </div>
              </div>

              <button type="button" onClick={() => setShowReceipt(true)} className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-3 font-bold text-white"><Printer size={18} />Xem / in phiếu ký</button></>}
              <button 
                onClick={() => {
                  setCurrentStudent(null);
                  setActiveExam(null);
                  setExamVersion('Gốc');
                  setExamStatus('login');
                  setAutoSubmitted(false);
                  sessionStorage.removeItem('currentStudent');
                  sessionStorage.removeItem('activeExam');
                  sessionStorage.removeItem('examVersion');
                }}
                className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-bold transition-colors"
              >
                Về trang chủ
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const currentWorkspaceView: TeacherWorkspaceView = teacherTab === 'exams'
    ? (examPage === 'overview' ? 'overview' : examPage === 'calendar' ? 'calendar' : examPage === 'bank' ? 'bank' : examPage === 'council' ? 'council' : 'exams')
    : teacherTab === 'results' && resultsPage === 'analytics' ? 'analytics' : teacherTab === 'students' && studentsPage === 'operations' ? 'operations' : teacherTab;
  const navigateTeacherView = (view: TeacherWorkspaceView) => {
    if (view === 'overview' || view === 'exams' || view === 'calendar' || view === 'bank' || view === 'council') {
      setTeacherTab('exams');
      setExamPage(view === 'exams' ? 'list' : view);
      return;
    }
    setExamPage('list');
    if (view === 'analytics') {
      setTeacherTab('results');
      setResultsPage('analytics');
      return;
    }
    setResultsPage('list');
    if (view === 'operations') {setStudentsPage('operations');setTeacherTab('students');return;}
    setStudentsPage('roster');
    setTeacherTab(view);
    if (view === 'students') setSelectedClassId('');
  };

  // Teacher Mode
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-100/70 h-full">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button"
              onClick={() => initialMode === 'teacher' ? onBack() : setAppMode('landing')}
              aria-label="Quay lại hệ sinh thái"
              className="shrink-0 rounded-full p-2 text-slate-600 transition-colors hover:bg-slate-100">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900 sm:text-xl">
                <Users className="h-5 w-5 shrink-0 text-teal-700" />
                <span className="truncate">Trung tâm khảo thí</span>
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">Không gian làm việc giáo viên</p>
            </div>
          </div>
          <button type="button" onClick={handleCreateExam}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800">
            <Plus className="h-4 w-4" /> Tạo kỳ thi
          </button>
        </div>
      </header>
      <TeacherExamNavigation compact current={currentWorkspaceView} onNavigate={navigateTeacherView} />

      {publicationError && <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p>{publicationError}</p>
        <button type="button" className="mt-2 font-bold underline" onClick={() => { restoredPublishedExamIds.current.clear(); setPublicationError(''); setPublicationRetry(value => value + 1); }}>Thử đồng bộ lại kỳ thi</button>
      </div>}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <TeacherExamNavigation current={currentWorkspaceView} onNavigate={navigateTeacherView} />

        {/* Main Content */}
        <div className="min-w-0 flex-1 overflow-auto p-3 sm:p-5 lg:p-6" role="main">
          <TeacherExamPrintStation key={auth.currentUser?.uid || 'guest'} exams={exams} authenticatedUid={resolveTeacherAccessScope(currentUser, auth.currentUser?.uid).role === 'guest' ? '' : auth.currentUser?.uid || ''} />
          {teacherTab === 'exams' && examPage === 'council' && (
            <TeacherExamCouncil key={auth.currentUser?.uid || 'guest'} exams={exams} currentUser={currentUser} onEdit={openExamFromWorkspace}/>
          )}
          {teacherTab === 'exams' && examPage === 'overview' && (
            <TeacherExamOverview
              exams={exams}
              onCreateExam={handleCreateExam}
              onShowExams={(filter = 'all') => {
                setExamStatusFilter(filter);
                setExamPage('list');
              }}
              onShowStudents={() => navigateTeacherView('students')}
              onShowMonitoring={() => navigateTeacherView('monitoring')}
              onShowResults={() => navigateTeacherView('results')}
            />
          )}
          {teacherTab === 'exams' && examPage === 'calendar' && (
            <TeacherExamCalendar exams={exams} onOpenExam={openExamFromWorkspace} onCreateAt={createExamOnDate} />
          )}
          {teacherTab === 'exams' && examPage === 'bank' && (
            <TeacherQuestionBank exams={exams} onCreateDraft={createDraftFromBank} onOpenExam={openExamFromWorkspace} />
          )}
          {teacherTab === 'exams' && examPage === 'list' && (
            <div className="mx-auto w-full max-w-[1680px]">
              <div className="mb-4">
                <p className="mb-1 text-xs font-medium text-slate-500">Quản lý <span aria-hidden="true">/</span> Kỳ thi &amp; đề thi</p>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900">Danh sách kỳ thi</h2>
                <p className="mt-1 text-sm text-slate-500">Quản lý vòng đời đề thi, mã đề và lịch mở thi trong cùng một không gian.</p>
              </div>
              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                {([
                  ['all','Tất cả',workspaceCounts.all],
                  ['open','Đang mở',workspaceCounts.open],
                  ['upcoming','Sắp diễn ra',workspaceCounts.upcoming],
                  ['draft','Bản nháp',workspaceCounts.draft],
                  ['closed','Đã đóng',workspaceCounts.closed],
                ] as const).map(([value,label,count])=>(
                  <button key={value} type="button" aria-pressed={examStatusFilter===value} onClick={()=>setExamStatusFilter(value)}
                    className={'rounded-xl border bg-white px-3 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 '+(examStatusFilter===value?'border-teal-500 ring-1 ring-teal-500':'border-slate-200 hover:border-slate-400')}>
                    <span className="block text-xs font-medium text-slate-600">{label}</span>
                    <span className="mt-0.5 block text-xl font-bold tabular-nums text-slate-900">{count}</span>
                  </button>
                ))}
              </div>
              <div className="mb-3 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Tìm kỳ thi theo tên, mã kỳ thi hoặc mã đề</span>
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/>
                  <input type="search" value={examSearch} onChange={event=>setExamSearch(event.target.value)} placeholder="Tìm tên kỳ thi, mã thi, mã đề..." className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"/>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <span>Trạng thái</span>
                  <select value={examStatusFilter} onChange={event=>setExamStatusFilter(event.target.value as TeacherExamStatusFilter)} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 sm:w-36">
                    <option value="all">Tất cả</option><option value="open">Đang mở</option><option value="upcoming">Sắp diễn ra</option><option value="draft">Bản nháp</option><option value="closed">Đã đóng</option>
                  </select>
                </label>
                {(examSearch || examStatusFilter!=='all')&&<button type="button" onClick={()=>{setExamSearch('');setExamStatusFilter('all');}} className="rounded-lg px-2 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50">Xóa bộ lọc</button>}
                <span role="status" className="shrink-0 text-xs tabular-nums text-slate-500">{visibleExams.length}/{exams.length} kỳ thi</span>
              </div>

              <div className="grid gap-3 lg:hidden">
                {visibleExams.map(exam => (
                  <article key={exam.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="break-words text-base font-bold text-slate-900">{exam.title}</h3>
                        <p className="mt-1 break-all font-mono text-xs text-slate-500">Mã thi: {exam.id}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">
                        {exam.status === 'draft' ? 'Bản nháp' : exam.status === 'closed' ? 'Đã đóng' : getExamScheduleState(exam) === 'upcoming' ? 'Sắp diễn ra' : 'Đang mở'}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>{exam.durationMinutes} phút</span>
                      <span>{exam.questions.length} câu hỏi</span>
                      <span>{exam.isShuffled ? `${exam.shuffledVersions?.length || 0} mã đề` : 'Đề gốc'}</span>
                      <span>{exam.startTime ? formatExamScheduleDate(exam.startTime) : 'Chưa đặt lịch'}</span>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => { setEditingExam(exam); setIsExamModalOpen(true); }}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Sửa kỳ thi</button>
                      <button type="button" disabled={closingExamId !== null} onClick={() => void toggleExamStatus(exam.id)}
                        className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${exam.status === 'published' ? 'bg-red-50 text-red-700' : 'bg-teal-700 text-white'}`}>
                        {exam.status === 'published' ? 'Đóng thi' : 'Mở thi'}
                      </button>
                    </div>
                    <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2">
                      <summary className="cursor-pointer text-sm font-semibold text-slate-600">Thao tác khác</summary>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => handleShuffleExam(exam.id)} className="rounded-lg border bg-white px-2 py-2 text-sm">Trộn mã đề</button>
                        <button type="button" onClick={() => handleExportAnswers(exam.id)} className="rounded-lg border bg-white px-2 py-2 text-sm">Xuất đáp án</button>
                        {exam.status === 'closed' && <button type="button" disabled={closingExamId !== null}
                          onClick={async () => {
                            if (closingExamId) return;
                            setClosingExamId(exam.id);
                            try {
                              const { finished, missing } = await finalizeClosedExamSessions(exam);
                              alert(`Đã thu thêm ${finished} bài đang dở. ${missing ? `Còn ${missing} phiên thiếu bản lưu, cần kiểm tra thủ công.` : 'Các bài đã nộp được giữ nguyên.'}`);
                            } catch (error) {
                              console.error('Thu bài còn dang dở thất bại:', error);
                              alert('Chưa thể thu hết bài. Hãy kiểm tra kết nối rồi thử lại.');
                            } finally {
                              setClosingExamId(null);
                            }
                          }} className="col-span-2 rounded-lg border border-blue-200 bg-blue-50 px-2 py-2 text-sm text-blue-700">Thu bài còn dang dở</button>}
                        <button type="button" onClick={() => setExamToDelete(exam.id)}
                          className="col-span-2 rounded-lg border border-red-200 bg-white px-2 py-2 text-sm font-semibold text-red-700">Xóa kỳ thi</button>
                      </div>
                    </details>
                  </article>
                ))}
                {visibleExams.length === 0 && <div className="rounded-xl border border-slate-200 bg-white px-5 py-10 text-center text-sm text-slate-500">Không có kỳ thi phù hợp. Hãy đổi bộ lọc hoặc từ khóa.</div>}
              </div>

              <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:block">
                <div className="overflow-x-auto">
                  <table className="min-w-[960px] w-full border-collapse text-left">
                    <caption className="sr-only">Danh sách quản lý kỳ thi của giáo viên</caption>
                    <thead className="border-b border-slate-200 bg-slate-50">
                      <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <th scope="col" className="w-16 px-3 py-3">STT</th>
                        <th scope="col" className="min-w-[200px] px-3 py-3">Tên kỳ thi</th>
                        <th scope="col" className="min-w-[135px] px-3 py-3">Thời gian mở</th>
                        <th scope="col" className="min-w-[95px] px-3 py-3">Bài thi</th>
                        <th scope="col" className="min-w-[140px] px-3 py-3">Mã thi / mã đề</th>
                        <th scope="col" className="min-w-[100px] px-3 py-3">Trạng thái</th>
                        <th scope="col" className="min-w-[150px] px-3 py-3">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleExams.map((exam, index) => (
                        <tr key={exam.id} className="align-top transition-colors hover:bg-slate-50/70">
                          <td className="px-3 py-3 text-sm font-medium text-slate-400">
                            {String(index + 1).padStart(2, '0')}
                          </td>
                          <td className="px-3 py-3">
                            <button type="button" onClick={()=>{setEditingExam(exam);setIsExamModalOpen(true);}} className="text-left text-sm font-semibold leading-5 text-slate-900 hover:text-teal-700 hover:underline">{exam.title}</button>
                            <p className="mt-1 text-xs text-slate-500">
                              {exam.isShuffled && exam.shuffledVersions?.length
                                ? `${exam.shuffledVersions.length} mã đề đã tạo`
                                : 'Đề thi gốc'}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-start gap-2 text-sm text-slate-600">
                              <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                              <span>{exam.startTime ? formatExamScheduleDate(exam.startTime) : 'Chưa đặt lịch'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="space-y-2 text-sm text-slate-600">
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <Clock className="h-4 w-4 text-slate-400" />
                                {exam.durationMinutes} phút
                              </div>
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <FileText className="h-4 w-4 text-slate-400" />
                                {exam.questions.length} câu
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="space-y-2">
                              <span className="inline-flex rounded-md bg-slate-100 px-2 py-1 font-mono text-sm font-semibold text-slate-700">
                                {exam.id}
                              </span>
                              {exam.isShuffled && exam.shuffledVersions && exam.shuffledVersions.length > 0 && (
                                <details className="text-xs text-slate-600"><summary className="cursor-pointer font-medium text-teal-700">{exam.shuffledVersions.length} mã đề · Xem</summary><div className="mt-1 flex max-w-[180px] flex-wrap gap-1">
                                  {exam.shuffledVersions.map(version => (
                                    <span key={version.code} className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                                      {version.code}
                                    </span>
                                  ))}
                                </div></details>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
                              exam.status === 'published'
                                ? getExamScheduleState(exam) === 'upcoming'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-emerald-100 text-emerald-700'
                                : exam.status === 'closed'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-amber-100 text-amber-700'
                            }`}>
                              {exam.status === 'published'
                                ? getExamScheduleState(exam) === 'upcoming' ? 'Sắp diễn ra' : 'Đang mở'
                                : exam.status === 'closed' ? 'Đã đóng' : 'Bản nháp'}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-col items-stretch gap-1.5">
                              <button
                                onClick={() => {
                                  setEditingExam(exam);
                                  setIsExamModalOpen(true);
                                }}
                                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
                                title="Chỉnh sửa kỳ thi"
                              >
                                <Edit2 className="h-3.5 w-3.5" /> Sửa
                              </button>
                              <button
                                onClick={() => void toggleExamStatus(exam.id)}
                                disabled={closingExamId !== null}
                                className={`col-span-2 inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                                  exam.status === 'published'
                                    ? 'border-red-200 bg-red-50 text-red-600 hover:bg-red-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                {exam.status === 'published'
                                  ? <><StopCircle className="h-3.5 w-3.5" /> Đóng thi</>
                                  : <><PlayCircle className="h-3.5 w-3.5" /> Mở thi</>}
                              </button>
                              {exam.status === 'closed' && (
                                <button type="button" disabled={closingExamId !== null}
                                  onClick={async () => {
                                    if (closingExamId) return;
                                    setClosingExamId(exam.id);
                                    try {
                                      const { finished, missing } = await finalizeClosedExamSessions(exam);
                                      alert(`Đã thu thêm ${finished} bài đang dở. ${missing ? `Còn ${missing} phiên thiếu bản lưu, cần kiểm tra thủ công.` : 'Các bài đã nộp được giữ nguyên.'}`);
                                    } catch (error) {
                                      console.error('Thu bài còn dang dở thất bại:', error);
                                      alert('Chưa thể thu hết bài. Hãy kiểm tra kết nối rồi thử lại.');
                                    } finally {
                                      setClosingExamId(null);
                                    }
                                  }}
                                  className="col-span-2 rounded-md border border-blue-200 bg-blue-50 px-2 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                                >Thu bài còn dang dở</button>
                              )}
                              <details className="rounded-md border border-slate-200 bg-white px-2 py-1.5">
                                <summary className="cursor-pointer text-xs font-medium text-slate-600">Thao tác khác</summary>
                                <div className="mt-2 grid grid-cols-2 gap-1.5">
                              <button
                                onClick={() => handleShuffleExam(exam.id)}
                                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                                title="Tạo mã đề mới với câu hỏi và đáp án được trộn ngẫu nhiên"
                              >
                                <Shuffle className="h-3.5 w-3.5" /> Trộn
                              </button>
                              <button
                                onClick={() => handleExportAnswers(exam.id)}
                                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                                title="Xuất đáp án các mã đề"
                              >
                                <Download className="h-3.5 w-3.5" /> Đáp án
                              </button>
                              <button
                                onClick={() => setExamToDelete(exam.id)}
                                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                title="Xóa kỳ thi"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Xóa
                              </button>
                                </div>
                              </details>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {visibleExams.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-6 py-16 text-center text-sm text-slate-500">
                            Không có kỳ thi phù hợp với bộ lọc hiện tại.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-500">
                  Hiển thị {visibleExams.length} / {exams.length} kỳ thi.
                </div>
              </div>
            </div>
          )}

          {teacherTab === 'students' && studentsPage === 'operations' && (
            <TeacherExamOperations exams={exams} students={students} classes={classes}
              rosterReady={studentsServerReady && classesServerReady}
              onSave={saveOperationsPlan}
              onEdit={openExamFromWorkspace}
              onMonitoring={examId => {setSelectedExamIdForResults(examId);navigateTeacherView('monitoring');}}
            />
          )}
          {teacherTab === 'students' && studentsPage === 'roster' && (
            <div className="max-w-5xl mx-auto">
              {!selectedClassId ? (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                    <div>
                      <h2 className="text-2xl font-bold text-slate-800">Quản lý lớp học</h2>
                      <p className="mt-1 text-sm text-slate-500">
                        {classes.length} lớp học · Sĩ số chính thức; mở lớp để xem thêm học sinh tự đăng ký dự thi.
                      </p>
                    </div>
                    <button 
                      onClick={() => setIsClassModalOpen(true)}
                      className="inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors"
                    >
                      <Plus className="w-5 h-5" />
                      Thêm lớp
                    </button>
                  </div>

                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="overflow-x-auto">
                      <table className="min-w-[760px] w-full border-collapse text-left">
                        <caption className="sr-only">Danh sách lớp học của giáo viên</caption>
                        <thead className="border-b border-slate-200 bg-slate-50">
                          <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            <th scope="col" className="w-20 px-5 py-4">STT</th>
                            <th scope="col" className="min-w-[220px] px-5 py-4">Tên lớp học</th>
                            <th scope="col" className="min-w-[130px] px-5 py-4">Sĩ số</th>
                            <th scope="col" className="min-w-[180px] px-5 py-4">Danh sách học sinh</th>
                            <th scope="col" className="min-w-[190px] px-5 py-4 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {classes.map((c, index) => {
                            const studentCount = students.filter(s => s.classId === c.id).length;
                            return (
                              <tr
                                key={c.id}
                                onClick={() => setSelectedClassId(c.id)}
                                className="cursor-pointer transition-colors hover:bg-slate-50/70"
                              >
                                <td className="px-5 py-4 text-sm font-medium text-slate-400">
                                  {String(index + 1).padStart(2, '0')}
                                </td>
                                <td className="px-5 py-4">
                                  <div className="flex items-center gap-3">
                                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-teal-600">
                                      <Users className="h-5 w-5" />
                                    </span>
                                    <span className="font-semibold text-slate-800">{c.name}</span>
                                  </div>
                                </td>
                                <td className="px-5 py-4">
                                  <span className="inline-flex rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">
                                    {studentCount} học sinh
                                  </span>
                                </td>
                                <td className="px-5 py-4">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedClassId(c.id);
                                    }}
                                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 transition-colors hover:text-teal-800"
                                  >
                                    Xem danh sách <ChevronRight className="h-4 w-4" />
                                  </button>
                                </td>
                                <td className="px-5 py-4">
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setEditingClass(c);
                                        setNewClassName(c.name);
                                        setIsClassModalOpen(true);
                                      }}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
                                      title="Sửa tên lớp"
                                    >
                                      <Edit2 className="h-4 w-4" /> Sửa
                                    </button>
                                    <button
                                      onClick={(e) => handleDeleteClass(c.id, e)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                      title="Xóa lớp"
                                    >
                                      <Trash2 className="h-4 w-4" /> Xóa
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {classes.length === 0 && (
                            <tr>
                              <td colSpan={5} className="px-6 py-16 text-center text-sm text-slate-500">
                                Chưa có lớp học nào. Hãy thêm lớp mới!
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs text-slate-500">
                      Hiển thị {classes.length} lớp học. Chọn tên lớp hoặc “Xem danh sách” để quản lý học sinh.
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                    <div className="flex items-center gap-4">
                      <button 
                        onClick={() => setSelectedClassId('')}
                        className="p-2 hover:bg-slate-200 bg-slate-100 text-slate-600 rounded-full transition-colors"
                      >
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                      <h2 className="text-2xl font-bold text-slate-800">
                        Danh sách lớp - {classes.find(c => c.id === selectedClassId)?.name}
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button 
                        onClick={() => setIsStudentImportModalOpen(true)}
                        className="flex items-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors"
                      >
                        <Upload className="w-5 h-5" />
                        Nhập danh sách
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const selectedClass = classes.find(c => c.id === selectedClassId);
                    const scope = resolveTeacherAccessScope(currentUser, auth.currentUser?.uid);
                    if (!selectedClass?.teacherId || !canAccessTeacherOwnedRecord(scope, selectedClass)) return null;
                    return <TeacherExamClassAttendance key={selectedClass.teacherId + ':' + selectedClass.id}
                      ownerUid={selectedClass.teacherId} classId={selectedClass.id} students={students} exams={exams}
                      rosterReady={studentsServerReady && classesServerReady} onRename={handleUpdateStudent} onRemove={handleDeleteStudent}/>;
                  })()}
                </>
              )}
            </div>
          )}

          {teacherTab === 'monitoring' && (
            <div className="max-w-full mx-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <h2 className="text-2xl font-bold text-slate-800">Giám sát phòng thi</h2>
                <div className="flex flex-wrap items-center gap-4">
                  {exams.length > 0 && (
                    <>
                      <select
                        value={selectedExamIdForResults || exams[0]?.id || ''}
                        onChange={(e) => setSelectedExamIdForResults(e.target.value)}
                        className="px-4 py-2 bg-white border border-slate-200 rounded-lg shadow-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none min-w-[200px]"
                      >
                        {exams.map(exam => (
                          <option key={exam.id} value={exam.id}>{exam.title}</option>
                        ))}
                      </select>
                      {activeSessions.filter(s => s.examId === (selectedExamIdForResults || exams[0]?.id)).length > 0 && (
                        <button
                          onClick={() => setHistoryToDeleteExamId(selectedExamIdForResults || exams[0]?.id)}
                          className="flex items-center gap-2 px-4 py-2 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg font-medium transition-colors border border-red-200"
                        >
                          <Trash2 className="w-4 h-4" />
                          Xóa lịch sử
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {(recoveryNotice||recoveryPacket)&&<div className="mb-4 rounded-xl border border-teal-200 bg-white p-4 text-sm">
                <p role="status" className="font-medium">{recoveryNotice}</p>
                {recoveryPacket&&<div className="mt-3 space-y-2">
                  <p>Học sinh: <strong>{recoveryPacket.name}</strong>. Chỉ gửi riêng tệp và mã cho đúng học sinh.</p>
                  <label className="block">Mã khôi phục<input readOnly value={recoveryPacket.code} onFocus={e=>e.target.select()} className="mt-1 w-full rounded border p-2 font-mono"/></label>
                  <button type="button" onClick={downloadRecovery} className="rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white">Tải tệp khôi phục</button>
                  <button type="button" onClick={()=>{setRecoveryPacket(null);setRecoveryNotice('');}} className="ml-2 rounded-lg border px-3 py-2">Đóng</button>
                </div>}
              </div>}
              {!sessionsServerReady && <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{sessionsError || 'Đang xác nhận dữ liệu phiên thi với máy chủ; số liệu có thể chưa đầy đủ.'}</p>}
              {(() => {
                const exam = exams.find(item => item.id === (selectedExamIdForResults || exams[0]?.id));
                const rooms = exam?.operationsPlan?.rooms || [];
                if (!rooms.length) return null;
                const state = summarizeRoomSessions(rooms,activeSessions.filter(session => session.examId === exam?.id && session.teacherId === exam?.teacherId),monitorNow,EXAM_SESSION_ONLINE_WINDOW_MS);
                return <section className="mb-4 rounded-xl border bg-white p-4 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-slate-900">Tiến độ theo phòng đã lập</h3><span className="text-xs text-slate-500">{state.unassigned} học sinh có phiên thi ngoài kế hoạch</span></div>
                  <p className="mb-3 text-xs text-slate-500">Chưa có phiên không đồng nghĩa vắng mặt. Mất kết nối dựa trên hoạt động cuối của phiên; không tự động kết luận vi phạm.</p>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {state.summaries.map(room => <article key={room.name} className="rounded-lg border bg-slate-50 p-3">
                      <div className="mb-2 flex justify-between gap-2"><strong>{room.name}</strong><span className="text-xs text-slate-500">{room.planned} dự kiến</span></div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-600" style={{width:(room.planned ? 100*room.submitted/room.planned : 0)+'%'}} /></div>
                      <div className="mt-3 grid grid-cols-2 gap-1 text-xs"><span>Đã nộp: <b>{room.submitted}</b></span><span>Đang kết nối: <b>{room.online}</b></span><span>Mất kết nối: <b>{room.disconnected}</b></span><span>Chưa có phiên: <b>{room.notSeen}</b></span></div>
                    </article>)}
                  </div>
                </section>;
              })()}
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {(() => {
                  const selected = activeSessions.filter(session => session.examId === (selectedExamIdForResults || exams[0]?.id));
                  const taking = selected.filter(session => session.status === 'taking');
                  const online = taking.filter(session => monitorNow - new Date(session.lastActive).getTime() < EXAM_SESSION_ONLINE_WINDOW_MS);
                  return ([
                    ['Tổng lượt vào thi', selected.length],
                    ['Đang kết nối', online.length],
                    ['Đã nộp bài', selected.filter(session => session.status === 'submitted').length],
                    ['Mất kết nối', taking.length - online.length],
                  ] as const).map(([label, value]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-xs font-medium text-slate-500">{label}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value}</p>
                  </div>);
                })()}
              </div>
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
                <table className="min-w-[680px] w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Học sinh</th>
                      <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Lớp</th>
                      <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Mã đề</th>
                      <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Trạng thái</th>
                      <th className="px-6 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Hoạt động cuối</th>
                      <th className="px-4 py-3 text-xs font-bold text-slate-500">Khôi phục</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeSessions
                      .filter(s => s.examId === (selectedExamIdForResults || exams[0]?.id))
                      .sort((a, b) => new Date(b.lastActive).getTime() - new Date(a.lastActive).getTime())
                      .map(session => {
                        const student = students.find(s => s.id === session.studentId);
                        const studentClass = classes.find(c => c.id === student?.classId);
                        const isOnline = monitorNow - new Date(session.lastActive).getTime() < EXAM_SESSION_ONLINE_WINDOW_MS;
                        const monitoredExam = exams.find(exam => exam.id === session.examId);
                        const mixedExam = monitoredExam?.questions.some(q => q.type === 'practical') && monitoredExam.questions.some(q => q.type !== 'practical');
                        
                        return (
                          <tr key={session.id} className="hover:bg-slate-50">
                            <td className="px-6 py-4 font-medium text-slate-800">{student?.name || 'Không xác định'}</td>
                            <td className="px-6 py-4 text-slate-600">{studentClass?.name || '---'}</td>
                            <td className="px-6 py-4 text-slate-600 font-mono">{session.examVersion || 'Gốc'}</td>
                            <td className="px-6 py-4">
                              {session.status === 'submitted' ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">
                                  <CheckCircle className="w-3.5 h-3.5" /> Đã nộp bài
                                </span>
                              ) : isOnline ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                                  <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span> {mixedExam ? session.draftAnswers?.__examTheorySubmitted ? "Đang thực hành · đã nộp trắc nghiệm" : "Đang làm trắc nghiệm / lý thuyết" : "Đang làm bài"}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                                  <Clock className="w-3.5 h-3.5" /> Mất kết nối
                                </span>
                              )}
                            </td>
                            <td className="px-6 py-4 text-sm text-slate-500">
                              {new Date(session.lastActive).toLocaleTimeString('vi-VN')}
                            </td>
                            <td className="px-4 py-3">{session.status==='taking'&&<button type="button" disabled={recoveryBusy||!sessionsServerReady} onClick={()=>void issueRecovery(session)} className="rounded-lg border border-teal-200 px-3 py-2 text-xs font-semibold text-teal-700 disabled:opacity-40">Cho đăng nhập lại</button>}</td>
                          </tr>
                        );
                      })}
                    {activeSessions.filter(s => s.examId === (selectedExamIdForResults || exams[0]?.id)).length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                          Chưa có học sinh nào tham gia kỳ thi này.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {teacherTab === 'results' && resultsPage === 'analytics' && (
            <TeacherExamAnalytics
              exams={exams}
              results={results}
              students={students}
              classes={classes}
              resultsReady={resultsReady}
              error={resultsError}
              onOpenGrading={examId => { setResultsPage('list'); setSelectedExamIdForResults(examId); setGradingExamId(examId); }}
            />
          )}
          {teacherTab === 'results' && resultsPage === 'list' && (
            <div className="max-w-full mx-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <h2 className="text-2xl font-bold text-slate-800">Tổng hợp kết quả</h2>
                <div className="flex flex-wrap items-center gap-4">
                  {exams.length > 0 && (
                    <select
                      value={selectedExamIdForResults || exams[0]?.id || ''}
                      onChange={(e) => setSelectedExamIdForResults(e.target.value)}
                      className="px-4 py-2 bg-white border border-slate-200 rounded-lg shadow-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none min-w-[200px]"
                    >
                      {exams.map(exam => (
                        <option key={exam.id} value={exam.id}>{exam.title}</option>
                      ))}
                    </select>
                  )}
                  <select
                    value={selectedClassIdForResults}
                    onChange={(e) => setSelectedClassIdForResults(e.target.value)}
                    className="px-4 py-2 bg-white border border-slate-200 rounded-lg shadow-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none min-w-[150px]"
                  >
                    <option value="all">Tất cả các lớp</option>
                    {classes.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  {(() => {
                    const currentExam = exams.find(e => e.id === (selectedExamIdForResults || exams[0]?.id));
                    if (!currentExam || !currentExam.questions.some(canTeacherGradeQuestion)) return null;
                    const latest = latestExamResults(currentExam.id);
                    const pending = latest.filter(result => currentExam.questions.some(q => canTeacherGradeQuestion(q) && !result.manualGrades?.[q.id])).length;
                    return (
                      <button type="button" onClick={() => setGradingExamId(currentExam.id)} className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-violet-700">
                        <Edit2 className="h-5 w-5" />Chấm tự luận / Trả lời ngắn
                        {pending > 0 && <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs">{pending} bài cần xem</span>}
                      </button>
                    );
                  })()}
                  {exams.length > 0 && results.filter(r => r.examId === (selectedExamIdForResults || exams[0]?.id)).length > 0 && (
                    <button
                      onClick={handleExportExcel}
                      className="flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-lg font-medium transition-colors border border-emerald-200"
                    >
                      <Download className="w-5 h-5" />
                      Xuất Excel
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setClassReceiptExamId(selectedExamIdForResults || exams[0]?.id || null)}
                    disabled={!resultsReady || !exams.some(exam => exam.id === (selectedExamIdForResults || exams[0]?.id))}
                    className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Printer className="h-5 w-5" />Xuất biên bản cả lớp
                  </button>
                  <button
                    type="button"
                    onClick={() => { setResultsNotice(''); setIsResultsDeleteOpen(true); }}
                    disabled={!resultsReady || results.length === 0}
                    className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 font-medium text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-5 w-5" />Xoá kết quả
                  </button>
                </div>
              </div>
              {resultsError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{resultsError}</p>}
              {resultsNotice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{resultsNotice}</p>}
              
              <p className="mb-3 text-sm text-slate-600">Chọn “Xem bài làm” ở từng học sinh để xem đầy đủ câu hỏi, câu trả lời và chấm điểm tự luận, trả lời ngắn hoặc thực hành.</p>
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
                <table className="w-full text-left whitespace-nowrap border-collapse">
                  <thead className="bg-white border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-4 text-sm font-bold text-slate-800 tracking-wider sticky left-0 bg-white z-20 border-r border-slate-200 min-w-[250px] max-w-[250px] w-[250px]">
                        Người tham gia
                      </th>
                      <th className="px-4 py-4 text-sm font-bold text-slate-800 tracking-wider text-center sticky left-[250px] bg-white z-20 border-r border-slate-200 min-w-[120px] max-w-[120px] w-[120px]">
                        <div className="flex flex-col items-center">
                          <span>Điểm</span>
                          <span className="text-xs font-normal text-slate-500 mt-1">
                            {(() => { const currentExam = exams.find(e => e.id === (selectedExamIdForResults || exams[0]?.id)); return currentExam && examUsesWeightedScoring(currentExam) ? `Thang 10 · ${formatPoints(examPointBreakdown(currentExam).total)}đ` : `Hết ${currentExam?.questions.length || 0}`; })()}
                          </span>
                        </div>
                      </th>
                      <th className="px-4 py-4 text-sm font-bold text-slate-800 tracking-wider text-center sticky left-[370px] bg-white z-20 border-r border-slate-200 min-w-[100px] max-w-[100px] w-[100px]">
                        Mã đề
                      </th>
                      {exams.find(e => e.id === (selectedExamIdForResults || exams[0]?.id))?.questions.map((q, idx) => {
                        const currentExamId = selectedExamIdForResults || exams[0]?.id;
                        let examResults = results.filter(r => r.examId === currentExamId);
                        if (selectedClassIdForResults !== 'all') {
                          examResults = examResults.filter(r => {
                            const student = students.find(s => s.id === r.studentId);
                            return getReceiptStudentClassId(exams.find(exam => exam.id === r.examId) || {}, student || { id: r.studentId }, r) === selectedClassIdForResults;
                          });
                        }
                        const correctCount = examResults.filter(r => r.answers?.[q.id] === q.correctAnswer).length;
                        const percentage = examResults.length > 0 ? Math.round((correctCount / examResults.length) * 100) : 0;
                        
                        return (
                          <th key={idx} className="px-2 py-4 text-sm font-bold text-slate-800 tracking-wider text-center border-r border-slate-200 min-w-[60px]">
                            <div className="flex flex-col items-center gap-1">
                              <span>Q{idx + 1}{q.type === 'essay' ? ' · TL' : q.type === 'practical' ? ' · TH' : isShortAnswerQuestion(q) ? ' · TLN' : ''}</span>
                            </div>
                          </th>
                        );
                      })}
                      <th className="px-6 py-4 text-sm font-bold text-slate-800 tracking-wider text-center border-l border-slate-200 min-w-[150px]">
                        Thời gian nộp bài
                      </th>
                      <th className="px-6 py-4 text-sm font-bold text-slate-800 tracking-wider text-center border-l border-slate-200 min-w-[200px]">
                        Chống gian lận
                      </th>
                      <th className="px-6 py-4 text-sm font-bold text-slate-800 tracking-wider text-center border-l border-slate-200 min-w-[100px]">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(() => {
                      let filtered = results
                        .filter(r => r.examId === (selectedExamIdForResults || exams[0]?.id))
                        .filter(r => {
                          if (selectedClassIdForResults === 'all') return true;
                          const student = students.find(s => s.id === r.studentId);
                          return getReceiptStudentClassId(exams.find(exam => exam.id === r.examId) || {}, student || { id: r.studentId }, r) === selectedClassIdForResults;
                        });

                      // Deduplicate by studentId, keeping the latest submission
                      const latestResultsMap = new Map<string, ExamResult>();
                      filtered.forEach(r => {
                        const existing = latestResultsMap.get(r.studentId);
                        if (!existing || new Date(r.submittedAt).getTime() > new Date(existing.submittedAt).getTime()) {
                          latestResultsMap.set(r.studentId, r);
                        }
                      });
                      filtered = Array.from(latestResultsMap.values());

                      // Sort alphabetically by student first name (last word)
                      filtered.sort((a, b) => {
                        const studentA = students.find(s => s.id === a.studentId)?.name || '';
                        const studentB = students.find(s => s.id === b.studentId)?.name || '';
                        
                        const getFirstName = (fullName: string) => {
                          const parts = fullName.trim().split(' ');
                          return parts[parts.length - 1];
                        };

                        const firstNameA = getFirstName(studentA);
                        const firstNameB = getFirstName(studentB);

                        const compare = firstNameA.localeCompare(firstNameB, 'vi');
                        if (compare !== 0) return compare;
                        return studentA.localeCompare(studentB, 'vi');
                      });

                      return filtered.map(result => {
                        const exam = exams.find(e => e.id === result.examId);
                        const student = students.find(s => s.id === result.studentId);
                        const percentage = Math.round((result.score / result.totalQuestions) * 100);
                        const calculatedScore = Math.round((result.score / result.totalQuestions) * 100) / 10;
                        
                        return (
                          <tr key={result.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-3 sticky left-0 bg-white group-hover:bg-slate-50 z-10 border-r border-slate-200 min-w-[250px] max-w-[250px] w-[250px] truncate">
                              <button type="button" onClick={() => setReviewResultId(result.id)} className="block max-w-full truncate font-bold text-blue-700 hover:underline" title="Xem bài làm học sinh">{student?.name || 'Học sinh đã xóa'}</button>
                              <div className="text-xs text-slate-500 mt-0.5">{exam && (classes.find(item => item.id === getReceiptStudentClassId(exam, student || { id: result.studentId }, result))?.name || exam.classNames?.[getReceiptStudentClassId(exam, student || { id: result.studentId }, result) || '']) || 'Chưa được gán lớp'}</div>
                            </td>
                            <td className="px-4 py-3 sticky left-[250px] bg-white group-hover:bg-slate-50 z-10 border-r border-slate-200 text-center font-medium text-slate-800 min-w-[120px] max-w-[120px] w-[120px]">
                              {exam && getExamReceiptSettings(exam).autoPrint && !result.teacherGradedAt && !examUsesWeightedScoring(exam) ? <span className="text-xs text-amber-700">Chờ máy giáo viên chấm</span> : exam && examUsesWeightedScoring(exam) ? (() => {
                                const summary = summarizeExamScore(exam, result, receiptQuestionIsCorrect);
                                return summary.complete
                                  ? <span title={`${formatPoints(summary.earned)}/${formatPoints(summary.max)} điểm`}>{formatPoints(summary.score10)}</span>
                                  : <button type="button" onClick={() => setGradingExamId(exam.id)} className="text-xs font-semibold text-amber-700 underline" title={`Trắc nghiệm ${formatPoints(summary.objectiveEarned)}/${formatPoints(summary.objectiveMax)} điểm`}>Chờ chấm {summary.pendingManual} câu</button>;
                              })() : result.score === 0 ? '0' : `${calculatedScore} (${percentage}%)`}
                            </td>
                          <td className="px-4 py-3 sticky left-[370px] bg-white group-hover:bg-slate-50 z-10 border-r border-slate-200 text-center font-medium text-slate-600 min-w-[100px] max-w-[100px] w-[100px]">
                            {result.examVersion || 'Gốc'}
                          </td>
                          {exam ? (
                            exam.questions.map((q, idx) => {
                              const submittedQuestion = versionQuestions(exam, result.examVersion).find(item => item.id === q.id) || q;
                              const studentAns = result.answers?.[q.id];
                              const grade = canTeacherGradeQuestion(q) ? result.manualGrades?.[q.id] : undefined;
                              const manual = isManualQuestion(q);
                              const answerLabel = receiptAnswerText(submittedQuestion, studentAns);
                              const isCorrect = grade ? grade.points >= questionMaxPoints(q) : receiptQuestionIsCorrect(submittedQuestion, studentAns);
                              const isUnanswered = studentAns === undefined || studentAns === null || studentAns === '';
                              const background = manual && !grade ? 'bg-amber-50/60' : isUnanswered && !grade ? 'bg-slate-50/50' : isCorrect ? 'bg-emerald-50/40' : 'bg-red-50/40';
                              return (
                                <td key={q.id} className={`px-2 py-3 text-center border-r border-slate-200 ${background}`}>
                                  <button type="button" onClick={() => setReviewResultId(result.id)} className="max-w-[160px] whitespace-normal break-words text-sm hover:underline" title={`Câu ${idx + 1}: ${answerLabel}${grade?.comment ? ` – ${grade.comment}` : ''}`}>
                                    <span className={`line-clamp-2 ${isUnanswered ? 'text-slate-400' : 'font-semibold text-slate-800'}`}>{manual ? grade ? `${formatPoints(grade.points)}đ` : 'Xem / Chấm' : answerLabel}</span>
                                    {!manual && grade && <span className="block text-xs font-semibold text-blue-700">GV: {formatPoints(grade.points)}đ</span>}
                                  </button>
                                </td>
                              );
                            })
                          ) : (
                            <td colSpan={100} className="px-6 py-4 text-slate-400 text-sm">Không có dữ liệu chi tiết</td>
                          )}
                          <td className="px-6 py-4 text-center text-sm text-slate-500 border-l border-slate-200">
                            {new Date(result.submittedAt).toLocaleString('vi-VN')}
                          </td>
                          <td className="px-6 py-4 text-center text-sm text-slate-500 border-l border-slate-200">
                            {result.cheatEvents ? (
                              <div className="flex flex-col gap-1 items-start text-xs">
                                {result.cheatEvents.rightClicks > 0 && (
                                  <span className="text-red-600 bg-red-50 px-2 py-1 rounded-md w-full text-left">
                                    Chuột phải: {result.cheatEvents.rightClicks} lần
                                  </span>
                                )}
                                {result.cheatEvents.tabChanges > 0 && (
                                  <span className="text-orange-600 bg-orange-50 px-2 py-1 rounded-md w-full text-left">
                                    Đổi tab/ẩn: {result.cheatEvents.tabChanges} lần
                                  </span>
                                )}
                                {result.cheatEvents.windowResizes > 0 && (
                                  <span className="text-yellow-600 bg-yellow-50 px-2 py-1 rounded-md w-full text-left">
                                    Đổi kích thước: {result.cheatEvents.windowResizes} lần
                                  </span>
                                )}
                                {result.cheatEvents.rightClicks === 0 && result.cheatEvents.tabChanges === 0 && result.cheatEvents.windowResizes === 0 && (
                                  <span className="text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md w-full text-center">
                                    Không có
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-center border-l border-slate-200">
                            <button type="button" disabled={!exam} onClick={() => setReviewResultId(result.id)} className="mb-2 flex items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"><Eye className="h-4 w-4" />Xem bài làm</button>
                            {exam && examHasManualQuestions(exam) && (result.receiptPrintedAt || result.teacherPrint?.status === 'sent'
                              ? <span className="mr-1 text-xs font-medium text-emerald-700" title="Học sinh ký phiếu này một lần">Đã in phiếu</span>
                              : receiptReadyToSign(exam, result) ? <span className="mr-1 text-xs font-semibold text-violet-700">Chờ in phiếu</span> : null)}
                            <button type="button" disabled={!exam || !student} onClick={async () => {
                              if (!exam || !student) return;
                              if (examHasManualQuestions(exam) && !receiptReadyToSign(exam, result) && !window.confirm('Bài này chưa chấm xong phần tự luận / thực hành. Học sinh chỉ ký phiếu một lần, nên phiếu in bây giờ sẽ không có điểm cuối cùng. Vẫn mở phiếu?')) return;
                              if (examHasManualQuestions(exam) && (result.receiptPrintedAt || result.teacherPrint?.status === 'sent') && !window.confirm('Phiếu ký của em này đã được in. Chỉ in lại khi phiếu bị mất hoặc hỏng – học sinh không cần ký thêm phiếu khác. Mở lại phiếu?')) return;
                              const receiptExam = { ...exam, classNames: { ...exam.classNames, ...Object.fromEntries(classes.map(item => [item.id, item.name])) } };
                              try {
                                const grade = getExamReceiptSettings(exam).autoPrint ? gradeSubmittedExam(exam, { ...result, teacherId: result.teacherId || exam.teacherId || '' }) : { score: result.score, totalQuestions: result.totalQuestions };
                                if (getExamReceiptSettings(exam).autoPrint) await setDoc(doc(db, 'results', result.id), { ...grade, teacherGradedAt: new Date().toISOString() }, { merge: true });
                                // The station never prints a receipt the teacher already opened for signing.
                                if (examHasManualQuestions(exam) && !result.receiptPrintedAt && receiptReadyToSign(exam, result)) await setDoc(doc(db, 'results', result.id), { receiptPrintedAt: new Date().toISOString() }, { merge: true });
                                setReceiptHtml(buildExamReceiptHtml(receiptExam, student, { ...result, ...grade }, activeSessions.find(item => item.studentId === result.studentId && item.examId === result.examId)?.startTime));
                                setShowReceipt(true);
                              } catch (error) { alert(error instanceof Error ? error.message : 'Không thể chấm và mở phiếu.'); }
                            }} className="rounded-lg p-2 text-blue-600 hover:bg-blue-50 disabled:opacity-40" title="Xem / in phiếu ký" aria-label="Xem / in phiếu ký"><Printer className="h-5 w-5" /></button>
                            <button
                              onClick={() => handleDeleteResult(result.id)}
                              className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title="Xóa kết quả"
                            >
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })})()}
                    {results
                      .filter(r => r.examId === (selectedExamIdForResults || exams[0]?.id))
                      .filter(r => {
                        if (selectedClassIdForResults === 'all') return true;
                        const student = students.find(s => s.id === r.studentId);
                        return getReceiptStudentClassId(exams.find(exam => exam.id === r.examId) || {}, student || { id: r.studentId }, r) === selectedClassIdForResults;
                      }).length === 0 && (
                      <tr>
                        <td colSpan={100} className="px-6 py-8 text-center text-slate-500">
                          Chưa có kết quả thi nào cho kỳ thi này.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reviewResultId && (() => {
            const selectedResult = results.find(result => result.id === reviewResultId);
            const reviewExam = exams.find(exam => exam.id === selectedResult?.examId);
            if (!reviewExam) return null;
            return <ExamSubmissionReview
              key={reviewExam.id}
              exam={reviewExam}
              results={latestExamResults(reviewExam.id).filter(result => selectedClassIdForResults === 'all' || getReceiptStudentClassId(reviewExam, students.find(student => student.id === result.studentId) || { id: result.studentId }, result) === selectedClassIdForResults)}
              resultId={reviewResultId}
              studentName={result => students.find(student => student.id === result.studentId)?.name || 'Học sinh đã xóa'}
              classLabel={result => {
                const classId = getReceiptStudentClassId(reviewExam, students.find(student => student.id === result.studentId) || { id: result.studentId }, result);
                return classes.find(item => item.id === classId)?.name || reviewExam.classNames?.[classId || ''] || '';
              }}
              onSelect={setReviewResultId}
              onSaveGrade={async (resultId, questionId, grade) => {
                await updateDoc(doc(db, 'results', resultId), { [`manualGrades.${questionId}`]: grade, manualGradedAt: grade.gradedAt });
              }}
              onPrint={result => {
                const receiptExam = { ...reviewExam, classNames: { ...reviewExam.classNames, ...Object.fromEntries(classes.map(item => [item.id, item.name])) } };
                const student = students.find(item => item.id === result.studentId) || { id: result.studentId, name: 'Học sinh đã xóa' };
                try {
                  const automatic = gradeSubmittedExam(reviewExam, { ...result, examId: reviewExam.id, teacherId: reviewExam.teacherId || '' });
                  setReceiptHtml(buildExamReceiptHtml(receiptExam, student, { ...result, ...automatic }, activeSessions.find(item => item.studentId === result.studentId && item.examId === reviewExam.id)?.startTime));
                  setReviewResultId(null);
                  setShowReceipt(true);
                } catch (error) { window.alert(error instanceof Error ? error.message : 'Không thể mở phiếu.'); }
              }}
              onClose={() => setReviewResultId(null)}
            />;
          })()}

          {gradingExamId && (() => {
            const gradingExam = exams.find(exam => exam.id === gradingExamId);
            if (!gradingExam) return null;
            return (
              <ExamManualGradingPanel
                exam={gradingExam}
                results={latestExamResults(gradingExam.id)}
                studentName={result => students.find(s => s.id === result.studentId)?.name || 'Học sinh đã xóa'}
                classLabel={result => {
                  const student = students.find(s => s.id === result.studentId);
                  const classId = getReceiptStudentClassId(gradingExam, student || { id: result.studentId }, result);
                  return classes.find(item => item.id === classId)?.name || gradingExam.classNames?.[classId || ''] || '';
                }}
                onClose={() => setGradingExamId(null)}
                signTiming={getExamReceiptSettings(gradingExam).autoPrint || receiptSignTiming(gradingExam) === 'after-grading' ? receiptSignTiming(gradingExam) : undefined}
              />
            );
          })()}

          {teacherTab === 'scanning' && (
            <div className="max-w-4xl mx-auto">
              <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-800 mb-4 flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-100 text-indigo-600 rounded-xl flex items-center justify-center">
                    <Camera className="w-6 h-6" />
                  </div>
                  Chấm phiếu trắc nghiệm bằng AI
                </h2>
                <p className="text-slate-600 mb-8 max-w-2xl">
                  Tính năng OMR AI giúp bạn chấm điểm các bài thi trắc nghiệm trên giấy một cách tự động. 
                  Sử dụng camera để quét mã Số báo danh, Mã đề thi và Đáp án học sinh đã chọn.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
                  <div className="space-y-6">
                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100">
                      <label className="block text-sm font-bold text-slate-700 mb-2 uppercase tracking-wide">
                        Bước 1: Chọn kỳ thi
                      </label>
                      <div className="relative">
                        <select 
                          className="w-full pl-4 pr-10 py-3 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none appearance-none transition-all"
                          value={selectedExamIdForScan}
                          onChange={e => setSelectedExamIdForScan(e.target.value)}
                        >
                          <option value="">-- Danh sách kỳ thi --</option>
                          {exams.filter(e => e.status !== 'draft').map(exam => (
                            <option key={exam.id} value={exam.id}>{exam.title}</option>
                          ))}
                        </select>
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                          <ChevronRight className="w-5 h-5 text-slate-400 rotate-90" />
                        </div>
                      </div>
                      {selectedExamIdForScan && (() => {
                        const selected = exams.find(exam => exam.id === selectedExamIdForScan);
                        return selected ? <p className="mt-3 rounded-lg bg-indigo-50 p-3 text-sm font-semibold text-indigo-800">Phiếu chấm gồm đúng {choiceQuestionEntries(selected.questions).length} câu trắc nghiệm theo đề đã chọn.</p> : null;
                      })()}
                    </div>

                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100">
                      <label className="block text-sm font-bold text-slate-700 mb-4 uppercase tracking-wide">
                        Bước 2: Quét phiếu
                      </label>
                      <button 
                        disabled={!selectedExamIdForScan || !choiceQuestionEntries(exams.find(exam => exam.id === selectedExamIdForScan)?.questions || []).length}
                        onClick={() => setIsScannerOpen(true)}
                        className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-xl shadow-indigo-200 group"
                      >
                        <Camera className="w-6 h-6 group-hover:scale-110 transition-transform" />
                        Bắt đầu Camera & Quét
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="flex gap-4">
                      <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold shrink-0">1</div>
                      <div>
                        <h4 className="font-bold text-slate-800 text-sm">Căn chỉnh phiếu</h4>
                        <p className="text-xs text-slate-500">Giữ camera vuông góc, đảm bảo thấy rõ các ô tròn SBD và Mã đề.</p>
                      </div>
                    </div>
                    <div className="flex gap-4">
                      <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold shrink-0">2</div>
                      <div>
                        <h4 className="font-bold text-slate-800 text-sm">Nhận diện tự động</h4>
                        <p className="text-xs text-slate-500">AI sẽ tự động đọc Số báo danh và Mã đề thi để gán điểm cho đúng học sinh.</p>
                      </div>
                    </div>
                    <div className="flex gap-4">
                      <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold shrink-0">3</div>
                      <div>
                        <h4 className="font-bold text-slate-800 text-sm">So sánh đáp án</h4>
                        <p className="text-xs text-slate-500">Hệ thống so sánh với đáp án (kể cả đề đã trộn) và tính điểm ngay lập tức.</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              
              {isScannerOpen && (
                <OMRScanner 
                  examId={selectedExamIdForScan}
                  exams={exams}
                  students={students}
                  classes={classes}
                  teacherId={currentUser === 'admin' ? auth.currentUser?.uid || 'admin' : currentUser?.id || ''}
                  isAdministrator={currentUser === 'admin'}
                  onClose={() => setIsScannerOpen(false)}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {showReceipt && receiptHtml && <ExamReceiptDialog html={receiptHtml} onClose={() => setShowReceipt(false)} />}
      {classReceiptExam && <ExamClassReceiptsDialog
        key={classReceiptExam.id}
        exam={classReceiptExam}
        classes={classes}
        students={students}
        results={results}
        sessions={classReceiptSessions}
        access={resolveTeacherAccessScope(currentUser, auth.currentUser?.uid)}
        initialClassId={selectedClassIdForResults}
        dataReady={resultsReady}
        sessionsLoading={classReceiptSessionsLoading}
        sessionsError={classReceiptSessionsError}
        onClose={() => setClassReceiptExamId(null)}
      />}
      {/* Exam Editor Modal */}
      {isExamModalOpen && editingExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
              <h3 className="text-xl font-bold text-slate-800">Tạo / Chỉnh sửa Kỳ thi</h3>
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => {
                    setIsExamModalOpen(false);
                    setEditingExam(null);
                  }}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-200 rounded-lg font-medium transition-colors"
                >
                  Hủy
                </button>
                <button 
                  onClick={handleSaveExam}
                  className="flex items-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors"
                >
                  <Save className="w-4 h-4" />
                  Lưu kỳ thi
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6 bg-slate-50">
              <div className="max-w-3xl mx-auto space-y-6">
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Kiểm tra trước khi mở kỳ thi">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-base font-bold text-slate-900">Kiểm tra tính sẵn sàng</h4>
                    <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">Không thay đổi dữ liệu</span>
                  </div>
                  {assessExamReadiness(editingExam).length === 0
                    ? <p className="mt-2 text-sm text-emerald-800">✓ Chưa phát hiện vấn đề cơ bản về đề, đáp án và thời lượng. Vẫn cần giáo viên kiểm tra nội dung trước khi mở thi.</p>
                    : <ul className="mt-3 space-y-2">
                        {assessExamReadiness(editingExam).map((issue, index) => (
                          <li key={index} className={`rounded-lg px-3 py-2 text-sm ${issue.level === 'blocker' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
                            {issue.level === 'blocker' ? 'Cần sửa: ' : 'Lưu ý: '}{issue.message}
                          </li>
                        ))}
                      </ul>}
                  <p className="mt-3 text-xs text-slate-500">Bản nháp vẫn được lưu bình thường. Khi mở thi, hệ thống chặn các lỗi nghiêm trọng và yêu cầu xác nhận các cảnh báo.</p>
                </section>
                <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h4 className="text-base font-bold text-slate-900">Loại hình khảo thí & cấu trúc đề</h4>
                  <label className="block text-sm font-semibold text-slate-700" htmlFor="exam-profile">Chế độ giao diện thí sinh</label>
                  <select id="exam-profile" disabled={editingExam.status !== 'draft'}
                    value={isExamProfile(editingExam.examProfile) ? editingExam.examProfile : ''}
                    onChange={event => {
                      if (editingExam.status !== 'draft') return;
                      const next = { ...editingExam };
                      if (isExamProfile(event.target.value)) next.examProfile = event.target.value;
                      else delete next.examProfile;
                      setEditingExam(next);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm disabled:bg-slate-100">
                    <option value="">Tương thích đề cũ – xem toàn bộ</option>
                    {Object.entries(EXAM_PROFILES).map(([key,profile]) => <option key={key} value={key}>{profile.label}</option>)}
                  </select>
                  <p className="text-sm text-slate-600">{isExamProfile(editingExam.examProfile) ? EXAM_PROFILES[editingExam.examProfile].description : 'Giữ bố cục đề hiện tại. Không đổi cách chấm điểm.'}</p>
                  {editingExam.status !== 'draft' && <p className="text-xs text-amber-800">Không đổi chế độ giao diện sau khi đã công bố để tránh ảnh hưởng lượt thi.</p>}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {Array.from(editingExam.questions.reduce((map, question) => {
                      const label = questionGroup(question);
                      const current = map.get(label) || { count: 0, points: 0 };
                      map.set(label, { count: current.count + 1, points: current.points + questionMaxPoints(question) });
                      return map;
                    }, new Map<string, { count: number; points: number }>())).map(([label,stat]) =>
                      <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs font-medium text-slate-600">{label}</p>
                        <p className="mt-1 text-lg font-bold text-slate-900">{stat.count} câu</p>
                        <p className="text-xs text-slate-500">{formatPoints(stat.points)} điểm cấu hình</p>
                      </div>)}
                  </div>
                  {editingExam.examProfile === 'thpt' && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Dùng Question Studio → Đúng/Sai nhiều ý cho câu gồm nhiều mệnh đề. Thang chấm và số câu phụ thuộc môn thi; kiểm tra quy định trước khi sử dụng. Chế độ này không tự chuyển điểm thành điểm thi tốt nghiệp chính thức.</p>}
                  <p className="text-xs text-slate-500">Cấu hình mới là tùy chọn; đề cũ, mã đề, bài nộp và điểm đã lưu không được chuyển đổi.</p>
                </section>
                {/* Exam Settings */}
                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
                  <h4 className="font-bold text-slate-800 text-lg border-b border-slate-100 pb-2">Thông tin chung</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Tên kỳ thi</label>
                      <input 
                        type="text" 
                        value={editingExam.title}
                        onChange={(e) => setEditingExam({...editingExam, title: e.target.value})}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Thời gian làm bài (phút)</label>
                      <input 
                        type="number" 
                        min="1"
                        value={editingExam.durationMinutes}
                        onChange={(e) => setEditingExam({...editingExam, durationMinutes: parseInt(e.target.value) || 0})}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-slate-700 mb-1">Thời gian mở thi</label>
                      <input 
                        type="datetime-local" 
                        value={editingExam.startTime || ''}
                        onChange={(e) => setEditingExam({...editingExam, startTime: e.target.value})}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h4 className="flex items-center gap-2 text-lg font-bold text-slate-800"><Printer size={20} />Phiếu xác nhận nộp bài</h4>
                  <p className="text-sm text-slate-500">Phiếu A4 theo Mẫu số 01: thông tin học sinh, bảng đáp án, kết quả và chữ ký học sinh / giám thị. Máy giáo viên nhận bài, chấm lại theo đúng mã đề, lưu điểm rồi lần lượt gửi lệnh in.</p>
                  <p className="rounded-lg bg-blue-50 p-3 text-sm font-semibold text-blue-800">Phiếu có đúng {choiceQuestionEntries(editingExam.questions).length} câu trắc nghiệm; {editingExam.questions.length - choiceQuestionEntries(editingExam.questions).length} câu thuộc các phần khác. Số ô tự cập nhật theo đề, không thêm câu trống.</p>
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="text-sm font-medium text-slate-700">Tên trường<input value={getExamReceiptSettings(editingExam).schoolName} onChange={event => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), schoolName: event.target.value } })} placeholder="TH & THCS Na Rì 1" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
                    <label className="text-sm font-medium text-slate-700">Môn kiểm tra<input value={getExamReceiptSettings(editingExam).subject} onChange={event => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), subject: event.target.value } })} placeholder="Ví dụ: Toán 8" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
                    <label className="text-sm font-medium text-slate-700 md:col-span-2">Họ và tên giám thị<input type="text" maxLength={160} value={getExamReceiptSettings(editingExam).invigilatorName} onChange={event => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), invigilatorName: event.target.value } })} placeholder="Nhập họ và tên giám thị để in trên phiếu" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
                  </div>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={getExamReceiptSettings(editingExam).autoPrint} onChange={event => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), autoPrint: event.target.checked } })} />Tự động in tại máy giáo viên khi nhận bài nộp</label>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={getExamReceiptSettings(editingExam).includeCorrectAnswers} onChange={event => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), includeCorrectAnswers: event.target.checked } })} />In đáp án đúng và kết quả từng câu trên phiếu</label>
                  <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={getExamReceiptSettings(editingExam).includeWrittenQuestions} onChange={event => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), includeWrittenQuestions: event.target.checked } })} />In nội dung câu hỏi tự luận / trả lời ngắn trên phiếu</label>
                  {examHasManualQuestions(editingExam) && (
                    <fieldset className="rounded-lg border border-violet-200 bg-violet-50/60 p-3">
                      <legend className="px-1 text-sm font-semibold text-violet-900">Học sinh chỉ ký phiếu một lần – in phiếu khi nào?</legend>
                      {([
                        ['after-grading', 'Sau khi chấm xong tự luận / thực hành (khuyên dùng)', 'Lúc nộp bài chưa in. Thầy cô tích xong câu cuối của em nào, trạm in tự in phiếu có điểm cuối cùng cho em đó.'],
                        ['at-submit', 'Ngay khi học sinh nộp bài', 'Phiếu ghi điểm trắc nghiệm và mã đối chiếu bài làm. Điểm tự luận / thực hành công bố trên hệ thống, không in phiếu thứ hai.'],
                      ] as const).map(([value, title, hint]) => (
                        <label key={value} className="mt-2 flex cursor-pointer items-start gap-2 text-sm">
                          <input type="radio" className="mt-1" name="sign-timing" checked={receiptSignTiming(editingExam) === value} onChange={() => setEditingExam({ ...editingExam, receiptSettings: { ...getExamReceiptSettings(editingExam), signTiming: value } })} />
                          <span><span className="font-semibold text-slate-800">{title}</span><span className="block text-xs text-slate-600">{hint}</span></span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <p className="text-xs text-slate-500">Bật trạm in trên máy giáo viên trước giờ thi và cấu hình Chrome in không cần xác nhận. Máy học sinh chỉ nộp bài; giáo viên có thể in lại tại tab Kết quả. Nếu các học sinh khác còn thi, thầy có thể bỏ chọn in đáp án đúng.</p>
                </div>

                {/* Questions */}
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                    <div>
                      <h4 className="font-bold text-slate-800 text-lg">Danh sách câu hỏi ({editingExam.questions.length})</h4>
                      {(() => {
                        const breakdown = examPointBreakdown(editingExam);
                        return (
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                            <span className="font-semibold text-slate-800">Tổng điểm đề: {formatPoints(breakdown.total)}</span>
                            <span>Trắc nghiệm {formatPoints(breakdown.objective)}</span>
                            <span className="text-violet-700">Tự luận {formatPoints(breakdown.essay)}</span>
                            <span className="text-emerald-700">Thực hành {formatPoints(breakdown.practical)}</span>
                            <span className="text-slate-500">→ quy về thang 10</span>
                            <span className="text-blue-700">Điểm mỗi câu/ý chấm từ 0,25đ, tăng theo bước 0,25đ</span>
                            <label className="flex items-center gap-1.5 text-slate-600"><input type="checkbox" checked={Boolean(editingExam.roundScoreToInteger)} onChange={event => setEditingExam({ ...editingExam, roundScoreToInteger: event.target.checked })} />Làm tròn điểm tổng về số nguyên</label>
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={handleAddEssayQuestion}
                        className="flex items-center gap-1 px-3 py-1.5 bg-violet-50 border border-violet-200 hover:bg-violet-100 text-violet-700 rounded-lg text-sm font-semibold transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Thêm câu Tự luận
                      </button>
                      <button
                        onClick={handleAddPracticalQuestion}
                        className="flex items-center gap-1 px-3 py-1.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-700 rounded-lg text-sm font-semibold transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Thêm bài Thực hành
                      </button>
                      <button 
                        onClick={() => setIsImportModalOpen(true)}
                        className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors"
                      >
                        <Upload className="w-4 h-4" /> Nhập từ Word/Excel
                      </button>
                      <button 
                        onClick={handleAddMatchingQuestion}
                        className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Thêm câu hỏi Ghép nối
                      </button>
                      <button 
                        onClick={handleAddShortAnswerQuestion}
                        className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Thêm câu hỏi Trả lời ngắn
                      </button>
                      <button 
                        onClick={handleAddTrueFalseQuestion}
                        className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Thêm câu hỏi Đúng/Sai
                      </button>
                      <button 
                        onClick={handleAddQuestion}
                        className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Thêm câu hỏi
                      </button>
                    </div>
                  </div>

                  {editingExam.questions.map((q, qIdx) => {
                    const prompt = q.type === 'practical' ? readPracticalPrompt(q.text) : null;
                    return (
                    <div key={q.id} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative group">
                      <button 
                        onClick={() => handleDeleteQuestion(q.id)}
                        className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-all"
                        title="Xóa câu hỏi"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                      
                      <div className="mb-4 pr-10">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <label className="block text-sm font-bold text-slate-700">Câu {qIdx + 1}:</label>
                          {q.type === 'essay' && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-700">Tự luận</span>}
                          {q.type === 'practical' && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">Thực hành</span>}
                          {isManualQuestion(q) && (q.rubric || []).length > 0 ? (
                            <span className="ml-auto text-sm font-semibold text-slate-700">{formatPoints(questionMaxPoints(q))} điểm</span>
                          ) : (
                            <label className="ml-auto flex items-center gap-1.5 text-sm text-slate-600">Điểm
                              <input type="number" min={0.25} max={10} step={0.25} value={q.points ?? 1} onChange={event => handleUpdateQuestion(q.id, 'points', Math.max(0.25, Math.min(10, Number(event.target.value) || 1)))} className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right" aria-label={`Điểm câu ${qIdx + 1}`} />
                            </label>
                          )}
                        </div>
                        <RichTextEditor
                          value={prompt ? prompt.main : q.text}
                          onChange={val => {
                            if (!prompt) return handleUpdateQuestion(q.id, 'text', val);
                            updatePractical(q.id, current => ({ ...current, text: writePracticalPrompt(val, readPracticalPrompt(current.text).parts) }));
                          }}
                          placeholder={prompt ? "Nhập yêu cầu chung..." : "Nhập nội dung câu hỏi..."}
                        />
                        {prompt && (
                          <section className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3" aria-label="Các ý của câu thực hành">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-700">Các ý thực hành (a, b, c…)</span>
                              <button type="button" disabled={prompt.parts.length >= 26} onClick={() => {
                                const id = crypto.randomUUID();
                                updatePractical(q.id, current => {
                                  const { main, parts } = readPracticalPrompt(current.text);
                                  return parts.length >= 26 ? current : { ...current, text: writePracticalPrompt(main, [...parts, { id, html: '<p></p>' }]) };
                                });
                              }} className="flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-sm font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50">
                                <Plus className="h-4 w-4" /> Thêm ý {prompt.parts.length < 26 ? partLabel(prompt.parts.length) : ''}
                              </button>
                            </div>
                            {!prompt.parts.length && <p className="text-xs text-slate-500">Thêm ý nếu câu có nhiều nhiệm vụ. Câu một nhiệm vụ vẫn dùng nội dung chung như trước.</p>}
                            {prompt.parts.length > 0 && (q.rubric || []).some(item => partIndex(item.text) < 0 || partIndex(item.text) >= prompt.parts.length) && (
                              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2" aria-label="Chuyển tiêu chí cũ vào từng ý">
                                <p className="text-sm font-semibold text-amber-900">Chuyển tiêu chí cũ vào từng ý</p>
                                <p className="text-xs text-amber-800">Chọn đúng ý cho từng tiêu chí đã có. Tiêu chí sẽ chuyển ngay xuống dưới ý tương ứng, không đổi điểm.</p>
                                {(q.rubric || []).filter(item => partIndex(item.text) < 0 || partIndex(item.text) >= prompt.parts.length).map(item => (
                                  <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-md bg-white p-2">
                                    <span className="min-w-0 flex-1 break-words text-sm">{item.text.replace(partPrefix, '') || 'Tiêu chí chưa đặt tên'} · {formatPoints(item.points)}đ</span>
                                    <select aria-label={'Chuyển tiêu chí ' + item.text + ' vào ý'} value="" onChange={event => {
                                      if (event.target.value === '') return;
                                      const target = Number(event.target.value);
                                      handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, text: partCriterion(entry.text, target) } : entry));
                                    }} className="rounded-md border border-amber-300 bg-white px-2 py-1 text-sm">
                                      <option value="" disabled>Chọn ý</option>
                                      {prompt.parts.map((part, index) => <option key={part.id} value={index}>Ý {partLabel(index)}</option>)}
                                    </select>
                                  </div>
                                ))}
                              </div>
                            )}
                            {prompt.parts.map((part, index) => {
                              const config = q.practicalParts?.find(entry => entry.id === part.id) || { id: part.id, mode: q.practicalMode || 'file', acceptedFiles: q.acceptedFiles || 'any' };
                              const setPartConfig = (patch: Partial<import('../lib/examManualGrading').PracticalPartConfig>) => updatePractical(q.id, current => ({
                                ...current, practicalParts: readPracticalPrompt(current.text).parts.map(p => {
                                  const previous = current.practicalParts?.find(entry => entry.id === p.id) || { id: p.id, mode: current.practicalMode || 'file', acceptedFiles: current.acceptedFiles || 'any' };
                                  return p.id === part.id ? { ...previous, ...patch } : previous;
                                })
                              }));
                              return (
                              <div key={part.id} className="space-y-3 rounded-xl border border-teal-200 bg-white p-3 md:p-4">
                                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2">
                                  <span className="font-bold text-teal-800">Ý {partLabel(index)}</span>
                                  <span className="ml-auto text-sm text-slate-600">{formatPoints((q.rubric || []).filter(item => partIndex(item.text) === index).reduce((sum, item) => sum + item.points, 0))} điểm</span>
                                  <button type="button" title={'Xóa ý ' + partLabel(index)} aria-label={'Xóa ý ' + partLabel(index)} onClick={() => removePracticalPart(q.id, part.id)} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                                </div>
                                <RichTextEditor value={part.html} onChange={val => updatePractical(q.id, current => {
                                  const { main, parts } = readPracticalPrompt(current.text);
                                  return parts.some(entry => entry.id === part.id) ? { ...current, text: writePracticalPrompt(main, parts.map(entry => entry.id === part.id ? { ...entry, html: val } : entry)) } : current;
                                })} placeholder={'Nhập yêu cầu của ý ' + partLabel(index)} minHeight="min-h-[48px]" />
                            {(
                              <div className="flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                                <div className="flex flex-wrap gap-2 text-sm">
                                  <span className="w-full font-semibold text-emerald-900">Cách nhận bài – Ý {partLabel(index)}</span>
                                  {([['file', 'Nộp tệp hoặc liên kết'], ['link', 'Chỉ nộp liên kết (URL)'], ['observe', 'Giáo viên chấm trực tiếp tại lớp']] as const).map(([mode, label]) => (
                                    <label key={mode} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 ${ config.mode === mode ? 'border-emerald-500 bg-white font-semibold text-emerald-800' : 'border-emerald-200 text-slate-600'}`}>
                                      <input type="radio" name={`practical-mode-${q.id}-${part.id}`} checked={config.mode === mode} onChange={() => setPartConfig({ mode })} />{label}
                                    </label>
                                  ))}
                                </div>
                                {config.mode === 'file' ? (
                                  <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">Loại tệp học sinh nộp:
                                    <select value={config.acceptedFiles} onChange={event => setPartConfig({ acceptedFiles: event.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1">
                                      {PRACTICAL_FILE_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
                                    </select>
                                    <span className="text-xs text-slate-500">Tệp tối đa 500 KB; có thể nộp liên kết thay tệp.</span>
                                  </label>
                                ) : config.mode === 'link' ? <p className="text-xs text-slate-600">Học sinh dán liên kết HTTPS đã cấp quyền xem; giáo viên mở liên kết để chấm.</p> : (
                                  <p className="text-xs text-slate-600">Học sinh làm bài trên máy, thầy cô quan sát trong giờ. Khi học sinh bấm Nộp bài, mở Kết quả → Chấm tự luận & thực hành (dùng được trên điện thoại) và tích tiêu chí.</p>
                                )}
                              </div>
                            )}

                            <div className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-bold text-blue-900">Tiêu chí chấm – Ý {partLabel(index)}</span>
                                <button type="button" onClick={() => handleUpdateRubric(q.id, rubric => [...rubric, newRubricItem(partCriterion('', index), 0.25)])} className="flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-800"><Plus className="h-4 w-4" />Thêm {q.type === 'essay' ? 'ý' : 'tiêu chí'}</button>
                              </div>
                              {q.type === 'practical' && config.mode === 'file' && autoCheckOptionsFor(config.acceptedFiles).length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-sky-50 p-2">
                                  <span className="text-xs font-semibold text-sky-900">Thêm nhanh tiêu chí máy tự kiểm tra:</span>
                                  {autoCheckOptionsFor(config.acceptedFiles).map(option => (
                                    <button key={option.kind} type="button" onClick={() => handleUpdateRubric(q.id, rubric => [...rubric, { ...newRubricItem(partCriterion(option.criterion, index), 0.5), auto: { kind: option.kind, ...(option.defaultValue ? { value: option.defaultValue } : {}) } }])} className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100">+ {option.criterion}</button>
                                  ))}
                                </div>
                              )}
                              {(q.rubric || []).filter(item => partIndex(item.text) === index).map((item, itemIndex) => (
                                <div key={item.id} className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                  <span className="w-6 shrink-0 text-center text-sm font-bold text-slate-400">{itemIndex + 1}</span>
                                  <input value={prompt && prompt.parts.length > 0 && partIndex(item.text) < prompt.parts.length ? item.text.replace(partPrefix, '') : item.text} onChange={event => {
                                    const value = event.target.value;
                                    handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, text: prompt && partIndex(entry.text) >= 0 && partIndex(entry.text) < prompt.parts.length ? partCriterion(value, partIndex(entry.text)) : value } : entry));
                                  }} placeholder={q.type === 'essay' ? 'Nội dung ý học sinh cần nêu' : 'Điều quan sát được trong bài làm'} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" aria-label={`Nội dung ${q.type === 'essay' ? 'ý' : 'tiêu chí'} ${itemIndex + 1}`} />
                                  <input type="number" min={0.25} max={10} step={0.25} value={item.points} onChange={event => handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, points: Math.max(0.25, Math.min(10, Number(event.target.value) || 0.25)) } : entry))} className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-right text-sm" aria-label={`Điểm ${q.type === 'essay' ? 'ý' : 'tiêu chí'} ${itemIndex + 1}`} />
                                  <span className="text-xs text-slate-500">đ</span>
                                  <button type="button" onClick={() => handleUpdateRubric(q.id, rubric => rubric.filter(entry => entry.id !== item.id))} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500" title="Xóa dòng này"><Trash2 className="h-4 w-4" /></button>
                                </div>
                                {prompt && prompt.parts.length > 0 && (
                                    <label className="ml-8 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                      Chuyển sang ý khác:
                                      <select aria-label={'Ý của tiêu chí ' + (itemIndex + 1)} value={partIndex(item.text) < prompt.parts.length ? partIndex(item.text) : -1} onChange={event => {
                                        const index = Number(event.target.value);
                                        handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, text: partCriterion(entry.text, index) } : entry));
                                      }} className="rounded-md border border-slate-300 bg-white px-2 py-1">
                                        {prompt.parts.map((part, index) => <option key={part.id} value={index}>Ý {partLabel(index)}</option>)}
                                      </select>
                                    </label>
                                  )}
                                  {q.type === 'practical' && config.mode === 'file' && autoCheckOptionsFor(config.acceptedFiles).length > 0 && (
                                  <div className="ml-8 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                    <span>Máy kiểm tra:</span>
                                    <select value={item.auto?.kind || ''} onChange={event => {
                                      const option = autoCheckOption(event.target.value);
                                      handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id !== item.id ? entry : option ? { ...entry, auto: { kind: option.kind, ...(option.defaultValue ? { value: option.defaultValue } : {}) } } : (({ auto: _removed, ...rest }) => rest)(entry)));
                                    }} className="rounded-md border border-slate-300 bg-white px-2 py-1" aria-label={`Máy kiểm tra tiêu chí ${itemIndex + 1}`}>
                                      <option value="">Không – thầy cô tự xem</option>
                                      {autoCheckOptionsFor(config.acceptedFiles).map(option => <option key={option.kind} value={option.kind}>{option.label}</option>)}
                                    </select>
                                    {autoCheckOption(item.auto?.kind)?.input && (
                                      <input
                                        type={autoCheckOption(item.auto?.kind)?.input === 'number' ? 'number' : 'text'}
                                        min={1}
                                        value={item.auto?.value || ''}
                                        placeholder={autoCheckOption(item.auto?.kind)?.placeholder || ''}
                                        onChange={event => handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id && entry.auto ? { ...entry, auto: { ...entry.auto, value: event.target.value.slice(0, 120) } } : entry))}
                                        className={`rounded-md border border-slate-300 px-2 py-1 ${autoCheckOption(item.auto?.kind)?.input === 'number' ? 'w-16' : 'w-56'}`}
                                        aria-label={`Giá trị máy kiểm tra tiêu chí ${itemIndex + 1}`}
                                      />
                                    )}
                                  </div>
                                )}
                                </div>
                              ))}
                              {!(q.rubric || []).some(item => partIndex(item.text) === index) && <p className="text-xs text-amber-700">Chưa có tiêu chí cho ý này. Thêm tiêu chí để xác định điểm của ý.</p>}
                            </div>
                              </div>
                            ); })}
                            {prompt.parts.length > 0 && <p className="text-xs text-slate-500">Mỗi ý có cách nhận bài và tiêu chí chấm riêng. Tổng dung lượng bài thi vẫn bị giới hạn.</p>}
                          </section>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3">
                        {isManualQuestion(q) ? (
                          <div className="flex flex-col gap-4">
                            {q.type === 'essay' && (
                              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">Gợi ý đáp án (chỉ giáo viên thấy khi chấm)
                                <textarea value={q.sampleAnswer || ''} onChange={event => handleUpdateQuestion(q.id, 'sampleAnswer', event.target.value)} rows={3} placeholder="Ví dụ: Không chia sẻ mật khẩu cho người khác; đặt mật khẩu dài, khó đoán…" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-normal focus:border-violet-500 focus:ring-2 focus:ring-violet-100" />
                              </label>
                            )}
                            {q.type === 'practical' && !prompt?.parts.length && (
                              <div className="flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                                <div className="flex flex-wrap gap-2 text-sm">
                                  <span className="font-medium text-slate-700">Cách nhận bài:</span>
                                  {([['file', 'Nộp tệp hoặc liên kết'], ['link', 'Chỉ nộp liên kết (URL)'], ['observe', 'Giáo viên chấm trực tiếp tại lớp']] as const).map(([mode, label]) => (
                                    <label key={mode} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 ${ (q.practicalMode || 'file') === mode ? 'border-emerald-500 bg-white font-semibold text-emerald-800' : 'border-emerald-200 text-slate-600'}`}>
                                      <input type="radio" name={`practical-mode-${q.id}`} checked={(q.practicalMode || 'file') === mode} onChange={() => handleUpdateQuestion(q.id, 'practicalMode', mode)} />{label}
                                    </label>
                                  ))}
                                </div>
                                {(q.practicalMode || 'file') === 'file' ? (
                                  <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">Loại tệp học sinh nộp:
                                    <select value={q.acceptedFiles || 'any'} onChange={event => handleUpdateQuestion(q.id, 'acceptedFiles', event.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1">
                                      {PRACTICAL_FILE_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
                                    </select>
                                    <span className="text-xs text-slate-500">Tệp tối đa 500 KB; có thể nộp liên kết thay tệp.</span>
                                  </label>
                                ) : q.practicalMode === 'link' ? <p className="text-xs text-slate-600">Học sinh dán liên kết HTTPS đã cấp quyền xem; giáo viên mở liên kết để chấm.</p> : (
                                  <p className="text-xs text-slate-600">Học sinh làm bài trên máy, thầy cô quan sát trong giờ. Khi học sinh bấm Nộp bài, mở Kết quả → Chấm tự luận & thực hành (dùng được trên điện thoại) và tích tiêu chí.</p>
                                )}
                              </div>
                            )}
{!prompt?.parts.length && (
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-semibold text-slate-700">{q.type === 'essay' ? 'Các ý chấm' : 'Tiêu chí chấm'} (tích khi chấm, điểm tự cộng)</span>
                                <button type="button" onClick={() => handleUpdateRubric(q.id, rubric => [...rubric, newRubricItem('', 0.5)])} className="flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-800"><Plus className="h-4 w-4" />Thêm {q.type === 'essay' ? 'ý' : 'tiêu chí'}</button>
                              </div>
                              {q.type === 'practical' && !prompt?.parts.length && (q.practicalMode || 'file') === 'file' && autoCheckOptionsFor(q.acceptedFiles).length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-sky-50 p-2">
                                  <span className="text-xs font-semibold text-sky-900">Thêm nhanh tiêu chí máy tự kiểm tra:</span>
                                  {autoCheckOptionsFor(q.acceptedFiles).map(option => (
                                    <button key={option.kind} type="button" onClick={() => handleUpdateRubric(q.id, rubric => [...rubric, { ...newRubricItem(option.criterion, 0.5), auto: { kind: option.kind, ...(option.defaultValue ? { value: option.defaultValue } : {}) } }])} className="rounded-full border border-sky-200 bg-white px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100">+ {option.criterion}</button>
                                  ))}
                                </div>
                              )}
                              {(q.rubric || []).filter(item => !prompt?.parts.length || partIndex(item.text) < 0 || partIndex(item.text) >= prompt.parts.length).map((item, itemIndex) => (
                                <div key={item.id} className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                  <span className="w-6 shrink-0 text-center text-sm font-bold text-slate-400">{itemIndex + 1}</span>
                                  <input value={prompt && prompt.parts.length > 0 && partIndex(item.text) < prompt.parts.length ? item.text.replace(partPrefix, '') : item.text} onChange={event => {
                                    const value = event.target.value;
                                    handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, text: prompt && partIndex(entry.text) >= 0 && partIndex(entry.text) < prompt.parts.length ? partCriterion(value, partIndex(entry.text)) : value } : entry));
                                  }} placeholder={q.type === 'essay' ? 'Nội dung ý học sinh cần nêu' : 'Điều quan sát được trong bài làm'} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" aria-label={`Nội dung ${q.type === 'essay' ? 'ý' : 'tiêu chí'} ${itemIndex + 1}`} />
                                  <input type="number" min={0.25} max={10} step={0.25} value={item.points} onChange={event => handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, points: Math.max(0.25, Math.min(10, Number(event.target.value) || 0.25)) } : entry))} className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-right text-sm" aria-label={`Điểm ${q.type === 'essay' ? 'ý' : 'tiêu chí'} ${itemIndex + 1}`} />
                                  <span className="text-xs text-slate-500">đ</span>
                                  <button type="button" onClick={() => handleUpdateRubric(q.id, rubric => rubric.filter(entry => entry.id !== item.id))} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500" title="Xóa dòng này"><Trash2 className="h-4 w-4" /></button>
                                </div>
                                {prompt && prompt.parts.length > 0 && (
                                    <label className="ml-8 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                      Thuộc ý:
                                      <select aria-label={'Ý của tiêu chí ' + (itemIndex + 1)} value={partIndex(item.text) < prompt.parts.length ? partIndex(item.text) : -1} onChange={event => {
                                        const index = Number(event.target.value);
                                        handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id ? { ...entry, text: partCriterion(entry.text, index) } : entry));
                                      }} className="rounded-md border border-slate-300 bg-white px-2 py-1">
                                        <option value={-1}>Tiêu chí chung</option>
                                        {prompt.parts.map((part, index) => <option key={part.id} value={index}>Ý {partLabel(index)}</option>)}
                                      </select>
                                    </label>
                                  )}
                                  {q.type === 'practical' && !prompt?.parts.length && (q.practicalMode || 'file') === 'file' && autoCheckOptionsFor(q.acceptedFiles).length > 0 && (
                                  <div className="ml-8 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                    <span>Máy kiểm tra:</span>
                                    <select value={item.auto?.kind || ''} onChange={event => {
                                      const option = autoCheckOption(event.target.value);
                                      handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id !== item.id ? entry : option ? { ...entry, auto: { kind: option.kind, ...(option.defaultValue ? { value: option.defaultValue } : {}) } } : (({ auto: _removed, ...rest }) => rest)(entry)));
                                    }} className="rounded-md border border-slate-300 bg-white px-2 py-1" aria-label={`Máy kiểm tra tiêu chí ${itemIndex + 1}`}>
                                      <option value="">Không – thầy cô tự xem</option>
                                      {autoCheckOptionsFor(q.acceptedFiles).map(option => <option key={option.kind} value={option.kind}>{option.label}</option>)}
                                    </select>
                                    {autoCheckOption(item.auto?.kind)?.input && (
                                      <input
                                        type={autoCheckOption(item.auto?.kind)?.input === 'number' ? 'number' : 'text'}
                                        min={1}
                                        value={item.auto?.value || ''}
                                        placeholder={autoCheckOption(item.auto?.kind)?.placeholder || ''}
                                        onChange={event => handleUpdateRubric(q.id, rubric => rubric.map(entry => entry.id === item.id && entry.auto ? { ...entry, auto: { ...entry.auto, value: event.target.value.slice(0, 120) } } : entry))}
                                        className={`rounded-md border border-slate-300 px-2 py-1 ${autoCheckOption(item.auto?.kind)?.input === 'number' ? 'w-16' : 'w-56'}`}
                                        aria-label={`Giá trị máy kiểm tra tiêu chí ${itemIndex + 1}`}
                                      />
                                    )}
                                  </div>
                                )}
                                </div>
                              ))}
                              {!(q.rubric || []).length && <p className="text-xs text-amber-700">Chưa có {q.type === 'essay' ? 'ý chấm' : 'tiêu chí'} nào: câu này được tính {formatPoints(questionMaxPoints(q))} điểm và thầy cô nhập điểm trực tiếp khi chấm.</p>}
                            </div>
                            )}
                          </div>
                        ) : q.type === 'short_answer' ? (
                          <div className="flex items-start gap-2">
                            <div className="flex-1 flex flex-col gap-2">
                              <label className="text-sm font-medium text-slate-700">Đáp án đúng:</label>
                              <input 
                                type="text"
                                value={q.correctTextAnswer || ''}
                                onChange={(e) => handleUpdateQuestion(q.id, 'correctTextAnswer', e.target.value)}
                                placeholder="Nhập đáp án đúng (học sinh cần nhập chính xác)"
                                className="w-full px-4 py-2 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                              />
                            </div>
                          </div>
                        ) : q.type === 'matching' ? (
                          <div className="flex flex-col gap-3">
                            <div className="flex justify-between items-center mb-2">
                              <label className="text-sm font-medium text-slate-700">Các cặp ghép nối (Vế trái - Vế phải):</label>
                              <button
                                onClick={() => handleUpdateQuestion(q.id, 'addMatchingPair', null)}
                                className="text-sm text-blue-600 hover:text-blue-800 font-medium flex items-center gap-1"
                              >
                                <Plus className="w-4 h-4" /> Thêm cặp
                              </button>
                            </div>
                            {q.matchingPairs?.map((pair, pIdx) => (
                              <div key={pair.id} className="flex items-start gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                                <div className="flex-1 flex flex-col gap-2">
                                  <input 
                                    type="text"
                                    value={pair.left}
                                    onChange={(e) => handleUpdateQuestion(q.id, 'matchingPairs', e.target.value, pIdx, 'left')}
                                    placeholder="Vế trái"
                                    className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
                                  />
                                </div>
                                <div className="flex items-center justify-center pt-2">
                                  <ArrowRight className="w-5 h-5 text-slate-400" />
                                </div>
                                <div className="flex-1 flex flex-col gap-2">
                                  <input 
                                    type="text"
                                    value={pair.right}
                                    onChange={(e) => handleUpdateQuestion(q.id, 'matchingPairs', e.target.value, pIdx, 'right')}
                                    placeholder="Vế phải"
                                    className="w-full px-3 py-2 rounded border border-slate-300 text-sm"
                                  />
                                </div>
                                <button
                                  onClick={() => handleUpdateQuestion(q.id, 'removeMatchingPair', null, pIdx)}
                                  className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                                  title="Xóa cặp này"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          q.options.map((opt, optIdx) => (
                            <div key={optIdx} className="flex items-start gap-2">
                              <input 
                                type="radio" 
                                name={`correct-${q.id}`}
                                checked={q.correctAnswer === optIdx}
                                onChange={() => handleUpdateQuestion(q.id, 'correctAnswer', optIdx)}
                                className="w-4 h-4 text-teal-600 focus:ring-teal-500 cursor-pointer mt-3 shrink-0"
                                title="Chọn làm đáp án đúng"
                              />
                              <div className="flex-1 flex items-start gap-2">
                                <span className="w-8 text-center font-bold text-slate-400 mt-2 shrink-0">{['A', 'B', 'C', 'D'][optIdx]}</span>
                                <RichTextEditor
                                  value={opt}
                                  onChange={(val) => handleUpdateQuestion(q.id, 'options', val, optIdx)}
                                  placeholder={`Nhập đáp án ${['A', 'B', 'C', 'D'][optIdx]}`}
                                  className={`flex-1 ${q.correctAnswer === optIdx ? 'border-teal-300 ring-1 ring-teal-300' : 'border-slate-200'}`}
                                  minHeight="min-h-[40px]"
                                />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    );
                  })}
                  
                  {editingExam.questions.length === 0 && (
                    <div className="text-center py-10 bg-white border border-slate-200 border-dashed rounded-xl text-slate-500">
                      Chưa có câu hỏi nào. Nhấn "Thêm câu hỏi" để bắt đầu.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Delete Exam Confirmation Modal */}
      {examToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">Xóa kỳ thi</h3>
            <p className="text-slate-500 mb-6">Bạn có chắc chắn muốn xóa kỳ thi này? Hành động này không thể hoàn tác.</p>
            <div className="flex items-center gap-3 justify-center">
              <button 
                onClick={() => setExamToDelete(null)}
                className="px-6 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={async () => {
                  if (examToDelete) {
                    try {
                      const existingExam = exams.find(exam => exam.id === examToDelete);
                      if (existingExam?.status === 'published') {
                        await synchronizeExamPublication({ ...existingExam, status: 'closed' }, existingExam);
                      }
                      await deleteDoc(doc(db, 'exams', examToDelete));
                    } catch (error) {
                      console.error("Error deleting exam:", error);
                    }
                  }
                  setExamToDelete(null);
                }}
                className="px-6 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg font-medium transition-colors"
              >
                Xóa kỳ thi
              </button>
            </div>
          </div>
        </div>
      )}

      {isResultsDeleteOpen && <ExamResultsDeleteDialog
        exams={exams}
        classes={classes}
        students={students}
        results={results}
        access={resolveTeacherAccessScope(currentUser, auth.currentUser?.uid)}
        initialExamId={selectedExamIdForResults || exams[0]?.id || ''}
        initialClassId={selectedClassIdForResults}
        dataReady={resultsReady}
        onClose={() => setIsResultsDeleteOpen(false)}
        onDelete={handleDeleteResults}
      />}

      {/* Delete Result Confirmation Modal */}
      {resultToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">Xóa kết quả</h3>
            <p className="text-slate-500 mb-6">Bạn có chắc chắn muốn xóa kết quả này? Hành động này không thể hoàn tác.</p>
            <div className="flex items-center gap-3 justify-center">
              <button 
                onClick={() => setResultToDelete(null)}
                className="px-6 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={async () => {
                  if (resultToDelete) {
                    try {
                      await deleteDoc(doc(db, 'results', resultToDelete));
                    } catch (error) {
                      console.error("Error deleting result:", error);
                    }
                  }
                  setResultToDelete(null);
                }}
                className="px-6 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg font-medium transition-colors"
              >
                Xóa kết quả
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Monitoring History Confirmation Modal */}
      {historyToDeleteExamId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">Xóa lịch sử giám sát</h3>
            <p className="text-slate-500 mb-6">Bạn có chắc chắn muốn xóa toàn bộ lịch sử giám sát của kỳ thi này? Hành động này không thể hoàn tác.</p>
            <div className="flex items-center gap-3 justify-center">
              <button 
                onClick={() => setHistoryToDeleteExamId(null)}
                className="px-6 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={handleClearMonitoringHistory}
                className="px-6 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg font-medium transition-colors"
              >
                Xóa lịch sử
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Class Confirmation Modal */}
      {classToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">Xóa lớp học</h3>
            <p className="text-slate-500 mb-6">Bạn có chắc chắn muốn xóa lớp học này? Tất cả học sinh trong lớp cũng sẽ bị xóa khỏi lớp.</p>
            <div className="flex items-center gap-3 justify-center">
              <button 
                onClick={() => setClassToDelete(null)}
                className="px-6 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={async () => {
                  if (classToDelete) {
                    try {
                      await deleteDoc(doc(db, 'classes', classToDelete));
                      const studentsInClass = students.filter(s => s.classId === classToDelete);
                      await Promise.all(studentsInClass.map(s => {
                        const { classId, ...rest } = s;
                        return setDoc(doc(db, 'students', s.id), rest);
                      }));
                    } catch (error) {
                      console.error("Error deleting class:", error);
                    }
                  }
                  if (selectedClassId === classToDelete) {
                    setSelectedClassId('');
                  }
                  setClassToDelete(null);
                }}
                className="px-6 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg font-medium transition-colors"
              >
                Xóa lớp học
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Questions Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-xl font-bold text-slate-800">Nhập câu hỏi từ Word/Excel</h3>
              <button 
                onClick={() => setIsImportModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-2xl leading-none"
              >
                &times;
              </button>
            </div>
            <div className="p-6 overflow-auto flex-1">
              <div className="mb-4 text-sm text-slate-600 bg-blue-50 p-4 rounded-lg border border-blue-100">
                <p className="font-bold mb-2">Định dạng hỗ trợ:</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <p className="mb-1"><strong>Cách 1 (Word - 4 đáp án):</strong></p>
                    <pre className="bg-white p-2 rounded border border-blue-200 text-xs mb-3 font-mono whitespace-pre-wrap">
Câu 1: Nội dung câu hỏi...
A. Đáp án A
B. Đáp án B
C. Đáp án C
D. Đáp án D
Đáp án: A
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1"><strong>Cách 2 (Word - Đúng/Sai):</strong></p>
                    <pre className="bg-white p-2 rounded border border-blue-200 text-xs mb-3 font-mono whitespace-pre-wrap">
Câu 2: Nội dung câu hỏi...
A. Đúng
B. Sai
Đáp án: A
                    </pre>
                  </div>
                  <div className="md:col-span-2">
                    <p className="mb-1"><strong>Cách 3 (Word - Trả lời ngắn):</strong></p>
                    <pre className="bg-white p-2 rounded border border-blue-200 text-xs mb-3 font-mono whitespace-pre-wrap">
Câu 3: Nội dung câu hỏi...
Đáp án: [Nội dung trả lời]
                    </pre>
                  </div>
                </div>
                <p className="mb-1"><strong>Cách 4 (Excel):</strong> Copy các cột liên tiếp (Câu hỏi, Các đáp án, Đáp án đúng).</p>
                <pre className="bg-white p-2 rounded border border-blue-200 text-xs font-mono whitespace-pre-wrap overflow-x-auto mb-3">
Nội dung câu hỏi... | Đáp án A | Đáp án B | Đáp án C | Đáp án D | A
Nội dung câu hỏi... | Đúng | Sai | A
Nội dung câu hỏi... | [Nội dung trả lời]
                </pre>
                <p className="text-xs text-slate-500 italic">* Lưu ý: Câu hỏi ghép nối hiện tại chỉ hỗ trợ tạo thủ công qua nút "Thêm câu hỏi Ghép nối".</p>
              </div>
              <RichTextEditor
                value={importText}
                onChange={setImportText}
                placeholder="Dán nội dung câu hỏi vào đây..."
                className="w-full"
                minHeight="min-h-[250px]"
              />
            </div>
            <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50 rounded-b-2xl">
              <button 
                onClick={() => setIsImportModalOpen(false)}
                className="px-6 py-2 text-slate-600 hover:bg-slate-200 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={handleImportQuestions}
                className="px-6 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors"
              >
                Nhập câu hỏi
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Import Students Modal */}
      {isStudentImportModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-xl font-bold text-slate-800">Nhập danh sách học sinh</h3>
              <button 
                onClick={() => setIsStudentImportModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-2xl leading-none"
              >
                &times;
              </button>
            </div>
            <div className="p-6 overflow-auto flex-1">
              <div className="mb-4 text-sm text-slate-600 bg-blue-50 p-4 rounded-lg border border-blue-100">
                <p className="font-bold mb-2">Hướng dẫn:</p>
                <p>Copy và dán danh sách họ tên học sinh từ Excel hoặc Word. Mỗi dòng là một học sinh.</p>
              </div>
              <textarea
                value={studentImportText}
                onChange={(e) => setStudentImportText(e.target.value)}
                placeholder="Nguyễn Văn A&#10;Trần Thị B&#10;..."
                className="w-full h-64 p-4 border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 outline-none resize-none font-sans text-sm"
              ></textarea>
            </div>
            <div className="p-6 border-t border-slate-100 flex justify-end gap-3 bg-slate-50 rounded-b-2xl">
              <button 
                onClick={() => setIsStudentImportModalOpen(false)}
                className="px-6 py-2 text-slate-600 hover:bg-slate-200 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={handleImportStudents}
                className="px-6 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors"
              >
                Nhập danh sách
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Class Modal */}
      {isClassModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
              <h3 className="text-lg font-bold text-slate-800">{editingClass ? 'Sửa tên lớp' : 'Thêm lớp mới'}</h3>
              <button onClick={() => {
                setIsClassModalOpen(false);
                setEditingClass(null);
                setNewClassName('');
              }} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6">
              <label className="block text-sm font-medium text-slate-700 mb-2">Tên lớp</label>
              <input 
                type="text" 
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="VD: Lớp 10A1"
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateClass();
                }}
              />
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3">
              <button 
                onClick={() => {
                  setIsClassModalOpen(false);
                  setEditingClass(null);
                  setNewClassName('');
                }}
                className="px-4 py-2 text-slate-600 hover:bg-slate-200 rounded-lg font-medium transition-colors"
              >
                Hủy
              </button>
              <button 
                onClick={handleCreateClass}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors"
              >
                {editingClass ? 'Lưu thay đổi' : 'Tạo lớp'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
