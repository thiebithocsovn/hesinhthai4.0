// Runtime skill registry: adapted from AITHEROVA Lesson Studio and the KHBD quality checklist.
// Skills are trusted, versioned application code, never executable instructions from uploaded files.
export type SkillStage = 'identify' | 'research' | 'plan' | 'review';
export interface LessonSkill { id: string; name: string; stage: SkillStage; instruction: string }
export const LESSON_SKILLS: readonly LessonSkill[] = [
  {id:'curriculum-reader',name:'Đọc chương trình và tiến độ',stage:'identify',instruction:'Trích xuất dữ kiện có nguyên văn trong Phụ lục III; phân biệt tuần, số tiết, tiết PPCT và tiết thành phần. Không suy đoán khối lớp từ số thứ tự.'},
  {id:'source-grounding',name:'Tìm và đối chiếu học liệu',stage:'research',instruction:'Ưu tiên SGK/SGV, cơ quan giáo dục, nhà xuất bản. Phân biệt nguồn thực đọc, nguồn chỉ tìm thấy và nội dung tự biên soạn. Không tự tạo URL, không đưa thông tin riêng vào truy vấn web.'},
  {id:'curriculum-alignment',name:'Bám sát chương trình',stage:'plan',instruction:'Mục tiêu và hoạt động bám đúng bài, số tiết và yêu cầu gốc; ghi rõ nội dung chưa có căn cứ. Không gán thông tin người ký hoặc số trang SGK.'},
  {id:'integration-mapping',name:'Tích hợp theo hoạt động',stage:'plan',instruction:'Mỗi nội dung và mã tích hợp có trong nguồn phải gắn vào nhiệm vụ học sinh, sản phẩm và tiêu chí đánh giá. Không ép thêm mã hoặc chủ đề ngoài nguồn.'},
  {id:'differentiation',name:'Phân hóa và hòa nhập',stage:'plan',instruction:'Thiết kế nhiệm vụ cơ bản, hỗ trợ học sinh cần trợ giúp, mở rộng phù hợp; không suy diễn tình trạng khuyết tật, không ghi dữ liệu cá nhân.'},
  {id:'assessment-design',name:'Thiết kế đánh giá',stage:'plan',instruction:'Mỗi hoạt động có sản phẩm cụ thể và cách đánh giá; câu hỏi luyện tập có đáp án/gợi ý đúng. Ưu tiên đánh giá qua hành vi quan sát được.'},
  {id:'math-review',name:'Kiểm định Toán học',stage:'review',instruction:'Giải lại các bài toán, kiểm tra giả thiết, miền xác định, trường hợp đặc biệt, tính toán, ký hiệu và đáp án. Đánh dấu phần cần giáo viên xác minh.'},
  {id:'informatics-review',name:'Kiểm định Tin học',stage:'review',instruction:'Kiểm tra thao tác, dữ liệu mẫu, kết quả dự kiến, thuật toán và an toàn số; không bịa chức năng phần mềm, không tuyên bố đã chạy thử.'},
  {id:'lesson-review',name:'Kiểm định sư phạm',stage:'review',instruction:'Đối chiếu từng nội dung tích hợp, mục tiêu, nhiệm vụ, sản phẩm, cách đánh giá, tính khả thi và tiến độ. Sửa các lỗi phát hiện; không tự ghi kết quả sau dạy.'},
];
export function skillInstructions(stage:SkillStage,subject=''):string {
  const s=subject.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return LESSON_SKILLS.filter(k=>k.stage===stage && (k.id!=='math-review'||/toan/.test(s)) && (k.id!=='informatics-review'||/tin hoc|cong nghe thong tin/.test(s))).map(k=>k.name+': '+k.instruction).join('\n');
}

type Section={heading:string;content:string};
export type Check={id:string;label:string;status:'PASS'|'FAIL'|'NOT_CHECKED'|'N/A';detail:string};
export function integrationCodes(text:string):string[] {
  return [...new Set((text.match(/\b\d+\.\d+\.(?:CB|TC|NC|CS)[A-Za-z0-9.-]*/gi)||[]).map(c=>c.replace(/[.-]+$/,'')))];
}
function normalized(s:string){return s.normalize('NFC').toLowerCase();}
export function auditLesson(sections:readonly Section[],integration:readonly string[]):Check[]{
  const valid=sections.filter(s=>s.heading.trim()&&s.content.trim());
  const headings=['I','II','III'];
  const count=headings.map(h=>valid.filter(s=>new RegExp('^'+h+'\\.\\s','i').test(s.heading)).length);
  const structure=count.every(n=>n===1);
  const teaching=valid.filter(s=>/^III\.\s/i.test(s.heading)).map(s=>s.content).join('\n');
  const original=integrationCodes(integration.join('\n'));
  const generated=integrationCodes(valid.filter(s=>/^(I|II|III)\.\s/i.test(s.heading)).map(s=>s.content).join('\n'));
  const missing=original.filter(c=>!normalized(teaching).includes(normalized(c)));
  const extra=generated.filter(c=>!original.some(x=>normalized(x)===normalized(c)));
  const features=[/mục tiêu/i,/nội dung|nhiệm vụ/i,/sản phẩm/i,/tổ chức thực hiện|giao nhiệm vụ/i,/đánh giá/i];
  return [
    {id:'sections',label:'Cấu trúc I–III',status:structure?'PASS':'FAIL',detail:structure?'Có đúng một mục cho mỗi phần chính.':'Thiếu hoặc trùng mục chính.'},
    {id:'activities',label:'Thành phần hoạt động',status:features.every(f=>f.test(teaching))?'PASS':'FAIL',detail:'Kiểm tra từ khóa mục tiêu, nhiệm vụ, sản phẩm, tổ chức, đánh giá; chưa xác minh từng hoạt động.'},
    {id:'codes',label:'Mã tích hợp trong tiến trình',status:missing.length||extra.length?'FAIL':original.length?'PASS':'N/A',detail:[missing.length?'Thiếu: '+missing.join(', '):'',extra.length?'Mã ngoài nguồn: '+extra.join(', '):''].filter(Boolean).join('; ')||'Không phát hiện sai lệch theo mẫu mã được hỗ trợ.'},
    {id:'pedagogy',label:'Kiến thức, đáp án, số tiết và sự phù hợp nguồn',status:'NOT_CHECKED',detail:'AI phản biện hỗ trợ; giáo viên cần xác minh chuyên môn.'},
    {id:'layout',label:'Bố cục khi mở/in Word',status:'NOT_CHECKED',detail:'Chưa render bằng Word/LibreOffice.'}
  ];
}
export async function validateLessonDocx(blob:Blob):Promise<void>{
  const {default:JSZip}=await import('jszip');
  const zip=await JSZip.loadAsync(await blob.arrayBuffer());
  for(const path of ['[Content_Types].xml','_rels/.rels','word/document.xml','word/styles.xml','word/_rels/document.xml.rels','word/footer1.xml']){
    const file=zip.file(path);
    if(!file)throw new Error('DOCX thiếu thành phần '+path);
    const xml=await file.async('string');
    if(new DOMParser().parseFromString(xml,'application/xml').querySelector('parsererror'))throw new Error('DOCX có XML lỗi: '+path);
  }
}
