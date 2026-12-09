import assert from 'node:assert/strict';
import {parseLessonTableBlocks,hasStructuredLessonTables} from '../src/lib/lessonTable5512';
import {createLessonPlanDocx} from '../src/lib/lessonPlanDocx';
import JSZip from 'jszip';
async function main(){
const text=['Hoạt động 1: Khởi động','a) Mục tiêu','b) Nội dung','c) Sản phẩm','d) Tổ chức thực hiện','[[BANG]]','Bước 1: GV giao nhiệm vụ ||| HS hiểu yêu cầu','Bước 2: HS làm bài ||| Bài làm','Bước 3: HS báo cáo ||| Kết quả','Bước 4: GV kết luận ||| Đánh giá','[[HET BANG]]'].join('\n');
assert.equal(hasStructuredLessonTables(text),true);
assert.equal(hasStructuredLessonTables(text.replace('Bước 4:','Khác:')),false);
assert.equal(parseLessonTableBlocks(text).filter(b=>b.kind==='table').length,1);
const blob=await createLessonPlanDocx('Đơn thức',['Môn: Toán','Lớp: 8'],[{heading:'III. Tiến trình dạy học',content:text}]);
const zip=await JSZip.loadAsync(await blob.arrayBuffer());
const xml=await zip.file('word/document.xml')!.async('string');
assert.match(xml,/<w:tbl>/);assert.match(xml,/<w:tblHeader\/>/);assert.ok(xml.includes('SẢN PHẨM DỰ KIẾN VÀ ĐÁNH GIÁ'));assert.ok(!xml.includes('[[BANG]]'));
console.log('5512 activity table: 7 checks passed.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
