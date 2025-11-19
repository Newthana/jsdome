require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/database');
const cron = require('node-cron');
const Payment = require('./models/Payment');
const Tenant = require('./models/Tenant');
const { sendLineMessage } = require('./services/lineService');

const app = express();

// Connect Database
connectDB();

// Middleware
app.use(cors());

// ⚠️ สำคัญมาก: ต้องใช้ express.raw() สำหรับ LINE webhook ก่อน express.json()
// เพื่อให้ signature validation ทำงานได้ถูกต้อง
app.use('/api/line/webhook', express.raw({ type: 'application/json' }));

// สำหรับ routes อื่นๆ ใช้ express.json() ปกติ
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/rooms', require('./routes/rooms'));
app.use('/api/tenants', require('./routes/tenants'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/utilities', require('./routes/utilities'));
app.use('/api/maintenance', require('./routes/maintenance'));
app.use('/api/line', require('./routes/line'));
app.use('/api/announcements', require('./routes/announcements'));

// Health check
app.get('/', (req, res) => {
  res.json({ 
    message: 'Dormitory Management API',
    version: '1.0.0',
    status: 'running'
  });
});

// ===== CRON JOBS =====

// ตรวจสอบบิลค้างชำระทุกวันเวลา 9:00 น.
cron.schedule('0 9 * * *', async () => {
  console.log('Running payment reminder job...');
  
  try {
    const today = new Date();
    const threeDaysLater = new Date(today);
    threeDaysLater.setDate(today.getDate() + 3);

    // หาบิลที่ใกล้ครบกำหนด
    const upcomingPayments = await Payment.find({
      status: 'pending',
      dueDate: {
        $gte: today,
        $lte: threeDaysLater
      }
    }).populate('tenant').populate('room');

    for (const payment of upcomingPayments) {
      const tenant = await Tenant.findById(payment.tenant);
      if (tenant && tenant.lineUserId) {
        const daysLeft = Math.ceil((new Date(payment.dueDate) - today) / (1000 * 60 * 60 * 24));
        const message = `⏰ เตือนชำระเงิน\n\n` +
          `คุณมีบิล${getPaymentTypeText(payment.type)}ที่ใกล้ครบกำหนด\n` +
          `จำนวน: ${payment.amount.toLocaleString()} บาท\n` +
          `ครบกำหนด: ${new Date(payment.dueDate).toLocaleDateString('th-TH')}\n` +
          `(อีก ${daysLeft} วัน)\n\n` +
          `กรุณาชำระเงินภายในกำหนดนะคะ`;
        
        await sendLineMessage(tenant.lineUserId, message);
      }
    }

    console.log(`Sent reminders for ${upcomingPayments.length} payments`);
  } catch (error) {
    console.error('Payment reminder job error:', error);
  }
});

// ตรวจสอบบิลเกินกำหนดทุกวันเวลา 10:00 น.
cron.schedule('0 10 * * *', async () => {
  console.log('Running overdue payment check...');
  
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // อัพเดทสถานะบิลที่เกินกำหนด
    const result = await Payment.updateMany(
      {
        status: 'pending',
        dueDate: { $lt: today }
      },
      {
        $set: { status: 'overdue' }
      }
    );

    // ส่งแจ้งเตือนบิลเกินกำหนด
    const overduePayments = await Payment.find({
      status: 'overdue'
    }).populate('tenant').populate('room');

    for (const payment of overduePayments) {
      const tenant = await Tenant.findById(payment.tenant);
      if (tenant && tenant.lineUserId) {
        const message = `⚠️ แจ้งเตือนบิลเกินกำหนด\n\n` +
          `คุณมีบิล${getPaymentTypeText(payment.type)}ค้างชำระ\n` +
          `จำนวน: ${payment.amount.toLocaleString()} บาท\n` +
          `ครบกำหนด: ${new Date(payment.dueDate).toLocaleDateString('th-TH')}\n\n` +
          `กรุณาชำระโดยเร็วที่สุดค่ะ`;
        
        await sendLineMessage(tenant.lineUserId, message);
      }
    }

    console.log(`Updated ${result.modifiedCount} overdue payments`);
  } catch (error) {
    console.error('Overdue payment check error:', error);
  }
});

// ส่งสรุปรายเดือนทุกวันที่ 1 เวลา 8:00 น.
cron.schedule('0 8 1 * *', async () => {
  console.log('Running monthly summary job...');
  
  try {
    const tenants = await Tenant.find({ 
      status: 'active',
      lineUserId: { $exists: true, $ne: null }
    }).populate('room');

    for (const tenant of tenants) {
      const currentMonth = new Date().getMonth() + 1;
      const currentYear = new Date().getFullYear();

      const payments = await Payment.find({
        tenant: tenant._id,
        month: currentMonth,
        year: currentYear
      });

      if (payments.length > 0) {
        let totalAmount = 0;
        let paymentList = '💰 สรุปค่าใช้จ่ายประจำเดือน\n\n';

        payments.forEach(payment => {
          paymentList += `- ${getPaymentTypeText(payment.type)}: ${payment.amount.toLocaleString()} บาท\n`;
          totalAmount += payment.amount;
        });

        paymentList += `\nรวมทั้งสิ้น: ${totalAmount.toLocaleString()} บาท\n`;
        paymentList += `กรุณาชำระภายในวันที่ 5 ของเดือนค่ะ`;

        await sendLineMessage(tenant.lineUserId, paymentList);
      }
    }

    console.log(`Sent monthly summary to ${tenants.length} tenants`);
  } catch (error) {
    console.error('Monthly summary job error:', error);
  }
});

// Helper function
function getPaymentTypeText(type) {
  const types = {
    rent: 'ค่าเช่า',
    deposit: 'ค่าประกัน',
    utility: 'ค่าน้ำค่าไฟ',
    maintenance: 'ค่าซ่อมแซม',
    other: 'อื่นๆ'
  };
  return types[type] || type;
}

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ 
    message: 'Something went wrong!',
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV}`);
  console.log(`🔗 LINE Webhook URL: http://localhost:${PORT}/api/line/webhook`);
});