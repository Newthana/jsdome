const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  tenant: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant'
  },
  type: {
    type: String,
    enum: ['payment', 'utility', 'maintenance', 'announcement', 'reminder', 'alert'],
    required: true
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  isRead: {
    type: Boolean,
    default: false
  },
  isSentToLine: {
    type: Boolean,
    default: false
  },
  sentAt: Date,
  priority: {
    type: String,
    enum: ['low', 'normal', 'high'],
    default: 'normal'
  },
  relatedId: mongoose.Schema.Types.ObjectId,
  relatedType: String
}, {
  timestamps: true
});

// Index
notificationSchema.index({ tenant: 1, isRead: 1 });
notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);