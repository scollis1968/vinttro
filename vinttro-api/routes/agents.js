const express = require('express');
const router = express.Router();
const controller = require('../controllers/agentStatusController');

router.get('/:agentGUID/status', controller.getStatus);
router.put('/:agentGUID/status/manual', controller.setManualStatus);

module.exports = router;