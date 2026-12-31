// wp-content/plugins/vinttro2.0/src/ClientView.jsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  User, Car, Home, Warehouse, ShoppingBag, Clock, Wrench, HelpCircle,
  Phone, Mail, MapPin, Search, UserPlus, AlertCircle, RefreshCw
} from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import OpportunityShell from './components/opportunities/OpportunityShell';
import NewOpportunityModal from './components/opportunities/NewOpportunityModal';
import EventsTimeline from './components/EventsTimeline';
import { getApiUrl } from './utils/api';

const CATEGORY_META = {
  insurance: { label: 'Insurance' },
  storage: { label: 'Storage' },
  repairs: { label: 'Repairs & Maint.' },
  other: { label: 'Other' },
};

const PRODUCT_ICON_MAP = {
  ins_motor: Car,
  ins_multi_car: Car,
  ins_multicar: Car,
  motor: Car,
  car: Car,
  ins_home: Home,
  home: Home,
  storage: Warehouse,
  warehouse: Warehouse,
  repairs: Wrench,
  maintenance: Wrench,
  repairs_maintenance: Wrench,
};

const PRODUCT_CATEGORY_MAP = {
  ins_motor: 'insurance',
  ins_multi_car: 'insurance',
  ins_multicar: 'insurance',
  motor: 'insurance',
  car: 'insurance',
  ins_home: 'insurance',
  home: 'insurance',
  storage: 'storage',
  warehouse: 'storage',
  repairs: 'repairs',
  maintenance: 'repairs',
  repairs_maintenance: 'repairs',
};

function getProductKey(opp) {
  return String(opp?.product || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getOppIcon(opp) {
  const key = getProductKey(opp);
  return PRODUCT_ICON_MAP[key] || HelpCircle;
}

function normalizeOppCategory(opp) {
  const key = getProductKey(opp);
  return PRODUCT_CATEGORY_MAP[key] || 'other';
}

// RAG = Red-Amber-Green status mapping for opportunity statuses
const RAG_CONFIG = {
  // Green: live, active, won
  live: { rag: 'green', label: 'Live', dotClass: 'vt-bg-emerald-500', textClass: 'vt-text-emerald-700', subtleTint: 'vt-bg-emerald-50/40' },
  active: { rag: 'green', label: 'Active', dotClass: 'vt-bg-emerald-500', textClass: 'vt-text-emerald-700', subtleTint: 'vt-bg-emerald-50/40' },
  won: { rag: 'green', label: 'Won', dotClass: 'vt-bg-emerald-500', textClass: 'vt-text-emerald-700', subtleTint: 'vt-bg-emerald-50/40' },

  // Amber: renewal, quoted, in progress / working, pending
  renewal: { rag: 'amber', label: 'Renewal', dotClass: 'vt-bg-amber-500', textClass: 'vt-text-amber-700', subtleTint: 'vt-bg-amber-50/50' },
  renewal_due: { rag: 'amber', label: 'Renewal', dotClass: 'vt-bg-amber-500', textClass: 'vt-text-amber-700', subtleTint: 'vt-bg-amber-50/50' },
  quoted: { rag: 'amber', label: 'Quoted', dotClass: 'vt-bg-amber-400', textClass: 'vt-text-amber-700', subtleTint: 'vt-bg-amber-50/40' },
  in_progress: { rag: 'amber', label: 'Working', dotClass: 'vt-bg-amber-500', textClass: 'vt-text-amber-700', subtleTint: 'vt-bg-amber-50/40' },
  pending: { rag: 'amber', label: 'Pending', dotClass: 'vt-bg-amber-400', textClass: 'vt-text-amber-700', subtleTint: 'vt-bg-amber-50/40' },
  negotiation_review: { rag: 'amber', label: 'Negotiation Review', dotClass: 'vt-bg-amber-500', textClass: 'vt-text-amber-700', subtleTint: 'vt-bg-amber-50/40' },

  // Red: at risk, cancelled, lost, ntu
  at_risk: { rag: 'red', label: 'At Risk', dotClass: 'vt-bg-rose-500', textClass: 'vt-text-rose-700', subtleTint: 'vt-bg-rose-50/50' },
  cancelled: { rag: 'red', label: 'Cancelled', dotClass: 'vt-bg-rose-500', textClass: 'vt-text-rose-700', subtleTint: 'vt-bg-rose-50/50' },
  lost: { rag: 'red', label: 'Lost', dotClass: 'vt-bg-rose-500', textClass: 'vt-text-rose-700', subtleTint: 'vt-bg-rose-50/40' },
  ntu: { rag: 'red', label: 'NTU', dotClass: 'vt-bg-rose-400', textClass: 'vt-text-rose-700', subtleTint: 'vt-bg-rose-50/40' },
};

function normalizeStageKey(status) {
  return String(status)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getRagMeta(status) {
  if (!status) return null;
  const key = normalizeStageKey(status);
  return (
    RAG_CONFIG[key] || {
      rag: 'neutral',
      label: status,
      dotClass: 'vt-bg-slate-400',
      textClass: 'vt-text-slate-600',
      subtleTint: '',
    }
  );
}

// Status pill component for opportunity views
const STATUS_CONFIG = {
  live: { label: 'Live', classes: 'vt-bg-emerald-100 vt-text-emerald-700 vt-border-emerald-200' },
  active: { label: 'Active', classes: 'vt-bg-emerald-100 vt-text-emerald-700 vt-border-emerald-200' },
  won: { label: 'Won', classes: 'vt-bg-emerald-100 vt-text-emerald-700 vt-border-emerald-200' },
  renewal: { label: 'Renewal', classes: 'vt-bg-amber-100 vt-text-amber-800 vt-border-amber-200' },
  renewal_due: { label: 'Renewal', classes: 'vt-bg-amber-100 vt-text-amber-800 vt-border-amber-200' },
  quoted: { label: 'Quoted', classes: 'vt-bg-amber-50 vt-text-amber-700 vt-border-amber-200' },
  in_progress: { label: 'Working', classes: 'vt-bg-blue-100 vt-text-blue-700 vt-border-blue-200' },
  pending: { label: 'Pending', classes: 'vt-bg-blue-100 vt-text-blue-700 vt-border-blue-200' },
  at_risk: { label: 'At Risk', classes: 'vt-bg-rose-100 vt-text-rose-700 vt-border-rose-200' },
  cancelled: { label: 'Cancelled', classes: 'vt-bg-rose-100 vt-text-rose-700 vt-border-rose-200' },
  lost: { label: 'Lost', classes: 'vt-bg-slate-100 vt-text-slate-500 vt-border-slate-200' },
  ntu: { label: 'NTU', classes: 'vt-bg-slate-100 vt-text-slate-400 vt-border-slate-200' },
  archived: { label: 'Archived', classes: 'vt-bg-slate-100 vt-text-slate-400 vt-border-slate-200' },
};

function StatusPill({ status }) {
  if (!status) return null;

  const key = String(status).toLowerCase().trim().replace(/[\s-]+/g, '_');
  const config = STATUS_CONFIG[key] || {
    label: status,
    classes: 'vt-bg-slate-100 vt-text-slate-600 vt-border-slate-200',
  };

  return (
    <span
      className={`vt-inline-flex vt-items-center vt-px-1.5 vt-py-0.5 vt-text-[10px] vt-font-semibold vt-leading-none vt-rounded-full vt-border vt-ml-1 ${config.classes}`}
    >
      {config.label}
    </span>
  );
}

function getUrlParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    clientId: params.get('client_id'),
    oppId: params.get('opp_id'),
  };
}

export default function ClientView({ clientId, initialClientId, initialOppId }) {
  const initialUrl = getUrlParams();
  const safeInitialId = clientId || initialClientId || initialUrl.clientId || 'C-10492';

  const [currentClientId, setCurrentClientId] = useState(safeInitialId);
  const [clientData, setClientData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('details');
  const [oppFilter, setOppFilter] = useState('all');
  const [isNewOppOpen, setIsNewOppOpen] = useState(false);
  const [errorState, setErrorState] = useState(null); // null | 'NOT_FOUND' | 'SERVER_ERROR'

  // Holds the target opportunity ID to focus once clientData finishes loading
  const pendingOppIdRef = useRef(initialOppId || initialUrl.oppId || null);
  const callContextRef = useRef({ callId: null, agentId: null });
  const tabRefs = useRef({});

  const opportunities = useMemo(() => clientData?.opportunities || [], [clientData]);

  const categoryCounts = useMemo(() => {
    return opportunities.reduce((acc, opp) => {
      const cat = normalizeOppCategory(opp);
      acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    }, {});
  }, [opportunities]);

  const visibleOpportunities = useMemo(() => {
    if (oppFilter === 'all') return opportunities;
    return opportunities.filter((opp) => normalizeOppCategory(opp) === oppFilter);
  }, [opportunities, oppFilter]);

  async function loadClient(id) {
    if (!id || id === 'undefined') {
      setErrorState('NOT_FOUND');
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorState(null);

    try {
      const url = getApiUrl(`communicator/clients/${encodeURIComponent(id)}/summary`);
      const res = await fetch(url);

      if (res.status === 404) {
        setErrorState('NOT_FOUND');
        setClientData(null);
        return;
      }

      if (!res.ok) {
        throw new Error(`API error HTTP ${res.status}`);
      }

      const json = await res.json();
      setClientData(json);
      setOppFilter('all');

      // Select the requested opportunity tab if opp_id was passed, otherwise default to 'details'
      const targetOppId = pendingOppIdRef.current;
      pendingOppIdRef.current = null;

      const matchedOpp = targetOppId
        ? json.opportunities?.find((o) => String(o.id) === String(targetOppId))
        : null;

      setActiveTab(matchedOpp ? matchedOpp.id : 'details');
    } catch (err) {
      console.error('Failed to retrieve client:', err.message);
      setErrorState('SERVER_ERROR');
      setClientData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadClient(currentClientId);
  }, [currentClientId]);

  // 1. Header Search Selection Listener (switches tabs/clients in-place without a full page reload)
  useEffect(() => {
    function handleHeaderSearchSelect(event) {
      const hit = event.detail;
      if (!hit?.client_id) return;

      // Cancel default full-page navigation in visp-header-search.js
      event.preventDefault();

      const nextOppId = hit.match?.opportunity_id || null;

      // Keep browser URL in sync so refresh/back button preserves state
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('client_id', hit.client_id);
      if (nextOppId) {
        nextUrl.searchParams.set('opp_id', nextOppId);
      } else {
        nextUrl.searchParams.delete('opp_id');
      }
      window.history.pushState({}, '', nextUrl.toString());

      // Same client already loaded -> switch tab immediately
      if (String(hit.client_id) === String(currentClientId) && clientData) {
        const matchedOpp = nextOppId
          ? clientData.opportunities?.find((o) => String(o.id) === String(nextOppId))
          : null;
        setOppFilter('all');
        setActiveTab(matchedOpp ? matchedOpp.id : 'details');
        return;
      }

      // Different client -> queue target opportunity tab and load new client
      pendingOppIdRef.current = nextOppId;
      setCurrentClientId(hit.client_id);
    }

    document.addEventListener('visp:client-selected', handleHeaderSearchSelect);
    return () => document.removeEventListener('visp:client-selected', handleHeaderSearchSelect);
  }, [currentClientId, clientData]);

  // 2. Communicator CTI Switch Listener
  useEffect(() => {
    function handleClientSwitch(event) {
      if (event.detail?.callId) {
        callContextRef.current.callId = event.detail.callId;
      }
      if (event.detail?.agentId) {
        callContextRef.current.agentId = event.detail.agentId;
      }
      if (event.detail?.clientId) {
        pendingOppIdRef.current = event.detail?.oppId || null;
        setCurrentClientId(event.detail.clientId);
      }
    }

    window.addEventListener('vinttro:switch-client', handleClientSwitch);
    return () => window.removeEventListener('vinttro:switch-client', handleClientSwitch);
  }, []);

  // 3. Browser Back / Forward Button Sync
  useEffect(() => {
    function handlePopState() {
      const { clientId: idFromUrl, oppId: oppFromUrl } = getUrlParams();
      if (idFromUrl && String(idFromUrl) !== String(currentClientId)) {
        pendingOppIdRef.current = oppFromUrl;
        setCurrentClientId(idFromUrl);
      } else if (oppFromUrl && clientData?.opportunities?.some((o) => String(o.id) === String(oppFromUrl))) {
        setOppFilter('all');
        setActiveTab(oppFromUrl);
      } else if (!oppFromUrl) {
        setActiveTab('details');
      }
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentClientId, clientData]);

  // Scroll active tab into view when tab or filter changes
  useEffect(() => {
    const activeEl = tabRefs.current[String(activeTab)];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeTab, oppFilter]);

  const handleTabSelect = (tabId, isOpportunity = false) => {
    setActiveTab(tabId);
    const nextUrl = new URL(window.location.href);
    if (isOpportunity) {
      nextUrl.searchParams.set('opp_id', tabId);
    } else {
      nextUrl.searchParams.delete('opp_id');
    }
    window.history.replaceState({}, '', nextUrl.toString());
  };

  const handleOpenSearch = () => {
    const headerInput = document.getElementById('visp-search-input');
    if (headerInput) {
      headerInput.focus();
      headerInput.select();
    }
    window.dispatchEvent(new CustomEvent('vinttro:open-client-search', {
      detail: { attemptedId: currentClientId }
    }));
  };

  const handleCreateClient = () => {
    window.dispatchEvent(new CustomEvent('vinttro:create-client-prompt', {
      detail: { attemptedId: currentClientId }
    }));
  };

  // 1. Loading State
  if (loading) {
    return (
      <div className="vt-p-12 vt-text-center vt-bg-white vt-rounded-b-lg vt-border vt-border-slate-200 vt-shadow-sm vt-my-4">
        <RefreshCw className="vt-w-6 vt-h-6 vt-animate-spin vt-mx-auto vt-text-blue-600 vt-mb-2" />
        <div className="vt-text-slate-600 vt-font-medium vt-text-sm">Fetching Client Details from Redis...</div>
      </div>
    );
  }

  // 2. Client Not Found State
  if (errorState === 'NOT_FOUND') {
    return (
      <div className="vt-bg-white vt-rounded-lg vt-border vt-border-slate-200 vt-shadow-sm vt-p-8 vt-my-4 vt-text-center">
        <div className="vt-w-12 vt-h-12 vt-bg-amber-100 vt-text-amber-600 vt-rounded-full vt-flex vt-items-center vt-justify-center vt-mx-auto vt-mb-4">
          <AlertCircle className="vt-w-6 vt-h-6" />
        </div>
        <h2 className="vt-text-xl vt-font-bold vt-text-slate-800 vt-m-0">Client Record Not Found</h2>
        <p className="vt-text-slate-500 vt-text-sm vt-mt-1 vt-mb-6 vt-max-w-md vt-mx-auto">
          No cached summary or SuiteCRM match found for ID: <strong className="vt-text-slate-700">"{currentClientId}"</strong>.
        </p>

        <div className="vt-flex vt-justify-center vt-items-center vt-gap-3">
          <button
            type="button"
            onClick={handleOpenSearch}
            className="vt-flex vt-items-center vt-gap-2 vt-bg-white hover:vt-bg-slate-50 vt-text-slate-700 vt-border vt-border-slate-300 vt-px-4 vt-py-2 vt-rounded-md vt-text-sm vt-font-medium vt-cursor-pointer vt-transition-colors"
          >
            <Search className="vt-w-4 vt-h-4 text-slate-500" />
            Search Clients
          </button>

          <button
            type="button"
            onClick={handleCreateClient}
            className="vt-flex vt-items-center vt-gap-2 vt-bg-blue-600 hover:vt-bg-blue-500 vt-text-white vt-border-0 vt-px-4 vt-py-2 vt-rounded-md vt-text-sm vt-font-medium vt-cursor-pointer vt-transition-colors"
          >
            <UserPlus className="vt-w-4 vt-h-4" />
            Create New Client
          </button>
        </div>
      </div>
    );
  }

  // 3. API Connection Error State
  if (errorState === 'SERVER_ERROR' || !clientData) {
    return (
      <div className="vt-bg-white vt-rounded-b-lg vt-border vt-border-rose-200 vt-p-6 vt-my-4 vt-text-center">
        <div className="vt-text-rose-600 vt-font-semibold vt-text-sm">Unable to connect to Vinttro API Service</div>
        <p className="vt-text-slate-500 vt-text-xs vt-mt-1 vt-mb-3">Ensure Node.js and Redis are running.</p>
        <button
          type="button"
          onClick={() => loadClient(currentClientId)}
          className="vt-px-3 vt-py-1.5 vt-bg-slate-100 hover:vt-bg-slate-200 vt-text-slate-700 vt-text-xs vt-font-medium vt-rounded vt-border vt-border-slate-300 vt-cursor-pointer"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  const eventsAccountId =
    clientData.suitecrm_id || clientData.account_id || clientData.client_id;

  const displayClientName =
    clientData.is_private && !/\(private\)/i.test(clientData.client_name || '')
      ? `${clientData.client_name} (Private)`
      : clientData.client_name;

  const crmBaseUrl = (
    clientData.crm_base_url ||
    window.vinttroSettings?.crmBaseUrl ||
    ''
  ).replace(/\/+$/, '');

  const crmAccountId = clientData.suitecrm_id || clientData.account_id || clientData.client_id;
  const crmAccountUrl = `${crmBaseUrl}/#/accounts/record/${encodeURIComponent(crmAccountId)}`;
  // 4. Normal Populated Client View
  return (
    <div className="vt-bg-white vt-rounded-b-lg vt-shadow-sm vt-border vt-border-slate-200 vt-overflow-hidden vt-my-4">
      {/* Sticky Header */}
      <div className="vt-bg-slate-800 vt-text-white vt-px-6 vt-py-4 vt-flex vt-justify-between vt-items-center">
        <div>
          <h1 className="vt-text-xl vt-font-bold vt-m-0">{displayClientName}</h1>
          <span className="vt-text-slate-300 vt-text-sm">
            Client Ref:{' '}
            {crmAccountUrl ? (
              <a
                href={crmAccountUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open in SuiteCRM"
                className="vt-text-slate-300 hover:vt-text-white vt-underline"
              >
                {clientData.client_id}
              </a>
            ) : (
              clientData.client_id
            )}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsNewOppOpen(true)}
          className="vt-bg-blue-600 hover:vt-bg-blue-500 vt-text-white vt-px-4 vt-py-2 vt-rounded vt-text-sm vt-font-medium vt-cursor-pointer vt-border-0"
        >
          + New Opportunity
        </button>
      </div>

      {/* Tabs */}
      <div className="vt-border-b vt-border-slate-200 vt-bg-slate-50">
        <Tooltip.Provider delayDuration={150}>
          <div
            role="tablist"
            aria-label="Client sections and opportunities"
            className="vt-flex vt-items-center vt-gap-1 vt-overflow-x-auto vt-px-4 vt-py-2"
          >
            <button
              ref={(el) => { tabRefs.current.details = el; }}
              type="button"
              role="tab"
              aria-selected={activeTab === 'details'}
              onClick={() => handleTabSelect('details')}
              className={`vt-flex vt-items-center vt-gap-1.5 vt-px-3 vt-py-1.5 vt-rounded-md vt-text-sm vt-font-medium vt-whitespace-nowrap vt-cursor-pointer vt-border-0 vt-transition-colors ${
                activeTab === 'details'
                  ? 'vt-bg-white vt-shadow-sm vt-text-blue-600'
                  : 'vt-bg-transparent vt-text-slate-600 hover:vt-text-slate-900 hover:vt-bg-slate-100/80'
              }`}
            >
              <User className={`vt-w-4 vt-h-4 ${activeTab === 'details' ? 'vt-text-blue-600' : 'vt-text-slate-500'}`} />
              <span>Details</span>
            </button>

            {opportunities.length > 0 && (
              <span className="vt-h-5 vt-w-px vt-bg-slate-200 vt-mx-1 vt-shrink-0" aria-hidden="true" />
            )}

            {visibleOpportunities.map((opp) => {
              const Icon = getOppIcon(opp);
              const isSelected = String(activeTab) === String(opp.id);
              const ragMeta = getRagMeta(opp.status);
              const tooltipText = opp.tab_tooltip || '';

              return (
                <Tooltip.Root key={opp.id}>
                  <Tooltip.Trigger asChild>
                    <button
                      ref={(el) => { tabRefs.current[String(opp.id)] = el; }}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => handleTabSelect(opp.id, true)}
                      className={`vt-flex vt-items-center vt-gap-1.5 vt-px-3 vt-py-1.5 vt-rounded-md vt-text-sm vt-font-medium vt-whitespace-nowrap vt-cursor-pointer vt-border-0 vt-transition-colors ${
                        isSelected
                          ? 'vt-bg-white vt-shadow-sm vt-text-blue-600'
                          : `${ragMeta?.subtleTint || 'vt-bg-transparent'} vt-text-slate-700 hover:vt-text-slate-900 hover:vt-bg-slate-100/80`
                      }`}
                    >
                      {ragMeta && (
                        <span
                          className={`vt-w-2 vt-h-2 vt-rounded-full vt-shrink-0 ${ragMeta.dotClass}`}
                          aria-hidden="true"
                        />
                      )}
                      <Icon className={`vt-w-4 vt-h-4 vt-shrink-0 ${isSelected ? 'vt-text-blue-600' : 'vt-text-slate-500'}`} />
                      <span className="vt-max-w-[220px] vt-truncate">{opp.tab_label}</span>
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="bottom"
                      sideOffset={6}
                      className="vt-bg-slate-900 vt-text-white vt-text-xs vt-px-2.5 vt-py-1.5 vt-rounded vt-shadow-lg vt-z-50 vt-max-w-xs"
                    >
                      <div className="vt-font-medium">{opp.tab_label}</div>
                      {ragMeta && (
                        <div className="vt-text-slate-300 vt-mt-0.5 vt-flex vt-items-center vt-gap-1.5">
                          <span className={`vt-w-1.5 vt-h-1.5 vt-rounded-full ${ragMeta.dotClass}`} />
                          <span>Sales stage: {ragMeta.label}</span>
                        </div>
                      )}
                      {tooltipText && tooltipText !== opp.tab_label && (
                        <div className="vt-text-slate-400 vt-mt-0.5">{tooltipText}</div>
                      )}
                      <Tooltip.Arrow className="vt-fill-slate-900" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              );
            })}

            <span className="vt-h-5 vt-w-px vt-bg-slate-200 vt-mx-1 vt-shrink-0" aria-hidden="true" />

            <button
              ref={(el) => { tabRefs.current.retail = el; }}
              type="button"
              role="tab"
              aria-selected={activeTab === 'retail'}
              onClick={() => handleTabSelect('retail')}
              className={`vt-flex vt-items-center vt-gap-1.5 vt-px-3 vt-py-1.5 vt-rounded-md vt-text-sm vt-font-medium vt-whitespace-nowrap vt-cursor-pointer vt-border-0 vt-transition-colors ${
                activeTab === 'retail'
                  ? 'vt-bg-white vt-shadow-sm vt-text-blue-600'
                  : 'vt-bg-transparent vt-text-slate-600 hover:vt-text-slate-900 hover:vt-bg-slate-100/80'
              }`}
            >
              <ShoppingBag className={`vt-w-4 vt-h-4 ${activeTab === 'retail' ? 'vt-text-blue-600' : 'vt-text-slate-500'}`} />
              <span>Retail</span>
              {clientData.retail?.active_offers_count > 0 && (
                <span className="vt-ml-1 vt-px-1.5 vt-py-0.5 vt-bg-emerald-100 vt-text-emerald-700 vt-text-xs vt-font-semibold vt-rounded-full">
                  {clientData.retail.active_offers_count}
                </span>
              )}
            </button>

            <button
              ref={(el) => { tabRefs.current.events = el; }}
              type="button"
              role="tab"
              aria-selected={activeTab === 'events'}
              onClick={() => handleTabSelect('events')}
              className={`vt-flex vt-items-center vt-gap-1.5 vt-px-3 vt-py-1.5 vt-rounded-md vt-text-sm vt-font-medium vt-whitespace-nowrap vt-cursor-pointer vt-border-0 vt-transition-colors ${
                activeTab === 'events'
                  ? 'vt-bg-white vt-shadow-sm vt-text-blue-600'
                  : 'vt-bg-transparent vt-text-slate-600 hover:vt-text-slate-900 hover:vt-bg-slate-100/80'
              }`}
            >
              <Clock className={`vt-w-4 vt-h-4 ${activeTab === 'events' ? 'vt-text-blue-600' : 'vt-text-slate-500'}`} />
              <span>Events</span>
            </button>
          </div>
        </Tooltip.Provider>

        {/* Sub-filter bar when a client has multiple opportunities */}
        {opportunities.length >= 4 && (
          <div className="vt-flex vt-items-center vt-gap-1.5 vt-px-4 vt-pb-2 vt-pt-0.5 vt-text-xs vt-overflow-x-auto">
            <span className="vt-text-slate-400 vt-font-medium vt-mr-1">Filter:</span>
            <button
              type="button"
              onClick={() => setOppFilter('all')}
              className={`vt-px-2 vt-py-0.5 vt-rounded-full vt-border vt-cursor-pointer vt-font-medium ${
                oppFilter === 'all'
                  ? 'vt-bg-blue-50 vt-text-blue-700 vt-border-blue-200'
                  : 'vt-bg-white vt-text-slate-600 vt-border-slate-200 hover:vt-bg-slate-100'
              }`}
            >
              All ({opportunities.length})
            </button>
            {Object.entries(CATEGORY_META).map(([key, meta]) => {
              const count = categoryCounts[key] || 0;
              if (!count) return null;
              const active = oppFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setOppFilter(key)}
                  className={`vt-px-2 vt-py-0.5 vt-rounded-full vt-border vt-cursor-pointer vt-font-medium ${
                    active
                      ? 'vt-bg-blue-50 vt-text-blue-700 vt-border-blue-200'
                      : 'vt-bg-white vt-text-slate-600 vt-border-slate-200 hover:vt-bg-slate-100'
                  }`}
                >
                  {meta.label} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Pane Content */}
      <div className="vt-p-6 vt-min-h-[260px]">
        {activeTab === 'details' && (
          <div className="vt-space-y-4">
            <h3 className="vt-text-lg vt-font-semibold vt-text-slate-800 vt-m-0">Customer Details</h3>
            <div className="vt-space-y-2 vt-text-slate-600 vt-text-sm">
              <div className="vt-flex vt-items-center vt-gap-2">
                <Phone className="vt-w-4 vt-h-4 vt-text-slate-400" />
                {clientData.details?.phone ? (
                  <a
                    href={`tel:${clientData.details.phone}`}
                    data-client-id={clientData.client_id}
                    data-client-name={clientData.client_name}
                    title="Call client via Vinttro Softphone"
                    className="vt-text-blue-600 hover:vt-underline vt-font-medium vt-cursor-pointer"
                  >
                    {clientData.details.phone}
                  </a>
                ) : (
                  <span className="vt-text-slate-400">No phone number</span>
                )}
              </div>
              <div className="vt-flex vt-items-center vt-gap-2">
                <Mail className="vt-w-4 vt-h-4 vt-text-slate-400" />
                <span>{clientData.details?.email}</span>
              </div>
              <div className="vt-flex vt-items-center vt-gap-2">
                <MapPin className="vt-w-4 vt-h-4 vt-text-slate-400" />
                <span>{clientData.details?.primary_address}</span>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'retail' && (
          <div className="vt-space-y-4">
            <h3 className="vt-text-lg vt-font-semibold vt-text-slate-800 vt-m-0">Retail Offers</h3>
            <div className="vt-grid vt-gap-3">
              {clientData.retail?.offers?.map((offer) => (
                <div key={offer.id} className="vt-p-4 vt-bg-blue-50 vt-border vt-border-blue-100 vt-rounded-md">
                  <span className="vt-font-semibold vt-text-blue-900">{offer.title}:</span>{' '}
                  <span className="vt-text-blue-700 vt-text-sm">{offer.discount}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'events' && (
          <EventsTimeline
            apiBase={getApiUrl('communicator')}
            accountId={eventsAccountId}
          />
        )}

        {activeTab !== 'details' && activeTab !== 'retail' && activeTab !== 'events' && (() => {
          const opp = opportunities.find((o) => String(o.id) === String(activeTab));
          if (!opp) return null;

          return (
            <OpportunityShell
              opp={opp}
              product={opp.product}
              productKey={getProductKey(opp)}
              StatusPill={StatusPill}
            />
          );
        })()}
      </div>

      <NewOpportunityModal
        isOpen={isNewOppOpen}
        onClose={() => setIsNewOppOpen(false)}
        clientData={clientData}
        onCreated={async (created) => {
          const newOppId = created?.id || created?.opportunity?.id || created?.data?.id;
          if (newOppId) {
            pendingOppIdRef.current = newOppId;
          }
          await loadClient(currentClientId);
        }}
      />
    </div>
  );
}