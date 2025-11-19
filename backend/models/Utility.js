const mongoose = require('mongoose');

const utilitySchema = new mongoose.Schema({
  room: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: true
  },
  tenant: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    required: true
  },
  month: {
    type: Number,
    required: true,
    min: 1,
    max: 12
  },
  year: {
    type: Number,
    required: true
  },
  electricity: {
    previousReading: {
      type: Number,
      default: 0
    },
    currentReading: {
      type: Number,
      required: true
    },
    usage: Number,
    ratePerUnit: {
      type: Number,
      default: 7
    },
    amount: Number
  },
  water: {
    previousReading: {
      type: Number,
      default: 0
    },
    currentReading: {
      type: Number,
      required: true
    },
    usage: Number,
    ratePerUnit: {
      type: Number,
      default: 20
    },
    amount: Number
  },
  totalAmount: Number,
  readingDate: {
    type: Date,
    default: Date.now
  },
  note: String,
  meterImages: {
    electricity: String,
    water: String
  }
}, {
  timestamps: true
});

// คำนวณค่าไฟค่าน้ำก่อนบันทึก
utilitySchema.pre('save', function(next) {
  // คำนวณค่าไฟ
  this.electricity.usage = this.electricity.currentReading - this.electricity.previousReading;
  this.electricity.amount = this.electricity.usage * this.electricity.ratePerUnit;
  
  // คำนวณค่าน้ำ
  this.water.usage = this.water.currentReading - this.water.previousReading;
  this.water.amount = this.water.usage * this.water.ratePerUnit;
  
  // รวมค่าใช้จ่าย
  this.totalAmount = this.electricity.amount + this.water.amount;
  
  next();
});

// Index
utilitySchema.index({ room: 1, month: 1, year: 1 }, { unique: true });

module.exports = mongoose.model('Utility', utilitySchema);