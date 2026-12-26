import type Database from 'better-sqlite3';
import { config } from '../env.ts';
import type { OrderStatus } from '../types.ts';

const STATUS_FLOW: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and awaiting restaurant acceptance.',
  ACCEPTED: 'Restaurant accepted your order and started prep.',
  PREPARING: 'Chef is freshly preparing your dishes.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled.',
};

export function advanceOrderStatusOnce(db: Database.Database, orderId?: string): number {
  const now = new Date();
  const nowIso = now.toISOString();

  const rows = orderId
    ? (db.prepare(`SELECT * FROM orders WHERE id = ? AND status NOT IN ('DELIVERED','CANCELLED')`).all(orderId) as Array<
        Record<string, unknown>
      >)
    : (db
        .prepare(
          `SELECT * FROM orders WHERE status NOT IN ('DELIVERED','CANCELLED') AND next_status_at IS NOT NULL AND next_status_at <= ?`
        )
        .all(nowIso) as Array<Record<string, unknown>>);

  let updated = 0;
  for (const row of rows) {
    const current = String(row.status) as OrderStatus;
    const idx = STATUS_FLOW.indexOf(current);
    if (idx === -1 || idx >= STATUS_FLOW.length - 1) continue;

    const nextStatus = STATUS_FLOW[idx + 1];
    const history = JSON.parse(String(row.status_history_json)) as Array<{
      status: OrderStatus;
      timestamp: string;
      note: string;
    }>;
    history.push({
      status: nextStatus,
      timestamp: nowIso,
      note: STATUS_NOTES[nextStatus],
    });

    const nextStepAt =
      nextStatus === 'DELIVERED'
        ? null
        : new Date(now.getTime() + config.orderStepIntervalMs).toISOString();

    db.prepare(`
      UPDATE orders
      SET status = ?, status_history_json = ?, updated_at = ?, next_status_at = ?
      WHERE id = ?
    `).run(nextStatus, JSON.stringify(history), nowIso, nextStepAt, String(row.id));
    updated++;
  }
  return updated;
}

let timer: NodeJS.Timeout | null = null;

export function startOrderSimulator(db: Database.Database): void {
  if (timer) return;
  timer = setInterval(() => {
    try {
      advanceOrderStatusOnce(db);
    } catch {
      // Ignore transient shutdown errors
    }
  }, 4000);
  timer.unref?.();
}

export function stopOrderSimulator(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
