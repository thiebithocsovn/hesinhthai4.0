import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ALL_PERMISSION_APP_IDS,
  PERMISSION_APPS,
  allowedAppIds,
  canUseApp,
  normalizeAllowedApps,
  rememberPendingApp,
  takePendingApp,
} from '../src/lib/appPermissions';
import { ECOSYSTEM_APPLICATIONS } from '../src/ecosystem';
import { TEACHING_APP_IDS } from '../src/lib/teachingApps';

let checks = 0;
const verify = (condition: unknown, message: string) => { assert.ok(condition, message); checks += 1; };
const equal = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks += 1; };

// Catalog covers every launchable application exactly once.
equal(ALL_PERMISSION_APP_IDS.length, ECOSYSTEM_APPLICATIONS.length + TEACHING_APP_IDS.length, 'Every ecosystem and teaching app can be permitted.');
equal(new Set(ALL_PERMISSION_APP_IDS).size, ALL_PERMISSION_APP_IDS.length, 'Permission identifiers are unique.');
verify(PERMISSION_APPS.every(app => app.name.trim().length > 0), 'Every permission entry has a readable name.');

// Signed-out users can use nothing; administrators can use everything.
verify(!canUseApp(null, 'chatbot'), 'Signed-out visitors cannot open applications.');
verify(!canUseApp(undefined, 'excel-merger'), 'An unknown session cannot open applications.');
verify(ALL_PERMISSION_APP_IDS.every(id => canUseApp('admin', id)), 'Administrators can open every application.');

// Backward compatible: existing teacher profiles without the field keep full access.
const legacyTeacher: { id: string; allowedApps?: string[] } = { id: 't1' };
verify(ALL_PERMISSION_APP_IDS.every(id => canUseApp(legacyTeacher, id)), 'Profiles without allowedApps keep access to all applications.');
equal(allowedAppIds(legacyTeacher).length, ALL_PERMISSION_APP_IDS.length, 'Legacy profiles count every application.');

// Restricted teachers only open what the administrator granted.
const restricted = { allowedApps: ['excel-merger', 'exam-manager', 'teaching-timer'] };
verify(canUseApp(restricted, 'excel-merger'), 'A granted ecosystem app opens.');
verify(canUseApp(restricted, 'teaching-timer'), 'A granted teaching app opens.');
verify(!canUseApp(restricted, 'chatbot'), 'An app that was not granted is blocked.');
verify(!canUseApp(restricted, 'kpi-manager'), 'KPI is blocked unless granted.');
verify(canUseApp(restricted, 'create-exam'), 'The library exam view maps to the exam-manager permission.');
verify(!canUseApp({ allowedApps: [] }, 'create-exam'), 'The library exam view is blocked without exam-manager.');
verify(canUseApp(restricted, 'main'), 'Non-application views such as the library home stay reachable.');
verify(!canUseApp({ allowedApps: [] }, 'pdf-merger'), 'An empty list blocks every application.');
equal(allowedAppIds(restricted), ['exam-manager', 'excel-merger', 'teaching-timer'], 'Allowed apps follow catalog order.');

// Untrusted Firestore values are sanitized.
equal(normalizeAllowedApps(['chatbot', 'chatbot', 'not-an-app', 42, null]), ['chatbot'], 'Unknown and duplicate identifiers are dropped.');
equal(normalizeAllowedApps('chatbot'), undefined, 'A non-array value means unrestricted.');
verify(!canUseApp({ allowedApps: ['__proto__', 'toString'] }, 'chatbot'), 'Prototype keys never grant access.');

// Pending application survives the single sign-in round trip once.
const memory = new Map<string, string>();
const storage = { setItem: (k: string, v: string) => void memory.set(k, v), getItem: (k: string) => memory.get(k) ?? null, removeItem: (k: string) => void memory.delete(k) };
rememberPendingApp(storage, 'chatbot');
equal(takePendingApp(storage), 'chatbot', 'The app chosen before sign-in is restored.');
equal(takePendingApp(storage), null, 'The pending app is consumed once.');
rememberPendingApp(storage, 'javascript:alert(1)');
equal(takePendingApp(storage), null, 'Unknown pending values are ignored.');

// Wiring: one sign-in gate in the shell, permission checks in every launcher.
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const desktop = readFileSync(new URL('../src/components/FastLandingPage.tsx', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/components/AdminDashboard.tsx', import.meta.url), 'utf8');
verify(/PROTECTED_APPLICATION_VIEWS[\s\S]*'chatbot'[\s\S]*'pdf-merger'/.test(app), 'Full-screen apps are listed as protected views.');
verify(/if \(!user \|\| !auth\.currentUser\)[\s\S]{0,300}rememberPendingApp/.test(app), 'Launching while signed out remembers the app and goes to the single sign-in page.');
verify(/if \(!canUseApp\(user, applicationId\)\)/.test(app), 'Launching checks the permission.');
verify(/openPendingApplication\(verifiedUser\)/.test(app), 'After sign-in the remembered app opens directly.');
verify(/canUse=\{id => canUseApp\(currentUser, id\)\}/.test(app), 'The desktop receives the permission predicate.');
verify(/visibleIds = [^;]*\.filter\(permitted\)/.test(desktop), 'The Start Menu hides apps that are not permitted.');
verify(/pins=\{permittedPins\}/.test(desktop), 'Desktop shortcuts hide apps that are not permitted.');
verify(/!canUseApp\(currentUser, activeLibraryView\)/.test(dashboard), 'Library views are guarded by permission.');
verify(/<AppPermissionEditor/.test(dashboard), 'Administrators can edit app permissions per teacher.');
verify((dashboard.match(/<LibraryCard id="[a-z-]+" allowed=\{canUseApp\(currentUser, '[a-z-]+'\)\}/g) || []).length >= 13, 'Every library card is filtered by permission.');

console.log(`App permission checks passed: ${checks}`);
