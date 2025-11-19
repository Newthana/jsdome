const express = require('express');
const router = express.Router();
const Utility = require('../models/Utility');
const Payment = require('../models/Payment');
const Tenant = require('../models/Tenant');
const { protect, authorize } = require('../middleware/auth');
const { sendLineMessage } = require('../services/lineService');

router.use(protect);
router.use(authorize('admin', 'owner'));

// @route   GET /api/utilities
// @desc    ดูค่าน้ำค่าไฟทั้งหมด
router.get('/', async (req, res) => {
  try {
    const { month, year, roomId } = req.query;
    let query = {};

    if (month) query.month = parseInt(month);
    if (year) query.year = parseInt(year);
    if (roomId) query.room = roomId;

    const utilities = await Utility.find(query)
      .populate('room', 'roomNumber')
      .populate('tenant', 'firstName lastName')
      .sort({ createdAt: -1 });

    res.json(utilities);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/utilities/:id
// @desc    ดูค่าน้ำค่าไฟตาม ID
router.get('/:id', async (req, res) => {
  try {
    const utility = await Utility.findById(req.params.id)
      .populate('room')
      .populate('tenant');
    
    if (!utility) {
      return res.status(404).json({ message: 'Utility record not found' });
    }

    res.json(utility);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   POST /api/utilities
// @desc    บันทึกค่าน้ำค่าไฟ
router.post('/', async (req, res) => {
  try {
    // หาค่ามิเตอร์เดือนก่อน
    const previousMonth = req.body.month === 1 ? 12 : req.body.month - 1;
    const previousYear = req.body.month === 1 ? req.body.year - 1 : req.body.year;

    const previousUtility = await Utility.findOne({
      room: req.body.room,
      month: previousMonth,
      year: previousYear
    });

    const utilityData = {
      ...req.body,
      electricity: {
        ...req.body.electricity,
        previousReading: previousUtility?.electricity.currentReading || 0
      },
      water: {
        ...req.body.water,
        previousReading: previousUtility?.water.currentReading || 0
      }
    };

    const utility = await Utility.create(utilityData);

    const populatedUtility = await Utility.findById(utility._id)
      .populate('room')
      .populate('tenant');

    // สร้างบิลค่าน้ำค่าไฟ
    const dueDate = new Date(req.body.year, req.body.month, 5);
    
    const payment = await Payment.create({
      tenant: utility.tenant,
      room: utility.room,
      type: 'utility',
      month: utility.month,
      year: utility.year,
      amount: utility.totalAmount,
      dueDate: dueDate,
      status: 'pending',
      utilities: utility._id
    });

    // ส่งแจ้งเตือนไปยังผู้เช่า
    const tenant = await Tenant.findById(utility.tenant);
    if (tenant && tenant.lineUserId) {
      const message = `⚡💧 แจ้งค่าน้ำค่าไฟประจำเดือน ${getThaiMonth(utility.month)} ${utility.year + 543}\n\n` +
        `ค่าไฟ: ${utility.electricity.usage} หน่วย = ${utility.electricity.amount.toLocaleString()} บาท\n` +
        `ค่าน้ำ: ${utility.water.usage} หน่วย = ${utility.water.amount.toLocaleString()} บาท\n\n` +
        `รวมทั้งสิ้น: ${utility.totalAmount.toLocaleString()} บาท\n` +
        `กรุณาชำระภายในวันที่ ${dueDate.toLocaleDateString('th-TH')}`;
      
      await sendLineMessage(tenant.lineUserId, message);
    }

    res.status(201).json({
      utility: populatedUtility,
      payment
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   PUT /api/utilities/:id
// @desc    แก้ไขค่าน้ำค่าไฟ
router.put('/:id', async (req, res) => {
  try {
    const utility = await Utility.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    ).populate('room').populate('tenant');

    if (!utility) {
      return res.status(404).json({ message: 'Utility record not found' });
    }

    // อัพเดทบิลค่าน้ำค่าไฟด้วย
    await Payment.findOneAndUpdate(
      { utilities: utility._id },
      { amount: utility.totalAmount }
    );

    res.json(utility);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   DELETE /api/utilities/:id
// @desc    ลบค่าน้ำค่าไฟ
router.delete('/:id', async (req, res) => {
  try {
    const utility = await Utility.findByIdAndDelete(req.params.id);

    if (!utility) {
      return res.status(404).json({ message: 'Utility record not found' });
    }

    // ลบบิลค่าน้ำค่าไฟด้วย
    await Payment.findOneAndDelete({ utilities: utility._id });

    res.json({ message: 'Utility record deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   POST /api/utilities/batch
// @desc    บันทึกค่าน้ำค่าไฟหลายห้องพร้อมกัน
router.post('/batch', async (req, res) => {
  try {
    const { utilities } = req.body; // Array of utility records
    const results = [];

    for (const utilityData of utilities) {
      const utility = await Utility.create(utilityData);
      
      // สร้างบิล
      const dueDate = new Date(utilityData.year, utilityData.month, 5);
      const payment = await Payment.create({
        tenant: utility.tenant,
        room: utility.room,
        type: 'utility',
        month: utility.month,
        year: utility.year,
        amount: utility.totalAmount,
        dueDate: dueDate,
        status: 'pending',
        utilities: utility._id
      });

      results.push({ utility, payment });
    }

    res.status(201).json(results);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// Helper function
function getThaiMonth(month) {
  const months = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  return months[month - 1];
}

module.exports = router;