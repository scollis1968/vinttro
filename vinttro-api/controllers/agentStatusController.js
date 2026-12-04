const agentStatusService = require('../services/agentStatusService');

exports.getStatus = async (req, res) => {
    try {
        const { agentGUID } = req.params;
        const status = await agentStatusService.getStatus(agentGUID);
        return res.status(200).json(status);
    } catch (err) {
        console.error('[AgentStatus getStatus Error]:', err);
        return res.status(500).json({ error: 'Failed to load agent status' });
    }
};

exports.setManualStatus = async (req, res) => {
    try {
        const { agentGUID } = req.params;
        const { uiPresence, reasonCode, expectedVersion } = req.body;

        if (!['available', 'away', 'dnd'].includes(uiPresence)) {
            return res.status(400).json({ error: 'Invalid uiPresence. Expected available, away, or dnd.' });
        }

        const result = await agentStatusService.setManualStatus(agentGUID, {
            uiPresence,
            reasonCode: reasonCode || null,
            expectedVersion
        });

        if (result.conflict) {
            return res.status(409).json({
                error: 'VERSION_CONFLICT',
                currentVersion: result.current.version,
                status: result.current
            });
        }

        return res.status(200).json(result.status);
    } catch (err) {
        console.error('[AgentStatus setManualStatus Error]:', err);
        return res.status(500).json({ error: 'Failed to update agent status' });
    }
};