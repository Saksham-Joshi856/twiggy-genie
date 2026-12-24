const milestones = [
  ["PLACED", "placedAt", 0],
  ["ACCEPTED", "acceptedAt", 10],
  ["PREPARING", "preparingAt", 30],
  ["OUT_FOR_DELIVERY", "outForDeliveryAt", 70],
  ["DELIVERED", "deliveredAt", 100]
] as const;

export type Status = typeof milestones[number][0] | "CANCELLED";
type Progress = {
  status: Status;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
};
type Schedule = Progress & { placedAt: Date; etaMinutes: number; simulationSpeed: number };

export function simulationSpeed(value?: string) {
  return value && /^[1-9]\d{0,2}$/.test(value) && Number(value) <= 300 ? Number(value) : 1;
}

export function terminal(status: Status) {
  return status === "CANCELLED" || status === "DELIVERED";
}

function eligible(status: Status) {
  return status === "PLACED" || status === "ACCEPTED";
}

// Advance through every missed milestone. Record when it was due, even if
// the customer didn't open the page until much later.
export function advance(order: Schedule, now: Date, cancel = false) {
  const { placedAt, etaMinutes, simulationSpeed, status, acceptedAt, preparingAt,
    outForDeliveryAt, deliveredAt, cancelledAt } = order;
  const progress: Progress = { status, acceptedAt, preparingAt, outForDeliveryAt, deliveredAt, cancelledAt };
  const due = (percent: number) =>
    new Date(placedAt.getTime() + Math.ceil(etaMinutes * 60_000 * percent / (100 * simulationSpeed)));

  if (!terminal(status)) {
    for (const [stage, field, percent] of milestones) {
      if (field === "placedAt" || progress[field]) continue;
      const time = due(percent);
      if (time > now) break;
      progress[field] = time;
      progress.status = stage;
    }
    if (cancel && eligible(progress.status)) {
      progress.status = "CANCELLED";
      progress.cancelledAt = new Date(Math.max(now.getTime(), (progress.acceptedAt ?? placedAt).getTime()));
    }
  }

  const timeline: { status: Status; at: string | null }[] = [];
  for (const [stage, field] of milestones) {
    const time = field === "placedAt" ? placedAt : progress[field];
    if (time || !progress.cancelledAt) timeline.push({ status: stage, at: time?.toISOString() ?? null });
  }
  if (progress.cancelledAt) timeline.push({ status: "CANCELLED", at: progress.cancelledAt.toISOString() });
  return {
    change: progress.status === status ? null : progress,
    view: {
      status: progress.status, timeline, canCancel: eligible(progress.status),
      estimatedDeliveryAt: terminal(progress.status) ? null : due(100).toISOString()
    }
  };
}

export type TrackedOrder = ReturnType<typeof advance>["view"] & {
  id: string; restaurantId: string; restaurant: string; totalPaise: number; deliveryCity: string;
  placedAt: string; etaMinutes: number; simulationSpeed: number;
  items: { dishId: string; dishName: string; unitPricePaise: number; quantity: number }[];
};

export type History = { orders: TrackedOrder[]; next: string | null };
export type TrackingAction = { type: "history"; before?: string } | { type: "track" | "cancel"; id: string };
export type TrackingService = (owner: string, action: TrackingAction) =>
  Promise<History | { order: TrackedOrder } | null>;
