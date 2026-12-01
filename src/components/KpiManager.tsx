import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Building2, CheckCircle2, ClipboardCheck, Copy, Download, LayoutDashboard, LockKeyhole, Plus, Save, ShieldCheck, Settings2, Users, BarChart3, ArrowRight, Search, ChevronDown, UserRound, LogIn, GraduationCap, BriefcaseBusiness } from 'lucide-react';
import KpiInsights from './KpiInsights';
import KpiLoginFrame from './KpiLoginFrame';
import { TeacherScoreTable, TeacherReflectionFields } from './KpiTeacherScoreTable';
import { TEACHER_ITEMS, detailInputs, emptyReflection, parseTeacherDetail, teacherRubricMatches, type TeacherReflection } from '../lib/kpiTeacherRubric';
import { collection, doc, getDoc, onSnapshot, query, where, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { Teacher } from '../types';
import {
  DEFAULT_KPI_CRITERIA, KPI_KEYS, emptyKpiInputs, validateKpiCriteria, validateKpiScores,
  provisionalKpiRating, kpiCsvSafe,
  type KpiCriterion, type KpiEntry, type KpiEntryStatus, type KpiMember, type KpiPeriod,
  type KpiRole, type KpiSchool, type KpiKey,
} from '../lib/kpi';

type Props = { currentUser: Teacher | 'admin'; onBack: () => void; initialSchoolCode?:string; teacherDirectory?:Teacher[] };
type LoginRole = 'teacher' | 'staff' | 'reviewer' | 'principal';
const LOGIN_ROLES = [
  {id:'teacher' as const,label:'Giáo viên',description:'Phiếu đánh giá và báo cáo của riêng tôi',icon:GraduationCap},
  {id:'staff' as const,label:'Nhân viên',description:'Phiếu đánh giá và báo cáo của riêng tôi',icon:BriefcaseBusiness},
  {id:'reviewer' as const,label:'Tổ trưởng',description:'Xét duyệt và tổng hợp tổ được phân công',icon:Users},
  {id:'principal' as const,label:'Hiệu trưởng',description:'Quản lý và tổng hợp toàn trường',icon:Building2},
];
const STATUS:Record<KpiEntryStatus,string> = {
  draft:'Bản nháp', submitted:'Chờ tổ duyệt', returned:'Cần chấm lại',
  reviewed:'Tổ đã duyệt', approved:'Đã phê duyệt',
};
const box = 'rounded-[24px] border border-slate-200 bg-white p-5 sm:p-7 shadow-[0_14px_45px_-30px_rgba(15,23,42,0.3)]';
const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#31499c] px-4 py-2.5 font-semibold text-white shadow-sm hover:bg-[#21377c] disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';

function messageOf(error:unknown):string {
  const code = (error as {code?:string})?.code;
  if (code === 'permission-denied') return 'Không có quyền truy cập hoặc quy tắc Firestore KPI chưa được triển khai. Liên hệ quản trị hệ thống.';
  return error instanceof Error ? error.message : 'Có lỗi khi kết nối dữ liệu.';
}
function fromScores(scores:Record<KpiKey,number>|null|undefined):Record<KpiKey,string> {
  const blank=emptyKpiInputs();
  if (scores) KPI_KEYS.forEach(key=>{ blank[key] = String(scores[key] ?? ''); });
  return blank;
}
function currentMonth():string {
  const date=new Date();
  return String(date.getFullYear())+'-'+String(date.getMonth()+1).padStart(2,'0');
}

export default function KpiManager({ currentUser, onBack, initialSchoolCode, teacherDirectory=[] }:Props) {
  const uid=auth.currentUser?.uid || '';
  const userName=currentUser === 'admin' ? (auth.currentUser?.displayName || 'Quản trị hệ thống') : currentUser.name;
  const [lookupCode,setLookupCode]=useState('');
  const [schoolCode,setSchoolCode]=useState('');
  const [school,setSchool]=useState<KpiSchool|null>(null);
  const [member,setMember]=useState<KpiMember|null>(null);
  const [members,setMembers]=useState<KpiMember[]>([]);
  const [schoolName,setSchoolName]=useState('');
  const [newSchoolCode,setNewSchoolCode]=useState('');
  const [showCreate,setShowCreate]=useState(false);
  const [connecting,setConnecting]=useState(false);
  const [connectAttempt,setConnectAttempt]=useState(0);
  const [memberResolved,setMemberResolved]=useState(false);
  const [roleChoice,setRoleChoice]=useState<LoginRole|null>(null);
  const [roleSession,setRoleSession]=useState<{uid:string;schoolCode:string;role:LoginRole}|null>(null);
  const [roleError,setRoleError]=useState('');
  const [month,setMonth]=useState(currentMonth);
  const [period,setPeriod]=useState<KpiPeriod|null>(null);
  const [entries,setEntries]=useState<KpiEntry[]>([]);
  const [myEntry,setMyEntry]=useState<KpiEntry|null>(null);
  const [scores,setScores]=useState<Record<KpiKey,string>>(emptyKpiInputs);
  const [details,setDetails]=useState<Record<string,string>>(()=>detailInputs());
  const [reflection,setReflection]=useState<TeacherReflection>(emptyReflection);
  const [criteriaDraft,setCriteriaDraft]=useState<KpiCriterion[]>(DEFAULT_KPI_CRITERIA.map(c=>({...c})));
  const [uidToAdd,setUidToAdd]=useState('');
  const [nameToAdd,setNameToAdd]=useState('');
  const [teamToAdd,setTeamToAdd]=useState('');
  const [roleToAdd,setRoleToAdd]=useState<KpiRole>('teacher');
  const [reviewTarget,setReviewTarget]=useState<KpiEntry|null>(null);
  const [reviewScores,setReviewScores]=useState<Record<KpiKey,string>>(emptyKpiInputs);
  const [reviewNote,setReviewNote]=useState('');
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [editingCriteria,setEditingCriteria]=useState(false);
  const [membersOpen,setMembersOpen]=useState(false);
  const [directorySearch,setDirectorySearch]=useState('');
  const [directoryScope,setDirectoryScope]=useState<'school'|'all'>('school');
  const [manualMember,setManualMember]=useState(false);
  const [view,setView]=useState<'overview'|'score'|'review'|'settings'>('overview');
  const [reportRefresh,setReportRefresh]=useState(0);
  const [reviewSearch,setReviewSearch]=useState('');
  const [reviewFilter,setReviewFilter]=useState('all');

  const assignedOwner=!!school && school.ownerUid===uid;
  const assignedReviewer=member?.role==='reviewer' && member.status==='active';
  const assignedPersonal=member?.role==='teacher' && member.status==='active';
  const isMember=!!school && (assignedOwner || assignedReviewer || assignedPersonal);
  const allowedRole=(role:LoginRole|null)=>role==='principal'?assignedOwner:role==='reviewer'?!assignedOwner&&assignedReviewer:role==='teacher'||role==='staff'?!assignedOwner&&!assignedReviewer&&assignedPersonal:false;
  const activeRole=roleSession?.uid===uid&&roleSession?.schoolCode===schoolCode&&allowedRole(roleSession.role)?roleSession.role:null;
  const isOwner=activeRole==='principal';
  const isReviewer=isOwner||activeRole==='reviewer';
  const roleLabel=LOGIN_ROLES.find(r=>r.id===activeRole)?.label||'Tài khoản Edu AI';
  const identity=member?.name||userName;
  const workspaceReady=!!school&&isMember&&!connecting&&activeRole!==null;
  const criteria=period?.criteria || school?.criteria || DEFAULT_KPI_CRITERIA;
  const canEnter=period?.status==='open' && workspaceReady && (!myEntry || myEntry.status==='draft' || myEntry.status==='returned');
  const detailed=(activeRole==='teacher'||!!myEntry?.selfDetails)&&teacherRubricMatches(criteria);
  const parsedDetail=useMemo(()=>parseTeacherDetail(details),[details]);
  const preview=useMemo(()=>detailed&&canEnter?('error' in parsedDetail?parsedDetail:validateKpiScores(parsedDetail.inputs,criteria)):validateKpiScores(scores,criteria),[scores,criteria,detailed,canEnter,parsedDetail]);

  function success(text:string) { setNotice(text); setError(''); setReportRefresh(n=>n+1); }
  function fail(err:unknown) { setError(messageOf(err)); setNotice(''); }
  async function safely(action:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);setError('');setNotice('');
    try { await action(); } catch(err) { fail(err); } finally { setBusy(false); }
  }

  useEffect(()=>{
    if(!uid) return;
    let code:string|null=initialSchoolCode?.trim()||null;
    if(!code){try{code=localStorage.getItem('edukpi.school.'+uid)||sessionStorage.getItem('edukpi.school.'+uid);}catch{code=sessionStorage.getItem('edukpi.school.'+uid);}}
    if(code && /^[A-Za-z0-9_-]{4,128}$/.test(code)) {
      setConnecting(true);setMemberResolved(false);setSchoolCode(code);setLookupCode(code);
    }
  },[uid,initialSchoolCode]);

  useEffect(()=>{
    setSchool(null);setMember(null);setMembers([]);setPeriod(null);setMemberResolved(false);setRoleSession(null);setRoleChoice(null);setRoleError('');setReviewTarget(null);
    setEntries([]);setMyEntry(null);setScores(emptyKpiInputs());setDetails(detailInputs());setReflection(emptyReflection());
    if(!uid || !schoolCode){setConnecting(false);return;}
    setConnecting(true);
    let cancelled=false;
    const schoolRef=doc(db,'kpiSchools',schoolCode);
    const unsub=onSnapshot(schoolRef,snapshot=>{
      if(cancelled)return;
      if(!snapshot.exists()) { setSchool(null);setConnecting(false);setError('Không tìm thấy trường với mã này.');return; }
      setSchool(snapshot.data() as KpiSchool);
      setCriteriaDraft((snapshot.data() as KpiSchool).criteria.map(item=>({...item})));
      setError('');
    },err=>{if(!cancelled){setSchool(null);setConnecting(false);fail(err);}});
    const memberRef=doc(db,'kpiSchools',schoolCode,'members',uid);
    const unsubMember=onSnapshot(memberRef,snapshot=>{
      if(!cancelled){setMember(snapshot.exists()?snapshot.data() as KpiMember:null);setMemberResolved(true);}
    },err=>{if(!cancelled){setMemberResolved(true);if((err as {code?:string}).code!=='permission-denied')fail(err);}});
    return ()=>{cancelled=true;unsub();unsubMember();};
  },[uid,schoolCode,connectAttempt]);

  useEffect(()=>{
    if(school&&(assignedOwner||memberResolved)){
      setConnecting(false);
      if(isMember){try{localStorage.setItem('edukpi.school.'+uid,schoolCode);sessionStorage.setItem('edukpi.school.'+uid,schoolCode);}catch{/* storage unavailable */}}
    }
  },[school,schoolCode,uid,assignedOwner,isMember,memberResolved]);
  useEffect(()=>{if((view==='review'&&!isReviewer)||(view==='settings'&&!isOwner))setView('overview');},[view,isReviewer,isOwner]);
  useEffect(()=>{
    setPeriod(null);setMyEntry(null);setEntries([]);setScores(emptyKpiInputs());setDetails(detailInputs());setReflection(emptyReflection());setReviewTarget(null);
  },[schoolCode,month,activeRole]);
  useEffect(()=>{setMembers([]);setEntries([]);},[schoolCode,activeRole,member?.team]);

  useEffect(()=>{
    if(!workspaceReady || !schoolCode)return;
    return onSnapshot(doc(db,'kpiSchools',schoolCode,'periods',month),
      snapshot=>setPeriod(snapshot.exists()?snapshot.data() as KpiPeriod:null),
      err=>fail(err));
  },[workspaceReady,schoolCode,month]);

  useEffect(()=>{
    if(!workspaceReady || !schoolCode || !period)return;
    const ref=doc(db,'kpiSchools',schoolCode,'periods',month,'entries',uid);
    return onSnapshot(ref,snapshot=>{
      const item=snapshot.exists()?snapshot.data() as KpiEntry:null;
      setMyEntry(item);setScores(fromScores(item?.selfScores));setDetails(detailInputs(item?.selfDetails));setReflection(item?.selfReflection||emptyReflection());
    },err=>fail(err));
  },[workspaceReady,schoolCode,month,period?.status,uid]);

  useEffect(()=>{
    if(!workspaceReady || !isReviewer || !schoolCode || !period)return;
    const entriesRef=collection(db,'kpiSchools',schoolCode,'periods',month,'entries');
    const scopedEntries=isOwner?entriesRef:query(entriesRef,where('team','==',member?.team||''));
    return onSnapshot(scopedEntries,
      snapshot=>setEntries(snapshot.docs.map(item=>item.data() as KpiEntry)),
      err=>fail(err));
  },[workspaceReady,isReviewer,isOwner,member?.team,schoolCode,month,period?.status]);

  useEffect(()=>{
    if(!workspaceReady || !isReviewer || !schoolCode)return;
    const membersRef=collection(db,'kpiSchools',schoolCode,'members');
    const scopedMembers=isOwner?membersRef:query(membersRef,where('team','==',member?.team||''));
    return onSnapshot(scopedMembers,
      snapshot=>setMembers(snapshot.docs.map(item=>item.data() as KpiMember)),
      err=>fail(err));
  },[workspaceReady,isReviewer,isOwner,member?.team,schoolCode]);

  function enterRole(){
    if(!school||connecting||!roleChoice||!allowedRole(roleChoice)){
      setRoleError('Tài khoản chưa được cấp quyền cho vai trò này. Hãy chọn đúng chức vụ hoặc liên hệ quản trị nhà trường.');
      return;
    }
    setRoleError('');setError('');setView(roleChoice==='teacher'||roleChoice==='staff'?'score':'overview');
    setRoleSession({uid,schoolCode,role:roleChoice});
  }
  function changeRole(){
    setRoleSession(null);setRoleChoice(null);setRoleError('');setReviewTarget(null);setView('overview');
  }
  function connect() {
    const code=lookupCode.trim();
    if(!/^[A-Za-z0-9_-]{4,128}$/.test(code)){setError('Mã trường không hợp lệ.');return;}
    setView('overview');setError('');setNotice('');
    if(code===schoolCode&&school){changeRole();return;}
    setSchool(null);setMember(null);setConnecting(true);setMemberResolved(false);setSchoolCode(code);setConnectAttempt(n=>n+1);
  }
  function leaveSchool() {
    changeRole();setSchool(null);setMember(null);setConnecting(false);setMemberResolved(false);setSchoolCode('');setLookupCode('');setNotice('');setError('');setView('overview');
    try{localStorage.removeItem('edukpi.school.'+uid);sessionStorage.removeItem('edukpi.school.'+uid);}catch{/* storage unavailable */}
  }
  async function createSchool() {
    const code=newSchoolCode.trim().toUpperCase();
    if(!/^[A-Z0-9_-]{4,32}$/.test(code)){setError('Mã trường gồm 4–32 ký tự: chữ cái, chữ số, dấu gạch ngang hoặc gạch dưới.');return;}
    if(!schoolName.trim() || schoolName.trim().length>160){setError('Tên trường phải từ 1 đến 160 ký tự.');return;}
    await safely(async()=>{
      const ref=doc(db,'kpiSchools',code);
      // An existing school's immutable owner and creation timestamp are protected by Firestore rules.
      // This write must be a new document, never an overwrite or merge of an existing school.
      try {
        await setDoc(ref,{name:schoolName.trim(),ownerUid:uid,criteria:DEFAULT_KPI_CRITERIA,createdAt:serverTimestamp()});
      } catch(err) {
        if((err as {code?:string})?.code==='permission-denied')throw new Error('Không thể tạo trường: mã có thể đã được sử dụng hoặc tài khoản chưa có quyền. Hãy thử vào trường bằng mã đã có hoặc liên hệ quản trị.');
        throw err;
      }
      setShowCreate(false);setNewSchoolCode('');setConnecting(true);setMemberResolved(false);setLookupCode(ref.id);setSchoolCode(ref.id);setConnectAttempt(n=>n+1);setView('overview');
      success('Đã tạo trường với mã '+code+'. Hãy phân quyền giáo viên và mở kỳ đánh giá.');
    });
  }
  async function openPeriod() {
    if(!school || !isOwner)return;
    await safely(async()=>{
      const ref=doc(db,'kpiSchools',schoolCode,'periods',month);
      if(period) {
        await updateDoc(ref,{status:period.status==='open'?'closed':'open',updatedAt:serverTimestamp()});
        success(period.status==='open'?'Đã khóa tháng đánh giá.':'Đã mở lại tháng đánh giá.');
      } else {
        await setDoc(ref,{month,status:'open',criteria:school.criteria,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
        success('Đã mở tháng đánh giá '+month+'.');
      }
    });
  }
  async function saveCriteria() {
    if(!isOwner)return;
    const validation=validateKpiCriteria(criteriaDraft);
    if(validation){setError(validation);return;}
    await safely(async()=>{
      await updateDoc(doc(db,'kpiSchools',schoolCode),{criteria:criteriaDraft});
      setEditingCriteria(false);
      success('Đã lưu mẫu tiêu chí cho các tháng tạo mới; các tháng cũ không bị thay đổi.');
    });
  }
  async function addMember() {
    const newUid=uidToAdd.trim(), name=nameToAdd.trim(),team=teamToAdd.trim();
    if(!isOwner||!/^[A-Za-z0-9_-]{10,128}$/.test(newUid) || !name || name.length>160 || !team || team.length>120 || newUid===uid) {
      setError('Chọn tài khoản hợp lệ, nhập họ tên và tổ/bộ phận công tác; không thêm chính mình.');return;
    }
    await safely(async()=>{
      const profile=await getDoc(doc(db,'teachers',newUid)).catch(()=>null);
      // The server-side rule checks active registration. Administrators may
      // read profiles; school owners without that right rely on the rule.
      if(profile && profile.exists() && profile.data().status!=='active')throw new Error('Giáo viên chưa được kích hoạt.');
      await setDoc(doc(db,'kpiSchools',schoolCode,'members',newUid),{
        uid:newUid,name,team,role:roleToAdd,status:'active',
      });
      setUidToAdd('');setNameToAdd('');setTeamToAdd('');
      success('Đã phân quyền. Thành viên nhập mã trường để bắt đầu chấm KPI.');
    });
  }
  async function submitScores(status:'draft'|'submitted') {
    if(!canEnter)return;
    if('error' in preview){setError(preview.error);return;}
    if(detailed&&'error' in parsedDetail){setError(parsedDetail.error);return;}
    const extra={selfReflection:{strengths:reflection.strengths.trim(),limitations:reflection.limitations.trim(),solutions:reflection.solutions.trim()},...(detailed&&!('error' in parsedDetail)?{selfDetails:parsedDetail.detail}:{})};
    await safely(async()=>{
      const ref=doc(db,'kpiSchools',schoolCode,'periods',month,'entries',uid);
      if(myEntry) {
        await updateDoc(ref,{
          ...extra,selfScores:preview.scores,selfTotal:preview.total,status,updatedAt:serverTimestamp(),
          ...(myEntry.status==='returned'?{reviewScores:null,reviewTotal:null,note:'',reviewedBy:''}:{})
        });
      } else {
        await setDoc(ref,{
          uid,name:identity.slice(0,160),team:member?.team||'Ban giám hiệu',
          ...extra,selfScores:preview.scores,selfTotal:preview.total,status,
          reviewScores:null,reviewTotal:null,note:'',reviewedBy:'',approvedBy:'',
          createdAt:serverTimestamp(),updatedAt:serverTimestamp(),
        });
      }
      success(status==='submitted'?'Đã gửi phiếu cho tổ chuyên môn.':'Đã lưu bản nháp.');
    });
  }
  async function review(status:'reviewed'|'returned') {
    if(!isReviewer || !reviewTarget || reviewTarget.uid===uid || !period || period.status!=='open')return;
    const parsed=validateKpiScores(reviewScores,period.criteria);
    if('error' in parsed){setError(parsed.error);return;}
    await safely(async()=>{
      await updateDoc(doc(db,'kpiSchools',schoolCode,'periods',month,'entries',reviewTarget.uid),{
        reviewScores:parsed.scores,reviewTotal:parsed.total,note:reviewNote.trim().slice(0,1500),
        reviewedBy:uid,status,updatedAt:serverTimestamp(),
      });
      setReviewTarget(null);success('Đã cập nhật kết quả tổ chuyên môn.');
    });
  }
  async function approve(entry:KpiEntry) {
    if(!isOwner || entry.uid===uid || entry.status!=='reviewed')return;
    await safely(async()=>{
      await updateDoc(doc(db,'kpiSchools',schoolCode,'periods',month,'entries',entry.uid),
        {status:'approved',approvedBy:uid,updatedAt:serverTimestamp()});
      success('Đã phê duyệt phiếu của '+entry.name+'.');
    });
  }
  async function exportExcel() {
    if(!isReviewer || !period)return;
    await safely(async()=>{
      const XLSX=await import('xlsx');
      const headings=['STT','Họ và tên','Tổ','Trạng thái',...criteria.map(item=>item.label),'Tổng tự chấm','Điểm tổ/đơn vị','Người duyệt','Nhận xét',...TEACHER_ITEMS.map(item=>item.id+' '+item.label),'Ưu điểm','Hạn chế','Biện pháp khắc phục'];
      const values=entries.slice().sort((a,b)=>a.name.localeCompare(b.name,'vi')).map((entry,i)=>[
        i+1,kpiCsvSafe(entry.name),kpiCsvSafe(entry.team),STATUS[entry.status],
        ...criteria.map(item=>entry.selfScores[item.key]),entry.selfTotal,entry.reviewTotal??'',
        entry.reviewedBy,kpiCsvSafe(entry.note),...TEACHER_ITEMS.map(item=>entry.selfDetails?.[item.id]??''),kpiCsvSafe(entry.selfReflection?.strengths),kpiCsvSafe(entry.selfReflection?.limitations),kpiCsvSafe(entry.selfReflection?.solutions),
      ]);
      const ws=XLSX.utils.aoa_to_sheet([headings,...values]);
      ws['!cols']=headings.map((header,i)=>({wch:i===1?28:i===2?22:i===3?20:i===headings.length-1?35:18}));
      const book=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book,ws,'KPI '+month);
      XLSX.writeFile(book,'Tong_hop_KPI_'+month+'_'+schoolCode+'.xlsx');
      success('Đã xuất bảng tổng hợp KPI theo tháng.');
    });
  }

  const kpiTotals=useMemo(()=>({
    submitted:entries.filter(e=>e.status!=='draft').length,
    approved:entries.filter(e=>e.status==='approved').length,
  }),[entries]);

  const pendingReviews=entries.filter(e=>e.status==='submitted'||e.status==='reviewed').length;
  const missingMembers=members.filter(m=>!entries.some(e=>e.uid===m.uid&&e.status!=='draft'));
  const filteredEntries=entries.filter(e=>(reviewFilter==='all'||e.status===reviewFilter) && (e.name+' '+e.team).toLocaleLowerCase('vi').includes(reviewSearch.trim().toLocaleLowerCase('vi')));
  const copyText=(value:string,label:string)=>{void navigator.clipboard.writeText(value).then(()=>setNotice(label)).catch(()=>setError('Không sao chép được. Hãy sao chép thủ công.'));};
  const normalizeSchool=(value:string)=>value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/^truong\s+/,'').replace(/\s+va\s+/g,'&').replace(/[^a-z0-9]/g,'');
  const canReadDirectory=isOwner&&currentUser==='admin';
  const directory=useMemo(()=>canReadDirectory?teacherDirectory.filter(t=>t.status==='active'&&t.id!==uid).filter(t=>directoryScope==='all'||normalizeSchool(t.school||'')===normalizeSchool(school?.name||'')).filter(t=>[t.name,t.email,t.username,t.school,t.province,t.level].filter(Boolean).join(' ').toLocaleLowerCase('vi').includes(directorySearch.trim().toLocaleLowerCase('vi'))).sort((a,b)=>a.name.localeCompare(b.name,'vi')):[],[canReadDirectory,teacherDirectory,uid,directoryScope,school?.name,directorySearch]);
  function selectMember(profile:{uid:string;name:string;team?:string;role?:KpiRole}){
    const existing=members.find(m=>m.uid===profile.uid);
    setUidToAdd(profile.uid);setNameToAdd(existing?.name||profile.name);setTeamToAdd(existing?.team||profile.team||'');setRoleToAdd(existing?.role||profile.role||'teacher');
    setNotice('Đã chọn '+profile.name+'. Chọn tổ và vai trò, sau đó lưu phân quyền.');setError('');
  }
  const actions=[{key:'overview' as const,name:'Tổng quan & báo cáo',icon:LayoutDashboard},{key:'score' as const,name:'KPI cá nhân',icon:ClipboardCheck},...(isReviewer?[{key:'review' as const,name:'Xét duyệt KPI',icon:ShieldCheck}]:[]),...(isOwner?[{key:'settings' as const,name:'Nhân sự & thiết lập',icon:Settings2}]:[])];

  return <main className="min-h-screen flex-1 overflow-auto bg-[#f4f6fa] text-slate-900">
    <div className="mx-auto max-w-[1600px] px-3 py-4 sm:px-6 lg:px-8">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={onBack} aria-label="Quay lại hệ sinh thái" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50"><ArrowLeft size={18}/></button>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#243d78] text-white"><BarChart3 size={22}/></div>
          <div className="min-w-0"><h1 className="text-lg font-bold tracking-tight sm:text-xl">EduKPI <span className="text-indigo-600">AI</span></h1><p className="text-xs text-slate-500">Quản trị đánh giá nhà trường</p></div>
        </div>
        {uid&&<div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-700"><UserRound size={20}/></div>
          <div className="min-w-0"><p className="max-w-56 truncate text-sm font-semibold">{identity}</p><p className="text-xs text-slate-500">{workspaceReady?roleLabel:'Tài khoản Edu AI'}</p></div>
          {workspaceReady&&<button type="button" onClick={changeRole} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50">Đổi vai trò</button>}
          {workspaceReady&&<button type="button" onClick={leaveSchool} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50">Đổi trường</button>}
        </div>}
      </header>
      {notice && <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {!uid && <div className={box}>Đăng nhập bằng tài khoản Edu AI để sử dụng EduKPI. Giáo viên, tổ trưởng và hiệu trưởng dùng cùng một tài khoản hệ thống theo quyền được cấp.<button type="button" className={primary+' mt-4'} onClick={onBack}><LogIn size={16}/> Quay lại cổng Edu AI</button></div>}
      {uid&&connecting&&<section className={box+' mx-auto max-w-xl'} role="status"><h2 className="text-lg font-semibold">Đang kết nối nhà trường</h2><p className="mt-2 text-sm text-slate-500">Đang kiểm tra tài khoản và quyền truy cập...</p><button type="button" className={secondary+' mt-4'} onClick={leaveSchool}>Đổi mã trường</button></section>}
      {uid&&!school&&!connecting&&<KpiLoginFrame subtitle="Bước 1/2 · Thông tin đơn vị">
        <h2 className="text-sm font-bold uppercase text-slate-900">Thông tin đơn vị</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">Đã xác thực tài khoản Edu AI: <strong>{identity}</strong>. Nhập mã trường để tiếp tục.</p>
        <form className="mt-6" onSubmit={e=>{e.preventDefault();connect();}}>
          <label className="text-sm font-semibold" htmlFor="kpi-school-code">Mã trường</label>
          <input id="kpi-school-code" className={inputClass+' mt-2'} value={lookupCode} onChange={e=>setLookupCode(e.target.value)} placeholder="Nhập đúng mã do nhà trường cấp" autoComplete="off" spellCheck={false}/>
          <button type="submit" className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-[#a02555] px-4 py-3 text-sm font-semibold text-white hover:bg-[#832046]">Tiếp tục <ArrowRight size={17}/></button>
        </form>
        <div className="mt-5 border-t border-slate-100 pt-4">
          <button type="button" aria-expanded={showCreate} className="flex w-full items-center justify-between text-sm font-semibold text-slate-600" onClick={()=>setShowCreate(v=>!v)}>Thiết lập trường mới <ChevronDown size={16}/></button>
          {showCreate&&<div className="mt-4"><p className="mb-3 text-sm text-slate-500">Chỉ khởi tạo khi đơn vị chưa có không gian EduKPI. Không tạo lại trường đã tồn tại.</p><label htmlFor="kpi-school-name" className="text-sm font-medium">Tên trường</label><input id="kpi-school-name" className={inputClass+' mt-1'} value={schoolName} onChange={e=>setSchoolName(e.target.value)} placeholder="Tên đầy đủ của đơn vị"/><label htmlFor="kpi-new-school-code" className="mt-4 block text-sm font-medium">Mã trường</label><input id="kpi-new-school-code" className={inputClass+' mt-1 font-mono'} value={newSchoolCode} onChange={e=>setNewSchoolCode(e.target.value.toUpperCase())} maxLength={32} autoComplete="off" spellCheck={false} placeholder="Nhập mã trường do đơn vị đặt"/><p className="mt-1.5 text-xs leading-5 text-slate-500">Có thể dùng mã cơ sở giáo dục của Bộ GD&ĐT nếu đã xác minh đúng. Mã tự đặt không được hệ thống xác thực là mã MOET. Mã này dùng chung để vào trường, không thay thế phân quyền.</p><button type="button" disabled={busy||!schoolName.trim()||!/^[A-Z0-9_-]{4,32}$/.test(newSchoolCode.trim())} className={secondary+' mt-3 w-full'} onClick={()=>void createSchool()}><Plus size={16}/> Khởi tạo không gian trường</button></div>}
        </div>
      </KpiLoginFrame>}
      {uid && school && !connecting && memberResolved && !isMember && <section className={box}>
        <h2 className="text-xl font-semibold">Tài khoản chưa có quyền vào trường</h2>
        <p className="mt-2 text-slate-600">Nhà trường cần cấp quyền cho tài khoản Edu AI của bạn tại {school.name}.</p>
        <button type="button" onClick={leaveSchool} className={secondary+' mt-4'}>Nhập mã khác</button>
      </section>}
      {uid&&school&&isMember&&!connecting&&!workspaceReady&&<KpiLoginFrame subtitle="Bước 2/2 · Chọn vai trò đăng nhập">
        <p className="text-xs font-bold uppercase tracking-widest text-[#007ca6]">Vai trò đăng nhập</p>
        <h2 className="mt-2 text-center text-2xl font-bold">Chọn vai trò làm việc</h2>
        <p className="mt-2 text-center text-sm font-semibold text-slate-700">{school.name}</p>
        <p className="mt-2 text-center text-sm text-slate-500">Đăng nhập với tài khoản {identity}. Hệ thống kiểm tra quyền đã cấp trước khi mở hồ sơ.</p>
        <fieldset className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2"><legend className="sr-only">Vai trò đăng nhập</legend>
          {LOGIN_ROLES.map(item=><label key={item.id} className={'flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors '+(roleChoice===item.id?'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600':'border-slate-200 hover:bg-slate-50')}>
            <input type="radio" name="kpi-role" value={item.id} checked={roleChoice===item.id} onChange={()=>{setRoleChoice(item.id);setRoleError('');}} className="mt-1 accent-indigo-700"/>
            <div><item.icon size={24} className="mb-2 text-indigo-700"/><p className="font-bold">{item.label}</p><p className="mt-1 text-xs leading-5 text-slate-500">{item.description}</p></div>
          </label>)}
        </fieldset>
        {roleError&&<p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{roleError}</p>}
        <button type="button" disabled={!roleChoice} onClick={enterRole} className="mt-5 flex w-full items-center justify-center gap-2 rounded-md bg-[#a02555] px-4 py-3 text-sm font-semibold text-white hover:bg-[#832046] disabled:opacity-50"><LogIn size={17}/> Đăng nhập EduKPI</button>
        <button type="button" onClick={leaveSchool} className={secondary+' mt-2 w-full'}><ArrowLeft size={16}/> Đổi mã trường</button>
        <p className="mt-4 text-center text-xs leading-5 text-slate-500">Giáo viên và nhân viên chỉ được xem hồ sơ cá nhân. Việc chọn chức vụ không tự cấp quyền quản trị.</p>
      </KpiLoginFrame>}
      {uid && school && workspaceReady && <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:sticky lg:top-4">
          <div className="border-b border-slate-100 px-3 pb-4 pt-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-700"><Building2 size={16}/> Nhà trường</div>
            <h2 className="mt-2 break-words text-base font-bold leading-snug">{school.name}</h2>
            <p className="mt-2 text-xs text-slate-500">{roleLabel}{!isOwner&&member?.team?' · '+member.team:''}</p>
            {isOwner&&<button type="button" onClick={()=>copyText(schoolCode,'Đã sao chép mã trường.')} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700"><Copy size={14}/> Sao chép mã trường</button>}
          </div>
          <nav aria-label="Điều hướng EduKPI" className="mt-3 flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
            {actions.map(action=><button type="button" key={action.key} onClick={()=>{setView(action.key);setReviewTarget(null);}} aria-current={view===action.key?'page':undefined}
              className={'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-3 text-left text-sm font-semibold transition-colors '+(view===action.key?'bg-[#243d78] text-white':'text-slate-600 hover:bg-slate-100')}>
              <action.icon size={18} className="shrink-0"/><span className="flex-1">{action.name}</span>{action.key==='review'&&pendingReviews>0&&<span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">{pendingReviews}</span>}
            </button>)}
          </nav>
          <p className="hidden border-t border-slate-100 px-3 pb-2 pt-4 mt-3 text-xs leading-5 text-slate-500 lg:block"><ShieldCheck size={14} className="mr-1 inline text-indigo-700"/> Dữ liệu hiển thị theo quyền của tài khoản.</p>
        </aside>
        <div className="min-w-0">
        <section className={box+' mb-4'}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">{actions.find(a=>a.key===view)?.name||'Tổng quan'}</p>
              <h2 className="mt-1 text-xl font-bold">Kỳ đánh giá · Tháng {Number(month.slice(-2))}/{month.slice(0,4)}</h2>
              <p className="mt-1 text-xs text-slate-500">{isOwner?'Phạm vi toàn trường':isReviewer?'Phạm vi tổ '+(member?.team||''):'Phạm vi hồ sơ cá nhân'}</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-medium text-slate-600">Tháng đánh giá
                <input type="month" className={inputClass+' mt-1'} value={month} onChange={event=>{if(/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)){setReviewTarget(null);setMonth(event.target.value);}}}/>
              </label>
              {isOwner && <button type="button" disabled={busy} className={primary} onClick={()=>void openPeriod()}>
                {period?(period.status==='open'?<LockKeyhole size={17}/>:<Plus size={17}/>):<Plus size={17}/>}
                {!period?'Mở kỳ đánh giá':period.status==='open'?'Khóa kỳ':'Mở lại'}
              </button>}
            </div>
          </div>
          {period ? <p className="mt-4 text-sm text-slate-600">Trạng thái kỳ: <strong>{period.status==='open'?'Đang nhận điểm':'Đã khóa'}</strong> • Bộ tiêu chí được giữ cố định cho kỳ này.</p> :
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Tháng {month} chưa được nhà trường mở kỳ đánh giá.</p>}
        </section>

        {view==='overview'&&<KpiInsights schoolCode={schoolCode} schoolName={school.name} uid={uid} month={month} isOwner={isOwner} isReviewer={isReviewer} memberTeam={member?.team||''} members={isReviewer?members:member?[member]:[]} refreshKey={reportRefresh} onOpenReview={()=>setView('review')}/>}
        {isOwner && view==='settings' && <section className={box+' mb-4'}>
          <div className="flex flex-wrap justify-between gap-3"><h3 className="font-bold">Thiết lập trường</h3>
            <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>setMembersOpen(v=>!v)}><Users size={16}/> Danh sách và phân quyền</button>
              <button className={secondary} onClick={()=>setEditingCriteria(v=>!v)}>Cấu hình tiêu chí</button></div></div>
          {membersOpen && <div className="mt-4 border-t border-slate-200 pt-4">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h4 className="font-bold">Danh sách tài khoản Edu AI</h4><p className="mt-1 text-sm text-slate-500">Chọn tài khoản có sẵn để phân công tổ và vai trò KPI. Không cần nhập lại UID.</p></div><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{members.length} thành viên đã phân quyền</span></div>
            {canReadDirectory?<div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 sm:p-4">
              <div className="flex flex-wrap gap-2"><label className="relative min-w-[180px] flex-1"><Search size={16} className="absolute left-3 top-3.5 text-slate-400"/><input aria-label="Tìm tài khoản Edu AI" value={directorySearch} onChange={e=>setDirectorySearch(e.target.value)} className={inputClass+' pl-9 text-sm'} placeholder="Tìm tên, email, trường..."/></label><select aria-label="Phạm vi danh sách" className={inputClass+' sm:w-auto text-sm'} value={directoryScope} onChange={e=>setDirectoryScope(e.target.value as 'school'|'all')}><option value="school">Trường hiện tại</option><option value="all">Tất cả trường (quản trị hệ thống)</option></select></div>
              <p className="my-3 text-xs text-slate-500">{directory.length} tài khoản hoạt động · Nguồn: Quản lý giáo viên Edu AI. Lọc trường theo tên hồ sơ; chọn toàn bộ chỉ dành cho quản trị hệ thống.</p>
              <div className="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-white"><table className="w-full min-w-[560px] text-left text-sm"><thead className="sticky top-0 bg-slate-100 text-xs text-slate-600"><tr><th className="p-3">Họ tên / Email</th><th className="p-3">Đơn vị</th><th className="p-3">KPI</th><th className="p-3">Thao tác</th></tr></thead><tbody>{directory.map(t=>{const linked=members.find(m=>m.uid===t.id);return <tr key={t.id} className="border-t border-slate-100 hover:bg-indigo-50/40"><td className="p-3"><p className="font-semibold">{t.name}</p><p className="text-xs text-slate-500">{t.email}</p></td><td className="p-3">{t.school||'Chưa khai báo'}<p className="text-xs text-slate-500">{t.province||''}</p></td><td className="p-3 text-xs">{linked?'Đã phân quyền':'Chưa phân quyền'}</td><td className="p-3"><button type="button" onClick={()=>selectMember({uid:t.id,name:t.name})} className="rounded-md border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">{linked?'Chỉnh sửa':'Phân quyền'}</button></td></tr>})}</tbody></table>{!directory.length&&<p className="p-5 text-sm text-slate-500">Không có tài khoản phù hợp. Kiểm tra tên trường trong hồ sơ Edu AI hoặc bộ lọc.</p>}</div>
            </div>:<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Danh sách tài khoản toàn hệ thống chỉ được đọc bởi quản trị hệ thống Edu AI. Tài khoản quản trị trường có thể chỉnh sửa thành viên đã được cấp hoặc nhập UID do quản trị hệ thống cung cấp. Không mở quyền xem danh sách giáo viên toàn quốc.</p>}
            <div className="mt-4 rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Phân công tổ và vai trò</h4><button type="button" onClick={()=>setManualMember(v=>!v)} className="text-xs font-medium text-indigo-700 hover:underline">{manualMember?'Ẩn nhập mã tài khoản':'Nhập mã tài khoản thủ công'}</button></div>
              {manualMember&&<label className="mt-3 block text-xs font-medium text-slate-600">UID tài khoản<input className={inputClass+' mt-1'} aria-label="UID tài khoản" placeholder="UID do quản trị hệ thống cung cấp" value={uidToAdd} onChange={e=>setUidToAdd(e.target.value)}/></label>}
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-slate-600">Họ và tên<input className={inputClass+' mt-1'} placeholder="Chọn tài khoản trong danh sách" value={nameToAdd} readOnly={!manualMember} onChange={e=>setNameToAdd(e.target.value)}/></label>
                <label className="text-xs font-medium text-slate-600">Tổ / bộ phận<input className={inputClass+' mt-1'} placeholder="Ví dụ: Tổ Văn phòng" value={teamToAdd} onChange={e=>setTeamToAdd(e.target.value)}/></label>
                <label className="text-xs font-medium text-slate-600">Vai trò KPI<select className={inputClass+' mt-1'} value={roleToAdd} onChange={e=>setRoleToAdd(e.target.value as KpiRole)}><option value="teacher">Giáo viên / nhân viên</option><option value="reviewer">Tổ trưởng / người duyệt</option></select></label>
              </div>
              <button className={primary+' mt-3'} disabled={busy||!uidToAdd||!nameToAdd.trim()||!teamToAdd.trim()} onClick={()=>void addMember()}><Save size={16}/> Lưu phân quyền</button>
            </div>
            <h4 className="mt-6 font-bold">Thành viên KPI của trường</h4>
            <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="py-2">Họ tên</th><th>Tổ / bộ phận</th><th>Vai trò</th><th>Thao tác</th></tr></thead>
              <tbody>{members.map(item=><tr key={item.uid} className="border-b border-slate-100"><td className="py-3 font-medium">{item.name}</td><td>{item.team}</td><td>{item.role==='reviewer'?'Tổ trưởng':'Giáo viên / nhân viên'}</td><td><button type="button" onClick={()=>selectMember(item)} className="text-xs font-semibold text-indigo-700 hover:underline">Chỉnh sửa</button></td></tr>)}</tbody>
            </table>{!members.length&&<p className="py-4 text-sm text-slate-500">Chưa có thành viên được phân quyền.</p>}</div>
          </div>}
          {editingCriteria && <div className="mt-4 border-t border-slate-200 pt-4">
            <p className="mb-3 text-sm text-slate-600">Thay đổi tên và trọng số của 6 nhóm tiêu chí; tổng điểm phải đúng 100. Chỉ áp dụng cho kỳ đánh giá được tạo sau này.</p>
            {criteriaDraft.map((item,index)=><div key={item.key} className="mb-2 flex gap-2">
              <input className={inputClass} aria-label={'Tên tiêu chí '+(index+1)} value={item.label} onChange={e=>setCriteriaDraft(old=>old.map((v,i)=>i===index?{...v,label:e.target.value}:v))}/>
              <input className={inputClass+' max-w-24'} aria-label={'Điểm tối đa '+(index+1)} type="number" min="0" max="100" step="0.5" value={item.max} onChange={e=>setCriteriaDraft(old=>old.map((v,i)=>i===index?{...v,max:Number(e.target.value)}:v))}/>
            </div>)}
            <p className="my-3 text-sm">Tổng điểm: <strong>{criteriaDraft.reduce((s,c)=>s+c.max,0)}/100</strong></p>
            <button type="button" className={primary} disabled={busy} onClick={()=>void saveCriteria()}>Lưu bộ tiêu chí</button>
          </div>}
        </section>}

        {view==='score' && !period && <div className={box+' mb-4'}>Nhà trường chưa mở kỳ đánh giá tháng này. Bạn có thể xem báo cáo ở tab Tổng quan.</div>}
        {view==='score' && period && <section className={box+' mb-4'}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-lg font-bold">Phiếu tự chấm KPI tháng {month}</h3><p className="text-sm text-slate-500">{detailed?'Chấm đủ 29 tiêu chí thành phần theo phiếu giáo viên; hệ thống tự cộng điểm.':'Nhập điểm từng nhóm theo bộ tiêu chí hiện hành.'}</p></div>
            {myEntry && <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-700">{STATUS[myEntry.status]}</span>}
          </div>
          {detailed?<><TeacherScoreTable values={details} onChange={(id,value)=>setDetails(old=>({...old,[id]:value}))} disabled={!canEnter}/>{myEntry&&!myEntry.selfDetails&&<p className="mt-2 text-sm text-amber-700">Phiếu cũ chỉ lưu điểm nhóm; tổng cũ {myEntry.selfTotal}/100. {canEnter?'Vui lòng nhập lại các tiêu chí chi tiết; hệ thống không tự suy diễn điểm.':'Chưa có điểm chi tiết để hiển thị.'}</p>}</>:<div className="grid gap-3 md:grid-cols-2">
            {criteria.map((item,index)=><label key={item.key} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="min-w-0 flex-1"><span className="text-xs font-semibold text-slate-500">{item.group==='general'?'Tiêu chí chung':'Kết quả nhiệm vụ'} · {index+1}</span><p className="font-medium">{item.label}</p><span className="text-xs text-slate-500">Tối đa {item.max} điểm</span></div>
              <input type="number" step="0.5" min={0} max={item.max} disabled={!canEnter} aria-label={'Điểm '+item.label}
                className="w-20 rounded-xl border border-slate-300 bg-white p-2 text-center text-lg font-bold disabled:bg-slate-100"
                value={scores[item.key]} onChange={e=>setScores(old=>({...old,[item.key]:e.target.value}))}/>
            </label>)}
          </div>}
          <TeacherReflectionFields value={reflection} onChange={setReflection} disabled={!canEnter}/>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-indigo-50 p-4">
            <div><p className="text-xs font-semibold text-indigo-700">Tổng điểm tự chấm</p>
              <p className="text-3xl font-black text-indigo-900">{'error' in preview?'—':preview.total}<span className="text-base font-normal"> / 100</span></p>
              {'error' in preview?<p className="text-xs text-rose-600">{preview.error}</p>:<p className="text-xs text-slate-600">{provisionalKpiRating(preview.total)} · Chỉ mang tính tham khảo</p>}
            </div>
            {canEnter && <div className="flex flex-wrap gap-2">
              <button className={secondary} disabled={busy || 'error' in preview} onClick={()=>void submitScores('draft')}><Save size={16}/> Lưu nháp</button>
              <button className={primary} disabled={busy || 'error' in preview} onClick={()=>void submitScores('submitted')}><CheckCircle2 size={16}/> Gửi tổ chuyên môn</button>
            </div>}
          </div>
          {myEntry?.note && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><strong>Nhận xét của tổ:</strong> {myEntry.note}</p>}
          {myEntry?.reviewTotal!==null && myEntry?.reviewTotal!==undefined && <p className="mt-3 text-sm">Điểm tổ chuyên môn: <strong>{myEntry.reviewTotal}/100</strong></p>}
          <p className="mt-4 text-xs text-slate-500">Điểm dự kiến không tự động trở thành kết quả xếp loại viên chức chính thức. Quyết định cuối cùng thuộc người có thẩm quyền.</p>
        </section>}

        {view==='review' && isReviewer && !period && <div className={box}>Nhà trường chưa mở kỳ đánh giá tháng này.</div>}
        {view==='review' && isReviewer && period && <section className={box}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-lg font-bold">Bảng tổng hợp và xét duyệt</h3><p className="text-sm text-slate-500">Đã gửi: {kpiTotals.submitted} · Đã phê duyệt: {kpiTotals.approved} · Tổng số phiếu: {entries.length}</p></div>
            <button type="button" onClick={()=>void exportExcel()} className={secondary}><Download size={16}/> Xuất Excel</button>
          </div>
          <div className="mb-4 flex flex-wrap gap-2">
            <label className="relative min-w-48 flex-1"><Search size={16} className="pointer-events-none absolute left-3 top-3 text-slate-400"/><input value={reviewSearch} onChange={e=>setReviewSearch(e.target.value)} placeholder="Tìm giáo viên hoặc tổ..." aria-label="Tìm phiếu chấm" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-500"/></label>
            <select aria-label="Trạng thái phiếu KPI" value={reviewFilter} onChange={e=>setReviewFilter(e.target.value)} className={inputClass+' w-auto'}>
              <option value="all">Tất cả trạng thái</option><option value="submitted">Chờ tổ duyệt</option><option value="reviewed">Chờ trường duyệt</option><option value="approved">Đã phê duyệt</option><option value="returned">Cần bổ sung</option><option value="draft">Bản nháp</option>
            </select>
            <button type="button" className={secondary} onClick={()=>copyText(missingMembers.map(m=>m.name+' - '+m.team).join('\n')||'Không có phiếu chưa nộp','Đã sao chép danh sách chưa nộp.')}><Copy size={16}/> Chưa nộp ({missingMembers.length})</button>
          </div>
          <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600"><tr><th className="p-3">Giáo viên</th><th className="p-3">Tổ</th><th className="p-3">Tự chấm</th><th className="p-3">Tổ duyệt</th><th className="p-3">Trạng thái</th><th className="p-3">Thao tác</th></tr></thead>
            <tbody>{filteredEntries.map(entry=><tr className="border-b border-slate-100 hover:bg-slate-50" key={entry.uid}>
              <td className="p-3 font-semibold">{entry.name}</td><td className="p-3">{entry.team}</td><td className="p-3">{entry.selfTotal}</td><td className="p-3">{entry.reviewTotal??'—'}</td>
              <td className="p-3">{STATUS[entry.status]}</td><td className="p-3">
                {entry.uid!==uid && period.status==='open' && (entry.status==='submitted' || entry.status==='reviewed') &&
                  <button type="button" className="font-semibold text-indigo-700 hover:underline" onClick={()=>{setReviewTarget(entry);setReviewScores(fromScores(entry.reviewScores||entry.selfScores));setReviewNote(entry.note);}}>Tổ xét duyệt</button>}
                {isOwner && entry.uid!==uid && entry.status==='reviewed' && <button type="button" className="ml-3 font-semibold text-emerald-700 hover:underline" disabled={busy} onClick={()=>void approve(entry)}>Phê duyệt</button>}
              </td></tr>)}</tbody>
          </table>{!entries.length&&<p className="p-4 text-sm text-slate-500">Chưa có phiếu KPI nào trong tháng này.</p>}</div>
        </section>}
        {reviewTarget && period && <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#101d36]/65 p-4 backdrop-blur-sm"><div className="mx-auto my-6 max-w-5xl rounded-3xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label="Tổ chấm KPI">
          <div className="flex justify-between gap-3"><h3 className="text-xl font-bold">Tổ chấm: {reviewTarget.name}</h3><button className={secondary} onClick={()=>setReviewTarget(null)}>Đóng</button></div>
          <p className="my-3 text-sm text-slate-500">Điểm tự chấm: {reviewTarget.selfTotal}. Người duyệt có thể điều chỉnh nhưng phải ghi lý do khi trả lại.</p>
          {reviewTarget.selfDetails&&<TeacherScoreTable values={detailInputs(reviewTarget.selfDetails)} review/>}
          <TeacherReflectionFields value={reviewTarget.selfReflection||emptyReflection()} disabled/>
          <h4 className="mb-2 mt-5 font-semibold">Điểm tổ chuyên môn theo nhóm</h4>
          <div className="grid gap-2">{period.criteria.map(item=><label className="flex items-center gap-2" key={item.key}><span className="flex-1 text-sm">{item.label} (/{item.max})</span><input type="number" min="0" max={item.max} step="0.5" className={inputClass+' max-w-24'} value={reviewScores[item.key]} onChange={e=>setReviewScores(old=>({...old,[item.key]:e.target.value}))}/></label>)}</div>
          <label className="mt-4 block text-sm font-medium">Nhận xét / yêu cầu làm rõ<textarea className={inputClass+' mt-2'} rows={3} value={reviewNote} onChange={e=>setReviewNote(e.target.value)} maxLength={1500}/></label>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><button className={secondary} disabled={busy || !reviewNote.trim() || reviewTarget.status!=='submitted'} onClick={()=>void review('returned')}>Trả lại bổ sung</button><button className={primary} disabled={busy} onClick={()=>void review('reviewed')}><ShieldCheck size={17}/> Xác nhận điểm tổ</button></div>
        </div></div>}
        </div>
      </div>}
    </div>
  </main>;
}
