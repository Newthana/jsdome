const mongoose = require('mongoose');

const tenantSchema = new mongoose.Schema({
  lineUserId: {
    type: String,
    unique: true,
    sparse: true
  },
  displayName: String,
  firstName: {
    type: String,
    required: true
  },
  lastName: {
    type: String,
    required: true
  },
  idCard: {
    type: String,
    required: true,
    unique: true
  },
  phone: {
    type: String,
    required: true
  },
  email: String,
  emergencyContact: {
    name: String,
    phone: String,
    relation: String
  },
  room: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room'
  },
  contractStartDate: Date,
  contractEndDate: Date,
  moveInDate: Date,
  moveOutDate: Date,
  status: {
    type: String,
    enum: ['active', 'inactive', 'pending'],
    default: 'pending'
  },
  depositPaid: {
    type: Number,
    default: 0
  },
  documents: [{
    type: String,
    url: String,
    uploadDate: Date
  }],
  isRegistered: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Tenant', tenantSchema);