// wp-content/plugins/vinttro2.0/src/components/opportunities/OpportunityShell.jsx
import React from 'react';
import { ShieldCheck, Calendar, Banknote, UserCheck } from 'lucide-react';

// Eagerly load view modules so they share the exact same React instance and don't recreate lazy types
const viewModules = import.meta.glob('./views/*.jsx', { eager: true });

function normalizeProduct(opp, explicitKey) {
  const raw = explicitKey || opp?.product || opp?.raw?.product_c || '';
  return String(raw)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toPascalCase(snakeKey) {
  return snakeKey
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function resolveViewComponent(productKey) {
  if (!productKey) return null;

  const pascal = toPascalCase(productKey);
  const candidatePaths = [
    `./views/${pascal}OpportunityView.jsx`,
    `./views/${pascal}View.jsx`,
    `./views/${pascal}.jsx`,
    `./views/${productKey}.jsx`,
  ];

  for (const path of candidatePaths) {
    const mod = viewModules[path];
    if (mod?.default) {
      return mod.default;
    }
  }

  return null;
}

function formatDate(raw) {
  if (!raw) return '—';
  const match = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(raw);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatMoney(raw) {
  const num = Number(raw);
  if (raw === null || raw === undefined || raw === '' || Number.isNaN(num)) return '—';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(num);
}

function PolicySummaryBar({ policy }) {
  if (!policy) return null;

  const statusText = String(policy.policy_status || '').trim();
  const isLive = statusText.toLowerCase() === 'live';

  return (
    <div className="vt-mb-4 vt-p-3.5 vt-bg-slate-50 vt-border vt-border-slate-200 vt-rounded-md">
      <div className="vt-flex vt-flex-wrap vt-items-center vt-justify-between vt-gap-2 vt-pb-2.5 vt-mb-2.5 vt-border-b vt-border-slate-200/80">
        <div className="vt-flex vt-items-center vt-gap-2">
          <ShieldCheck className="vt-w-4 vt-h-4 vt-text-blue-600 vt-shrink-0" />
          <span className="vt-text-sm vt-font-semibold vt-text-slate-800">
            {policy.insurer_policy_no || policy.name || 'Policy'}
          </span>
          {policy.acturis_version_ref && (
            <span className="vt-text-xs vt-text-slate-500">
              v{policy.acturis_version_ref}
            </span>
          )}
          {policy.is_latest && String(policy.is_latest) !== '0' && (
            <span className="vt-px-1.5 vt-py-0.5 vt-text-[10px] vt-font-semibold vt-rounded-full vt-bg-blue-100 vt-text-blue-700">
              Latest
            </span>
          )}
        </div>

        <div className="vt-flex vt-items-center vt-gap-2">
          {policy.primary_insurer && (
            <span className="vt-text-xs vt-text-slate-600 vt-font-medium">
              {policy.primary_insurer}
            </span>
          )}
          {statusText && (
            <span
              className={`vt-px-2 vt-py-0.5 vt-text-[11px] vt-font-semibold vt-rounded-full vt-border ${
                isLive
                  ? 'vt-bg-emerald-100 vt-text-emerald-700 vt-border-emerald-200'
                  : 'vt-bg-slate-100 vt-text-slate-600 vt-border-slate-200'
              }`}
            >
              {statusText}
            </span>
          )}
        </div>
      </div>

      <div className="vt-grid vt-grid-cols-2 md:vt-grid-cols-4 vt-gap-3 vt-text-xs">
        <div className="vt-flex vt-items-start vt-gap-1.5">
          <Calendar className="vt-w-3.5 vt-h-3.5 vt-text-slate-400 vt-mt-0.5 vt-shrink-0" />
          <div>
            <div className="vt-text-slate-500">Term</div>
            <div className="vt-font-medium vt-text-slate-800">
              {formatDate(policy.effective_date || policy.inception_date)} – {formatDate(policy.expiry_date)}
            </div>
          </div>
        </div>

        <div className="vt-flex vt-items-start vt-gap-1.5">
          <Banknote className="vt-w-3.5 vt-h-3.5 vt-text-slate-400 vt-mt-0.5 vt-shrink-0" />
          <div>
            <div className="vt-text-slate-500">GWP / Total Invoice</div>
            <div className="vt-font-medium vt-text-slate-800">
              {formatMoney(policy.gwp)} / {formatMoney(policy.total_client_invoice)}
            </div>
          </div>
        </div>

        <div>
          <div className="vt-text-slate-500">Outstanding</div>
          <div
            className={`vt-font-medium ${
              Number(policy.total_client_outstanding) > 0 ? 'vt-text-rose-600' : 'vt-text-slate-800'
            }`}
          >
            {formatMoney(policy.total_client_outstanding)}
          </div>
        </div>

        <div className="vt-flex vt-items-start vt-gap-1.5">
          <UserCheck className="vt-w-3.5 vt-h-3.5 vt-text-slate-400 vt-mt-0.5 vt-shrink-0" />
          <div>
            <div className="vt-text-slate-500">Account Exec</div>
            <div className="vt-font-medium vt-text-slate-800">
              {policy.account_exec || '—'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function UnmappedOpportunityView({ opp, productKey, StatusPill }) {
  return (
    <div className="vt-space-y-3 vt-p-4 vt-bg-amber-50/60 vt-border vt-border-amber-200 vt-rounded-md">
      <div className="vt-flex vt-items-center vt-justify-between vt-gap-2">
        <div>
          <div className="vt-text-xs vt-font-semibold vt-uppercase vt-tracking-wide vt-text-amber-800">
            No View File Matched: {productKey || 'none'}
          </div>
          <h3 className="vt-text-base vt-font-bold vt-text-slate-800 vt-m-0">
            {opp?.tab_label || opp?.raw?.name || 'Opportunity'}
          </h3>
        </div>
        {StatusPill && opp?.status && <StatusPill status={opp.status} />}
      </div>
      {opp?.tab_tooltip && (
        <p className="vt-text-sm vt-text-slate-600 vt-m-0">{opp.tab_tooltip}</p>
      )}
    </div>
  );
}

export default function OpportunityShell({ opp, product, productKey, StatusPill }) {
  if (!opp) return null;

  const key = normalizeProduct(opp, productKey || product);
  const ViewComponent = resolveViewComponent(key);
  const policy = opp.policy || null;

  return (
    <div>
      <PolicySummaryBar policy={policy} />
      {ViewComponent ? (
        <ViewComponent opp={opp} productKey={key} StatusPill={StatusPill} />
      ) : (
        <UnmappedOpportunityView opp={opp} productKey={key} StatusPill={StatusPill} />
      )}
    </div>
  );
}