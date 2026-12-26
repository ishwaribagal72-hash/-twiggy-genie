import { useEffect, useState } from 'react';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { api, ApiError } from '../api';
import type { CartSummary, OrderPreview, OrderRecord } from '../types';

interface CartDrawerProps {
  open: boolean;
  cart: CartSummary | null;
  onClose: () => void;
  onCartChange: (cart: CartSummary) => void;
  onOrderPlaced: (order: OrderRecord) => void;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function CartDrawer({
  open,
  cart,
  onClose,
  onCartChange,
  onOrderPlaced,
  onToast,
}: CartDrawerProps) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueApproved, setHighValueApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Clear stale preview whenever cart hash changes
  useEffect(() => {
    setPreview(null);
    setHighValueApproved(false);
    setError('');
  }, [cart?.cart_hash]);

  if (!open) return null;

  const updateQty = async (dishId: string, qty: number) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.updateCartItem(dishId, qty);
      onCartChange(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update quantity.');
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (dishId: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.removeCartItem(dishId);
      onCartChange(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove item.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.previewOrder(false);
      setPreview(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not validate order.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    if (preview.requires_high_value_approval && !highValueApproved) {
      setError('Please check the explicit approval box for orders over ₹2,000.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.placeOrder(preview.confirmation_id, highValueApproved);
      const refreshed = await api.getCart();
      onCartChange(refreshed.cart);
      setPreview(null);
      setHighValueApproved(false);
      onOrderPlaced(res.order);
      onToast(`Order ${res.order.id} placed successfully.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Order placement failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35" role="dialog" aria-modal="true" aria-label="Live cart">
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e7e5e4] px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#1c1917]">Your Cart</h2>
            {cart?.restaurant_name && (
              <p className="text-xs text-[#57534e]">
                {cart.restaurant_name} · {cart.estimated_eta_minutes} min ETA
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-[#57534e] hover:bg-[#f4f2ed] hover:text-[#1c1917] cursor-pointer"
            aria-label="Close cart"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {!cart || cart.items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-[#78716c]">
              <ShoppingBag className="h-10 w-10 opacity-40" strokeWidth={1.5} />
              <p className="mt-3 text-sm font-medium text-[#1c1917]">Your cart is empty</p>
              <p className="mt-1 text-xs">Browse menus or ask Genie AI to build a safe meal.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {!cart.restaurant_is_open && (
                <div className="rounded-lg bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
                  This restaurant is currently closed. Ordering is disabled.
                </div>
              )}

              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex items-start justify-between gap-4 border-b border-[#e7e5e4] pb-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1c1917]">{item.dish_name}</div>
                    <div className="mt-0.5 text-xs text-[#78716c] tabular-nums">
                      <span className="font-mono">{item.dish_id}</span> · ₹{item.unit_price} each
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span className="text-sm font-semibold tabular-nums text-[#1c1917]">₹{item.line_total}</span>
                    <div className="flex items-center gap-1 rounded-md border border-[#e7e5e4]">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                        className="p-1.5 text-[#57534e] hover:text-[#1c1917] cursor-pointer"
                        aria-label={`Decrease quantity of ${item.dish_name}`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-medium tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                        className="p-1.5 text-[#57534e] hover:text-[#1c1917] cursor-pointer"
                        aria-label={`Increase quantity of ${item.dish_name}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeItem(item.dish_id)}
                        className="border-l border-[#e7e5e4] p-1.5 text-[#78716c] hover:text-[#991b1b] cursor-pointer"
                        aria-label={`Remove ${item.dish_name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Bill breakdown */}
              <div className="space-y-2 pt-2 text-sm tabular-nums">
                <div className="flex justify-between text-[#57534e]">
                  <span>Subtotal</span>
                  <span>₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between text-[#57534e]">
                  <span>Delivery fee</span>
                  <span>{cart.delivery_fee === 0 ? 'Free' : `₹${cart.delivery_fee}`}</span>
                </div>
                <div className="flex justify-between text-[#57534e]">
                  <span>Taxes (5% GST)</span>
                  <span>₹{cart.tax}</span>
                </div>
                <div className="flex justify-between border-t border-[#e7e5e4] pt-2.5 text-base font-bold text-[#1c1917]">
                  <span>Grand total</span>
                  <span>₹{cart.grand_total}</span>
                </div>
              </div>

              {cart.exceeds_user_budget && (
                <div className="rounded-lg bg-[#fffbeb] px-3.5 py-2.5 text-xs text-[#92400e]">
                  Total exceeds your default budget of ₹{cart.user_budget}.
                </div>
              )}

              {preview && (
                <div className="space-y-3 rounded-xl border border-[#e7e5e4] bg-[#faf9f6] p-4">
                  <div className="text-xs font-semibold text-[#1c1917]">Order preview ready</div>
                  <div className="text-xs text-[#57534e]">
                    Deliver to: <span className="text-[#1c1917]">{preview.delivery_address}</span>
                  </div>
                  <div className="text-[11px] text-[#78716c]">
                    Single-use confirmation ID:
                    <div className="mt-1 truncate rounded bg-white px-2 py-1 font-mono text-[#1c1917] border border-[#e7e5e4]">
                      {preview.confirmation_id}
                    </div>
                  </div>
                  {preview.requires_high_value_approval && (
                    <label className="flex items-start gap-2 rounded-lg bg-[#fffbeb] p-3 text-xs text-[#92400e] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={highValueApproved}
                        onChange={(e) => setHighValueApproved(e.target.checked)}
                        className="mt-0.5 accent-[#e25429]"
                      />
                      <span>
                        This order exceeds ₹2,000 (₹{preview.cart.grand_total}). I explicitly approve placing it.
                      </span>
                    </label>
                  )}
                </div>
              )}

              {error && (
                <div className="rounded-lg bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>

        {cart && cart.items.length > 0 && (
          <div className="border-t border-[#e7e5e4] p-6">
            {!preview ? (
              <button
                type="button"
                disabled={busy || !cart.restaurant_is_open}
                onClick={handlePreview}
                className="w-full rounded-lg bg-[#1c1917] px-4 py-3 text-sm font-medium text-white hover:bg-[#332e2b] cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Validating cart...' : 'Preview order & generate confirmation'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || (preview.requires_high_value_approval && !highValueApproved)}
                onClick={handlePlaceOrder}
                className="w-full rounded-lg bg-[#e25429] px-4 py-3 text-sm font-medium text-white hover:bg-[#c9441c] cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Placing order...' : `Confirm & place order · ₹${preview.cart.grand_total}`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
