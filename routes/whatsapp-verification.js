const { timingSafeEqual } = require('node:crypto');

module.exports = function verifyWhatsAppWebhook(req, res) {
  res.set('Cache-Control', 'no-store');
  const secret = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!secret?.trim()) return res.sendStatus(503);

  const {
    'hub.mode': mode,
    'hub.verify_token': token,
    'hub.challenge': challenge,
  } = req.query;
  if (mode !== 'subscribe' || typeof challenge !== 'string' || !challenge) {
    return res.sendStatus(400);
  }
  if (typeof token !== 'string' || Buffer.byteLength(token) !== Buffer.byteLength(secret)
      || !timingSafeEqual(Buffer.from(token), Buffer.from(secret))) {
    return res.sendStatus(403);
  }
  return res.type('text/plain').send(challenge);
};
