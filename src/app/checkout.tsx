"use client";

import { useEffect, useRef, useState } from "react";
import type { Approval, CheckoutResult, Preview, Receipt } from "../commerce/checkout";
import { useAccount } from "./account";
import { useOrders } from "./orders";
import { Icon } from "./symbols";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (paise: number) => currency.format(paise / 100);
const secondsLeft = (expiresAt: string) => Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));

async function send(viewKey: string, path: "preview" | "place", body: object, signal: AbortSignal) {
  const response = await fetch("/api/orders/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Twiggy-View": viewKey },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    cache: "no-store"
  });
  if (response.status === 401) return null;
  if (response.status >= 500) throw new Error("Uncertain result");
  const result: CheckoutResult = await response.json();
  if (!result.state) throw new Error("Unexpected checkout response");
  return result;
}

type Props = {
  version: number;
  viewKey: string;
  back: () => void;
  close: () => void;
  placed: () => void;
};

export function Checkout({ version, viewKey, back, close, placed }: Props) {
  const orders = useOrders();
  const { expire } = useAccount();
  const [preview, setPreview] = useState<Preview>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [secondId, setSecondId] = useState<string>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [sending, setSending] = useState(false);
  const [expired, setExpired] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const key = useRef("");
  const active = useRef<AbortController | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    send(viewKey, "preview", { cartVersion: version }, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (!result) return expire();
      if (result.state === "rejected") return setError(result.error.reason);
      if (result.state !== "preview") throw new Error();
      key.current = crypto.randomUUID();
      setPreview(result.preview);
      setRemainingSeconds(secondsLeft(result.preview.expiresAt));
    }).catch(() => {
      if (!controller.signal.aborted) setError("Couldn’t load a preview. Go back and try again.");
    });
    return () => controller.abort();
  }, [version, viewKey, expire]);

  useEffect(() => {
    title.current?.focus();
    title.current?.closest("dialog")?.scrollTo(0, 0);
  }, [secondId, receipt, error, uncertain]);

  useEffect(() => {
    if (!preview) return;
    const timer = window.setTimeout(() => setExpired(true), Date.parse(preview.expiresAt) - Date.now());
    return () => window.clearTimeout(timer);
  }, [preview]);

  // Display-only countdown. The expiry itself stays driven by the timer above.
  useEffect(() => {
    if (!preview) return;
    const deadline = Date.parse(preview.expiresAt);
    const ticker = window.setInterval(
      () => setRemainingSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(ticker);
  }, [preview]);

  async function approve() {
    const controller = active.current;
    if (!controller || !preview || sending || error || (secondId && !acknowledged)) return;
    const action: Approval = {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key.current,
      ...(secondId && { secondApprovalId: secondId })
    };
    setSending(true);
    try {
      const result = await send(viewKey, "place", action, controller.signal);
      if (controller.signal.aborted) return;
      if (!result) return expire();
      setUncertain(false);
      if (result.state === "rejected") return setError(result.error.reason);
      if (result.state === "confirm_again") return setSecondId(result.secondApprovalId);
      if (result.state !== "placed") throw new Error();
      setReceipt(result.order);
      placed();
    } catch {
      if (!controller.signal.aborted) setUncertain(true);
    } finally {
      if (!controller.signal.aborted) setSending(false);
    }
  }

  const heading = receipt ? "Order placed" : secondId ? "Confirm again" : "Review your order";
  const timeout = expired && !uncertain && !sending;
  const twoStep = preview?.confirmationsNeeded === 2;
  const countdown = Math.floor(remainingSeconds / 60) + ":" + String(remainingSeconds % 60).padStart(2, "0");
  return <section className="checkout" aria-busy={sending}>
    <div className="cart-top">
      <div><h2 id="cart-title" ref={title} tabIndex={-1}>{heading}</h2>
        <p>{preview?.restaurant.name}</p></div>
      <button type="button" aria-label="Close checkout" disabled={sending} onClick={close}>×</button>
    </div>
    {receipt ? <>
      <div className="checkout-receipt" role="status">
        <span className="receipt-check" aria-hidden="true"><Icon name="check" size={20} /></span>
        <strong>Demo order confirmed</strong>
        <p>{money(receipt.totalPaise)} · {receipt.etaMinutes} min estimated</p>
        <p>{receipt.deliveryAddress} · {receipt.deliveryCity}</p>
        <div className="receipt-id">
          <small>Order ID</small>
          <code>{receipt.id}</code>
        </div>
        <div className="receipt-actions">
          <button className="account-toggle cart-continue" onClick={() => {
            close();
            orders(receipt.id);
          }}>Track order</button>
          <button className="cart-link" onClick={close}>Done</button>
        </div>
      </div>
    </> : <>
      {!preview && !error && <p role="status">Checking items and delivery…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && !error && <>
        <div className="checkout-preview">
          <div className="checkout-preview-head">
            <span>Order preview</span>
            <span className="checkout-countdown" data-low={!expired && remainingSeconds <= 60 ? "" : undefined}
              data-expired={expired ? "" : undefined}>
              <Icon name="clock" size={12} />
              {expired ? "Expired" : "Expires in " + countdown}
            </span>
          </div>
          <ul aria-label="Order items">{preview.items.map(line => <li className="cart-row" key={line.dishId}>
            <strong>{line.quantity} × {line.name}</strong><b>{money(line.linePaise)}</b>
          </li>)}</ul>
          <div className="cart-totals">
            <div className="cart-row"><strong>Total</strong><b>{money(preview.totalPaise)}</b></div>
            <div className="cart-row"><span>Estimated delivery</span><span>{preview.etaMinutes} min</span></div>
            <div className="cart-row"><span>Deliver to</span><span>{preview.deliveryCity}</span></div>
            <p className="cart-address">{preview.deliveryAddress}</p>
          </div>
        </div>
        <p className="checkout-note">Simulation only. No payment or real delivery.</p>
        {twoStep && (
          <ol className="approval-steps" aria-label="Approval steps">
            <li data-state={secondId ? "done" : "active"}>
              <span className="approval-dot" aria-hidden="true" />
              <span>Step 1 of 2: Initial review</span>
            </li>
            <li data-state={secondId ? "active" : "pending"}>
              <span className="approval-dot" aria-hidden="true" />
              <span>Step 2 of 2: Confirm order above ₹2,000</span>
            </li>
          </ol>
        )}
        {twoStep && <div className="checkout-extra">
          {secondId ? <label><input type="checkbox" checked={acknowledged} disabled={sending || uncertain}
            onChange={event => setAcknowledged(event.target.checked)} />
            I confirm the total of {money(preview.totalPaise)} and the delivery address.</label>
            : "Orders above ₹2,000 need two approvals. The first approval won’t place this order."}
        </div>}
        {timeout && <p role="alert">This preview expired. Return to the cart for a fresh one.</p>}
        {uncertain && <p role="alert">The response was lost. Retry this approval to check the result safely.</p>}
        <button className="account-toggle cart-continue" disabled={sending || timeout || (!!secondId && !acknowledged)}
          onClick={approve}>
          {sending ? "Checking approval…" : uncertain ? "Retry same approval" :
            preview.confirmationsNeeded === 2 && !secondId ? "Approve total · 1 of 2" :
              "Place order · " + money(preview.totalPaise)}
        </button>
      </>}
      <button className="cart-link" disabled={sending} onClick={back}>Back to cart</button>
    </>}
  </section>;
}
