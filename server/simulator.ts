import { store } from './store.ts';
import type { Order, OrderStatus } from './types.ts';

const PROGRESSION: Array<{ status: OrderStatus; message: string; delayMs: number }> = [
  {
    status: 'ACCEPTED',
    message: 'Restaurant accepted your order and sent it to the kitchen.',
    delayMs: 3000,
  },
  {
    status: 'PREPARING',
    message: 'Chef is preparing your freshly cooked dishes.',
    delayMs: 4000,
  },
  {
    status: 'OUT_FOR_DELIVERY',
    message: 'Delivery partner picked up your order and is on the way.',
    delayMs: 4500,
  },
  {
    status: 'DELIVERED',
    message: 'Order delivered safely. Enjoy your meal!',
    delayMs: 5000,
  },
];

const activeTimers = new Map<string, NodeJS.Timeout>();

export function stopOrderSimulation(orderId: string): void {
  const timer = activeTimers.get(orderId);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(orderId);
  }
}

export function startOrderSimulation(orderId: string): void {
  stopOrderSimulation(orderId);
  const scheduleNext = (stageIndex: number) => {
    if (stageIndex >= PROGRESSION.length) {
      activeTimers.delete(orderId);
      return;
    }
    const stage = PROGRESSION[stageIndex];
    const timer = setTimeout(() => {
      activeTimers.delete(orderId);
      const updated = store.updateOrderStatus(orderId, stage.status, stage.message);
      if (!updated || updated.status === 'CANCELLED' || updated.status === 'DELIVERED') {
        return;
      }
      scheduleNext(stageIndex + 1);
    }, stage.delayMs);
    activeTimers.set(orderId, timer);
  };

  scheduleNext(0);
}

export function advanceOrderManually(orderId: string, userId: string): Order | undefined {
  const order = store.getOrderByIdForUser(orderId, userId);
  if (!order) return undefined;
  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') return order;

  const currentIdx = PROGRESSION.findIndex((p) => p.status === order.status);
  const nextStage = currentIdx === -1 ? PROGRESSION[0] : PROGRESSION[currentIdx + 1];
  if (!nextStage) return order;

  stopOrderSimulation(orderId);
  const updated = store.updateOrderStatus(orderId, nextStage.status, nextStage.message);
  if (updated && updated.status !== 'DELIVERED') {
    const remainingIdx = PROGRESSION.findIndex((p) => p.status === updated.status) + 1;
    if (remainingIdx < PROGRESSION.length) {
      const schedule = (idx: number) => {
        if (idx >= PROGRESSION.length) return;
        const t = setTimeout(() => {
          activeTimers.delete(orderId);
          const u = store.updateOrderStatus(orderId, PROGRESSION[idx].status, PROGRESSION[idx].message);
          if (u && u.status !== 'CANCELLED' && u.status !== 'DELIVERED') {
            schedule(idx + 1);
          }
        }, PROGRESSION[idx].delayMs);
        activeTimers.set(orderId, t);
      };
      schedule(remainingIdx);
    }
  }
  return updated;
}
