// wp-content/plugins/vinttro2.0/src/components/opportunities/NewOpportunityModal.jsx
import React, { useState, useEffect } from 'react';
import { getApiUrl } from '../../utils/api';

const PRODUCT_OPTIONS = [
  { value: 'ins_motor', label: 'Motor Insurance (ins_motor)' },
  { value: 'ins_multi_car', label: 'Multi-Car Insurance (ins_multi_car)' },
  { value: 'ins_home', label: 'Home Insurance (ins_home)' },
  { value: 'storage', label: 'Storage (storage)' },
  { value: 'repairs', label: 'Repairs & Maintenance (repairs)' },
];

const STAGE_OPTIONS = [
  'Negotiation/Review',
  'Quoted',
  'In Progress',
  'Renewal',
  'Closed Won',
  'Closed Lost',
];

export default function NewOpportunityModal({ isOpen, onClose, clientData, onCreated }) {
  const [name, setName] = useState('');
  const [product, setProduct] = useState('ins_motor');
  const [salesStage, setSalesStage] = useState('Negotiation/Review');
  const [amount, setAmount] = useState('');
  const [dateClosed, setDateClosed] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setProduct('ins_motor');
    setSalesStage('Negotiation/Review');
    setAmount('');
    setDateClosed('');
    setDescription('');
    setErrorMsg('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen || !clientData) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Please enter an opportunity name.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');

    const payload = {
      client_id: clientData.client_id,
      account_id: clientData.suitecrm_id || clientData.account_id || clientData.client_id,
      name: trimmedName,
      product,
      sales_stage: salesStage,
      amount: amount !== '' ? Number(amount) : null,
      date_closed: dateClosed || null,
      description: description.trim(),
    };

    try {
      const url = getApiUrl(
        `clients/${encodeURIComponent(clientData.client_id)}/opportunities`
      );
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`API error HTTP ${res.status}`);
      }

      const created = await res.json().catch(() => ({}));
      window.dispatchEvent(
        new CustomEvent('vinttro:opportunity-created', {
          detail: { clientId: clientData.client_id, payload, response: created },
        })
      );

      if (onCreated) {
        await onCreated(created);
      }
      onClose();
    } catch (err) {
      console.error('Failed to create opportunity:', err);
      setErrorMsg(err.message || 'Could not save opportunity. Check Vinttro API.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="vt-fixed vt-inset-0 vt-z-50 vt-flex vt-items-center vt-justify-center vt-bg-slate-950/60 vt-p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vt-new-opp-title"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="vt-w-full vt-max-w-lg vt-bg-white vt-text-slate-800 vt-rounded-lg vt-shadow-xl vt-border vt-border-slate-200 vt-overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="vt-px-6 vt-py-4 vt-bg-slate-800 vt-text-white vt-flex vt-items-center vt-justify-between">
          <div>
            <h2 id="vt-new-opp-title" className="vt-text-base vt-font-bold vt-m-0">
              New Opportunity
            </h2>
            <p className="vt-text-xs vt-text-slate-300 vt-m-0 vt-mt-0.5">
              Client: {clientData.client_name} ({clientData.client_id})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="vt-text-slate-300 hover:vt-text-white vt-bg-transparent vt-border-0 vt-text-lg vt-leading-none vt-cursor-pointer vt-px-2 vt-py-1"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="vt-p-6 vt-space-y-4 vt-text-sm">
          {errorMsg && (
            <div className="vt-p-3 vt-rounded vt-bg-rose-50 vt-border vt-border-rose-200 vt-text-rose-700 vt-text-xs vt-font-medium">
              {errorMsg}
            </div>
          )}

          <div>
            <label htmlFor="vt-opp-name" className="vt-block vt-font-medium vt-text-slate-700 vt-mb-1">
              Opportunity Name <span className="vt-text-rose-600">*</span>
            </label>
            <input
              id="vt-opp-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. GJE 166E or Main Residence"
              className="vt-w-full vt-px-3 vt-py-2 vt-border vt-border-slate-300 vt-rounded-md vt-text-slate-800"
            />
          </div>

          <div className="vt-grid vt-grid-cols-1 sm:vt-grid-cols-2 vt-gap-4">
            <div>
              <label htmlFor="vt-opp-product" className="vt-block vt-font-medium vt-text-slate-700 vt-mb-1">
                Product
              </label>
              <select
                id="vt-opp-product"
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                className="vt-w-full vt-px-3 vt-py-2 vt-border vt-border-slate-300 vt-rounded-md vt-text-slate-800 vt-bg-white"
              >
                {PRODUCT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="vt-opp-stage" className="vt-block vt-font-medium vt-text-slate-700 vt-mb-1">
                Sales Stage
              </label>
              <select
                id="vt-opp-stage"
                value={salesStage}
                onChange={(e) => setSalesStage(e.target.value)}
                className="vt-w-full vt-px-3 vt-py-2 vt-border vt-border-slate-300 vt-rounded-md vt-text-slate-800 vt-bg-white"
              >
                {STAGE_OPTIONS.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="vt-grid vt-grid-cols-1 sm:vt-grid-cols-2 vt-gap-4">
            <div>
              <label htmlFor="vt-opp-amount" className="vt-block vt-font-medium vt-text-slate-700 vt-mb-1">
                Amount (£)
              </label>
              <input
                id="vt-opp-amount"
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="8000"
                className="vt-w-full vt-px-3 vt-py-2 vt-border vt-border-slate-300 vt-rounded-md vt-text-slate-800"
              />
            </div>

            <div>
              <label htmlFor="vt-opp-close-date" className="vt-block vt-font-medium vt-text-slate-700 vt-mb-1">
                Expected Close Date
              </label>
              <input
                id="vt-opp-close-date"
                type="date"
                value={dateClosed}
                onChange={(e) => setDateClosed(e.target.value)}
                className="vt-w-full vt-px-3 vt-py-2 vt-border vt-border-slate-300 vt-rounded-md vt-text-slate-800"
              />
            </div>
          </div>

          <div>
            <label htmlFor="vt-opp-desc" className="vt-block vt-font-medium vt-text-slate-700 vt-mb-1">
              Description / Notes
            </label>
            <textarea
              id="vt-opp-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. 1967 MGB - GJE 166E"
              className="vt-w-full vt-px-3 vt-py-2 vt-border vt-border-slate-300 vt-rounded-md vt-text-slate-800"
            />
          </div>

          <div className="vt-flex vt-justify-end vt-gap-2 vt-pt-2 vt-border-t vt-border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="vt-px-4 vt-py-2 vt-rounded vt-border vt-border-slate-300 vt-bg-white hover:vt-bg-slate-50 vt-text-slate-700 vt-font-medium vt-cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="vt-px-4 vt-py-2 vt-rounded vt-border-0 vt-bg-blue-600 hover:vt-bg-blue-500 vt-text-white vt-font-medium vt-cursor-pointer disabled:vt-opacity-50"
            >
              {submitting ? 'Saving...' : 'Create Opportunity'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}