"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { CartView } from "../commerce/cart";
import { allergenLabels, dietLabels } from "../commerce/preferences";
import { mergeCartVersion } from "../genie/cart-sync.ts";
import { useAccount } from "./account";
import { OrdersProvider } from "./orders";
import { Checkout } from "./checkout";
import { Icon } from "./symbols";
import "./cart.css";

export type SearchLimits = {
  budgetRupees?: string;
  budgetMode?: string;
  maxMinutes?: number;
  diet?: string;
  allergens: string[];
};

type CartControls = {
  count: number;
  busy: boolean;
  show: () => void;
  add: (dishId: string, filters: SearchLimits) => void;
  cart: CartView | undefined;
  error: string;
  refresh: () => void;
};

const CartContext = createContext<CartControls | null>(null);

export function useCart() {
  const controls = useContext(CartContext);
  if (!controls) throw new Error("Missing cart provider");
  return controls;
}

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (paise: number) => rupees.format(paise / 100);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAccount();
  // Discard old items, errors and in-flight reads on a profile or session change.
  return <OrdersProvider key={JSON.stringify([user?.viewKey, user?.profile])}>
    <CartSession>{children}</CartSession>
  </OrdersProvider>;
}

function CartSession({ children }: { children: ReactNode }) {
  const { user, open, expire } = useAccount();
  const viewKey = user?.viewKey;
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [review, setReview] = useState<number>();
  const [cart, setCart] = useState<CartView>();
  const [busy, setBusy] = useState(!!user);
  const [error, setError] = useState("");
  const cartRef = useRef<CartView | undefined>(undefined);

  const request = useCallback((method = "GET", path = "", body?: object, version?: number, options?: { silent?: boolean }) => {
    if (!viewKey || pending.current) return;
    const silent = options?.silent === true;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    fetch("/api/cart" + path, {
      method, signal, cache: "no-store",
      headers: {
        "X-Twiggy-View": viewKey,
        ...(body && { "Content-Type": "application/json" }),
        ...(version !== undefined && { "If-Match": '"' + version + '"' })
      },
      body: body && JSON.stringify(body)
    }).then(async response => {
      if (signal.aborted) return;
      if (response.status === 401) {
        dialog.current?.close();
        expire();
        return;
      }
      const data = await response.json();
      if (signal.aborted) return;
      if (!data.cart) throw new Error();
      // A poll response that started before a mutation must not overwrite a newer cart.
      const merged = mergeCartVersion(cartRef.current, data.cart as CartView);
      cartRef.current = merged;
      setCart(merged);
      if (!response.ok) setError(data.error?.reason || "We couldn’t verify your cart. Refresh it to check your items.");
      else if (data.error?.reason) setError(data.error.reason);
      else setError("");
    }).catch(() => {
      if (signal.aborted) return;
      if (silent) {
        setError("We couldn’t refresh your cart. Retry to check your items.");
        return;
      }
      // A timed-out mutation may have committed. Read again before another edit.
      cartRef.current = undefined;
      setCart(undefined);
      setError("We couldn’t verify your cart. Refresh it to check your items.");
    }).finally(() => {
      if (!signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    });
  }, [viewKey, expire]);

  useEffect(() => {
    if (!viewKey) return;
    request();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [viewKey, request]);

  // Initial loading is set when the session mounts. Only user actions restart it.
  function interact(method = "GET", path = "", body?: object) {
    if (pending.current) return;
    setBusy(true);
    setError("");
    request(method, path, body, method === "GET" ? undefined : cart?.version);
  }

  function show() {
    if (!user) return open();
    dialog.current?.showModal();
    interact();
  }

  function add(dishId: string, filters: SearchLimits) {
    if (!user) return open();
    if (!cart) return show();
    dialog.current?.showModal();
    interact("POST", "/items", { dishId, ...filters });
  }

  function edit(dishId: string, quantity?: number) {
    if (!cart) return;
    const path = "/items/" + dishId;
    if (quantity === undefined) interact("DELETE", path);
    else interact("PATCH", path, { quantity });
  }

  function close() {
    setReview(undefined);
    dialog.current?.close();
  }

  function refreshCart() {
    cartRef.current = undefined;
    setCart(undefined);
    interact();
  }

  // Silent single-flight refresh used by the live Genie cart panel and focus/poll events.
  const refresh = useCallback(() => {
    if (!viewKey || pending.current) return;
    if (!cartRef.current) setBusy(true);
    setError("");
    request("GET", "", undefined, undefined, { silent: !!cartRef.current });
  }, [viewKey, request]);

  const warning = error || cart?.problem?.reason;
  const usedPercent = cart && cart.budgetPaise > 0
    ? Math.min(100, Math.round((cart.totalPaise / cart.budgetPaise) * 100))
    : 0;
  return <CartContext.Provider value={{ count: cart?.itemCount ?? 0, busy, show, add, cart, error, refresh }}>
    {children}
    <dialog className="cart-drawer" ref={dialog} aria-labelledby="cart-title"
      onCancel={event => {
        if (review === undefined) return;
        event.preventDefault();
        if (!event.currentTarget.querySelector('[aria-busy="true"]')) close();
      }}>
      {review !== undefined && viewKey ? <Checkout viewKey={viewKey} version={review}
        back={() => { setReview(undefined); refreshCart(); }}
        close={close} placed={refreshCart} /> : <>
        <div className="cart-top">
          <div><h2 id="cart-title">Your cart</h2><p>{cart?.restaurant?.name ?? user?.profile.city}</p></div>
          <button type="button" aria-label="Close cart" onClick={close}>×</button>
        </div>
        {busy && (
          <p className="cart-busy" role="status">
            <span className="sr-only">Checking your cart…</span>
            <span className="cart-busy-bar" aria-hidden="true" />
          </p>
        )}
        {warning && <p role="alert">{warning}</p>}
        {!cart && !busy && <button className="cart-link" onClick={() => interact()}>Refresh cart</button>}
        {cart && !cart.items.length && !busy && <div className="cart-empty">
          <Icon name="bowl" size={48} />
          <h3>Your cart is empty</h3>
          <p>Add a dish to see your total and delivery estimate.</p>
        </div>}
        {cart && cart.items.length > 0 && <>
          <ul aria-label="Cart items" aria-busy={busy}>
            {cart.items.map(line => <li key={line.dishId} className="cart-item">
              <div className="cart-row"><strong>{line.name}</strong><b>{money(line.linePaise)}</b></div>
              <small>{money(line.unitPaise)} each</small>
              <div className="cart-row">
                <div className="cart-quantity">
                  <button aria-label={"Decrease " + line.name} disabled={busy || line.quantity === 1}
                    onClick={() => edit(line.dishId, line.quantity - 1)}>−</button>
                  <span>{line.quantity}</span>
                  <button aria-label={"Increase " + line.name} disabled={busy}
                    onClick={() => edit(line.dishId, line.quantity + 1)}>+</button>
                </div>
                <button className="cart-link" disabled={busy} aria-label={"Remove " + line.name}
                  onClick={() => edit(line.dishId)}>Remove</button>
              </div>
            </li>)}
          </ul>
          <div className="cart-totals" aria-live="polite">
            <div className="cart-row"><strong>Subtotal</strong><b>{money(cart.totalPaise)}</b></div>
            <div className="cart-row"><span>Estimated delivery</span>
              <span>{cart.etaMinutes === null ? "Unavailable" : cart.etaMinutes + " min"}</span></div>
          </div>
          <div className="cart-budget">
            <div className="cart-budget-head">
              <span>Subtotal <b>{money(cart.totalPaise)}</b></span>
              <span>Budget <b>{money(cart.budgetPaise)}</b></span>
            </div>
            <div className="cart-budget-track" role="progressbar" aria-label="Budget used"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPercent}
              aria-valuetext={money(cart.totalPaise) + " of " + money(cart.budgetPaise)}>
              <span style={{ width: usedPercent + "%" }} />
            </div>
            <p className="cart-budget-note">{money(cart.remainingPaise)} left · {usedPercent}% of budget</p>
          </div>
          <ul className="cart-limits-chips" aria-label="Active limits">
            <li>{dietLabels[cart.diet]}</li>
            {cart.maxMinutes !== null && <li>{cart.maxMinutes} min max</li>}
            {cart.allergens.length > 0
              ? <li>Excluding {cart.allergens.map(tag => allergenLabels[tag]).join(", ")}</li>
              : <li>No excluded allergens</li>}
          </ul>
          <p className="cart-limits">Extra search limits stay until the cart is empty.</p>
          <button className="account-toggle cart-continue" disabled={busy || !!cart.problem}
            onClick={() => setReview(cart.version)}>Review order</button>
          <button className="cart-link" disabled={busy}
            onClick={() => interact("DELETE")}>Clear cart</button>
        </>}
        <button className="cart-link cart-browse" onClick={close}>Continue browsing</button>
      </>}
    </dialog>
  </CartContext.Provider>;
}
