const express = require('express');
const router = express.Router();
const Announcement = require('../models/Announcement');
const Tenant = require('../models/Tenant');
const Room = require('../models/Room');
const { protect, authorize } = require('../middleware/auth');
const { sendLineMessage } = require('../services/lineService');

// Admin only routes
router.use(protect);
router.use(authorize('admin', 'owner'));

// @route   GET /api/announcements
// @desc    ดูประกาศทั้งหมด
// @access  Admin
router.get('/', async (req, res) => {
  try {
    const { type, sentStatus, isPinned } = req.query;
    let query = {};

    if (type) query.type = type;
    if (sentStatus) query.sentStatus = sentStatus;
    if (isPinned) query.isPinned = isPinned === 'true';

    const announcements = await Announcement.find(query)
      .populate('createdBy', 'name email')
      .populate('targetRooms', 'roomNumber floor')
      .populate('targetTenants', 'firstName lastName phone')
      .sort({ isPinned: -1, createdAt: -1 });

    res.json({
      success: true,
      count: announcements.length,
      data: announcements
    });
  } catch (error) {
    console.error('❌ Error fetching announcements:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// @route   GET /api/announcements/:id
// @desc    ดูประกาศตาม ID
// @access  Admin
router.get('/:id', async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id)
      .populate('createdBy', 'name email')
      .populate('targetRooms', 'roomNumber floor')
      .populate('targetTenants', 'firstName lastName phone')
      .populate('recipients.tenant', 'firstName lastName phone lineUserId');

    if (!announcement) {
      return res.status(404).json({ 
        success: false,
        message: 'ไม่พบประกาศ' 
      });
    }

    res.json({
      success: true,
      data: announcement
    });
  } catch (error) {
    console.error('❌ Error fetching announcement:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// @route   POST /api/announcements
// @desc    สร้างประกาศใหม่
// @access  Admin
router.post('/', async (req, res) => {
  try {
    const { 
      title, 
      message, 
      type, 
      targetType, 
      targetRooms, 
      targetTenants,
      scheduledAt,
      isPinned,
      isPublished 
    } = req.body;

    // Validate
    if (!title || !message) {
      return res.status(400).json({ 
        success: false,
        message: 'กรุณากรอกหัวข้อและข้อความ' 
      });
    }

    // สร้างประกาศ
    const announcement = await Announcement.create({
      title,
      message,
      type: type || 'general',
      targetType: targetType || 'all',
      targetRooms: targetRooms || [],
      targetTenants: targetTenants || [],
      createdBy: req.user._id,
      scheduledAt: scheduledAt || null,
      isPinned: isPinned || false,
      isPublished: isPublished !== false, // default true
      sentStatus: 'draft'
    });

    console.log('✅ Announcement created:', announcement._id);

    res.status(201).json({
      success: true,
      message: 'สร้างประกาศเรียบร้อย',
      data: announcement
    });

  } catch (error) {
    console.error('❌ Error creating announcement:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// @route   POST /api/announcements/:id/send
// @desc    ส่งประกาศไปยังผู้เช่า
// @access  Admin
router.post('/:id/send', async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id);

    if (!announcement) {
      return res.status(404).json({ 
        success: false,
        message: 'ไม่พบประกาศ' 
      });
    }

    // เปลี่ยนสถานะเป็น sending
    announcement.sentStatus = 'sending';
    await announcement.save();

    // หาผู้รับ
    const recipients = await announcement.getRecipientList();
    
    console.log(`📤 Sending announcement to ${recipients.length} recipients...`);

    let successCount = 0;
    let failedCount = 0;
    const recipientsList = [];

    // ส่งข้อความทีละคน
    for (const tenant of recipients) {
      try {
        // สร้างข้อความ
        const emoji = getTypeEmoji(announcement.type);
        const lineMessage = `${emoji} ${announcement.title}\n\n` +
                           `${announcement.message}\n\n` +
                           `📅 ${new Date().toLocaleDateString('th-TH')}`;

        // ส่งผ่าน LINE
        await sendLineMessage(tenant.lineUserId, lineMessage);

        // บันทึกผลสำเร็จ
        recipientsList.push({
          tenant: tenant._id,
          sentAt: new Date(),
          status: 'sent'
        });
        successCount++;

        console.log(`✅ Sent to ${tenant.firstName} ${tenant.lastName}`);

      } catch (error) {
        // บันทึกผลล้มเหลว
        recipientsList.push({
          tenant: tenant._id,
          sentAt: new Date(),
          status: 'failed'
        });
        failedCount++;

        console.error(`❌ Failed to send to ${tenant.firstName}:`, error.message);
      }
    }

    // อัพเดทประกาศ
    announcement.recipients = recipientsList;
    announcement.totalRecipients = recipients.length;
    announcement.successCount = successCount;
    announcement.failedCount = failedCount;
    announcement.sentStatus = failedCount === recipients.length ? 'failed' : 'sent';
    announcement.sentAt = new Date();
    await announcement.save();

    console.log(`✅ Announcement sent: ${successCount}/${recipients.length} successful`);

    res.json({
      success: true,
      message: `ส่งประกาศเรียบร้อย: สำเร็จ ${successCount} จาก ${recipients.length} คน`,
      data: {
        totalRecipients: recipients.length,
        successCount,
        failedCount
      }
    });

  } catch (error) {
    console.error('❌ Error sending announcement:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// @route   PUT /api/announcements/:id
// @desc    แก้ไขประกาศ
// @access  Admin
router.put('/:id', async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id);

    if (!announcement) {
      return res.status(404).json({ 
        success: false,
        message: 'ไม่พบประกาศ' 
      });
    }

    // ห้ามแก้ไขถ้าส่งไปแล้ว
    if (announcement.sentStatus === 'sent' || announcement.sentStatus === 'sending') {
      return res.status(400).json({ 
        success: false,
        message: 'ไม่สามารถแก้ไขประกาศที่ส่งไปแล้ว' 
      });
    }

    // อัพเดท
    const updatedAnnouncement = await Announcement.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );

    res.json({
      success: true,
      message: 'แก้ไขประกาศเรียบร้อย',
      data: updatedAnnouncement
    });

  } catch (error) {
    console.error('❌ Error updating announcement:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// @route   DELETE /api/announcements/:id
// @desc    ลบประกาศ
// @access  Admin
router.delete('/:id', async (req, res) => {
  try {
    const announcement = await Announcement.findByIdAndDelete(req.params.id);

    if (!announcement) {
      return res.status(404).json({ 
        success: false,
        message: 'ไม่พบประกาศ' 
      });
    }

    res.json({
      success: true,
      message: 'ลบประกาศเรียบร้อย'
    });

  } catch (error) {
    console.error('❌ Error deleting announcement:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// @route   GET /api/announcements/stats/summary
// @desc    สรุปสถิติประกาศ
// @access  Admin
router.get('/stats/summary', async (req, res) => {
  try {
    const total = await Announcement.countDocuments();
    const sent = await Announcement.countDocuments({ sentStatus: 'sent' });
    const draft = await Announcement.countDocuments({ sentStatus: 'draft' });
    const pinned = await Announcement.countDocuments({ isPinned: true });

    // สรุปตามประเภท
    const byType = await Announcement.aggregate([
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 }
        }
      }
    ]);

    res.json({
      success: true,
      data: {
        total,
        sent,
        draft,
        pinned,
        byType
      }
    });

  } catch (error) {
    console.error('❌ Error fetching stats:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
});

// Helper function
function getTypeEmoji(type) {
  const emojis = {
    general: '📢',
    urgent: '🚨',
    maintenance: '🔧',
    payment: '💰',
    event: '🎉'
  };
  return emojis[type] || '📢';
}

module.exports = router;