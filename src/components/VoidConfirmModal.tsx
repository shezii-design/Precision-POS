import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  RotateCcw,
  X,
  ShieldAlert,
  Banknote,
  Package,
  BookOpen,
} from 'lucide-react';

export interface VoidConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  title?: string;
  entityLabel?: string;
  documentRef: string;
  partyName?: string;
  amount?: number;
  cashImpactLabel?: string;
  stockImpactLabel?: string;
  ledgerImpactLabel?: string;
  defaultReason?: string;
  confirmButtonLabel?: string;
}

const PRESET_REASONS = [
  'Entered by mistake',
  'Duplicate entry',
  'Customer / vendor cancelled',
  'Wrong amount or rate',
  'Wrong party / account selected',
];

export const VoidConfirmModal: React.FC<VoidConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title = 'Void & Reverse Record',
  entityLabel = 'Transaction',
  documentRef,
  partyName,
  amount,
  cashImpactLabel,
  stockImpactLabel,
  ledgerImpactLabel,
  defaultReason = '',
  confirmButtonLabel = 'Confirm Void & Reverse',
}) => {
  const [reason, setReason] = useState(defaultReason);

  useEffect(() => {
    if (isOpen) {
      setReason(defaultReason || '');
    }
  }, [isOpen, defaultReason, documentRef]);

  if (!isOpen) return null;

  const trimmedReason = reason.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedReason) return;
    onConfirm(trimmedReason);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-rose-950 text-white px-5 py-4 flex items-center justify-between border-b border-rose-900">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight">{title}</h3>
              <p className="text-xs text-rose-200/80 mt-0.5">
                Audit-protected reversal • Permanent log entry will be recorded
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-rose-200/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Document Summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 font-semibold">{entityLabel} Reference</span>
              <span className="font-mono font-bold text-slate-900 bg-white px-2.5 py-0.5 rounded-md border border-slate-200">
                {documentRef}
              </span>
            </div>
            {partyName && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 font-semibold">Party / Item</span>
                <span className="font-bold text-slate-800 truncate max-w-[260px]">{partyName}</span>
              </div>
            )}
            {amount !== undefined && amount > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-slate-200/80">
                <span className="text-slate-500 font-semibold">Document Value</span>
                <span className="font-mono font-bold text-rose-700 text-sm tabular-nums">
                  ₨ {Math.round(amount).toLocaleString('en-PK')}
                </span>
              </div>
            )}
          </div>

          {/* Automated Reversal Preview */}
          {(cashImpactLabel || stockImpactLabel || ledgerImpactLabel) && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-900">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>Automated Reversal Effects</span>
              </div>
              <div className="space-y-1.5 text-xs text-amber-950">
                {cashImpactLabel && (
                  <div className="flex items-start gap-2">
                    <Banknote className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>{cashImpactLabel}</span>
                  </div>
                )}
                {stockImpactLabel && (
                  <div className="flex items-start gap-2">
                    <Package className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>{stockImpactLabel}</span>
                  </div>
                )}
                {ledgerImpactLabel && (
                  <div className="flex items-start gap-2">
                    <BookOpen className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>{ledgerImpactLabel}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Policy Info */}
          <div className="flex items-start gap-2 text-[11px] text-slate-600 bg-slate-100/80 border border-slate-200 rounded-lg px-3 py-2">
            <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Hard deletion is disabled to protect your Roznamcha and daily cash history. Voiding marks this record as <strong>VOIDED</strong> and posts offsetting reversals automatically.
            </span>
          </div>

          {/* Mandatory Reason Input */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-800">
              Reason for Voiding *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    reason === preset
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              required
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Enter reason why this entry is being voided (required for audit log)..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-600 font-medium"
            />
          </div>

          {/* Footer Buttons */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
            >
              Keep Record
            </button>
            <button
              type="submit"
              disabled={!trimmedReason}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:text-slate-500 text-white shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{confirmButtonLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
