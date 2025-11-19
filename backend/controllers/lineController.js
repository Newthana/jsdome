const Tenant = require('../models/Tenant');
const Room = require('../models/Room');
const Payment = require('../models/Payment');
const Utility = require('../models/Utility');
const Maintenance = require('../models/Maintenance');

const { 
  replyMessage, 
  getLineProfile,
  createReceiptFlexMessage,
  createQuickReplyMenu
} = require('../services/lineService');

// จัดการ Webhook จาก LINE
exports.handleWebhook = async (req, res) => {
  try {
    console.log('📨 Received LINE webhook');
    console.log('Body:', JSON.stringify(req.body, null, 2));
    
    const events = req.body.events || [];

    // ⚠️ สำคัญ: ต้อง return 200 ทันทีเพื่อบอก LINE ว่ารับ webhook แล้ว
    // ประมวลผล events แบบ async โดยไม่รอ
    processEvents(events);

    return res.status(200).send('OK');
  } catch (error) {
    console.error('❌ Webhook error:', error);
    // แม้เกิด error ก็ควร return 200 เพื่อไม่ให้ LINE retry
    return res.status(200).send('OK');
  }
};

// ประมวลผล events แยกออกมาเพื่อไม่ให้ block response
async function processEvents(events) {
  try {
    for (const event of events) {
      console.log(`Processing event type: ${event.type}`);
      
      if (event.type === 'message' && event.message.type === 'text') {
        await handleTextMessage(event);
      } else if (event.type === 'follow') {
        await handleFollow(event);
      } else if (event.type === 'unfollow') {
        await handleUnfollow(event);
      }
    }
  } catch (error) {
    console.error('Error processing events:', error);
  }
}

// จัดการข้อความ
async function handleTextMessage(event) {
  const userId = event.source.userId;
  const text = event.message.text.toLowerCase().trim();
  const replyToken = event.replyToken;

  // หาผู้เช่าจาก LINE User ID
  const tenant = await Tenant.findOne({ lineUserId: userId })
    .populate('room');

  let messages = [];

  // คำสั่งต่างๆ (เรียงลำดับจากเฉพาะเจาะจง -> ทั่วไป)
  if (text.includes('ลงทะเบียน') || text.includes('register')) {
    messages = await handleRegister(userId, tenant);
  } 
  else if (!tenant || !tenant.isRegistered) {
    messages = [{
      type: 'text',
      text: 'ยินดีต้อนรับสู่หอพัก NJR กรุณาลงทะเบียนก่อนใช้งานค่ะ\nพิมพ์ "ลงทะเบียน" เพื่อเริ่มต้น'
    }];
  }
  else if (text.includes('help') || text.includes('ช่วยเหลือ') || text.includes('เมนู')) {
    messages = await handleHelp();
  }
  else if (text.includes('ข้อมูลห้อง') || text.includes('ห้อง')) {
    messages = await handleRoomInfo(tenant);
  }
  else if (text.includes('ชำระ') || text.includes('payment') || text.includes('บิล')) {
    messages = await handlePaymentStatus(tenant);
  }
  else if (text.includes('ประวัติ') || text.includes('history')) {
    messages = await handlePaymentHistory(tenant);
  }
  else if (text.includes('ใบเสร็จ') || text.includes('receipt')) {
    messages = await handleReceipt(tenant);
  }
  // ✅ แจ้งซ่อม - ต้องเช็คก่อนค่าน้ำค่าไฟ
  else if (text.includes('แจ้งซ่อม') || text.includes('repair')) {
    messages = await handleMaintenanceRequest(tenant);
  }
  // จัดการแจ้งซ่อมตามหมวดหมู่
  else if (text.includes('ซ่อมไฟฟ้า')) {
    messages = await handleMaintenanceCategory(tenant, 'electrical', 'ไฟฟ้า');
  }
  else if (text.includes('ซ่อมประปา')) {
    messages = await handleMaintenanceCategory(tenant, 'plumbing', 'ประปา');
  }
  else if (text.includes('ซ่อมเฟอร์นิเจอร์')) {
    messages = await handleMaintenanceCategory(tenant, 'furniture', 'เฟอร์นิเจอร์');
  }
  else if (text.includes('ซ่อมเครื่องใช้')) {
    messages = await handleMaintenanceCategory(tenant, 'appliance', 'เครื่องใช้ไฟฟ้า');
  }
  else if (text.includes('ซ่อมโครงสร้าง')) {
    messages = await handleMaintenanceCategory(tenant, 'structure', 'โครงสร้าง');
  }
  else if (text.includes('ซ่อมอื่นๆ')) {
    messages = await handleMaintenanceCategory(tenant, 'other', 'อื่นๆ');
  }
  // ✅ เช็ครายละเอียดแจ้งซ่อม (ต้องอยู่ก่อนค่าน้ำค่าไฟ)
  else if (
    text.length > 10 && 
    !text.startsWith('/') && 
    !text.includes('สวัสดี') && 
    !text.includes('ค่า') &&
    !text.includes('เท่าไหร่') &&
    !text.includes('เท่าไร')
  ) {
    // ถ้าข้อความยาวกว่า 10 ตัวอักษร และไม่ใช่คำทักทาย และไม่ใช่คำถามเรื่องค่าใช้จ่าย
    messages = await handleMaintenanceDescription(tenant, text);
  }
  // ✅ ค่าน้ำค่าไฟ - เฉพาะเจาะจงขึ้น และป้องกันคำที่เกี่ยวกับการซ่อม
  else if (
    (text.includes('ค่าน้ำ') || text.includes('ค่าไฟ') || text.includes('utility')) && 
    !text.includes('รั่ว') && 
    !text.includes('แตก') &&
    !text.includes('เสีย') &&
    !text.includes('ซ่อม')
  ) {
    messages = await handleUtilityInfo(tenant);
  }
  else {
    messages = [{
      type: 'text',
      text: '😊 สวัสดีค่ะ\n\nคุณสามารถพิมพ์คำสั่งเหล่านี้:\n' +
            '📋 ข้อมูลห้อง\n' +
            '💰 บิล หรือ สถานะการชำระเงิน\n' +
            '⚡💧 ค่าน้ำค่าไฟ\n' +
            '🔧 แจ้งซ่อม\n' +
            '📜 ประวัติการชำระ\n' +
            '🧾 ใบเสร็จล่าสุด\n' +
            '❓ help หรือ เมนู',
      quickReply: createQuickReplyMenu()
    }];
  }

  await replyMessage(replyToken, messages);
}

// ลงทะเบียน
async function handleRegister(userId, tenant) {
  if (tenant && tenant.isRegistered) {
    return [{
      type: 'text',
      text: 'คุณลงทะเบียนเรียบร้อยแล้วค่ะ ✅ '
    }];
  }

  // ดึงข้อมูลโปรไฟล์จาก LINE
  const profile = await getLineProfile(userId);

  if (!tenant) {
    return [{
      type: 'text',
      text: `สวัสดีค่ะคุณ ${profile.displayName} 🙏\n\n` +
            'ยังไม่พบข้อมูลของคุณในระบบ\n' +
            'กรุณานำ LINE User ID ติดต่อเจ้าของหอพักเพื่อเพิ่มข้อมูลของคุณก่อนนะคะ\n\n' +
            `LINE User ID: ${userId}`
    }];
  }

  // อัพเดทข้อมูล LINE
  tenant.lineUserId = userId;
  tenant.displayName = profile.displayName;
  tenant.isRegistered = true;
  await tenant.save();

  return [{
    type: 'text',
    text: `ยินดีต้อนรับค่ะคุณ ${tenant.firstName} ${tenant.lastName} 🎉\n\n` +
          `ห้อง: ${tenant.room?.roomNumber || '-'}\n` +
          `เบอร์โทร: ${tenant.phone}\n\n` +
          'ลงทะเบียนเรียบร้อยแล้วค่ะ ✅\nพิมพ์ "help" เพื่อดูคำสั่งทั้งหมด',
    quickReply: createQuickReplyMenu()
  }];
}

// ข้อมูลห้อง
async function handleRoomInfo(tenant) {
  if (!tenant.room) {
    return [{
      type: 'text',
      text: 'ยังไม่มีข้อมูลห้องของคุณค่ะ'
    }];
  }

  const room = await Room.findById(tenant.room);
  
  return [{
    type: 'text',
    text: `📋 ข้อมูลห้องของคุณ\n\n` +
          `หมายเลขห้อง: ${room.roomNumber}\n` +
          `ชั้น: ${room.floor}\n` +
          `ประเภท: ${getRoomTypeText(room.type)}\n` +
          `ค่าเช่า: ${room.price.toLocaleString()} บาท/เดือน\n` +
          `ขนาด: ${room.size || '-'} ตร.ม.\n` +
          `สิ่งอำนวยความสะดวก: ${room.facilities?.join(', ') || '-'}\n\n` +
          `สัญญาเช่า: ${tenant.contractStartDate ? new Date(tenant.contractStartDate).toLocaleDateString('th-TH') : '-'} ` +
          `ถึง ${tenant.contractEndDate ? new Date(tenant.contractEndDate).toLocaleDateString('th-TH') : '-'}`,
    quickReply: createQuickReplyMenu()
  }];
}

// สถานะการชำระเงิน
async function handlePaymentStatus(tenant) {
  const currentDate = new Date();

  const payments = await Payment.find({
    tenant: tenant._id,
    status: { $in: ['pending', 'overdue'] }
  }).sort({ dueDate: 1 });

  if (payments.length === 0) {
    return [{
      type: 'text',
      text: '✅ ยอดเยี่ยม! คุณไม่มีบิลค้างชำระค่ะ',
      quickReply: createQuickReplyMenu()
    }];
  }

  let text = '💰 รายการค้างชำระ\n\n';
  let total = 0;

  payments.forEach((payment, index) => {
    const isOverdue = new Date(payment.dueDate) < currentDate;
    text += `${index + 1}. ${getPaymentTypeText(payment.type)}\n`;
    text += `   จำนวน: ${payment.amount.toLocaleString()} บาท\n`;
    text += `   ครบกำหนด: ${new Date(payment.dueDate).toLocaleDateString('th-TH')}`;
    text += isOverdue ? ' ⚠️ เกินกำหนด\n\n' : '\n\n';
    total += payment.amount;
  });

  text += `รวมทั้งสิ้น: ${total.toLocaleString()} บาท\n`;
  // --- ส่วนที่เพิ่มบัญชีธนาคาร ---

  text += `🏦 ช่องทางการชำระเงิน\n`;
  text += `ธนาคาร: ไทยพาณิชย์ (SCB)\n`;
  text += `เลขที่บัญชี: 409-481855-8\n`;
  text += `ชื่อบัญชี: ธนพัสร์ อ่ำเพชร`;


  return [{
    type: 'text',
    text: text,
    quickReply: createQuickReplyMenu()
  }];
}

// ค่าน้ำค่าไฟ
async function handleUtilityInfo(tenant) {
  const currentDate = new Date();
  const currentMonth = currentDate.getMonth() + 1;
  const currentYear = currentDate.getFullYear();

  const utility = await Utility.findOne({
    tenant: tenant._id,
    month: currentMonth,
    year: currentYear
  });

  if (!utility) {
    return [{
      type: 'text',
      text: 'ยังไม่มีข้อมูลค่าน้ำค่าไฟในเดือนนี้ค่ะ',
      quickReply: createQuickReplyMenu()
    }];
  }

  return [{
    type: 'text',
    text: `⚡💧 ค่าน้ำค่าไฟ เดือน ${getThaiMonth(currentMonth)} ${currentYear + 543}\n\n` +
          `💡 ค่าไฟฟ้า\n` +
          `   มิเตอร์ครั้งก่อน: ${utility.electricity.previousReading} หน่วย\n` +
          `   มิเตอร์ครั้งนี้: ${utility.electricity.currentReading} หน่วย\n` +
          `   ใช้ไป: ${utility.electricity.usage} หน่วย\n` +
          `   อัตรา: ${utility.electricity.ratePerUnit} บาท/หน่วย\n` +
          `   รวม: ${utility.electricity.amount.toLocaleString()} บาท\n\n` +
          `💧 ค่าน้ำประปา\n` +
          `   มิเตอร์ครั้งก่อน: ${utility.water.previousReading} หน่วย\n` +
          `   มิเตอร์ครั้งนี้: ${utility.water.currentReading} หน่วย\n` +
          `   ใช้ไป: ${utility.water.usage} หน่วย\n` +
          `   อัตรา: ${utility.water.ratePerUnit} บาท/หน่วย\n` +
          `   รวม: ${utility.water.amount.toLocaleString()} บาท\n\n` +
          `💰 รวมทั้งสิ้น: ${utility.totalAmount.toLocaleString()} บาท`,
    quickReply: createQuickReplyMenu()
  }];
}

// แจ้งซ่อม - แสดงเมนูเลือกหมวดหมู่
async function handleMaintenanceRequest(tenant) {
  return [{
    type: 'text',
    text: '🔧 แจ้งซ่อม\n\nกรุณาเลือกประเภทการซ่อม:\n\n' +
          '⚡ ซ่อมไฟฟ้า\n' +
          '💧 ซ่อมประปา\n' +
          '🪑 ซ่อมเฟอร์นิเจอร์\n' +
          '❄️ ซ่อมเครื่องใช้ไฟฟ้า\n' +
          '🏗️ ซ่อมโครงสร้าง\n' +
          '📝 ซ่อมอื่นๆ\n\n' +
          'หรือพิมพ์รายละเอียดปัญหาโดยตรงได้เลยครับ',
    quickReply: {
      items: [
        { 
          type: 'action', 
          action: { 
            type: 'message', 
            label: '⚡ ไฟฟ้า', 
            text: 'ซ่อมไฟฟ้า' 
          }
        },
        { 
          type: 'action', 
          action: { 
            type: 'message', 
            label: '💧 ประปา', 
            text: 'ซ่อมประปา' 
          }
        },
        { 
          type: 'action', 
          action: { 
            type: 'message', 
            label: '🪑 เฟอร์นิเจอร์', 
            text: 'ซ่อมเฟอร์นิเจอร์' 
          }
        },
        { 
          type: 'action', 
          action: { 
            type: 'message', 
            label: '❄️ เครื่องใช้', 
            text: 'ซ่อมเครื่องใช้' 
          }
        },
        { 
          type: 'action', 
          action: { 
            type: 'message', 
            label: '🏗️ โครงสร้าง', 
            text: 'ซ่อมโครงสร้าง' 
          }
        },
        { 
          type: 'action', 
          action: { 
            type: 'message', 
            label: '📝 อื่นๆ', 
            text: 'ซ่อมอื่นๆ' 
          }
        }
      ]
    }
  }];
}

// จัดการแจ้งซ่อมตามหมวดหมู่ที่เลือก
async function handleMaintenanceCategory(tenant, category, categoryText) {
  return [{
    type: 'text',
    text: `🔧 คุณเลือกแจ้งซ่อม: ${categoryText}\n\n` +
          '📝 กรุณาพิมพ์รายละเอียดปัญหาที่พบ\n\n' +
          'ตัวอย่าง:\n' +
          '• หลอดไฟในห้องน้ำไม่ติด\n' +
          '• ก็อกน้ำรั่ว\n' +
          '• แอร์ไม่เย็น',
    quickReply: createQuickReplyMenu()
  }];
}

// ✅ บันทึกรายละเอียดการแจ้งซ่อม
async function handleMaintenanceDescription(tenant, description) {
  console.log('🔧 DEBUG: เริ่มประมวลผลแจ้งซ่อม:', description);

  try {
    // เช็คข้อมูลห้อง
    if (!tenant.room) {
      console.log('❌ DEBUG: ไม่พบข้อมูลห้อง');
      return [{ 
        type: 'text', 
        text: '❌ ไม่พบข้อมูลห้องพักของคุณในระบบ\nกรุณาติดต่อเจ้าหน้าที่ครับ' 
      }];
    }

    // เช็คว่า tenant.room เป็น Object ที่ populate มาจริงไหม
    const roomId = tenant.room._id || tenant.room; 
    console.log('✅ DEBUG: Room ID คือ:', roomId);

    // ระบบเดาหมวดหมู่อัจฉริยะ
    let category = 'other';
    const textLower = description.toLowerCase();
    
    if (textLower.includes('ไฟ') || textLower.includes('หลอด') || textLower.includes('สวิตช์') || textLower.includes('ปลั๊ก')) {
      category = 'electrical';
    } 
    else if (textLower.includes('น้ำ') || textLower.includes('รั่ว') || textLower.includes('ท่อ') || textLower.includes('ก็อก') || textLower.includes('ส้วม') || textLower.includes('ชักโครก')) {
      category = 'plumbing';
    } 
    else if (textLower.includes('เตียง') || textLower.includes('ตู้') || textLower.includes('โต๊ะ') || textLower.includes('เก้าอี้') || textLower.includes('ชั้น')) {
      category = 'furniture';
    } 
    else if (textLower.includes('แอร์') || textLower.includes('เย็น') || textLower.includes('พัดลม') || textLower.includes('ตู้เย็น') || textLower.includes('เครื่อง')) {
      category = 'appliance';
    } 
    else if (textLower.includes('ผนัง') || textLower.includes('เพดาน') || textLower.includes('ประตู') || textLower.includes('หน้าต่าง') || textLower.includes('พื้น')) {
      category = 'structure';
    }
    
    console.log('🎯 DEBUG: หมวดหมู่ที่เดาได้:', category);

    // บันทึกลงฐานข้อมูล
    const maintenance = await Maintenance.create({
      tenant: tenant._id,
      room: roomId,     
      category: category,
      title: description.substring(0, 50), // ตัดให้ไม่เกิน 50 ตัวอักษร
      description: description,
      status: 'pending',
      priority: 'medium',
      reportedDate: new Date()
    });

    console.log('✅ DEBUG: บันทึกสำเร็จ ID:', maintenance._id);

    // แปลงหมวดหมู่เป็นภาษาไทย
    const categoryNames = {
      electrical: 'ไฟฟ้า',
      plumbing: 'ประปา',
      furniture: 'เฟอร์นิเจอร์',
      appliance: 'เครื่องใช้ไฟฟ้า',
      structure: 'โครงสร้าง',
      other: 'อื่นๆ'
    };

    // ส่งข้อความตอบกลับ
    return [{
      type: 'text',
      text: `✅ รับเรื่องแจ้งซ่อมแล้วครับ\n\n` +
            `📋 หมวดหมู่: ${categoryNames[category]}\n` +
            `🏠 ห้อง: ${tenant.room.roomNumber || 'ไม่ระบุ'}\n` +
            `🔖 เลขที่ใบแจ้ง: #${maintenance._id.toString().slice(-6).toUpperCase()}\n\n` +
            `📝 รายละเอียด: ${description.substring(0, 100)}${description.length > 100 ? '...' : ''}\n\n` +
            `⏰ เจ้าหน้าที่จะรีบดำเนินการตรวจสอบครับ`,
      quickReply: createQuickReplyMenu()
    }];

  } catch (error) {
    // แสดง Error ใน Terminal
    console.error('❌ DEBUG ERROR:', error); 

    // ส่งข้อความกลับหาผู้ใช้
    return [{
      type: 'text',
      text: `❌ เกิดข้อผิดพลาด: ${error.message}\n\n` +
            `กรุณาลองใหม่อีกครั้ง หรือติดต่อเจ้าหน้าที่ครับ`,
      quickReply: createQuickReplyMenu()
    }];
  }
}

// ประวัติการชำระเงิน
async function handlePaymentHistory(tenant) {
  const payments = await Payment.find({
    tenant: tenant._id,
    status: 'paid'
  }).sort({ paidDate: -1 }).limit(5);

  if (payments.length === 0) {
    return [{
      type: 'text',
      text: 'ยังไม่มีประวัติการชำระเงินค่ะ',
      quickReply: createQuickReplyMenu()
    }];
  }

  let text = '📜 ประวัติการชำระเงิน (5 ครั้งล่าสุด)\n\n';

  payments.forEach((payment, index) => {
    text += `${index + 1}. ${getPaymentTypeText(payment.type)}\n`;
    text += `   จำนวน: ${payment.amount.toLocaleString()} บาท\n`;
    text += `   วันที่: ${new Date(payment.paidDate).toLocaleDateString('th-TH')}\n`;
    text += `   เลขที่: ${payment.receiptNumber || '-'}\n\n`;
  });

  return [{
    type: 'text',
    text: text,
    quickReply: createQuickReplyMenu()
  }];
}

// ใบเสร็จล่าสุด
async function handleReceipt(tenant) {
  const payment = await Payment.findOne({
    tenant: tenant._id,
    status: 'paid'
  }).sort({ paidDate: -1 }).populate('room');

  if (!payment) {
    return [{
      type: 'text',
      text: 'ยังไม่มีใบเสร็จค่ะ',
      quickReply: createQuickReplyMenu()
    }];
  }

  const flexMessage = createReceiptFlexMessage(payment, tenant, payment.room);

  return [{
    type: 'flex',
    altText: 'ใบเสร็จรับเงิน',
    contents: flexMessage
  }];
}

// ช่วยเหลือ
async function handleHelp() {
  return [{
    type: 'text',
    text: '📱 คำสั่งที่ใช้ได้\n\n' +
          '1️⃣ ลงทะเบียน - ลงทะเบียนใช้งานระบบ\n' +
          '2️⃣ ข้อมูลห้อง - ดูข้อมูลห้องของคุณ\n' +
          '3️⃣ บิล หรือ ชำระ - ดูบิลค้างชำระ\n' +
          '4️⃣ ค่าน้ำค่าไฟ - ดูค่าน้ำค่าไฟประจำเดือน\n' +
          '5️⃣ แจ้งซ่อม - แจ้งซ่อมอุปกรณ์\n' +
          '6️⃣ ประวัติ - ดูประวัติการชำระเงิน\n' +
          '7️⃣ ใบเสร็จ - ดูใบเสร็จล่าสุด\n\n' +
          '💡 เคล็ดลับ: คุณสามารถพิมพ์รายละเอียดปัญหาโดยตรงได้เลย\n' +
          'ตัวอย่าง: "หลอดไฟห้องน้ำไม่ติด" หรือ "ก็อกน้ำรั่ว"',
    quickReply: createQuickReplyMenu()
  }];
}

// เมื่อมีคนกด Follow
async function handleFollow(event) {
  const userId = event.source.userId;
  const profile = await getLineProfile(userId);

  await replyMessage(event.replyToken, [{
    type: 'text',
    text: `สวัสดีค่ะคุณ ${profile.displayName} 🙏\n\n` +
          'ยินดีต้อนรับสู่ระบบจัดการหอพัก NJR\n' +
          'กรุณาพิมพ์ "ลงทะเบียน" เพื่อเริ่มใช้งานค่ะ'
  }]);
}

// เมื่อมีคน Unfollow
async function handleUnfollow(event) {
  const userId = event.source.userId;
  
  // อัพเดทสถานะในระบบ (ไม่ลบข้อมูล)
  await Tenant.findOneAndUpdate(
    { lineUserId: userId },
    { isRegistered: false }
  );
  
  console.log(`User ${userId} unfollowed`);
}

// Helper functions
function getRoomTypeText(type) {
  const types = {
    single: 'เดี่ยว',
    double: 'คู่',
    studio: 'สตูดิโอ',
    suite: 'สวีท'
  };
  return types[type] || type;
}

function getPaymentTypeText(type) {
  const types = {
    rent: 'ค่าเช่า',
    deposit: 'ค่าประกัน',
    utility: 'ค่าน้ำค่าไฟ',
    maintenance: 'ค่าซ่อมแซม',
    other: 'อื่นๆ'
  };
  return types[type] || type;
}

function getThaiMonth(month) {
  const months = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  return months[month - 1];
}

module.exports = exports;