const express = require('express');
const router = express.Router();
const Payment = require('../models/Payment');
const Tenant = require('../models/Tenant');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const { sendLineMessage } = require('../services/lineService');

router.use(protect);
router.use(authorize('admin', 'owner'));

// @route   GET /api/payments
// @desc    ดูการชำระเงินทั้งหมด
router.get('/', async (req, res) => {
  try {
    const { status, type, month, year, tenantId } = req.query;
    let query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (month) query.month = parseInt(month);
    if (year) query.year = parseInt(year);
    if (tenantId) query.tenant = tenantId;

    const payments = await Payment.find(query)
      .populate('tenant', 'firstName lastName phone')
      .populate('room', 'roomNumber')
      .populate('utilities')
      .sort({ createdAt: -1 });

    res.json(payments);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/payments/:id
// @desc    ดูการชำระเงินตาม ID
router.get('/:id', async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate('tenant')
      .populate('room')
      .populate('utilities');
    
    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    res.json(payment);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   POST /api/payments
// @desc    สร้างบิลชำระเงิน
router.post('/', async (req, res) => {
  try {
    const payment = await Payment.create(req.body);

    const populatedPayment = await Payment.findById(payment._id)
      .populate('tenant')
      .populate('room');

    // ส่งการแจ้งเตือนไปยังผู้เช่า
    const tenant = await Tenant.findById(payment.tenant);
    if (tenant && tenant.lineUserId) {
      const message = `🔔 แจ้งเตือนการชำระเงิน\n\n` +
        `ประเภท: ${getPaymentTypeText(payment.type)}\n` +
        `จำนวน: ${payment.amount.toLocaleString()} บาท\n` +
        `ครบกำหนด: ${new Date(payment.dueDate).toLocaleDateString('th-TH')}\n\n` +
        `กรุณาชำระเงินภายในกำหนด`;
      
      await sendLineMessage(tenant.lineUserId, message);
    }

    // บันทึก Notification
    await Notification.create({
      tenant: payment.tenant,
      type: 'payment',
      title: 'แจ้งเตือนการชำระเงิน',
      message: `มีบิลชำระเงินใหม่ จำนวน ${payment.amount} บาท`,
      isSentToLine: !!tenant?.lineUserId,
      sentAt: new Date(),
      relatedId: payment._id,
      relatedType: 'Payment'
    });

    res.status(201).json(populatedPayment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   PUT /api/payments/:id
// @desc    แก้ไขการชำระเงิน
router.put('/:id', async (req, res) => {
  try {
    const payment = await Payment.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    ).populate('tenant').populate('room');

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    res.json(payment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   PUT /api/payments/:id/confirm
// @desc    ยืนยันการชำระเงิน
router.put('/:id/confirm', async (req, res) => {
  try {
    const { paymentMethod, receiptNumber, note } = req.body;

    const payment = await Payment.findByIdAndUpdate(
      req.params.id,
      {
        status: 'paid',
        paidDate: new Date(),
        paymentMethod,
        receiptNumber: receiptNumber || `RCP${Date.now()}`,
        note
      },
      { new: true }
    ).populate('tenant').populate('room');

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    // ส่งใบเสร็จไปยังผู้เช่า
    const tenant = await Tenant.findById(payment.tenant);
    if (tenant && tenant.lineUserId) {
      const message = `✅ ยืนยันการชำระเงิน\n\n` +
        `เลขที่ใบเสร็จ: ${payment.receiptNumber}\n` +
        `ประเภท: ${getPaymentTypeText(payment.type)}\n` +
        `จำนวน: ${payment.amount.toLocaleString()} บาท\n` +
        `วันที่ชำระ: ${new Date().toLocaleDateString('th-TH')}\n\n` +
        `ขอบคุณที่ชำระเงินค่ะ`;
      
      await sendLineMessage(tenant.lineUserId, message);
    }

    res.json(payment);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   DELETE /api/payments/:id
// @desc    ลบการชำระเงิน
router.delete('/:id', async (req, res) => {
  try {
    const payment = await Payment.findByIdAndDelete(req.params.id);

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    res.json({ message: 'Payment deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/payments/stats/summary
// @desc    สรุปสถิติการชำระเงิน
router.get('/stats/summary', async (req, res) => {
  try {
    const { month, year } = req.query;
    const currentMonth = month ? parseInt(month) : new Date().getMonth() + 1;
    const currentYear = year ? parseInt(year) : new Date().getFullYear();

    const totalIncome = await Payment.aggregate([
      {
        $match: {
          status: 'paid',
          month: currentMonth,
          year: currentYear
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' }
        }
      }
    ]);

    const pending = await Payment.countDocuments({
      status: 'pending',
      month: currentMonth,
      year: currentYear
    });

    const overdue = await Payment.countDocuments({
      status: 'overdue',
      month: currentMonth,
      year: currentYear
    });

    const paid = await Payment.countDocuments({
      status: 'paid',
      month: currentMonth,
      year: currentYear
    });

    res.json({
      totalIncome: totalIncome[0]?.total || 0,
      pending,
      overdue,
      paid,
      month: currentMonth,
      year: currentYear
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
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

module.exports = router;