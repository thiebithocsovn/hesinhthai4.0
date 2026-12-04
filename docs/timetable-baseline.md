# Xếp lại thời khóa biểu có tham chiếu lịch gốc

Mở **Thời khóa biểu → Trợ lý thời khóa biểu**.

1. Tải một workbook Excel với sheet `TKB goc` (hoặc `TKB gốc`), `Phan cong` (hoặc `Phân công`), hoặc cả hai. Tải mẫu ngay trong Trợ lý. Workbook xuất từ ứng dụng có bảng `TKB goc` để dùng lại.
2. Lịch gốc dùng một dòng cho mỗi tiết: **Thứ, Tiết, Lớp, Môn, Giáo viên**, và **Phòng, Nhóm, Mã lớp học phần** khi cần phân biệt. Thứ ghi T2–T7 hoặc CN; tiết đánh số liên tục trong ngày (ví dụ, nếu có 5 tiết sáng thì tiết đầu buổi chiều là 6).
3. Nếu chỉ có lịch gốc, số tiết/tuần và giới hạn tiết/ngày theo phân công được suy ra từ các dòng đã nhập. Kiểm tra lại và khai báo riêng tiết đôi, tiết cố định, nhóm ghép, giờ bận và khung buổi. Bản lịch gốc không tự tạo các ràng buộc đó. Nếu dùng cả hai sheet, các ô lịch gốc phải khớp duy nhất với phân công. Mẫu ma trận, Word, PDF và ảnh chưa được tự nhận dạng.
4. Nhập ràng buộc tiếng Việt, mỗi yêu cầu một dòng. Trợ lý làm rõ yêu cầu chưa nhận diện, không áp dụng một phần khi có dòng chưa rõ. Xem trước rồi chọn **Xác nhận và xếp lịch**. Có thể bỏ qua bước nhập ràng buộc nếu không có ràng buộc bổ sung.
5. Kết quả hiển thị số tiết giữ nguyên và các ô cũ/mới. Lịch không qua kiểm tra độc lập không được xuất hoặc công bố. Công bố vẫn là thao tác riêng.

Trình tối ưu ưu tiên phương án hợp lệ và đủ tiết trước, sau đó mới so số ô giữ nguyên. Hai bộ giải trên trình duyệt chỉ thử trong giới hạn thời gian/lượt tìm; kết quả không chứng minh đã đổi ít tiết nhất về mặt toán học. Lịch gốc là một tham chiếu mềm, không phải khóa cứng. Backend CP-SAT trên máy chủ không thay đổi.
