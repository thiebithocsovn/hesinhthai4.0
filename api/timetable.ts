import express from 'express';

// Legacy timetable retired: no reads or writes to saved publications.
const app = express();
app.disable('x-powered-by');
app.use((_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(410).json({ error: 'Ứng dụng thời khóa biểu cũ đã ngừng hoạt động.' });
});
export default app;
