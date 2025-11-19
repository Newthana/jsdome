require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/dormitory_db')
  .then(() => console.log('MongoDB Connected'))
  .catch(err => console.error('MongoDB Error:', err));

// User Schema
const userSchema = new mongoose.Schema({
  email: String,
  password: String,
  name: String,
  role: String,
  phone: String,
  isActive: Boolean
}, { timestamps: true });

const User = mongoose.model('User', userSchema);

async function createAdmin() {
  try {
    // ลบ admin เก่า
    await User.deleteMany({ email: 'admin@dormitory.com' });
    console.log('✅ ลบ admin เก่าแล้ว');

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash('admin123', salt);

    // สร้าง admin ใหม่
    const admin = await User.create({
      email: 'admin@dormitory.com',
      password: hashedPassword,
      name: 'Admin',
      role: 'admin',
      phone: '0812345678',
      isActive: true
    });

    console.log('✅ สร้าง admin สำเร็จ!');
    console.log('Email:', admin.email);
    console.log('Password: admin123');
    console.log('Role:', admin.role);

    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
}

createAdmin();