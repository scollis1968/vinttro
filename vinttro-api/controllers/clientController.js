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

exports.createOpportunity = async (req, res) => {
    try {
        const clientId = String(req.params.clientId || '').trim();
        const {
            name,
            product,
            sales_stage,
            amount,
            date_closed,
            description,
            account_id
        } = req.body || {};

        if (!clientId) {
            return res.status(400).json({ error: 'clientId is required' });
        }

        const trimmedName = String(name || '').trim();
        if (!trimmedName) {
            return res.status(400).json({ error: 'Opportunity name is required' });
        }

        if (typeof clientCacheService.createOpportunity !== 'function') {
            return res.status(501).json({
                error: 'createOpportunity is not yet implemented on clientCacheService',
                hint: 'Add createOpportunity(clientId, data) to services/clientCacheService.js to create the SuiteCRM record.'
            });
        }

        const created = await clientCacheService.createOpportunity(clientId, {
            accountId: account_id || clientId,
            name: trimmedName,
            product: product || '',
            salesStage: sales_stage || 'Negotiation/Review',
            amount: amount !== undefined && amount !== null && amount !== '' ? Number(amount) : null,
            dateClosed: date_closed || null,
            description: description ? String(description).trim() : ''
        });

        // Refresh Redis summary for this client so the new opportunity tab is available immediately
        if (typeof clientCacheService.syncClientFromSuiteCRM === 'function') {
            await clientCacheService.syncClientFromSuiteCRM(clientId);
        } else if (typeof clientCacheService.syncClientsFromSuiteCRM === 'function') {
            await clientCacheService.syncClientsFromSuiteCRM({ clientId });
        }

        const createdId =
            created?.id ||
            created?.opportunity?.id ||
            created?.data?.id ||
            null;

        return res.status(201).json({
            success: true,
            id: createdId,
            opportunity: created?.opportunity || created || null
        });
    } catch (err) {
        console.error('[Create Opportunity Error]:', err);
        return res.status(500).json({
            error: 'Failed to create opportunity',
            details: err.message
        });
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