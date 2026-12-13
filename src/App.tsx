import React, { lazy, useState, useEffect, useRef } from 'react';
import { BookOpen, MonitorPlay, Users, Zap, CheckCircle2, ArrowRight, X, User, Lock, Eye, EyeOff, Plus, Trash2, Key, LogOut, Search, Edit2, MoreVertical, ShieldCheck, Gamepad2, Library, Layers, Layout, Smile, Brain, FileEdit, Sparkles, ArrowLeft, MessageSquare, Gift, Target, QrCode, ClipboardCheck, ChartColumnIncreasing, FileSpreadsheet, FileText, ListChecks, type LucideIcon } from 'lucide-react';
import { Teacher } from './types';
import { collection, onSnapshot, doc, setDoc, getDocFromServer } from 'firebase/firestore';
import { createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithCredential, signInWithEmailAndPassword, signOut, type User as FirebaseUser } from 'firebase/auth';
import { db, auth } from './firebase';
import { ECOSYSTEM_APPLICATIONS, ECOSYSTEM_DEPENDENCY_LABELS, LEARNING_WALL_URL, LEARNING_WALL_WORKSPACE_APP, openLearningWallWorkspace, type EcosystemApplicationId } from './ecosystem';
import { publishPlatformRegistrationMetrics } from './components/PlatformFooter';
import FastLandingPage from './components/FastLandingPage';
import EduPublicLanding from './components/EduPublicLanding';
import KpiLoginFrame from './components/KpiLoginFrame';
import { VIETNAM_PROVINCES, isVietnamProvince } from './lib/vietnamProvinces';
import EduAgentDock from './components/EduAgentDock';
import { resolveAgentContext, type AgentAppId } from './lib/eduAgentCore';
import { isAdministratorAlias, readRememberedAdministratorEmail, rememberVerifiedAdministratorEmail, resolveAdministratorLoginEmail } from './lib/adminAuth';
import { createPlickerLaunchPath, readRequestedApplication, selectApplicationManifest } from './lib/plickerPwa';
import { synchronizeTeacherBrowserSession } from './lib/teacherIsolation';
import { AUTH_PROFILE_TIMEOUT_MS, AUTH_REQUEST_TIMEOUT_MS, describeAuthError, waitForAuthOperation } from './lib/authFlow';
import { requestGoogleCredential } from './lib/googleAuth';
import { canUseApp, rememberPendingApp, takePendingApp } from './lib/appPermissions';
import { parseJoinCode, SCHOOL_CODE_PATTERN } from './lib/schoolAccess';
import { sendJoinRequest } from './lib/schoolService';

const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const KpiManager = lazy(() => import('./components/KpiManager'));
const PendingAccountScreen = lazy(() => import('./components/PendingAccountScreen'));
const ExamManager = lazy(() => import('./components/ExamManager'));
const AIChatbot = lazy(() => import('./components/AIChatbot'));
const HeadShakeGame = lazy(() => import('./components/HeadShakeGame'));
const LuckyDraw = lazy(() => import('./components/LuckyDraw'));
const DragDropGame = lazy(() => import('./components/DragDropGame'));
const SecretBoxGame = lazy(() => import('./components/SecretBoxGame'));
const GestureClass = lazy(() => import('./components/GestureClass'));
const QuestionStudioApp = lazy(() => import('./components/QuestionStudioApp'));
const ExcelMerger = lazy(() => import('./components/ExcelMerger'));
const PdfMerger = lazy(() => import('./components/PdfMerger'));

const ADMIN_EMAIL = (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase();

const PRODUCT_ICONS: Record<EcosystemApplicationId, LucideIcon> = {
  'gesture-class': MonitorPlay,
  'question-studio': ListChecks,
  'lucky-draw': Target,
  'lucky-draw-cards': Layers,
  plicker: QrCode,
  'learning-wall': Layout,
  'head-shake-game': Smile,
  chatbot: Brain,
  'exam-manager': ClipboardCheck,
  'kpi-manager': ChartColumnIncreasing,
  'secret-box': Gift,
  'drag-drop-game': Gamepad2,
  'excel-merger': FileSpreadsheet,
  'pdf-merger': FileText,
};

// Các màn hình ứng dụng toàn trang: bắt buộc đăng nhập (một lần ở trang đầu) và có quyền sử dụng.
const PROTECTED_APPLICATION_VIEWS = new Set<string>(['kpi-manager', 'chatbot', 'head-shake-game', 'lucky-draw', 'lucky-draw-cards', 'drag-drop-game', 'secret-box', 'gesture-class', 'question-studio', 'excel-merger', 'pdf-merger']);

function isVerifiedAdministrator(user: FirebaseUser): boolean {
  return Boolean(ADMIN_EMAIL) && user.email?.toLowerCase() === ADMIN_EMAIL && (
    user.emailVerified || user.providerData.some(provider => provider.providerId === 'google.com')
  );
}

async function hasAdministratorAccess(user: FirebaseUser): Promise<boolean> {
  const verifiedIdentity = user.emailVerified || user.providerData.some(provider => provider.providerId === 'google.com');
  if (!verifiedIdentity) return false;
  if (isVerifiedAdministrator(user)) return true;

  try {
    const token = await waitForAuthOperation(user.getIdTokenResult(), AUTH_PROFILE_TIMEOUT_MS, 'auth/profile-timeout');
    return token.claims.admin === true || token.claims.role === 'admin';
  } catch {
    return false;
  }
}

/** Tài khoản đã đăng ký nhưng chưa kích hoạt: giữ phiên để gửi yêu cầu vào trường. */
class PendingAccountError extends Error {
  constructor(public readonly teacher: Teacher) {
    super('Tài khoản đang chờ nhà trường duyệt.');
  }
}

export default function App() {
  const requestedApplication = readRequestedApplication(window.location.search);
  const [currentView, setCurrentView] = useState<'landing' | 'auth' | 'admin' | 'student_exam' | 'kpi-manager' | 'chatbot' | 'head-shake-game' | 'lucky-draw' | 'lucky-draw-cards' | 'drag-drop-game' | 'secret-box' | 'gesture-class' | 'question-studio' | 'excel-merger' | 'pdf-merger'>(() => {
    if (new URLSearchParams(window.location.search).get('app') === LEARNING_WALL_WORKSPACE_APP) return 'landing';
    if (new URLSearchParams(window.location.search).get('app') === 'kpi-manager') return 'kpi-manager';
    if (requestedApplication === 'plicker') return 'admin';
    if (['login', 'register'].includes(new URLSearchParams(window.location.search).get('auth') || '')) return 'auth';
    const saved = sessionStorage.getItem('currentView');
    try {
      const restored = saved ? JSON.parse(saved) : 'landing';
      const isInternalView = ['landing', 'auth', 'admin', 'student_exam'].includes(restored);
      const isAvailableApplication = restored !== 'learning-wall' && ECOSYSTEM_APPLICATIONS.some(application => application.id === restored);
      return isInternalView || isAvailableApplication ? restored : 'landing';
    } catch {
      return 'landing';
    }
  });
  const [initialExam, setInitialExam] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>(() => new URLSearchParams(window.location.search).get('auth') === 'register' ? 'register' : 'login');
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isForgotPasswordModalOpen, setIsForgotPasswordModalOpen] = useState(false);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [currentUser, setCurrentUser] = useState<Teacher | 'admin' | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [googlePopupPending, setGooglePopupPending] = useState(false);
  const googleAbort = useRef<AbortController | null>(null);
  const [authMessage, setAuthMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [kpiLoginCode,setKpiLoginCode]=useState('');
  // Link mời ?join=MÃ_TRƯỜNG: đăng ký / đăng nhập rồi gửi yêu cầu vào đúng trường.
  const [joinCode,setJoinCode]=useState<string|null>(() => parseJoinCode(window.location.search));
  const [pendingProfile,setPendingProfile]=useState<Teacher|null>(null);

  useEffect(() => {
    let revision = 0;
    let disposed = false;
    const unsubscribe = onAuthStateChanged(auth, async firebaseUser => {
      const currentRevision = ++revision;
      const isCurrent = () => !disposed && revision === currentRevision && auth.currentUser?.uid === firebaseUser?.uid;
      if (synchronizeTeacherBrowserSession(sessionStorage, firebaseUser?.uid)) {
        setCurrentUser(null);
        setTeachers([]);
      }

      if (!firebaseUser) {
        setCurrentUser(null);
        setPendingProfile(null);
        setTeachers([]);
        setAuthReady(true);
        return;
      }

      if (await hasAdministratorAccess(firebaseUser)) {
        if (!isCurrent()) return;
        if (firebaseUser.email) rememberVerifiedAdministratorEmail(firebaseUser.email);
        setCurrentUser('admin');
        setAuthReady(true);
        return;
      }

      if (!isCurrent()) return;

      setTeachers([]);
      try {
        const profile = await waitForAuthOperation(getDocFromServer(doc(db, 'teachers', firebaseUser.uid)), AUTH_PROFILE_TIMEOUT_MS, 'auth/profile-timeout');
        if (!isCurrent()) return;
        if (profile.exists() && profile.data().status === 'active') {
          setCurrentUser({ id: profile.id, ...profile.data() } as Teacher);
          setPendingProfile(null);
        } else {
          setCurrentUser(null);
          setPendingProfile(profile.exists() ? { id: profile.id, ...profile.data() } as Teacher : null);
        }
      } catch (error) {
        if (!isCurrent()) return;
        console.error('Không thể kiểm tra hồ sơ giáo viên:', error);
        setCurrentUser(null);
      } finally {
        if (isCurrent()) setAuthReady(true);
      }
    });
    return () => { disposed = true; revision++; unsubscribe(); googleAbort.current?.abort(); };
  }, []);

  useEffect(() => {
    if (!currentUser || currentUser === 'admin' || !auth.currentUser) return;
    if (currentUser.id !== auth.currentUser.uid) return;
    const signedInUid = auth.currentUser.uid;

    return onSnapshot(doc(db, 'teachers', signedInUid), profile => {
      if (profile.exists() && profile.id === signedInUid && profile.data().status === 'active') {
        // Quản trị viên đổi quyền ứng dụng -> áp dụng ngay, không cần đăng nhập lại.
        const nextAllowed = JSON.stringify(profile.data().allowedApps ?? null);
        setCurrentUser(previous => previous && previous !== 'admin' && previous.id === signedInUid && JSON.stringify(previous.allowedApps ?? null) !== nextAllowed
          ? { id: profile.id, ...profile.data() } as Teacher
          : previous);
        return;
      }

      synchronizeTeacherBrowserSession(sessionStorage, null);
      setCurrentUser(null);
      setTeachers([]);
      setAuthMessage('Tài khoản giáo viên đã bị khóa hoặc chưa được quản trị viên phê duyệt.');
      setCurrentView('auth');
      void signOut(auth).catch(() => undefined);
    }, error => {
      console.error('Không thể theo dõi trạng thái tài khoản giáo viên:', error);
      if (typeof error === 'object' && error !== null && 'code' in error &&
          String(error.code) === 'permission-denied') {
        synchronizeTeacherBrowserSession(sessionStorage, null);
        setCurrentUser(null);
        setTeachers([]);
        setCurrentView('auth');
        void signOut(auth).catch(() => undefined);
      }
    });
  }, [currentUser && currentUser !== 'admin' ? currentUser.id : currentUser]);

  useEffect(() => {
    if (currentUser !== 'admin' || !auth.currentUser) return;
    return onSnapshot(
      collection(db, 'teachers'),
      snapshot => {
        const profiles = snapshot.docs.map(item => ({ id: item.id, ...item.data() } as Teacher));
        setTeachers(profiles);
        void publishPlatformRegistrationMetrics(profiles).catch(error => {
          console.info('Chưa thể đồng bộ số liệu tổng hợp của giáo viên và trường học.', error);
        });
      },
      error => console.error('Không thể tải danh sách giáo viên:', error),
    );
  }, [currentUser]);

  useEffect(() => {
    sessionStorage.setItem('currentView', JSON.stringify(currentView));
    const url = new URL(window.location.href);
    if (url.searchParams.has('auth')) { url.searchParams.delete('auth'); window.history.replaceState(window.history.state, '', url.toString()); }
  }, [currentView]);

  useEffect(() => {
    if (authReady && (currentView === 'admin' || PROTECTED_APPLICATION_VIEWS.has(currentView)) && !currentUser) {
      if (currentView === 'kpi-manager') sessionStorage.setItem('edukpi.pending', '1');
      else if (currentView !== 'admin') rememberPendingApp(sessionStorage, currentView);
      setAuthMode('login');
      setCurrentView('auth');
    }
  }, [authReady, currentView, currentUser]);

  // Tài khoản chờ duyệt: khi ban giám hiệu duyệt (status -> active) thì vào thẳng hệ sinh thái.
  useEffect(() => {
    if (!pendingProfile || !auth.currentUser || pendingProfile.id !== auth.currentUser.uid) return;
    const signedInUid = auth.currentUser.uid;
    return onSnapshot(doc(db, 'teachers', signedInUid), profile => {
      if (auth.currentUser?.uid !== signedInUid) return;
      if (profile.exists() && profile.data().status === 'active') {
        setPendingProfile(null);
        setCurrentUser({ id: profile.id, ...profile.data() } as Teacher);
        setCurrentView('landing');
      }
    }, () => undefined);
  }, [pendingProfile?.id]);

  // Link mời: tài khoản đang hoạt động mở thẳng EduKPI của trường; khách được đưa tới form đăng ký.
  useEffect(() => {
    if (!authReady || !joinCode) return;
    if (currentUser && auth.currentUser) {
      setKpiLoginCode(joinCode);
      setJoinCode(null);
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('join');
        url.searchParams.delete('school');
        window.history.replaceState(null, '', url.toString());
      } catch { /* history unavailable */ }
      setCurrentView('kpi-manager');
      return;
    }
    if (!currentUser && !pendingProfile && currentView !== 'auth' && currentView !== 'student_exam') {
      setAuthMode('register');
      setCurrentView('auth');
      setAuthMessage('Bạn được mời tham gia trường ' + joinCode + '. Đăng ký tài khoản (mã trường đã điền sẵn) hoặc đăng nhập nếu đã có tài khoản.');
    }
  }, [authReady, joinCode, currentUser, pendingProfile]);

  const navigateToAuth = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setCurrentView('auth');
  };

  const resolveSignedInUser = async (firebaseUser: FirebaseUser): Promise<Teacher | 'admin'> => {
    if (await hasAdministratorAccess(firebaseUser)) {
      if (auth.currentUser?.uid !== firebaseUser.uid) throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.');
      if (firebaseUser.email) rememberVerifiedAdministratorEmail(firebaseUser.email);
      return 'admin';
    }

    if (ADMIN_EMAIL && firebaseUser.email?.toLowerCase() === ADMIN_EMAIL) {
      throw new Error('Tài khoản quản trị cần xác minh email hoặc đăng nhập bằng Google.');
    }

    const profile = await waitForAuthOperation(getDocFromServer(doc(db, 'teachers', firebaseUser.uid)), AUTH_PROFILE_TIMEOUT_MS, 'auth/profile-timeout');
    if (auth.currentUser?.uid !== firebaseUser.uid) throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.');
    if (!profile.exists()) {
      throw new Error('Chưa tìm thấy hồ sơ giáo viên. Vui lòng đăng ký hoặc liên hệ quản trị viên.');
    }
    const teacher = { id: profile.id, ...profile.data() } as Teacher;
    if (teacher.status !== 'active') {
      throw new PendingAccountError(teacher);
    }
    return teacher;
  };

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (authBusy) return;
    const formData = new FormData(e.currentTarget);
    const loginId = String(formData.get('loginId') || '').trim();
    const loginEmail = resolveAdministratorLoginEmail(loginId, {
      configuredEmail: ADMIN_EMAIL,
      rememberedEmail: readRememberedAdministratorEmail(),
    });

    if (!loginEmail) {
      setAuthMessage('Không thể xác định tài khoản quản trị. Vui lòng sử dụng Đăng nhập bằng Google.');
      return;
    }
    const password = String(formData.get('password') || '');
    setAuthBusy(true);
    setAuthMessage('');

    let signedInUid = '';
    try {
      const credential = await waitForAuthOperation(signInWithEmailAndPassword(auth, loginEmail, password), AUTH_REQUEST_TIMEOUT_MS, 'auth/request-timeout');
      signedInUid = credential.user.uid;
      const verifiedUser = await resolveSignedInUser(credential.user);
      if (isAdministratorAlias(loginId) && verifiedUser !== 'admin') {
        throw new Error('Tài khoản đã đăng nhập nhưng chưa được cấp quyền quản trị.');
      }
      setCurrentUser(verifiedUser);
      const pendingKpi = sessionStorage.getItem('edukpi.pending') === '1';
      sessionStorage.removeItem('edukpi.pending');
      setCurrentView(pendingKpi ? 'kpi-manager' : requestedApplication === 'plicker' ? 'admin' : 'landing');
      if (!pendingKpi && requestedApplication !== 'plicker') openPendingApplication(verifiedUser);
    } catch (error) {
      if (error instanceof PendingAccountError && auth.currentUser?.uid === signedInUid) {
        sessionStorage.removeItem('edukpi.pending');
        setPendingProfile(error.teacher);
        setAuthMessage('');
        setCurrentView('landing');
        return;
      }
      if (signedInUid && auth.currentUser?.uid === signedInUid) await signOut(auth).catch(() => undefined);
      setAuthMessage(describeAuthError(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async (destination: 'admin' = 'admin') => {
    if (authBusy) return;
    const controller = new AbortController();
    googleAbort.current = controller;
    setAuthBusy(true);
    setGooglePopupPending(true);
    setAuthMessage('Hãy chọn tài khoản và hoàn tất xác thực trong cửa sổ Google.');
    let signedInUid = '';
    try {
      const googleCredential = await requestGoogleCredential(auth, controller.signal);
      setGooglePopupPending(false);
      googleAbort.current = null;
      setAuthMessage('Đang kiểm tra tài khoản và hồ sơ giáo viên…');
      const credential = await waitForAuthOperation(signInWithCredential(auth, googleCredential), AUTH_REQUEST_TIMEOUT_MS, 'auth/request-timeout');
      signedInUid = credential.user.uid;
      const verifiedUser = await resolveSignedInUser(credential.user);
      setCurrentUser(verifiedUser);
      setAuthMessage('');
      const pendingKpi = destination === 'admin' && sessionStorage.getItem('edukpi.pending') === '1';
      if (pendingKpi) sessionStorage.removeItem('edukpi.pending');
      setCurrentView(pendingKpi ? 'kpi-manager' : destination === 'admin' && requestedApplication !== 'plicker' ? 'landing' : destination);
      if (!pendingKpi && requestedApplication !== 'plicker') openPendingApplication(verifiedUser);
    } catch (error) {
      if (error instanceof PendingAccountError && auth.currentUser?.uid === signedInUid) {
        sessionStorage.removeItem('edukpi.pending');
        setPendingProfile(error.teacher);
        setAuthMessage('');
        setCurrentView('landing');
        return;
      }
      if (signedInUid && auth.currentUser?.uid === signedInUid) await signOut(auth).catch(() => undefined);
      setAuthMessage(describeAuthError(error));
    } finally {
      googleAbort.current = null;
      setGooglePopupPending(false);
      setAuthBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get('email') || '').trim().toLowerCase();
    const password = String(formData.get('password') || '');
    const province = String(formData.get('province') || '');
    if (!isVietnamProvince(province)) { setAuthMessage('Vui lòng chọn tỉnh/thành phố của đơn vị công tác.'); return; }
    setAuthBusy(true);
    setAuthMessage('');

    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      const newTeacher: Teacher = {
        id: credential.user.uid,
        name: String(formData.get('name') || '').trim(),
        username: email,
        email,
        school: String(formData.get('school') || '').trim(),
        province,
        level: String(formData.get('level') || ''),
        status: 'inactive',
      };
      await setDoc(doc(db, 'teachers', credential.user.uid), newTeacher);
      const requestedSchool = String(formData.get('joinCode') || '').trim();
      let joinedSchool = '';
      if (SCHOOL_CODE_PATTERN.test(requestedSchool)) {
        try {
          await sendJoinRequest(db, requestedSchool, { uid: credential.user.uid, name: newTeacher.name, email, team: '' });
          joinedSchool = requestedSchool;
          setJoinCode(null);
        } catch {
          joinedSchool = '';
        }
      }
      await sendEmailVerification(credential.user).catch(() => undefined);
      await signOut(auth);
      setAuthMode('login');
      setAuthMessage(joinedSchool
        ? 'Đăng ký thành công và đã gửi yêu cầu vào trường ' + joinedSchool + '. Khi ban giám hiệu duyệt, đăng nhập là dùng được ngay.'
        : requestedSchool
          ? 'Đăng ký thành công nhưng chưa gửi được yêu cầu vào trường "' + requestedSchool + '" (mã chưa đúng). Hãy đăng nhập để gửi lại.'
          : 'Đăng ký thành công. Hãy đăng nhập để gửi yêu cầu vào trường của bạn (hoặc khởi tạo trường nếu bạn là hiệu trưởng).');
    } catch (error) {
      setAuthMessage(describeAuthError(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get('resetEmail') || '').trim();

    try {
      await sendPasswordResetEmail(auth, email);
      setIsForgotPasswordModalOpen(false);
      setAuthMessage(`Nếu tài khoản tồn tại, hướng dẫn đặt lại mật khẩu sẽ được gửi đến ${email}.`);
    } catch (error) {
      setAuthMessage(describeAuthError(error));
      setIsForgotPasswordModalOpen(false);
    }
  };

  const launchApplication = (applicationId: EcosystemApplicationId, user: Teacher | 'admin' | null = currentUser) => {
    if (!user || !auth.currentUser) {
      // Chỉ cần đăng nhập một lần ở trang đầu; sau đó mở thẳng ứng dụng đã chọn.
      if (applicationId === 'kpi-manager') sessionStorage.setItem('edukpi.pending', '1');
      else rememberPendingApp(sessionStorage, applicationId);
      navigateToAuth('login');
      return;
    }
    if (!canUseApp(user, applicationId)) {
      setAuthMessage('');
      window.alert('Tài khoản của bạn chưa được cấp quyền sử dụng ứng dụng này. Vui lòng liên hệ quản trị viên.');
      return;
    }
    if (applicationId === 'learning-wall') {
      if (user && auth.currentUser) openLearningWallWorkspace(import.meta.env.BASE_URL);
      else window.location.assign(LEARNING_WALL_URL);
      return;
    }
    if (applicationId === 'kpi-manager') {
      setCurrentView('kpi-manager');
      return;
    }
    if (applicationId === 'plicker') {
      selectApplicationManifest('plicker', import.meta.env.BASE_URL);
      window.history.replaceState(window.history.state, '', createPlickerLaunchPath(import.meta.env.BASE_URL));
      setCurrentView('admin');
      return;
    }
    if (applicationId === 'exam-manager') {
      setInitialExam(true); setCurrentView('admin');
      return;
    }
    setCurrentView(applicationId);
  };

  const openPendingApplication = (user: Teacher | 'admin') => {
    const pending = takePendingApp(sessionStorage);
    if (!pending || pending.startsWith('teaching-')) return;
    if (canUseApp(user, pending)) launchApplication(pending as EcosystemApplicationId, user);
    else setAuthMessage('Tài khoản của bạn chưa được cấp quyền sử dụng ứng dụng vừa chọn.');
  };

  const launchFromAgent = (id: AgentAppId) => {
    if (!currentUser || !auth.currentUser || !window.confirm('Mở công cụ đề xuất? Hãy lưu công việc đang làm trước khi chuyển ứng dụng.')) return;
    if (requestedApplication === 'plicker') {
      window.history.replaceState(window.history.state, '', import.meta.env.BASE_URL);
      selectApplicationManifest('ecosystem', import.meta.env.BASE_URL);
    }
    if (id === 'smart-timetable') return;
    launchApplication(id);
  };
  const renderCurrentView = () => {
  if (!currentUser && pendingProfile && auth.currentUser && pendingProfile.id === auth.currentUser.uid && currentView !== 'student_exam') {
    return <PendingAccountScreen uid={pendingProfile.id} name={pendingProfile.name} email={pendingProfile.email || auth.currentUser.email || ''} joinCode={joinCode}
      onSignOut={() => {
        void signOut(auth).then(() => {
          setPendingProfile(null);
          setAuthMode('login');
          setCurrentView('landing');
          synchronizeTeacherBrowserSession(sessionStorage, null);
        }).catch(error => setAuthMessage(describeAuthError(error)));
      }} />;
  }
  if (PROTECTED_APPLICATION_VIEWS.has(currentView)) {
    if (!authReady || !currentUser || !auth.currentUser) {
      return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">Đang xác minh phiên đăng nhập...</div>;
    }
    if (!canUseApp(currentUser, currentView)) {
      return <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center text-slate-700">
        <ShieldCheck className="h-12 w-12 text-indigo-500" />
        <h1 className="text-xl font-bold text-slate-900">Chưa được cấp quyền</h1>
        <p className="max-w-md text-sm">Tài khoản của bạn chưa được quản trị viên cấp quyền sử dụng ứng dụng này.</p>
        <button type="button" onClick={() => setCurrentView('landing')} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500">Về màn hình chính</button>
      </div>;
    }
  }

  if (currentView === 'kpi-manager' && currentUser && auth.currentUser) {
    return <KpiManager key={auth.currentUser.uid} currentUser={currentUser} teacherDirectory={currentUser==='admin'?teachers:[]} initialSchoolCode={kpiLoginCode} onBack={() => {setKpiLoginCode('');setCurrentView('landing');}} />;
  }

  if (currentView === 'kpi-manager') {
    return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">Đang xác minh phiên đăng nhập KPI...</div>;
  }

  if (currentView === 'admin' && currentUser && auth.currentUser) {
    return <AdminDashboard key={auth.currentUser.uid} initialExam={initialExam} onAgentLaunch={launchFromAgent} onHome={() => {
      setInitialExam(false);
      if (requestedApplication === 'plicker') {
        window.history.replaceState(window.history.state, '', import.meta.env.BASE_URL);
        selectApplicationManifest('ecosystem', import.meta.env.BASE_URL);
      }
      setCurrentView('landing');
    }} onLogout={() => {
      setAuthMode('login');
      void signOut(auth);
      setCurrentUser(null);
      setTeachers([]);
      synchronizeTeacherBrowserSession(sessionStorage, null);
      setCurrentView('landing');
    }} teachers={teachers} setTeachers={setTeachers} currentUser={currentUser} initialApplication={requestedApplication} />;
  }

  if (currentView === 'admin') {
    return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">Đang xác minh phiên đăng nhập...</div>;
  }

  if (currentView === 'student_exam') {
    return (
      <div className="min-h-screen flex flex-col font-sans text-slate-900 bg-slate-50">
        <ExamManager initialMode="student" onBack={() => setCurrentView('landing')} />
      </div>
    );
  }

  if (currentView === 'chatbot') {
    return (
      <div className="min-h-screen flex flex-col h-screen bg-slate-50">
        <header className="bg-white border-b border-slate-200 px-4 md:px-8 py-4 md:py-5 flex items-center gap-4 shrink-0">
          <button 
            onClick={() => setCurrentView('landing')}
            className="p-2 hover:bg-slate-100 rounded-full transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-slate-600" />
          </button>
          <h1 className="text-xl md:text-2xl font-bold text-slate-800 flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-indigo-600" />
            AI Giáo viên
          </h1>
        </header>
        <div className="flex-1 min-h-0 min-w-0 overflow-hidden p-3 sm:p-5 lg:px-8 lg:py-5">
          <div className="mx-auto h-full min-h-0 w-full max-w-[1800px]">
            <AIChatbot />
          </div>
        </div>
      </div>
    );
  }

  if (currentView === 'head-shake-game') {
    return <HeadShakeGame onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'lucky-draw') {
    return <LuckyDraw onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'lucky-draw-cards') {
    return <LuckyDraw initialMode="cards" onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'drag-drop-game') {
    return <DragDropGame onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'secret-box') {
    return <SecretBoxGame onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'gesture-class') {
    return <GestureClass onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'question-studio') {
    return <QuestionStudioApp onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'excel-merger') {
    return <ExcelMerger onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'pdf-merger') {
    return <PdfMerger onBack={() => setCurrentView('landing')} />;
  }

  if (currentView === 'landing' && !authReady) {
    return <EduPublicLanding onTeacherLogin={() => navigateToAuth('login')} onTeacherRegister={() => navigateToAuth('register')} onStudentLogin={() => setCurrentView('student_exam')} />;
  }

  if (currentView==='auth' && authMode==='login' && sessionStorage.getItem('edukpi.pending')==='1') {
    const field='block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#007ca6] focus:ring-2 focus:ring-[#007ca6]/15';
    const validSchoolCode=()=>!kpiLoginCode.trim()||/^[A-Za-z0-9_-]{4,128}$/.test(kpiLoginCode.trim());
    return <KpiLoginFrame subtitle="EduKPI AI · Quản lý đánh giá cấp trường" onBack={()=>{sessionStorage.removeItem('edukpi.pending');setKpiLoginCode('');setAuthMessage('');setCurrentView('landing');}}>
      {authMessage&&<p role="status" className="mb-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800">{authMessage}</p>}
      <form className="space-y-3" onSubmit={e=>{if(!validSchoolCode()){e.preventDefault();setAuthMessage('Mã trường không hợp lệ.');return;}void handleLogin(e);}}>
        <p className="text-xs font-bold uppercase text-slate-900">Tài khoản của bạn</p>
        <label className="sr-only" htmlFor="kpi-login-id">Email hoặc tài khoản quản trị</label>
        <div className="relative"><input id="kpi-login-id" name="loginId" autoComplete="username" required className={field+' pr-10'} placeholder="Email đăng nhập hoặc admin" value={loginIdentifier} onChange={e=>{setLoginIdentifier(e.target.value);setAuthMessage('');}}/><User className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#007ca6]"/></div>
        <label className="sr-only" htmlFor="kpi-login-password">Mật khẩu</label>
        <div className="relative"><input id="kpi-login-password" name="password" type={showPassword?'text':'password'} required autoComplete="current-password" className={field+' pr-10'} placeholder="Mật khẩu"/><button type="button" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Ẩn mật khẩu':'Hiện mật khẩu'} className="absolute right-3 top-3 text-[#007ca6]">{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>
        <p className="pt-2 text-xs font-bold uppercase text-slate-900">Thông tin đơn vị</p>
        <label htmlFor="kpi-login-code" className="block text-xs font-semibold text-slate-700">Mã trường</label>
        <input id="kpi-login-code" value={kpiLoginCode} onChange={e=>setKpiLoginCode(e.target.value)} maxLength={128} spellCheck={false} autoComplete="off" className={field} placeholder="Nhập mã trường do nhà trường cấp"/>
        <p className="text-xs leading-5 text-slate-500">Nếu chưa có mã, có thể nhập sau khi xác thực. Vai trò được kiểm tra ở bước tiếp theo.</p>
        <button type="submit" disabled={authBusy} className="w-full rounded-md bg-[#a02555] px-4 py-3 text-sm font-semibold text-white hover:bg-[#832046] disabled:opacity-60">{authBusy?'Đang xác thực...':'Đăng nhập'}</button>
        <button type="button" disabled={authBusy} onClick={()=>{if(!validSchoolCode()){setAuthMessage('Mã trường không hợp lệ.');return;}void handleGoogleSignIn();}} className="w-full rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Đăng nhập bằng Google</button>
        {googlePopupPending&&<button type="button" onClick={()=>googleAbort.current?.abort()} className="w-full py-2 text-sm text-[#007ca6]">Hủy đăng nhập Google</button>}
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm"><button type="button" onClick={()=>setAuthMode('register')} className="font-medium text-[#007ca6] hover:underline">Đăng ký tài khoản</button><button type="button" onClick={()=>setIsForgotPasswordModalOpen(true)} className="font-medium text-[#007ca6] hover:underline">Quên mật khẩu?</button></div>
      {isForgotPasswordModalOpen&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4"><section role="dialog" aria-modal="true" aria-label="Quên mật khẩu" className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"><h2 className="text-lg font-bold">Quên mật khẩu</h2><form className="mt-4 space-y-3" onSubmit={handleForgotPassword}><label className="block text-sm">Email đăng ký<input name="resetEmail" type="email" required className={field+' mt-1'}/></label><div className="flex justify-end gap-3"><button type="button" onClick={()=>setIsForgotPasswordModalOpen(false)} className="px-3 py-2 text-sm">Hủy</button><button type="submit" className="rounded-md bg-[#a02555] px-4 py-2 text-sm text-white">Gửi yêu cầu</button></div></form></section></div>}
    </KpiLoginFrame>;
  }

  if (currentView === 'auth' || (currentView === 'landing' && !currentUser)) {
    return (
      <>
      <EduPublicLanding authMode={authMode} onTeacherLogin={() => navigateToAuth('login')} onTeacherRegister={() => navigateToAuth('register')} onStudentLogin={() => setCurrentView('student_exam')}>
          <div className="w-full">
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button type="button" onClick={()=>setAuthMode('login')} aria-pressed={authMode === 'login'} className={'rounded-lg px-3 py-2 text-sm font-semibold '+(authMode === 'login' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600')}>Đăng nhập</button>
              <button type="button" onClick={()=>setAuthMode('register')} aria-pressed={authMode === 'register'} className={'rounded-lg px-3 py-2 text-sm font-semibold '+(authMode === 'register' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600')}>Đăng ký</button>
            </div>

            {authMessage && (
              <div className="mb-5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm leading-6 text-indigo-800" role="status">
                {authMessage}
              </div>
            )}

            {authMode === 'login' ? (
              <form className="space-y-4" onSubmit={handleLogin}>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <User className="h-5 w-5 text-slate-400" />
                  </div>
                  <input name="loginId" type="text" value={loginIdentifier} onChange={event => { setLoginIdentifier(event.target.value); setAuthMessage(''); }} autoComplete="username" required className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Email đăng nhập hoặc admin" />
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-slate-400" />
                  </div>
                  <input name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required className="block w-full pl-10 pr-10 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Mật khẩu" />
                  <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute inset-y-0 right-0 pr-3 flex items-center cursor-pointer">
                    {showPassword ? <EyeOff className="h-5 w-5 text-slate-400 hover:text-slate-600" /> : <Eye className="h-5 w-5 text-slate-400 hover:text-slate-600" />}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 text-blue-500 border-slate-300 rounded focus:ring-blue-500" />
                    <span className="text-sm text-slate-600">Ghi nhớ phiên đăng nhập</span>
                  </label>
                </div>

                <button type="submit" disabled={authBusy} className="w-full bg-[#3b82f6] text-white font-medium py-2.5 rounded-lg hover:bg-blue-600 transition-colors mt-2 disabled:cursor-not-allowed disabled:opacity-60">
                  {authBusy ? 'Đang xác thực...' : 'Đăng nhập'}
                </button>
                <button type="button" disabled={authBusy} onClick={() => { void handleGoogleSignIn(); }} className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60">
                  Đăng nhập bằng Google
                </button>
                {googlePopupPending && <button type="button" onClick={() => googleAbort.current?.abort()} className="w-full rounded-lg px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-100">Hủy đăng nhập Google</button>}
              </form>
            ) : (
              <form className="space-y-4" onSubmit={handleRegister}>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <User className="h-5 w-5 text-slate-400" />
                  </div>
                  <input name="name" type="text" required className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Họ và tên" />
                </div>
                
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <BookOpen className="h-5 w-5 text-slate-400" />
                  </div>
                  <input name="school" type="text" required className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Đơn vị công tác" />
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Key className="h-5 w-5 text-slate-400" />
                  </div>
                  <input name="joinCode" type="text" defaultValue={joinCode || ''} maxLength={128} autoComplete="off" spellCheck={false} aria-label="Mã trường" className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm font-mono" placeholder="Mã trường (nếu nhà trường đã gửi)" />
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <svg className="h-5 w-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </div>
                  <select name="province" required defaultValue="" aria-label="Tỉnh/thành phố của trường" className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 outline-none text-sm"><option value="" disabled>Chọn tỉnh/thành phố của trường</option>{VIETNAM_PROVINCES.map(p=><option key={p} value={p}>{p}</option>)}</select>
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <svg className="h-5 w-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                    </svg>
                  </div>
                  <input type="tel" required className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Số điện thoại" />
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <svg className="h-5 w-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <input name="email" type="email" required className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Email" />
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Users className="h-5 w-5 text-slate-400" />
                  </div>
                  <select name="level" required defaultValue="" className="block w-full pl-10 pr-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm text-slate-600 bg-white appearance-none">
                    <option value="" disabled>Giáo viên cấp...</option>
                    <option value="Mầm non">Mầm non</option>
                    <option value="Tiểu học">Tiểu học</option>
                    <option value="THCS">THCS</option>
                    <option value="THPT">THPT</option>
                    <option value="Đại học/Cao đẳng">Đại học/Cao đẳng</option>
                    <option value="Khác">Khác</option>
                  </select>
                  <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <svg className="h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-slate-400" />
                  </div>
                  <input name="password" type={showPassword ? 'text' : 'password'} minLength={8} autoComplete="new-password" required className="block w-full pl-10 pr-10 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="Mật khẩu từ 8 ký tự" />
                  <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute inset-y-0 right-0 pr-3 flex items-center cursor-pointer">
                    {showPassword ? <EyeOff className="h-5 w-5 text-slate-400 hover:text-slate-600" /> : <Eye className="h-5 w-5 text-slate-400 hover:text-slate-600" />}
                  </button>
                </div>

                <button type="submit" disabled={authBusy} className="w-full bg-[#3b82f6] text-white font-medium py-2.5 rounded-lg hover:bg-blue-600 transition-colors mt-2 disabled:cursor-not-allowed disabled:opacity-60">
                  {authBusy ? 'Đang tạo tài khoản...' : 'Đăng ký'}
                </button>
              </form>
            )}

            {authMode === 'login' && (
              <div className="mt-4 text-right">
                <button 
                  onClick={() => setIsForgotPasswordModalOpen(true)}
                  className="text-sm text-blue-500 hover:underline"
                >
                  Quên mật khẩu?
                </button>
              </div>
            )}

            <div className="mt-8 text-center text-sm text-slate-600">
              {authMode === 'login' ? (
                <>Bạn chưa có tài khoản? <button onClick={() => setAuthMode('register')} className="text-blue-500 hover:underline font-medium">Đăng ký</button></>
              ) : (
                <>Đã có tài khoản? <button onClick={() => setAuthMode('login')} className="text-blue-500 hover:underline font-medium">Đăng nhập</button></>
              )}
            </div>
          </div>
      </EduPublicLanding>

      {/* Forgot Password Modal */}
      {isForgotPasswordModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-6 border-b border-slate-100">
              <h2 className="text-xl font-bold text-slate-900">Quên mật khẩu</h2>
              <button 
                onClick={() => setIsForgotPasswordModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-slate-600 mb-6 text-sm">
                Vui lòng nhập địa chỉ email bạn đã sử dụng để đăng ký tài khoản. Chúng tôi sẽ gửi cho bạn một liên kết để đặt lại mật khẩu.
              </p>
              <form className="space-y-4" onSubmit={handleForgotPassword}>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                  <input 
                    name="resetEmail"
                    type="email" 
                    required 
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all" 
                    placeholder="Nhập địa chỉ email của bạn" 
                  />
                </div>
                <div className="pt-2 flex justify-end gap-3">
                  <button 
                    type="button"
                    onClick={() => setIsForgotPasswordModalOpen(false)}
                    className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    Hủy
                  </button>
                  <button 
                    type="submit"
                    className="px-4 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors shadow-sm"
                  >
                    Gửi yêu cầu
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      </>
    );
  }

  if (!currentUser || !auth.currentUser) return <EduPublicLanding onTeacherLogin={() => navigateToAuth('login')} onTeacherRegister={() => navigateToAuth('register')} onStudentLogin={() => setCurrentView('student_exam')} />;
  return <FastLandingPage key={currentUser && auth.currentUser ? auth.currentUser.uid : 'guest'}
    workspaceKey={currentUser && auth.currentUser ? auth.currentUser.uid : 'guest'}
    onTeacherLogin={() => { setInitialExam(false); if (currentUser && auth.currentUser) setCurrentView('admin'); else navigateToAuth('login'); }}
    onTeacherRegister={() => navigateToAuth('register')}
    onStudentLogin={() => setCurrentView('student_exam')}
    onOpenProduct={id => launchApplication(id)}
    canUse={id => canUseApp(currentUser, id)}
    account={currentUser === 'admin' ? { name: 'Quản trị viên', email: auth.currentUser.email || '', isAdmin: true } : { name: currentUser.name, school: currentUser.school, email: currentUser.email }}
    onSignOut={currentUser ? () => {
      void signOut(auth).then(() => {
        setAuthMode('login');
        setCurrentUser(null);
        setTeachers([]);
        synchronizeTeacherBrowserSession(sessionStorage, null);
      }).catch(error => setAuthMessage(describeAuthError(error)));
    } : undefined}
  />;
  };
  const showAgent = Boolean(currentUser && auth.currentUser && !['landing','auth','admin','student_exam'].includes(currentView));
  return <>{renderCurrentView()}{showAgent && <EduAgentDock context={resolveAgentContext(currentView)} uid={auth.currentUser?.uid} onLaunch={launchFromAgent}/>}</>;

}
