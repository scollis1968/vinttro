// vinttro-api/routes/communicator.js
const express = require('express');
const router = express.Router();
const controller = require('../controllers/communicatorController');
const unknownCallerController = require('../controllers/unknownCallerController');

// WebRTC Token Generator
router.get('/token', controller.getToken);

// Wallboard Hydration
router.get('/active-calls', controller.getActiveCalls);

// Route Record Management (Teams / Distribution)
router.post('/routes', controller.saveRoute);
router.get('/routes/lookup', controller.lookupRoute);
router.delete('/routes', controller.deleteRoute);

// Client Cache Management (Screen Pop Details)
router.post('/clients', controller.saveClient);            // Accepts single object OR batch array
router.get('/clients/lookup', controller.lookupClient);    // CLI lookup
router.delete('/clients', controller.deleteClient);        // Remove cached client

// --- NEW: Client Dashboard Summary Endpoints ---
router.post('/clients/:id/summary', controller.saveClientSummary);
router.get('/clients/:id/summary', controller.getClientSummary);

// Call Webhooks & Events
router.post('/call-event', controller.handleCallEvent);
router.post('/inbound-call', controller.handleInboundCall);
router.all('/voice-connect', controller.handleVoiceConnect);
router.post('/recording-event', controller.handleRecordingEvent);
router.post('/status-callback', controller.handleStatusCallback);
router.post('/accept-probe', controller.handleAcceptProbe);
router.post('/accept-webrtc', controller.acceptCallWebRTC);
router.post('/update-call-contact', controller.updateCallContact);
router.post('/crm-unknown-caller', unknownCallerController.handleUnknownCaller);

router.post('/clients/sync-suitecrm', controller.syncSuiteCRMClients);
router.post('/clients/sync-suitecrm', controller.syncSuiteCRMClients);
router.get('/clients/sync-suitecrm/status', controller.getSyncSuiteCRMStatus);


router.get('/events', controller.getEvents);
router.get('/events/:module/:id', controller.getEventDetails);
router.get('/recordings/:recordingSid', controller.streamRecording);


module.exports = router;