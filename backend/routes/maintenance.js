const express = require('express');
const router = express.Router();
const Maintenance = require('../models/Maintenance');
const Tenant = require('../models/Tenant');
const { protect, authorize } = require('../middleware/auth');
const { sendLineMessage } = require('../services/lineService');

// ========================
// 🆕 PUBLIC ROUTES - สำหรับผู้เช่าแจ้งซ่อมผ่าน LINE Bot
// วางก่อน router.use(protect) เพื่อไม่ต้อง authentication
// ========================

// @route   POST /api/maintenance/tenant-report
// @desc    ผู้เช่าแจ้งซ่อมผ่าน LINE Bot (ไม่ต้อง login)
// @access  Public
router.post('/tenant-report', async (req, res) => {
  try {
    const { tenantId, roomId, category, title, description } = req.body;

    console.log('📝 [MAINTENANCE] Tenant report received:', { 
      tenantId, 
      roomId, 
      category, 
      title: title?.substring(0, 30) 
    });

    // Validation
    if (!tenantId || !roomId || !category || !title || !description) {
      console.log('❌ [MAINTENANCE] Missing required fields');
      return res.status(400).json({ 
        success: false,
        message: 'ข้อมูลไม่ครบถ้วน',
        required: ['tenantId', 'roomId', 'category', 'title', 'description']
      });
    }

    // ตรวจสอบว่า tenant มีอยู่จริง
    const tenant = await Tenant.findById(tenantId);
    if (!tenant) {
      console.log('❌ [MAINTENANCE] Tenant not found:', tenantId);
      return res.status(404).json({ 
        success: false,
        message: 'ไม่พบข้อมูลผู้เช่า' 
      });
    }

    // สร้างการแจ้งซ่อม
    const maintenance = await Maintenance.create({
      tenant: tenantId,
      room: roomId,
      category: category,
      title: title,
      description: description,
      status: 'pending',
      priority: 'medium',
      reportedDate: new Date()
    });

    console.log('✅ [MAINTENANCE] Created successfully:', maintenance._id);

    // Populate ข้อมูลเพื่อส่งกลับ
    const populatedMaintenance = await Maintenance.findById(maintenance._id)
      .populate('tenant', 'firstName lastName phone')
      .populate('room', 'roomNumber floor');

    res.status(201).json({
      success: true,
      message: 'บันทึกการแจ้งซ่อมเรียบร้อย',
      data: populatedMaintenance
    });

  } catch (error) {
    console.error('❌ [MAINTENANCE] Error creating maintenance:', error);
    res.status(500).json({ 
      success: false,
      message: 'เกิดข้อผิดพลาดในการบันทึก',
      error: error.message 
    });
  }
});

// @route   GET /api/maintenance/tenant/:tenantId
// @desc    ผู้เช่าดูประวัติการแจ้งซ่อมของตัวเอง
// @access  Public
router.get('/tenant/:tenantId', async (req, res) => {
  try {
    const { tenantId } = req.params;
    const { status, limit = 10 } = req.query;

    let query = { tenant: tenantId };
    if (status) query.status = status;

    const maintenance = await Maintenance.find(query)
      .populate('room', 'roomNumber floor')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit));

    res.json({
      success: true,
      count: maintenance.length,
      data: maintenance
    });

  } catch (error) {
    console.error('❌ [MAINTENANCE] Error fetching tenant maintenance:', error);
    res.status(500).json({ 
      success: false,
      message: 'เกิดข้อผิดพลาด',
      error: error.message 
    });
  }
});

// ========================
// 🔒 ADMIN ROUTES - ต้อง login และเป็น admin
// ========================

router.use(protect);
router.use(authorize('admin', 'owner'));

// @route   GET /api/maintenance
// @desc    ดูรายการแจ้งซ่อมทั้งหมด (Admin)
// @access  Private (Admin)
router.get('/', async (req, res) => {
  try {
    const { status, priority, category, roomId } = req.query;
    let query = {};

    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (category) query.category = category;
    if (roomId) query.room = roomId;

    const maintenance = await Maintenance.find(query)
      .populate('tenant', 'firstName lastName phone')
      .populate('room', 'roomNumber floor')
      .sort({ priority: 1, createdAt: -1 });

    res.json(maintenance);
  } catch (error) {
    console.error('❌ [MAINTENANCE] Error fetching all maintenance:', error);
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/maintenance/stats/summary
// @desc    สรุปสถิติการแจ้งซ่อม (Admin)
// @access  Private (Admin)
router.get('/stats/summary', async (req, res) => {
  try {
    const pending = await Maintenance.countDocuments({ status: 'pending' });
    const inProgress = await Maintenance.countDocuments({ status: 'in_progress' });
    const completed = await Maintenance.countDocuments({ status: 'completed' });
    const urgent = await Maintenance.countDocuments({ 
      priority: 'urgent', 
      status: { $ne: 'completed' }
    });

    // สรุปตามประเภท
    const byCategory = await Maintenance.aggregate([
      {
        $match: { status: { $ne: 'completed' } }
      },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 }
        }
      }
    ]);

    res.json({
      pending,
      inProgress,
      completed,
      urgent,
      byCategory
    });
  } catch (error) {
    console.error('❌ [MAINTENANCE] Error fetching stats:', error);
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/maintenance/:id
// @desc    ดูรายการแจ้งซ่อมตาม ID (Admin)
// @access  Private (Admin)
router.get('/:id', async (req, res) => {
  try {
    const maintenance = await Maintenance.findById(req.params.id)
      .populate('tenant')
      .populate('room');
    
    if (!maintenance) {
      return res.status(404).json({ message: 'Maintenance record not found' });
    }

    res.json(maintenance);
  } catch (error) {
    console.error('❌ [MAINTENANCE] Error fetching maintenance by ID:', error);
    res.status(500).json({ message: error.message });
  }
});

// @route   PUT /api/maintenance/:id
// @desc    แก้ไขรายการแจ้งซ่อม (Admin)
// @access  Private (Admin)
router.put('/:id', async (req, res) => {
  try {
    const maintenance = await Maintenance.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    ).populate('tenant').populate('room');

    if (!maintenance) {
      return res.status(404).json({ message: 'Maintenance record not found' });
    }

    res.json(maintenance);
  } catch (error) {
    console.error('❌ [MAINTENANCE] Error updating maintenance:', error);
    res.status(400).json({ message: error.message });
  }
});

// @route   PUT /api/maintenance/:id/status
// @desc    เปลี่ยนสถานะการซ่อม (Admin)
// @access  Private (Admin)
router.put('/:id/status', async (req, res) => {
  try {
    const { status, adminNote, assignedTo, scheduledDate } = req.body;
    
    const updateData = { status, adminNote };
    
    if (assignedTo) updateData.assignedTo = assignedTo;
    if (scheduledDate) updateData.scheduledDate = scheduledDate;
    if (status === 'completed') updateData.completedDate = new Date();

    const maintenance = await Maintenance.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    ).populate('tenant').populate('room');

    if (!maintenance) {
      return res.status(404).json({ message: 'Maintenance record not found' });
    }

    // ส่งแจ้งเตือนไปยังผู้เช่า
    const tenant = await Tenant.findById(maintenance.tenant);
    if (tenant && tenant.lineUserId) {
      let message = '';
      
      switch (status) {
        case 'in_progress':
          message = `🔧 การแจ้งซ่อมของคุณกำลังดำเนินการ\n\n` +
            `เรื่อง: ${maintenance.title}\n` +
            `ผู้รับผิดชอบ: ${assignedTo || 'กำลังมอบหมาย'}\n` +
            `กำหนดเสร็จ: ${scheduledDate ? new Date(scheduledDate).toLocaleDateString('th-TH') : '-'}`;
          break;
        case 'completed':
          message = `✅ การแจ้งซ่อมของคุณเสร็จสิ้นแล้ว\n\n` +
            `เรื่อง: ${maintenance.title}\n` +
            `วันที่เสร็จ: ${new Date().toLocaleDateString('th-TH')}\n\n` +
            `หากมีปัญหากเพิ่มเติมแจ้งซ่อมมาอีกได้เลยค่ะ`;
          break;
        case 'cancelled':
          message = `❌ การแจ้งซ่อมของคุณถูกยกเลิก\n\n` +
            `เรื่อง: ${maintenance.title}\n` +
            `หมายเหตุ: ${adminNote || '-'}`;
          break;
      }
      
      if (message) {
        await sendLineMessage(tenant.lineUserId, message);
      }
    }

    res.json(maintenance);
  } catch (error) {
    console.error('❌ [MAINTENANCE] Error updating status:', error);
    res.status(400).json({ message: error.message });
  }
});

// @route   DELETE /api/maintenance/:id
// @desc    ลบรายการแจ้งซ่อม (Admin)
// @access  Private (Admin)
router.delete('/:id', async (req, res) => {
  try {
    const maintenance = await Maintenance.findByIdAndDelete(req.params.id);

    if (!maintenance) {
      return res.status(404).json({ message: 'Maintenance record not found' });
    }

    res.json({ message: 'Maintenance record deleted successfully' });
  } catch (error) {
    console.error('❌ [MAINTENANCE] Error deleting maintenance:', error);
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;