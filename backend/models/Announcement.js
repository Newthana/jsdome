const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  message: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['general', 'urgent', 'maintenance', 'payment', 'event'],
    default: 'general'
  },
  // ส่งถึงใคร
  targetType: {
    type: String,
    enum: ['all', 'specific_rooms', 'specific_tenants'],
    default: 'all'
  },
  // ถ้าเลือกส่งเฉพาะห้อง
  targetRooms: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room'
  }],
  // ถ้าเลือกส่งเฉพาะคน
  targetTenants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant'
  }],
  // ผู้ที่ได้รับจริงๆ
  recipients: [{
    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant'
    },
    sentAt: Date,
    status: {
      type: String,
      enum: ['sent', 'failed', 'pending'],
      default: 'pending'
    },
    readAt: Date
  }],
  // สถานะการส่ง
  sentStatus: {
    type: String,
    enum: ['draft', 'sending', 'sent', 'failed'],
    default: 'draft'
  },
  totalRecipients: {
    type: Number,
    default: 0
  },
  successCount: {
    type: Number,
    default: 0
  },
  failedCount: {
    type: Number,
    default: 0
  },
  // ผู้สร้าง
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // กำหนดเวลาส่ง (ถ้าต้องการส่งทีหลัง)
  scheduledAt: Date,
  sentAt: Date,
  // ไฟล์แนบ (ถ้ามี)
  attachments: [{
    type: String,
    url: String
  }],
  // ปักหมุด (แสดงเด่น)
  isPinned: {
    type: Boolean,
    default: false
  },
  // เผยแพร่ (ถ้า false = draft)
  isPublished: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

// Index
announcementSchema.index({ createdAt: -1 });
announcementSchema.index({ type: 1, sentStatus: 1 });
announcementSchema.index({ isPinned: -1, createdAt: -1 });

// Methods
announcementSchema.methods.getRecipientList = async function() {
  const Tenant = mongoose.model('Tenant');
  
  let recipients = [];
  
  if (this.targetType === 'all') {
    // ส่งให้ทุกคนที่ลงทะเบียน LINE แล้ว
    recipients = await Tenant.find({ 
      isRegistered: true,
      lineUserId: { $exists: true, $ne: null }
    });
  } else if (this.targetType === 'specific_rooms') {
    // ส่งให้คนในห้องที่ระบุ
    recipients = await Tenant.find({
      room: { $in: this.targetRooms },
      isRegistered: true,
      lineUserId: { $exists: true, $ne: null }
    });
  } else if (this.targetType === 'specific_tenants') {
    // ส่งให้คนที่ระบุ
    recipients = await Tenant.find({
      _id: { $in: this.targetTenants },
      isRegistered: true,
      lineUserId: { $exists: true, $ne: null }
    });
  }
  
  return recipients;
};

module.exports = mongoose.model('Announcement', announcementSchema);