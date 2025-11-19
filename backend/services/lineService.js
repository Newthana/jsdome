const axios = require('axios');

const LINE_MESSAGING_API = 'https://api.line.me/v2/bot/message';
const LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

// ส่งข้อความไปยัง LINE
exports.sendLineMessage = async (userId, message) => {
  try {
    const response = await axios.post(
      `${LINE_MESSAGING_API}/push`,
      {
        to: userId,
        messages: [
          {
            type: 'text',
            text: message
          }
        ]
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`
        }
      }
    );
    return response.data;
  } catch (error) {
    console.error('Error sending LINE message:', error.response?.data || error.message);
    throw error;
  }
};

// ส่งข้อความแบบ Flex Message
exports.sendFlexMessage = async (userId, altText, contents) => {
  try {
    const response = await axios.post(
      `${LINE_MESSAGING_API}/push`,
      {
        to: userId,
        messages: [
          {
            type: 'flex',
            altText: altText,
            contents: contents
          }
        ]
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`
        }
      }
    );
    return response.data;
  } catch (error) {
    console.error('Error sending Flex message:', error.response?.data || error.message);
    throw error;
  }
};

// Reply ข้อความ
exports.replyMessage = async (replyToken, messages) => {
  try {
    const response = await axios.post(
      `${LINE_MESSAGING_API}/reply`,
      {
        replyToken: replyToken,
        messages: messages
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`
        }
      }
    );
    return response.data;
  } catch (error) {
    console.error('Error replying message:', error.response?.data || error.message);
    throw error;
  }
};

// ดึงข้อมูล Profile จาก LINE
exports.getLineProfile = async (userId) => {
  try {
    const response = await axios.get(
      `https://api.line.me/v2/bot/profile/${userId}`,
      {
        headers: {
          'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`
        }
      }
    );
    return response.data;
  } catch (error) {
    console.error('Error getting LINE profile:', error.response?.data || error.message);
    throw error;
  }
};

// สร้าง Flex Message สำหรับใบเสร็จ
exports.createReceiptFlexMessage = (payment, tenant, room) => {
  return {
    type: 'bubble',
    header: {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'text',
          text: '🧾 ใบเสร็จรับเงิน',
          weight: 'bold',
          size: 'xl',
          color: '#ffffff'
        }
      ],
      backgroundColor: '#27ACB2'
    },
    body: {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'text',
          text: `เลขที่: ${payment.receiptNumber}`,
          size: 'sm',
          color: '#999999',
          margin: 'md'
        },
        {
          type: 'separator',
          margin: 'md'
        },
        {
          type: 'box',
          layout: 'vertical',
          margin: 'lg',
          spacing: 'sm',
          contents: [
            {
              type: 'box',
              layout: 'baseline',
              spacing: 'sm',
              contents: [
                {
                  type: 'text',
                  text: 'ผู้เช่า:',
                  size: 'sm',
                  color: '#555555',
                  flex: 2
                },
                {
                  type: 'text',
                  text: `${tenant.firstName} ${tenant.lastName}`,
                  size: 'sm',
                  color: '#111111',
                  flex: 5,
                  wrap: true
                }
              ]
            },
            {
              type: 'box',
              layout: 'baseline',
              spacing: 'sm',
              contents: [
                {
                  type: 'text',
                  text: 'ห้อง:',
                  size: 'sm',
                  color: '#555555',
                  flex: 2
                },
                {
                  type: 'text',
                  text: room.roomNumber,
                  size: 'sm',
                  color: '#111111',
                  flex: 5
                }
              ]
            },
            {
              type: 'box',
              layout: 'baseline',
              spacing: 'sm',
              contents: [
                {
                  type: 'text',
                  text: 'รายการ:',
                  size: 'sm',
                  color: '#555555',
                  flex: 2
                },
                {
                  type: 'text',
                  text: getPaymentTypeText(payment.type),
                  size: 'sm',
                  color: '#111111',
                  flex: 5
                }
              ]
            },
            {
              type: 'box',
              layout: 'baseline',
              spacing: 'sm',
              contents: [
                {
                  type: 'text',
                  text: 'วันที่ชำระ:',
                  size: 'sm',
                  color: '#555555',
                  flex: 2
                },
                {
                  type: 'text',
                  text: new Date(payment.paidDate).toLocaleDateString('th-TH'),
                  size: 'sm',
                  color: '#111111',
                  flex: 5
                }
              ]
            }
          ]
        },
        {
          type: 'separator',
          margin: 'lg'
        },
        {
          type: 'box',
          layout: 'baseline',
          margin: 'lg',
          contents: [
            {
              type: 'text',
              text: 'ยอดชำระ:',
              size: 'md',
              color: '#555555',
              flex: 0
            },
            {
              type: 'text',
              text: `${payment.amount.toLocaleString()} บาท`,
              size: 'xl',
              color: '#27ACB2',
              weight: 'bold',
              align: 'end'
            }
          ]
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'text',
          text: 'ขอบคุณที่ชำระเงินค่ะ',
          size: 'xs',
          color: '#999999',
          align: 'center'
        }
      ]
    }
  };
};

// สร้าง Quick Reply สำหรับเมนู
exports.createQuickReplyMenu = () => {
  return {
    items: [
      {
        type: 'action',
        action: {
          type: 'message',
          label: '📋 ข้อมูลห้อง',
          text: 'ดูข้อมูลห้อง'
        }
      },
      {
        type: 'action',
        action: {
          type: 'message',
          label: '💰 สถานะการชำระ',
          text: 'ดูสถานะการชำระเงิน'
        }
      },
      {
        type: 'action',
        action: {
          type: 'message',
          label: '🔧 แจ้งซ่อม',
          text: 'แจ้งซ่อม'
        }
      },
      {
        type: 'action',
        action: {
          type: 'message',
          label: '⚡💧 ค่าน้ำค่าไฟ',
          text: 'ดูค่าน้ำค่าไฟ'
        }
      }
    ]
  };
};

// Helper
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

module.exports = exports;