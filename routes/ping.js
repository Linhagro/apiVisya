const express = require('express');
const router = express.Router();

/* ================== TESTE PING ================== */

router.get('/ping', (req, res) => {
  res.json({ ok: true });
});

module.exports = router;
