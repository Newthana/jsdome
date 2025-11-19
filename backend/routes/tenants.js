const express = require('express');
const router = express.Router();
const Tenant = require('../models/Tenant');
const Room = require('../models/Room');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);
router.use(authorize('admin', 'owner'));

// @route   GET /api/tenants
// @desc    ดูผู้เช่าทั้งหมด
router.get('/', async (req, res) => {
  try {
    const { status, search } = req.query;
    let query = {};

    if (status) query.status = status;
    if (search) {
      query.$or = [
        { firstName: { $regex: search, $options: 'i' } },
        { lastName: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } }
      ];
    }

    const tenants = await Tenant.find(query)
      .populate('room', 'roomNumber floor price')
      .sort({ createdAt: -1 });

    res.json(tenants);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   GET /api/tenants/:id
// @desc    ดูผู้เช่าตาม ID
router.get('/:id', async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.params.id)
      .populate('room');
    
    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    res.json(tenant);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// @route   POST /api/tenants
// @desc    เพิ่มผู้เช่าใหม่
router.post('/', async (req, res) => {
  try {
    const { room: roomId, ...tenantData } = req.body;

    // ตรวจสอบห้อง
    if (roomId) {
      const room = await Room.findById(roomId);
      if (!room) {
        return res.status(404).json({ message: 'Room not found' });
      }
      if (room.status === 'occupied') {
        return res.status(400).json({ message: 'Room is already occupied' });
      }
    }

    // สร้างผู้เช่า
    const tenant = await Tenant.create({
      ...tenantData,
      room: roomId
    });

    // อัพเดทสถานะห้อง
    if (roomId) {
      await Room.findByIdAndUpdate(roomId, {
        status: 'occupied',
        currentTenant: tenant._id
      });
    }

    const populatedTenant = await Tenant.findById(tenant._id)
      .populate('room');

    res.status(201).json(populatedTenant);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   PUT /api/tenants/:id
// @desc    แก้ไขข้อมูลผู้เช่า
router.put('/:id', async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.params.id);
    
    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    const { room: newRoomId, ...updateData } = req.body;

    // ถ้ามีการเปลี่ยนห้อง
    if (newRoomId && newRoomId !== tenant.room?.toString()) {
      // ปลดห้องเก่า
      if (tenant.room) {
        await Room.findByIdAndUpdate(tenant.room, {
          status: 'available',
          currentTenant: null
        });
      }

      // จองห้องใหม่
      const newRoom = await Room.findById(newRoomId);
      if (!newRoom) {
        return res.status(404).json({ message: 'New room not found' });
      }
      if (newRoom.status === 'occupied') {
        return res.status(400).json({ message: 'New room is already occupied' });
      }

      await Room.findByIdAndUpdate(newRoomId, {
        status: 'occupied',
        currentTenant: tenant._id
      });

      updateData.room = newRoomId;
    }

    const updatedTenant = await Tenant.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    ).populate('room');

    res.json(updatedTenant);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// @route   DELETE /api/tenants/:id
// @desc    ลบผู้เช่า (ย้ายออก)
router.delete('/:id', async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.params.id);

    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    // ปลดห้อง
    if (tenant.room) {
      await Room.findByIdAndUpdate(tenant.room, {
        status: 'available',
        currentTenant: null
      });
    }

    // อัพเดทสถานะผู้เช่า
    tenant.status = 'inactive';
    tenant.moveOutDate = new Date();
    await tenant.save();

    res.json({ message: 'Tenant moved out successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;