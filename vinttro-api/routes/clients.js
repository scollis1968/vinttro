// vinttro-api/routes/clients.js
const express = require('express');
const router = express.Router();
const clientController = require('../controllers/clientController');

router.get('/search', clientController.search);
router.get('/:clientId/summary', clientController.getSummary);
router.post('/:clientId/opportunities', clientController.createOpportunity);

module.exports = router;