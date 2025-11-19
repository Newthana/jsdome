const express = require('express');
const router = express.Router();
const Room = require('../models/Room');
const { protect, authorize } = require('../middleware/auth');

// ใช้ middleware ทุก route
router.use(protect);
router.use(authorize('admin', 'owner'));

// @route   GET /api/rooms
// @desc    ดูห้องทั้งหมด
router.get('/', async (req, res) => {
  try {
    const { status, type, floor } = req.query;
    let query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (floor) query.floor = parseInt(floor);

    const rooms = await Room.find(query)
      .populate('currentTenant', 'firstName lastName phone')
      .sort({ floor: 1, roomNumber: 1 });

    res.json(rooms);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/rooms/:id
// @desc    ดูห้องตาม ID
router.get('/:id', async (req, res) => {
  try {
    const room = await Room.findById(req.params.id)
      .populate('currentTenant');
    
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    res.json(room);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   POST /api/rooms
// @desc    เพิ่มห้องใหม่
router.post('/', async (req, res) => {
  try {
    const room = await Room.create(req.body);
    res.status(201).json(room);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   PUT /api/rooms/:id
// @desc    แก้ไขข้อมูลห้อง
router.put('/:id', async (req, res) => {
  try {
    const room = await Room.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );

    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    res.json(room);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   DELETE /api/rooms/:id
// @desc    ลบห้อง
router.delete('/:id', async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);

    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (room.status === 'occupied') {
      return res.status(400).json({ 
        message: 'Cannot delete occupied room' 
      });
    }

    await room.deleteOne();
    res.json({ message: 'Room deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/rooms/stats/summary
// @desc    สรุปสถิติห้อง
router.get('/stats/summary', async (req, res) => {
  try {
    const total = await Room.countDocuments();
    const available = await Room.countDocuments({ status: 'available' });
    const occupied = await Room.countDocuments({ status: 'occupied' });
    const maintenance = await Room.countDocuments({ status: 'maintenance' });

    res.json({
      total,
      available,
      occupied,
      maintenance,
      occupancyRate: total > 0 ? ((occupied / total) * 100).toFixed(2) : 0
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;