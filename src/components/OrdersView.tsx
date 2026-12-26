import { useEffect, useState } from 'react';
import { FastForward, RefreshCw, XCircle } from 'lucide-react';
import { api, ApiError } from '../api';
import type { OrderRecord, OrderStatus } from '../types';

const FLOW: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STATUS_LABEL: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

interface OrdersViewProps {
  orders: OrderRecord[];
  selectedOrderId: string | null;
  onSelectOrder: (id: string) => void;
  onRefresh: () => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function OrdersView({
  orders,
  selectedOrderId,
  onSelectOrder,
  onRefresh,
  onToast,
}: OrdersViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const activeOrder =
    orders.find((o) => o.id === selectedOrderId) || orders[0] || null;

  useEffect(() => {
    const hasActive = orders.some(
      (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
    );
    if (!hasActive) return;
    const interval = setInterval(onRefresh, 5000);
    return () => clearInterval(interval);
  }, [orders, onRefresh]);

  const handleCancel = async (orderId: string) => {
    if (confirmCancelId !== orderId) {
      setConfirmCancelId(orderId);
      return;
    }
    setConfirmCancelId(null);
    setBusyId(orderId);
    try {
      await api.cancelOrder(orderId, 'Cancelled from order tracking view.');
      onRefresh();
      onToast(`Order ${orderId} cancelled.`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not cancel order.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvance = async (orderId: string) => {
    setBusyId(orderId);
    try {
      await api.advanceOrder(orderId);
      onRefresh();
      onToast(`Advanced simulator status for ${orderId}.`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not advance order.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-16 text-center">
        <h1 className="font-display text-3xl font-bold text-[#1c1917]">Orders</h1>
        <p className="mt-3 text-sm text-[#57534e]">
          You have not placed any orders yet. Place one from a restaurant menu or through Genie AI.
        </p>
      </div>
    );
  }

  const currentIdx = activeOrder ? FLOW.indexOf(activeOrder.status) : -1;
  const canCancel =
    activeOrder &&
    (activeOrder.status === 'PLACED' ||
      activeOrder.status === 'ACCEPTED' ||
      activeOrder.status === 'PREPARING');
  const canAdvance =
    activeOrder &&
    activeOrder.status !== 'DELIVERED' &&
    activeOrder.status !== 'CANCELLED';

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div className="flex items-center justify-between border-b border-[#e7e5e4] pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#1c1917]">Orders & live tracking</h1>
          <p className="mt-1 text-sm text-[#57534e]">
            Statuses automatically progress every 20 seconds via the backend simulator.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#e7e5e4] bg-white px-3.5 py-2 text-xs font-medium text-[#1c1917] hover:border-[#1c1917] cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-12">
        {/* Order history list */}
        <div className="lg:col-span-4 space-y-2.5">
          {orders.map((o) => {
            const active = activeOrder?.id === o.id;
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onSelectOrder(o.id)}
                className={`w-full rounded-xl border p-4 text-left cursor-pointer ${
                  active
                    ? 'border-[#1c1917] bg-white'
                    : 'border-[#e7e5e4] bg-[#faf9f6] hover:bg-white'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-sm text-[#1c1917] truncate">
                    {o.restaurant_name}
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-[#1c1917]">
                    ₹{o.total}
                  </span>
                </div>
                <div className="mt-1 text-xs text-[#57534e] tabular-nums">
                  <span className="font-mono text-[#78716c]">{o.id}</span>
                  <span className="mx-1.5 text-[#a8a29e]" aria-hidden="true">·</span>
                  <span className={o.status === 'CANCELLED' ? 'text-[#991b1b]' : o.status === 'DELIVERED' ? 'text-[#166534]' : 'text-[#e25429] font-medium'}>
                    {STATUS_LABEL[o.status]}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected order detail & live stepper */}
        {activeOrder && (
          <div className="lg:col-span-8">
            <div className="rounded-2xl border border-[#e7e5e4] bg-white p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e7e5e4] pb-5">
                <div>
                  <div className="font-mono text-xs text-[#78716c]">{activeOrder.id}</div>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#1c1917]">
                    {activeOrder.restaurant_name}
                  </h2>
                  <p className="mt-1 text-sm text-[#57534e]">
                    {activeOrder.delivery_address}
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold text-[#1c1917]">
                    {STATUS_LABEL[activeOrder.status]}
                  </div>
                  <div className="mt-0.5 text-xs text-[#57534e] tabular-nums">
                    ETA {activeOrder.estimated_delivery_minutes} min
                  </div>
                </div>
              </div>

              {/* Lifecycle stepper */}
              {activeOrder.status !== 'CANCELLED' ? (
                <div className="mt-6">
                  <div className="grid grid-cols-5 gap-2">
                    {FLOW.map((step, idx) => {
                      const reached = idx <= currentIdx;
                      return (
                        <div key={step}>
                          <div className={`h-1.5 rounded-full ${reached ? 'bg-[#e25429]' : 'bg-[#e7e5e4]'}`} />
                          <div className={`mt-2 text-[11px] font-medium leading-tight ${reached ? 'text-[#1c1917]' : 'text-[#78716c]'}`}>
                            {STATUS_LABEL[step]}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="mt-6 rounded-lg bg-[#fef2f2] px-4 py-3 text-sm text-[#991b1b]">
                  This order was cancelled.
                </div>
              )}

              {/* Actions */}
              {(canAdvance || canCancel) && (
                <div className="mt-6 flex flex-wrap gap-3">
                  {canAdvance && (
                    <button
                      type="button"
                      disabled={busyId === activeOrder.id}
                      onClick={() => handleAdvance(activeOrder.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#1c1917] px-3.5 py-2 text-xs font-medium text-[#1c1917] hover:bg-[#1c1917] hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      <FastForward className="h-3.5 w-3.5" /> Advance status step
                    </button>
                  )}
                  {canCancel && (
                    <button
                      type="button"
                      disabled={busyId === activeOrder.id}
                      onClick={() => handleCancel(activeOrder.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2 text-xs font-medium text-[#991b1b] hover:bg-[#fee2e2] cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {confirmCancelId === activeOrder.id ? 'Confirm cancel?' : 'Cancel order'}
                    </button>
                  )}
                </div>
              )}

              {/* Items */}
              <div className="mt-8 border-t border-[#e7e5e4] pt-5">
                <h3 className="text-sm font-semibold text-[#1c1917]">Items</h3>
                <div className="mt-3 space-y-2 text-sm tabular-nums">
                  {activeOrder.items.map((item) => (
                    <div key={item.dish_id} className="flex justify-between">
                      <span className="text-[#57534e]">
                        {item.quantity}× {item.dish_name} <span className="font-mono text-xs text-[#78716c]">({item.dish_id})</span>
                      </span>
                      <span className="font-medium text-[#1c1917]">₹{item.line_total}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-[#e7e5e4] pt-2 text-[#57534e]">
                    <span>Delivery fee & tax</span>
                    <span>₹{activeOrder.delivery_fee + activeOrder.tax}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[#1c1917]">
                    <span>Total</span>
                    <span>₹{activeOrder.total}</span>
                  </div>
                </div>
              </div>

              {/* Status history */}
              <div className="mt-8 border-t border-[#e7e5e4] pt-5">
                <h3 className="text-sm font-semibold text-[#1c1917]">Status history</h3>
                <div className="mt-3 space-y-3">
                  {[...activeOrder.status_history].reverse().map((h, i) => (
                    <div key={`${h.status}-${i}`} className="flex items-start justify-between gap-4 text-xs">
                      <div>
                        <span className="font-semibold text-[#1c1917]">{STATUS_LABEL[h.status]}</span>
                        <span className="ml-2 text-[#57534e]">{h.note}</span>
                      </div>
                      <span className="font-mono text-[#78716c] shrink-0 tabular-nums">
                        {new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
