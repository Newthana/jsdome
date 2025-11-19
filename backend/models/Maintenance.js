const mongoose = require('mongoose');

const maintenanceSchema = new mongoose.Schema({
  tenant: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    required: true
  },
  room: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: true
  },
  category: {
    type: String,
    enum: ['electrical', 'plumbing', 'furniture', 'appliance', 'structure', 'other'],
    required: true
  },
  title: {
    type: String,
    required: true
  },
  description: {
    type: String,
    required: true
  },
  images: [String],
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  status: {
    type: String,
    enum: ['pending', 'in_progress', 'completed', 'cancelled'],
    default: 'pending'
  },
  reportedDate: {
    type: Date,
    default: Date.now
  },
  assignedTo: String,
  scheduledDate: Date,
  completedDate: Date,
  cost: Number,
  adminNote: String,
  rating: {
    type: Number,
    min: 1,
    max: 5
  },
  feedback: String
}, {
  timestamps: true
});

// Index
maintenanceSchema.index({ status: 1, priority: -1 });
maintenanceSchema.index({ room: 1, createdAt: -1 });

module.exports = mongoose.model('Maintenance', maintenanceSchema);