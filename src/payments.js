const crypto = require('crypto');

const KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';

const razorpayEnabled = Boolean(KEY_ID && KEY_SECRET);
// Demo payments mark a fee as paid without real money, so they are never allowed on the live (Vercel) site.
const demoEnabled = !razorpayEnabled && !process.env.VERCEL && process.env.DEMO_PAYMENTS !== 'false';

async function createOrder(amountRupees, receipt) {
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64'),
    },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: 'INR', receipt }),
  });
  if (!res.ok) throw new Error('Could not create payment order: ' + (await res.text()));
  return res.json();
}

// Asks Razorpay for the captured payment of an order (used when the browser closed before confirming).
async function capturedPayment(orderId) {
  const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64') },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return (data.items || []).find((p) => p.status === 'captured') || null;
}

function verifySignature(orderId, paymentId, signature) {
  if (!orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const testMode = KEY_ID.startsWith('rzp_test_');

module.exports = { razorpayEnabled, demoEnabled, testMode, KEY_ID, createOrder, capturedPayment, verifySignature };
