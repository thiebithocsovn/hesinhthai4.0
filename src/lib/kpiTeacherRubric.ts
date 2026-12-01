import type { KpiCriterion, KpiKey } from './kpi';
export type TeacherDetail = Record<string,number>;
export type TeacherReflection = { strengths:string; limitations:string; solutions:string };
export const REFLECTION_FIELDS = [{key:'strengths',label:'Ưu điểm'},{key:'limitations',label:'Nhược điểm / Hạn chế'},{key:'solutions',label:'Giải pháp / Biện pháp khắc phục'}] as const;
export const emptyReflection = ():TeacherReflection => ({strengths:'',limitations:'',solutions:''});
type Group = {key:KpiKey;code:string;label:string;max:number;items:{id:string;code:string;max:number;label:string;heading?:string}[]};
// Phiếu chấm điểm viên chức (Giáo viên), sheet Tháng 11/2026, rows 15–52.
export const TEACHER_GROUPS:Group[] = [
  {
    "key": "ethics",
    "code": "I.1",
    "label": "Phẩm chất chính trị, phẩm chất đạo đức và ý thức kỷ luật, kỷ cương trong thực thi nhiệm vụ",
    "max": 10,
    "items": [
      {
        "id": "r15",
        "code": "a",
        "max": 1,
        "label": "Chấp hành đường lối, chủ trương của Đảng, chính sách, pháp luật của Nhà nước và quy định của cơ quan, tổ chức, đơn vị;"
      },
      {
        "id": "r16",
        "code": "b",
        "max": 1,
        "label": "Có lập trường chính trị vững vàng; giữ gìn phẩm chất đạo đức, lối sống lành mạnh; không có biểu hiện suy thoái về tư tưởng chính trị, đạo đức, lối sống;"
      },
      {
        "id": "r17",
        "code": "c",
        "max": 1,
        "label": "Thực hiện đúng chuẩn mực đạo đức nghề nghiệp; trung thực, khách quan, công bằng trong thực hiện nhiệm vụ chuyên môn;"
      },
      {
        "id": "r18",
        "code": "d",
        "max": 1,
        "label": "Không tham nhũng, tiêu cực, lãng phí; không lợi dụng vị trí công tác để vụ lợi; không để người thân, người quen lợi dụng vị trí công tác của mình để trục lợi;"
      },
      {
        "id": "r19",
        "code": "đ",
        "max": 1,
        "label": "Có tinh thần đoàn kết, hợp tác trong công tác; tích cực tham gia các hoạt động tập thể, xây dựng môi trường làm việc chuyên nghiệp;"
      },
      {
        "id": "r20",
        "code": "e",
        "max": 1,
        "label": "Có tinh thần tự phê bình và phê bình; chủ động nhận diện hạn chế, khuyết điểm của bản thân và có biện pháp khắc phục;"
      },
      {
        "id": "r21",
        "code": "g",
        "max": 1,
        "label": "Chấp hành sự phân công của tổ chức; thực hiện đầy đủ chức trách, nhiệm vụ được giao;"
      },
      {
        "id": "r22",
        "code": "h",
        "max": 1,
        "label": "Thực hiện các quy định, quy chế, nội quy của cơ quan, tổ chức, đơn vị nơi công tác, phát huy trách nhiệm của cá nhân trong xây dựng tập thể cơ quan, tổ chức, đơn vị;"
      },
      {
        "id": "r23",
        "code": "i",
        "max": 1,
        "label": "Thực hiện việc kê khai và công khai tài sản, thu nhập theo quy định;"
      },
      {
        "id": "r24",
        "code": "k",
        "max": 1,
        "label": "Báo cáo đầy đủ, trung thực, cung cấp thông tin chính xác, khách quan về những nội dung liên quan đến việc thực hiện chức trách, nhiệm vụ được giao và hoạt động của cơ quan, tổ chức, đơn vị với cấp trên khi được yêu cầu."
      }
    ]
  },
  {
    "key": "skills",
    "code": "I.2",
    "label": "Năng lực chuyên môn, nghiệp vụ theo yêu cầu của vị trí việc làm; tinh thần trách nhiệm trong thực thi nhiệm vụ; thái độ phục vụ Nhân dân, doanh nghiệp; khả năng phối hợp trong công tác.",
    "max": 15,
    "items": [
      {
        "id": "r27",
        "code": "a1",
        "max": 2,
        "label": "Có kiến thức chuyên sâu, toàn diện về lĩnh vực công tác được phân công; hiểu biết đầy đủ về quy định pháp luật, quy trình nghiệp vụ có liên quan đến vị trí việc làm.",
        "heading": "a. Năng lực chuyên môn, nghiệp vụ theo yêu cầu của vị trí việc làm (5 điểm)"
      },
      {
        "id": "r28",
        "code": "a2",
        "max": 1.5,
        "label": "Thường xuyên cập nhật kiến thức mới, có khả năng nghiên cứu, phân tích, tổng hợp và vận dụng sáng tạo vào công việc; đáp ứng yêu cầu đổi mới, cải cách hành chính."
      },
      {
        "id": "r29",
        "code": "a3",
        "max": 1.5,
        "label": "Có kỹ năng xử lý công việc độc lập, làm việc nhóm hiệu quả; sử dụng thành thạo công nghệ thông tin và các công cụ hỗ trợ phục vụ chuyên môn, nghiệp vụ."
      },
      {
        "id": "r31",
        "code": "b1",
        "max": 2,
        "label": "Nhiệm vụ thường xuyên: Có khả năng vận dụng thành thạo kiến thức chuyên môn, nghiệp vụ để xử lý công việc chuyên môn theo kế hoạch định kỳ; duy trì ổn định chất lượng chuyên môn.",
        "heading": "b. Khả năng đáp ứng yêu cầu thực thi nhiệm vụ được giao thường xuyên, đột xuất (3 điểm)"
      },
      {
        "id": "r32",
        "code": "b2",
        "max": 1,
        "label": "Nhiệm vụ đột xuất: Chủ động đề xuất giải pháp, thực hiện hiệu quả các công việc phát sinh có tính chất chuyên môn cao; có khả năng phản ứng nhanh, chính xác với yêu cầu mới."
      },
      {
        "id": "r34",
        "code": "c1",
        "max": 2,
        "label": "Có tinh thần trách nhiệm trong việc nghiên cứu, đề xuất, tham mưu nội dung chuyên môn; chủ động tiếp cận thông tin, kịp thời điều chỉnh cách làm để phù hợp với yêu cầu mới.",
        "heading": "c. Tinh thần trách nhiệm trong thực hiện nhiệm vụ (4 điểm)"
      },
      {
        "id": "r35",
        "code": "c2",
        "max": 2,
        "label": "Tích cực cập nhật, ứng dụng kiến thức, công nghệ mới trong công việc chuyên môn; có tinh thần cầu thị, phối hợp tốt trong các hoạt động liên quan đến chuyên môn."
      },
      {
        "id": "r37",
        "code": "d1",
        "max": 1.5,
        "label": "Có thái độ chuẩn mực, chuyên nghiệp trong cung cấp dịch vụ sự nghiệp công; bảo đảm công bằng, minh bạch, đúng quy định trong quá trình thực hiện nhiệm vụ.",
        "heading": "d. Thái độ phục vụ người sử dụng dịch vụ sự nghiệp công và các tổ chức, cá nhân có liên quan; khả năng phối hợp với đồng nghiệp (3 điểm)"
      },
      {
        "id": "r38",
        "code": "d2",
        "max": 1.5,
        "label": "Có tinh thần hợp tác, phối hợp với đồng nghiệp và các đơn vị có liên quan trong thực hiện nhiệm vụ."
      }
    ]
  },
  {
    "key": "innovation",
    "code": "I.3",
    "label": "Năng lực đổi mới, sáng tạo; dám nghĩ, dám làm, dám chịu trách nhiệm vì lợi ích chung trong thực hiện nhiệm vụ.",
    "max": 5,
    "items": [
      {
        "id": "r40",
        "code": "a",
        "max": 1,
        "label": "Có sản phẩm, giải pháp đột phá, sáng tạo đem lại giá trị, hiệu quả thiết thực, tác động tích cực đến kết quả thực hiện nhiệm vụ của tổ chức, đơn vị;"
      },
      {
        "id": "r41",
        "code": "b",
        "max": 2,
        "label": "Có tinh thần chịu trách nhiệm trước kết quả công việc; chủ động nhận trách nhiệm khi có sai sót và có biện pháp khắc phục rõ ràng, cụ thể;"
      },
      {
        "id": "r42",
        "code": "c",
        "max": 2,
        "label": "Chủ động đưa ra quyết định trong phạm vi thẩm quyền, không né tránh; có tinh thần tiên phong trong thực hiện những nhiệm vụ mới."
      }
    ]
  },
  {
    "key": "quantity",
    "code": "II.a",
    "label": "Về số lượng",
    "max": 20,
    "items": [
      {
        "id": "r44",
        "code": "a",
        "max": 20,
        "label": "Về số lượng: Đảm bảo thực hiện đầy đủ các nhiệm vụ chuyên môn và các nhiệm vụ khác khi được phân công. (Mỗi nhiệm vụ được giao nhưng không thực hiện trừ 01 điểm)"
      }
    ]
  },
  {
    "key": "quality",
    "code": "II.b",
    "label": "Về chất lượng (Mỗi nhiệm vụ được giao thực hiện không đảm bảo chất lượng thì trừ 01 điểm)",
    "max": 30,
    "items": [
      {
        "id": "r46",
        "code": "b1",
        "max": 15,
        "label": "Hồ sơ sổ sách, kế hoạch bài dạy điện tử đầy đủ, đồng bộ, ký số đúng lịch; thiết kế bài dạy đổi mới phương pháp phát triển phẩm chất, năng lực học sinh, tích hợp các nội dung giáo dục theo yêu cầu."
      },
      {
        "id": "r47",
        "code": "b2",
        "max": 10,
        "label": "Đảm bảo chỉ tiêu chất lượng được giao; thực hiện tốt công tác quản lí, giáo dục học sinh."
      },
      {
        "id": "r48",
        "code": "b3",
        "max": 5,
        "label": "Mỗi nhiệm vụ được phân công vượt chỉ tiêu cộng 1 điểm (nhưng không vượt quá 5 điểm)"
      }
    ]
  },
  {
    "key": "timeliness",
    "code": "II.c",
    "label": "Về tiến độ (Mỗi nhiệm vụ được giao thực hiện không đảm bảo đúng tiến độ thì trừ 01 điểm)",
    "max": 20,
    "items": [
      {
        "id": "r50",
        "code": "c1",
        "max": 8,
        "label": "Hoàn thành việc chấm bài, nhập điểm vào hệ thống phần mềm quản lý giáo dục trực tuyến đúng thời hạn."
      },
      {
        "id": "r51",
        "code": "c2",
        "max": 6,
        "label": "Nộp đề kiểm tra, ma trận, bản đặc tả, báo cáo các loại đúng thời hạn."
      },
      {
        "id": "r52",
        "code": "c3",
        "max": 6,
        "label": "Thực hiện đầy đủ, chính xác việc cập nhật kịp thời phần mềm các loại sổ sách, sổ chủ nhiệm"
      }
    ]
  }
];
export const TEACHER_ITEMS = TEACHER_GROUPS.flatMap(group=>group.items);
export function teacherRubricMatches(criteria:KpiCriterion[]) {
  return criteria.length===6 && TEACHER_GROUPS.every((group,i)=>criteria[i]?.key===group.key && criteria[i]?.max===group.max);
}
export function detailInputs(detail?:TeacherDetail):Record<string,string> {
  return Object.fromEntries(TEACHER_ITEMS.map(item=>[item.id,detail?.[item.id]===undefined?'':String(detail[item.id])]));
}
export function parseTeacherDetail(inputs:Record<string,string>):{detail:TeacherDetail;inputs:Record<KpiKey,string>}|{error:string} {
  const detail:TeacherDetail={}; const totals={} as Record<KpiKey,string>;
  for(const group of TEACHER_GROUPS){
    let subtotal=0;
    for(const item of group.items){
      const raw=(inputs[item.id]??'').trim().replace(',','.');
      const value=Number(raw);
      if(!raw||!Number.isFinite(value)||value<0||value>item.max||!Number.isInteger(value*2))return {error:'Nhập điểm hợp lệ cho '+group.code+'.'+item.code+' (0–'+item.max+', bước 0,5).'};
      detail[item.id]=value; subtotal+=value;
    }
    totals[group.key]=String(subtotal);
  }
  return {detail,inputs:totals};
}
