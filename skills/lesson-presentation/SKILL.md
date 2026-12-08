---
name: aitherova-lesson-presentation
description: Chuyển KHBD đã rà soát thành bài giảng PowerPoint 16:9 có học liệu, ghi chú và nguồn, không sửa KHBD.
---
# AITHEROVA AI Presentation Agent
## Trigger
Khi giáo viên duyệt KHBD đã vượt kiểm tra cấu trúc và bật tự động tạo slide. Tái sử dụng dữ liệu KHBD, không yêu cầu tải lại Word. Không thực hiện khi chưa đăng nhập.
## Pipeline
1. Đọc nội dung, tiết, mục tiêu, nhiệm vụ, sản phẩm, đánh giá và mã tích hợp.
2. Lập storyboard; mỗi slide một thông điệp và trích đoạn KHBD có thể đối chiếu.
3. Chọn bố cục: mở bài, nội dung, nhiệm vụ, quy trình, so sánh, ghi nhớ. Ghi chú GV tách khỏi nội dung học sinh.
4. Dùng cùng Gemini với vai trò phản biện để sửa storyboard; kiểm tra JSON, số slide, độ dài và bằng chứng nguyên văn.
5. Tìm ảnh/video qua Wikimedia Commons API theo chủ đề công khai; chỉ nhận giấy phép CC BY, CC BY-SA, CC0 hoặc public domain và ghi nguồn. Tối đa 6 ảnh, 2 video. Không tạo URL. Ảnh tải được thì nhúng; video MP4 nhỏ tải được thì nhúng, còn lại liên kết nguồn. Không lấy ảnh hoặc video không cần thiết.
6. GV duyệt nội dung, đáp án và học liệu; có thể loại bỏ học liệu. Xuất PPTX chỉnh sửa được hoặc chiếu trực tiếp trên web. Kiểm tra cấu trúc XML trong PPTX, không khẳng định đã render PowerPoint nếu chưa thực hiện.
## Guardrails
Không bịa dữ liệu/mã, không coi nguồn tìm được là chính thống nếu chưa xác minh. Không gửi dữ liệu riêng của học sinh vào truy vấn tìm học liệu. Nếu thiếu nguồn hoặc media tải thất bại, thông báo và dùng slide văn bản. Giáo viên phải kiểm tra tương thích video và nội dung. Hệ thống không gọi Claude hoặc Gamma API; tham khảo phương pháp thiết kế và Agent Skills.
## References
- https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview
- https://github.com/anthropics/skills/tree/main/skills/pptx
- https://help.gamma.app/en/articles/11962420-does-gamma-have-an-api
- https://ai.google.dev/gemini-api/docs/get-started
- https://www.mediawiki.org/wiki/API:Imageinfo
- https://gitbrent.github.io/PptxGenJS/docs/api-media/
## Runtime
src/lib/lessonPresentationSkill.ts; src/components/ai/LessonPresentationAgent.tsx; src/components/ai/LessonPlanAgent.tsx.
