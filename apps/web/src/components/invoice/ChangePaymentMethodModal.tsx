'use client';

import { useEffect, useState } from 'react';
import { CreditCard, ExternalLink, Loader2, X, CheckCircle2, Building2, Wallet, Store, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { formatRupiah } from '@/lib/billing';

interface PaymentMethodItem {
  id: number;
  code: string;
  name: string;
  fee: number;
  type?: string | null;
  image?: string | null;
  category?: string;
}

interface ChangePaymentMethodModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: {
    id?: number;
    invoiceNumber?: string | null;
    merchantOrderId: string;
    paymentMethod?: string | null;
    amount: number;
    subtotal?: number;
    taxAmount?: number;
    details?: string | null;
    paymentUrl?: string | null;
  } | null;
  isDark?: boolean;
  onUpdated?: (updated: {
    paymentMethod: string;
    amount: number;
    merchantOrderId: string;
    paymentUrl: string;
    vaNumber?: string | null;
    qrString?: string | null;
  }) => void;
}

export function ChangePaymentMethodModal({
  isOpen,
  onClose,
  invoice,
  isDark = true,
  onUpdated,
}: ChangePaymentMethodModalProps) {
  const [methods, setMethods] = useState<PaymentMethodItem[]>([]);
  const [loadingMethods, setLoadingMethods] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingMethods(true);
    fetch('/api/public/payment-methods')
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const list: PaymentMethodItem[] = Array.isArray(json?.data) ? json.data : [];
        setMethods(list);
        const currentMatch = list.find(
          (m) =>
            invoice?.paymentMethod &&
            m.name.toLowerCase() === invoice.paymentMethod.toLowerCase()
        );
        setSelectedCode(currentMatch?.code || list[0]?.code || '');
      })
      .catch(() => {
        if (!cancelled) toast.error('Failed to load payment methods');
      })
      .finally(() => {
        if (!cancelled) setLoadingMethods(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, invoice?.paymentMethod]);

  if (!isOpen || !invoice) return null;

  const selectedMethod = methods.find((m) => m.code === selectedCode);
  const currentMethodObj = methods.find(
    (m) => invoice.paymentMethod && m.name.toLowerCase() === invoice.paymentMethod.toLowerCase()
  );

  let parsedDiscount = 0;
  if (invoice.details) {
    try {
      const parsed = JSON.parse(invoice.details);
      if (typeof parsed?.discountAmount === 'number' && parsed.discountAmount > 0) {
        parsedDiscount = Math.floor(parsed.discountAmount);
      }
    } catch {
      // ignore
    }
  }

  const baseAfterDiscount =
    invoice.subtotal && invoice.subtotal > 0
      ? Math.max(0, invoice.subtotal - parsedDiscount)
      : Math.max(0, invoice.amount - (invoice.taxAmount || 0) - Math.max(0, currentMethodObj?.fee || 0));

  const previewTotal = selectedMethod
    ? baseAfterDiscount + (invoice.taxAmount || 0) + Math.max(0, selectedMethod.fee || 0)
    : invoice.amount;

  const handleConfirm = async () => {
    if (!selectedCode || submitting) return;
    setSubmitting(true);
    const toastId = toast.loading('Updating payment method...');
    try {
      const targetId = invoice.invoiceNumber || invoice.merchantOrderId;
      const res = await fetch(
        `/api/user/invoices/${encodeURIComponent(targetId)}/payment-method`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentMethodCode: selectedCode }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to update payment method');
      }
      toast.success(`Payment method updated to ${json.data.paymentMethod}`, { id: toastId });
      onUpdated?.(json.data);
      onClose();
      if (json.data?.paymentUrl) {
        window.open(json.data.paymentUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update payment method', { id: toastId });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
      onClick={() => !submitting && onClose()}
    >
      <div
        className={cn(
          'w-full max-w-md rounded-2xl border p-5 sm:p-6 shadow-2xl space-y-4',
          isDark
            ? 'bg-[#0c0d12] border-white/[0.1] text-white'
            : 'bg-white border-slate-200 text-slate-900'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0',
                isDark ? 'bg-cyan-500/15 border-cyan-500/25 text-cyan-400' : 'bg-cyan-50 border-cyan-200 text-cyan-700'
              )}
            >
              <CreditCard className="w-5 h-5" strokeWidth={2} />
            </div>
            <div>
              <h3 className="text-base font-bold tracking-tight">Change Payment Method</h3>
              <p className={cn('text-xs font-medium tracking-tight tabular-nums', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                {invoice.invoiceNumber || invoice.merchantOrderId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            className={cn(
              'p-1.5 rounded-lg cursor-pointer transition-colors',
              isDark ? 'text-zinc-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100'
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
          {loadingMethods ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>Loading payment methods...</span>
            </div>
          ) : methods.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-400">
              No active payment methods available.
            </div>
          ) : (
            methods.map((m) => {
              const active = m.code === selectedCode;
              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => setSelectedCode(m.code)}
                  className={cn(
                    'w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-all',
                    active
                      ? isDark
                        ? 'border-cyan-400 bg-cyan-500/10'
                        : 'border-cyan-500 bg-cyan-50/70'
                      : isDark
                        ? 'border-white/[0.08] bg-[#0a0a0c] hover:border-white/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                  )}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={cn(
                        'w-14 h-10 flex items-center justify-center rounded-xl overflow-hidden shrink-0 bg-white border',
                        active ? 'border-cyan-500 ring-1 ring-cyan-400/50' : 'border-slate-200'
                      )}
                    >
                      {m.image ? (
                        <img
                          referrerPolicy="no-referrer"
                          src={m.image}
                          alt={m.name}
                          className="w-full h-full object-contain p-1"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="flex items-center justify-center text-slate-900">
                          {m.type === 'VIRTUAL_ACCOUNT' ? (
                            <Building2 className="w-6 h-6" strokeWidth={1.85} />
                          ) : m.type === 'EWALLET' ? (
                            <Wallet className="w-6 h-6" strokeWidth={1.85} />
                          ) : m.type === 'RETAIL' ? (
                            <Store className="w-6 h-6" strokeWidth={1.85} />
                          ) : m.type === 'QRIS' ? (
                            <QrCode className="w-6 h-6" strokeWidth={1.85} />
                          ) : (
                            <CreditCard className="w-6 h-6" strokeWidth={1.85} />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className={cn('text-[13px] font-bold truncate', isDark ? 'text-white' : 'text-slate-900')}>
                        {m.name}
                      </div>
                      <div className={cn('text-xs font-medium tabular-nums mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                        Fee: {m.fee > 0 ? formatRupiah(m.fee) : 'Free'}
                      </div>
                    </div>
                  </div>
                  {active && (
                    <CheckCircle2 className={cn('w-5 h-5 shrink-0', isDark ? 'text-cyan-400' : 'text-cyan-600')} />
                  )}
                </button>
              );
            })
          )}
        </div>

        <div
          className={cn(
            'p-3.5 rounded-xl border flex items-center justify-between',
            isDark ? 'bg-[#0a0a0c] border-white/[0.08]' : 'bg-slate-50 border-slate-200'
          )}
        >
          <span className={cn('text-xs font-semibold', isDark ? 'text-zinc-400' : 'text-slate-600')}>New Total</span>
          <span className={cn('text-base font-extrabold tabular-nums', isDark ? 'text-cyan-400' : 'text-cyan-700')}>
            {formatRupiah(previewTotal)}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className={cn(
              'px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer disabled:opacity-50',
              isDark
                ? 'border-white/10 text-zinc-300 hover:bg-white/5'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            )}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || !selectedCode}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Updating...</span>
              </>
            ) : (
              <>
                <span>Update &amp; Pay</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
