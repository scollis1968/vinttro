// wp-content/plugins/vinttro2.0/src/components/opportunities/OpportunityShell.jsx
import React from 'react';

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

  if (!ViewComponent) {
    return <UnmappedOpportunityView opp={opp} productKey={key} StatusPill={StatusPill} />;
  }

  return <ViewComponent opp={opp} productKey={key} StatusPill={StatusPill} />;
}