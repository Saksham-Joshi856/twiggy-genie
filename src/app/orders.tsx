"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { terminal, type History, type TrackedOrder } from "../commerce/orders";
import { useAccount } from "./account";
import { Icon } from "./symbols";
import "./orders.css";

const labels = {
  PLACED: "Order placed", ACCEPTED: "Accepted", PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered", CANCELLED: "Cancelled"
};
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (paise: number) => currency.format(paise / 100);
const date = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "medium" });
const Orders = createContext<((id?: string) => void) | null>(null);

export function useOrders() {
  const show = useContext(Orders);
  if (!show) throw new Error("Missing order provider");
  return show;
}

export function OrdersProvider({ children }: { children: ReactNode }) {
  const { user } = useAccount();
  const [screen, setScreen] = useState<{ id?: string }>();
  const show = (id?: string) => setScreen({ id });
  return <Orders.Provider value={show}>
    {children}
    {screen && user && <OrderDrawer viewKey={user.viewKey} initialId={screen.id} close={() => setScreen(undefined)} />}
  </Orders.Provider>;
}

function OrderDrawer({ viewKey, initialId, close }: { viewKey: string; initialId?: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id, select] = useState(initialId);
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    dialog.current?.querySelector("h2")?.focus();
  }, [id, before]);
  return <dialog ref={dialog} className="cart-drawer orders" aria-labelledby="order-title" onClose={close}>
    <div className="cart-top">
      <div><h2 tabIndex={-1} id="order-title">{id ? "Track order" : "Your orders"}</h2>
        <p>Simulated delivery · All times in IST</p></div>
      <button aria-label="Close orders" onClick={() => dialog.current?.close()}>×</button>
    </div>
    {id && <button className="cart-link" onClick={() => select(undefined)}>← All orders</button>}
    <OrderResults key={id ? "detail-" + id : before ?? "first"} viewKey={viewKey}
      path={id ? "/" + id : before ? "?before=" + before : ""} select={select}
      next={cursor => setPages([...pages, cursor])} />
    {!id && before && <button className="cart-link" onClick={() => setPages(pages.slice(0, -1))}>Newer orders</button>}
  </dialog>;
}

type ResultsProps = {
  viewKey: string; path: string; select: (id: string) => void; next: (cursor: string) => void;
};

function OrderResults({ viewKey, path, select, next }: ResultsProps) {
  const { expire } = useAccount();
  const [data, setData] = useState<History | { order: TrackedOrder }>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [sending, setSending] = useState(false);
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    let timer: number;
    async function load() {
      if (signal.aborted) return;
      try {
        const response = await fetch("/api/orders" + path, {
          cache: "no-store", headers: { "X-Twiggy-View": viewKey },
          signal: AbortSignal.any([signal, AbortSignal.timeout(20000)])
        });
        if (signal.aborted) return;
        if (response.status === 401) return expire();
        if (!response.ok) throw new Error();
        const result: History | { order: TrackedOrder } = await response.json();
        if (signal.aborted) return;
        setData(result);
        if ("order" in result && !terminal(result.order.status)) timer = window.setTimeout(load, 4000);
      } catch {
        if (!signal.aborted) setError("Couldn’t refresh orders. Check again for the latest status.");
      }
    }
    void load();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      active.current?.abort();
    };
  }, [expire, path, viewKey, retry]);

  async function cancel() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setSending(true);
    try {
      const response = await fetch("/api/orders" + path + "/cancel", {
        method: "POST", headers: { "X-Twiggy-View": viewKey, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }), signal: AbortSignal.any([signal, AbortSignal.timeout(20000)])
      });
      if (signal.aborted) return;
      if (response.status === 401) return expire();
      const result = await response.json();
      if (signal.aborted) return;
      if (!result.order) throw new Error();
      setData(result);
      if (response.status === 409) setRetry(value => value + 1);
    } catch {
      if (!signal.aborted) setError("Cancellation couldn’t be verified. Check the order before trying again.");
    } finally {
      if (!signal.aborted) setSending(false);
    }
  }

  return <>
    {error && <><p role="alert">{error}</p>
      <button className="cart-link" onClick={() => {
        setError(""); setData(undefined); setRetry(retry + 1);
      }}>Refresh status</button></>}
    {!data && !error && <p role="status">Checking orders…</p>}
    {data && ("order" in data
      ? <Detail order={data.order} cancel={cancel} sending={sending} disabled={!!error} />
      : <>
        {!data.orders.length && <div className="cart-empty"><Icon name="orders" size={32} />
          <h3>No orders yet</h3><p>Your first order will appear here after checkout.</p></div>}
        {data.orders.map(order => <button key={order.id} className="order-card" data-status={order.status} onClick={() => select(order.id)}>
          <span className="cart-row"><strong>{order.restaurant}</strong><b>{money(order.totalPaise)}</b></span>
          <span>{order.items.map(item => item.quantity + " × " + item.dishName).join(", ")}</span>
          <span className="order-ref">#{order.id.slice(0, 8)} · View details →</span>
          <span className="cart-row"><span>{date.format(Date.parse(order.placedAt))} · {time.format(Date.parse(order.placedAt))}</span>
            <strong className="order-status">{labels[order.status]}</strong></span>
        </button>)}
        {data.next && <button className="cart-add" onClick={() => next(data.next!)}>Older orders</button>}
      </>)}
  </>;
}

function Detail({ order, cancel, sending, disabled }: {
  order: TrackedOrder; cancel: () => void; sending: boolean; disabled: boolean;
}) {
  const [ask, setAsk] = useState(false);
  const placed = date.format(Date.parse(order.placedAt));
  const stamp = (at: string) => {
    const day = date.format(Date.parse(at));
    return (day === placed ? "" : day + " · ") + time.format(Date.parse(at));
  };
  return <>
    <section className="order-summary" aria-live="polite" data-status={order.status}>
      <p>{order.restaurant} · {order.deliveryCity}</p>
      <h3>{labels[order.status]}</h3>
      {order.estimatedDeliveryAt && <p>Expected by {stamp(order.estimatedDeliveryAt)}</p>}
      {order.simulationSpeed > 1 && <p>{order.simulationSpeed}× demo speed</p>}
    </section>
    <small>{placed} · Order #{order.id.slice(0, 8)}</small>
    <ol className="order-steps" aria-label="Delivery progress">
      {order.timeline.map(step => <li key={step.status} data-reached={!!step.at} data-status={step.status}
        aria-current={step.status === order.status ? "step" : undefined}>
        <span>{labels[step.status]}</span>
        {step.at && <time dateTime={step.at}>{stamp(step.at)}</time>}
      </li>)}
    </ol>
    {order.canCancel && !disabled && !ask && <small>You can cancel until preparation starts.</small>}
    {order.canCancel && !disabled && (ask ? <div className="order-cancel">
      <strong>Cancel this order?</strong>
      <p>This can’t be undone.</p>
      <div className="order-cancel-actions">
        <button className="order-keep" disabled={sending} onClick={() => setAsk(false)}>Keep order</button>
        <button className="order-confirm" disabled={sending} onClick={cancel}>
          {sending ? "Cancelling…" : "Confirm cancellation"}</button>
      </div></div> : <button className="cart-link" onClick={() => setAsk(true)}>Cancel order</button>)}
    {!order.canCancel && !terminal(order.status) && <small>Cancellation closed when preparation started.</small>}
    <div className="cart-totals">
      {order.items.map(item => <div key={item.dishId} className="cart-row">
        <span>{item.quantity} × {item.dishName}</span><b>{money(item.unitPricePaise * item.quantity)}</b></div>)}
      <div className="cart-row"><strong>Total</strong><b>{money(order.totalPaise)}</b></div>
    </div>
    <small>Order ID · {order.id}</small>
  </>;
}
