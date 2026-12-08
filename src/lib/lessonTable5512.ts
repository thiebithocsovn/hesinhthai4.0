// A common text representation keeps the editable lesson, Word tables and slide source aligned.
export type LessonTableBlock={kind:'paragraph';text:string}|{kind:'table';rows:[string,string][]};
export const TABLE_5512_INSTRUCTIONS='Đối với THCS/THPT, tuân thủ khung Phụ lục IV Công văn 5512/BGDĐT-GDTrH ngày 18/12/2020. Mục I gồm 1. Kiến thức, 2. Năng lực (chung, đặc thù), 3. Phẩm chất. Mục II thiết bị và học liệu cụ thể. Mục III theo tiết, mỗi hoạt động có tên, thời lượng nếu xác định, a) Mục tiêu, b) Nội dung, c) Sản phẩm, d) Tổ chức thực hiện. Sau d) viết đúng bảng 2 cột Hoạt động của GV và HS / Sản phẩm dự kiến và đánh giá: dòng riêng [[BANG]], tiếp theo ít nhất 4 dòng theo thứ tự Bước 1: Chuyển giao nhiệm vụ, Bước 2: Thực hiện nhiệm vụ, Bước 3: Báo cáo, thảo luận, Bước 4: Kết luận, nhận định. Mỗi dòng chứa đúng hai ô phân cách bằng ||| (ba dấu gạch đứng), ô trái mô tả GV và HS làm gì, ô phải ghi sản phẩm cụ thể, đáp án hoặc tiêu chí đánh giá phù hợp. Không xuống dòng trong một ô; không dùng Markdown. Kết thúc bảng bằng dòng riêng [[HET BANG]]. Tích hợp mã từ Phụ lục III đúng hoạt động. Bài ôn tập, thực hành điều chỉnh hoạt động theo nội dung, không ép hình thành kiến thức mới. Tiểu học dùng khung phù hợp cấp học, vẫn ưu tiên bảng nếu phù hợp; không ghi áp dụng bắt buộc 5512 cho tiểu học.';
export function parseLessonTableBlocks(content:string):LessonTableBlock[]{
 const lines=content.split(/\r?\n/);const out:LessonTableBlock[]=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim();
  if(line!=='[[BANG]]'){if(line)out.push({kind:'paragraph',text:line});continue}
  const start=i;const end=lines.findIndex((l,j)=>j>i&&l.trim()==='[[HET BANG]]');
  if(end<0){out.push({kind:'paragraph',text:line});continue}
  const inner=lines.slice(start+1,end).filter(l=>l.trim());const cells=inner.map(l=>l.split('|||').map(c=>c.trim()));
  if(cells.length&&cells.every(r=>r.length===2&&r.every(Boolean)))out.push({kind:'table',rows:cells as [string,string][]});
  else for(const l of lines.slice(start,end+1))if(l.trim())out.push({kind:'paragraph',text:l.trim()});
  i=end;
 }
 return out;
}
export function hasStructuredLessonTables(content:string):boolean{
 const blocks=parseLessonTableBlocks(content);
 const headings=blocks.filter(b=>b.kind==='paragraph'&&/^(?:#{1,6}\s*)?(?:\*\*)?hoạt động\s+\d+/i.test(b.text));
 const tables=blocks.filter((b):b is Extract<LessonTableBlock,{kind:'table'}>=>b.kind==='table');
 return tables.length>0&&tables.length>=headings.length&&tables.every(t=>[1,2,3,4].every(n=>t.rows.some(r=>new RegExp('Bước\\s*'+n+'\\s*[:.]','i').test(r[0]))));
}
