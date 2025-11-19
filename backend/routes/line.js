const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { handleWebhook } = require('../controllers/lineController');

// Middleware สำหรับตรวจสอบ Signature จาก LINE
const validateSignature = (req, res, next) => {
  const signature = req.headers['x-line-signature'];
  
  if (!signature) {
    console.error('❌ No x-line-signature header found');
    return res.status(401).json({ message: 'No signature provided' });
  }

  // รองรับทั้ง Buffer (จาก express.raw) และ Object (จาก express.json)
  let body;
  if (Buffer.isBuffer(req.body)) {
    body = req.body.toString();
  } else {
    body = JSON.stringify(req.body);
  }
  
  // คำนวณ signature ที่คาดหวัง
  const hash = crypto
    .createHmac('SHA256', process.env.LINE_CHANNEL_SECRET)
    .update(body)
    .digest('base64');

  // เปรียบเทียบ signature
  if (signature !== hash) {
    console.error('❌ Signature validation failed!');
    console.error('Expected:', hash);
    console.error('Received:', signature);
    console.error('Channel Secret:', process.env.LINE_CHANNEL_SECRET ? 'Set' : 'NOT SET');
    return res.status(401).json({ message: 'Invalid signature' });
  }

  console.log('✅ Signature validated successfully');

  // Parse JSON ถ้าเป็น Buffer
  if (Buffer.isBuffer(req.body)) {
    try {
      req.body = JSON.parse(body);
    } catch (error) {
      console.error('❌ Error parsing JSON body:', error);
      return res.status(400).json({ message: 'Invalid JSON' });
    }
  }

  next();
};

// @route   POST /api/line/webhook
// @desc    รับ webhook จาก LINE
// @access  Public (แต่ต้องมี signature)
router.post('/webhook', validateSignature, handleWebhook);

// @route   GET /api/line/webhook
// @desc    Test endpoint
// @access  Public
router.get('/webhook', (req, res) => {
  res.json({ 
    message: 'LINE Webhook is ready',
    timestamp: new Date().toISOString(),
    channelSecretConfigured: !!process.env.LINE_CHANNEL_SECRET
  });
});

module.exports = router;