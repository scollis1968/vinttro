// vinttro-api/controllers/clientController.js
const { searchClients } = require('../services/clientSearchService');
const clientCacheService = require('../services/clientCacheService');

exports.search = async (req, res) => {
    try {
        const q = String(req.query.q || '').trim();
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 15, 1), 50);

        if (q.length < 2) {
            return res.status(200).json({ query: q, count: 0, results: [] });
        }

        const results = await searchClients(q, limit);
        return res.status(200).json({
            query: q,
            count: results.length,
            results
        });
    } catch (err) {
        console.error('[Client Search Error]:', err);
        return res.status(500).json({ error: 'Failed to search clients' });
    }
};

exports.getSummary = async (req, res) => {
    try {
        const summary = await clientCacheService.getClientSummary(req.params.clientId);
        if (!summary) {
            return res.status(404).json({ error: 'Client summary not found' });
        }
        return res.status(200).json(summary);
    } catch (err) {
        console.error('[Client Summary Error]:', err);
        return res.status(500).json({ error: 'Failed to load client summary' });
    }
};

exports.syncSuiteCRM = async (req, res) => {
    try {
        const clientId = (req.body && req.body.clientId) || req.query.clientId || null;

        if (clientId) {
            // Prefer a dedicated single-client sync if implemented on clientCacheService;
            // otherwise pass clientId into syncClientsFromSuiteCRM.
            const result = typeof clientCacheService.syncClientFromSuiteCRM === 'function'
                ? await clientCacheService.syncClientFromSuiteCRM(clientId)
                : await clientCacheService.syncClientsFromSuiteCRM({ clientId });

            return res.status(200).json({
                success: true,
                scope: 'single',
                clientId,
                ...result
            });
        }

        const result = await clientCacheService.syncClientsFromSuiteCRM();
        return res.status(200).json({
            success: true,
            scope: 'full',
            ...result
        });
    } catch (error) {
        console.error('[SuiteCRM Client Sync Controller Error]:', error);
        return res.status(500).json({
            error: 'Failed to sync clients from SuiteCRM',
            details: error.message
        });
    }
};