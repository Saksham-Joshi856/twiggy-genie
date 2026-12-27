"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { allergenLabels, destinations, dietLabels, type City } from "../../commerce/preferences";
import type { ApprovalResult } from "../../commerce/approvals";
import {
  CART_POLL_INTERVAL_MS,
  MAX_CHAT_MESSAGE_CHARS,
  applyChatEvent,
  beginCancellation,
  beginCancellationApprove,
  beginTurn,
  canSubmitChat,
  dismissCancellation,
  failTurn,
  finishStream,
  initialGenieState,
  resetConversation,
  safeTurnReply,
  setApprovalNetworkError,
  setApprovalPending,
  setApprovalResult,
  setCancellationNetworkError,
  setCancellationResult,
  type ChatTurn,
  type GenieState,
  type ToolActivity
} from "../../genie/conversation";
import {
  approvalRequestBody,
  approvalViewState,
  cancellationApprovalReference,
  cancellationApprovalRequestBody,
  cancellationRequestBody,
  cancellationViewState,
  type ApprovalAction,
  type CancellationUiState
} from "../../genie/approvals";
import { createCartPoller } from "../../genie/cart-sync";
import { postApprovalAction, streamChatMessage } from "../../genie/client";
import {
  allergenText,
  constraintChips,
  formatIstDateTime,
  kindLabel,
  money,
  previewFacts,
  redactForDisplay,
  rupees,
  stageLabel,
  statusLabel,
  toolTitle,
  type EffectiveConstraints
} from "../../genie/display";
import { conversationConstraintChips, currentOrderSummary, latestTurnConstraints, toolStepLabel } from "../../genie/view";
import { illustration } from "../catalogue-view";
import { useAccount } from "../account";
import { usePromptDraft } from "../prompt-provider";
import { useCart } from "../cart";
import { useOrders } from "../orders";
import { Icon } from "../symbols";
import "./genie.css";

const STARTERS = [
  "Find spicy vegetarian food under ₹300.",
  "Show Jain food without allergens such as peanuts.",
  "Find lunch for two within 30 minutes."
];

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "turn-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

function safeText(value: string): string {
  return redactForDisplay(value);
}

export function GenieChat() {
  const { user, ready } = useAccount();
  return <GenieSession key={user?.viewKey ?? "guest"} ready={ready} />;
}

function GenieSession({ ready }: { ready: boolean }) {
  const { user, expired, expire, open, city, changeCity } = useAccount();
  const cart = useCart();
  const orders = useOrders();
  const [state, setState] = useState<GenieState>(() => initialGenieState());
  const [input, setInput] = useState("");
  const [cartOpen, setCartOpen] = useState(true);
  const [prefsOpen, setPrefsOpen] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const programmaticScroll = useRef(false);
  const approvalLock = useRef<Set<string>>(new Set());
  const cancelLock = useRef(false);
  const cartRefreshRef = useRef(cart.refresh);
  useEffect(() => {
    cartRefreshRef.current = cart.refresh;
  }, [cart.refresh]);

  // Panels collapse by default at narrower widths and reopen when space returns.
  useEffect(() => {
    const prefsQuery = window.matchMedia("(max-width: 1119px)");
    const cartQuery = window.matchMedia("(max-width: 900px)");
    const sync = () => {
      setPrefsOpen(!prefsQuery.matches);
      setCartOpen(!cartQuery.matches);
    };
    sync();
    prefsQuery.addEventListener("change", sync);
    cartQuery.addEventListener("change", sync);
    return () => {
      prefsQuery.removeEventListener("change", sync);
      cartQuery.removeEventListener("change", sync);
    };
  }, []);

  const streaming = state.turns.at(-1)?.status === "streaming";
  const signedIn = !!user && !expired;
  const draft = usePromptDraft();
  const viewKey = user?.viewKey;

  // Wait for this route's session check. A draft only fills the editable composer.
  useEffect(() => {
    if (!ready) return;
    const frame = requestAnimationFrame(() => {
      const text = draft.consume(viewKey);
      if (!text) return;
      setInput(text);
      composerRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, viewKey, draft]);

  // Abort an in-flight chat stream when navigating away or changing accounts.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  // Live shared cart: poll with a single-flight, version-guarded refresh.
  useEffect(() => {
    if (!signedIn) return;
    const poller = createCartPoller({
      refresh: () => cartRefreshRef.current(),
      intervalMs: CART_POLL_INTERVAL_MS
    });
    poller.start();
    const onFocus = () => poller.refreshNow();
    const onVisibility = () => {
      if (document.visibilityState === "visible") poller.refreshNow();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      poller.stop();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [signedIn]);

  async function sendText(raw: string) {
    const text = raw.trim();
    if (abortRef.current || !canSubmitChat({ signedIn, expired, streaming, text })) return;
          const turnId = newId();
    const conversationId = state.conversationId;
    stickToBottom.current = true;
    setState(prev => beginTurn(prev, text, turnId));
    setInput("");
    composerRef.current?.focus();
    const controller = new AbortController();
    abortRef.current = controller;
    let cartMayHaveChanged = false;
    try {
      const outcome = await streamChatMessage({
        message: text,
        viewKey,
        conversationId,
        signal: controller.signal,
        onEvent: event => {
          if (
            event.type === "cart_updated" || event.type === "preview_ready" ||
            event.type === "done" || event.type === "error" ||
            (event.type === "tool_completed" && (event.tool === "add_to_cart" || event.tool === "view_cart")) ||
            (event.type === "tool_failed" && event.tool === "add_to_cart")
          ) {
            cartMayHaveChanged = true;
            cartRefreshRef.current();
          }
          setState(prev => applyChatEvent(prev, event));
        }
      });
      if (controller.signal.aborted || outcome.kind === "aborted") {
        setState(prev => finishStream(prev, turnId, "aborted"));
        cartRefreshRef.current();
      } else if (outcome.kind === "done") {
        setState(prev => finishStream(prev, turnId, "ended"));
        cartRefreshRef.current();
      } else if (outcome.kind === "error-event") {
        setState(prev => failTurn(prev, turnId, outcome.error.code, outcome.error.message));
        cartRefreshRef.current();
      } else if (outcome.kind === "http-error") {
        if (outcome.error.status === 401) expire();
        setState(prev => failTurn(prev, turnId, outcome.error.code, outcome.error.message));
      } else if (outcome.kind === "incomplete") {
        setState(prev => finishStream(prev, turnId, "ended"));
      } else if (outcome.kind === "malformed") {
        setState(prev => failTurn(prev, turnId, "STREAM_MALFORMED", outcome.message));
        cartRefreshRef.current();
      }
    } catch {
      setState(prev => failTurn(
        prev, turnId, "CHAT_FAILED",
        "Genie could not complete this reply. Nothing was retried automatically."
      ));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (cartMayHaveChanged) cartRefreshRef.current();
    }
  }

  function stopStream() {
    abortRef.current?.abort();
  }

  function newConversation() {
    if (streaming) return;
    abortRef.current?.abort();
    abortRef.current = null;
    approvalLock.current.clear();
    cancelLock.current = false;
    setState(resetConversation());
    setInput("");
    composerRef.current?.focus();
  }

  // Starter prompts fill the composer for review; the user still sends explicitly.
  function useStarter(prompt: string) {
    if (streaming || !signedIn) return;
    setInput(prompt);
    composerRef.current?.focus();
  }

  // A failed turn can be edited and sent again; nothing is resent automatically.
  function reusePrompt(text: string) {
    if (streaming || !signedIn) return;
    setInput(text);
    composerRef.current?.focus();
  }

  async function approve(turnId: string, action: ApprovalAction) {
    const turn = state.turns.find(item => item.id === turnId);
    if (!turn || turn.approval.pending || approvalLock.current.has(turnId)) return;
    if (!turn.preview?.readyForApproval) return;
    const previous = turn.approval.result;
    if (action === "second" && previous?.state !== "awaiting_second_approval" && turn.approval.action !== "second") return;
    const reference = previous?.approval?.approvalReference ?? turn.preview.approvalReference ?? null;
    if (!reference) return;
    approvalLock.current.add(turnId);
    setState(prev => setApprovalPending(prev, turnId, action));
    try {
      const outcome = await postApprovalAction({
        path: "/api/chat/approve",
        body: approvalRequestBody(action, reference)
      });
      if (!outcome.ok) {
        if (outcome.status === 401) expire();
        setState(prev => setApprovalNetworkError(prev, turnId, outcome.message));
        cartRefreshRef.current();
      } else {
        if (outcome.status === 401) expire();
        setState(prev => setApprovalResult(prev, turnId, outcome.result));
        cartRefreshRef.current();
      }
    } catch {
      setState(prev => setApprovalNetworkError(
        prev, turnId, "The response was lost. Retry the same approval to check the outcome safely."
      ));
      cartRefreshRef.current();
    } finally {
      approvalLock.current.delete(turnId);
    }
  }

  async function requestCancellation(orderId: string) {
    if (!state.conversationId || cancelLock.current) return;
    cancelLock.current = true;
    setState(prev => beginCancellation(prev, orderId));
    try {
      const body = cancellationRequestBody(state.conversationId, orderId);
      const outcome = await postApprovalAction({ path: "/api/chat/cancel", body });
      if (!outcome.ok) {
        if (outcome.status === 401) expire();
        setState(prev => setCancellationNetworkError(prev, outcome.message));
        cartRefreshRef.current();
      } else {
        setState(prev => setCancellationResult(prev, outcome.result));
        cartRefreshRef.current();
      }
    } catch {
      setState(prev => setCancellationNetworkError(
        prev, "The response was lost. Retry the cancellation request to check the outcome safely."
      ));
    } finally {
      cancelLock.current = false;
    }
  }

  async function approveCancellation() {
    const cancellation = state.cancellation;
    if (!cancellation || cancellation.pending || cancelLock.current) return;
    const reference = cancellationApprovalReference(cancellation.result);
    if (!reference) return;
    cancelLock.current = true;
    setState(prev => beginCancellationApprove(prev));
    try {
      // A cancellation approval is always a single approval: never send confirmSecond.
      const outcome = await postApprovalAction({
        path: "/api/chat/approve",
        body: cancellationApprovalRequestBody(reference)
      });
      if (!outcome.ok) {
        if (outcome.status === 401) expire();
        setState(prev => setCancellationNetworkError(prev, outcome.message));
        cartRefreshRef.current();
      } else {
        setState(prev => setCancellationResult(prev, outcome.result));
        cartRefreshRef.current();
      }
    } catch {
      setState(prev => setCancellationNetworkError(
        prev, "The response was lost. Retry the same cancellation approval to check the outcome safely."
      ));
    } finally {
      cancelLock.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendText(input);
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!event.repeat) void sendText(input);
    }
  }

  const savedProfile = user?.profile ?? null;
  const lastTurn = state.turns.at(-1);
  const canSend = canSubmitChat({ signedIn, expired, streaming, text: input });

  // Keep the newest reply, preview and receipt in view while the user follows along.
  useEffect(() => {
    const element = messagesRef.current;
    if (!element) return;
    if (state.turns.length === 0) {
      element.scrollTop = 0;
      stickToBottom.current = true;
      return;
    }
    if (!stickToBottom.current) return;
    programmaticScroll.current = true;
    element.scrollTop = element.scrollHeight;
    requestAnimationFrame(() => { programmaticScroll.current = false; });
  }, [
    state.turns.length, lastTurn?.status, lastTurn?.draftText, lastTurn?.tools.length,
    lastTurn?.preview, lastTurn?.approval.result, lastTurn?.approval.pending,
    lastTurn?.order, state.cancellation?.result
  ]);

  function onMessagesScroll() {
    if (programmaticScroll.current) return;
    const element = messagesRef.current;
    if (!element) return;
    stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  }
  const activeChips = conversationConstraintChips(state, savedProfile);
  const hasActiveConstraints = latestTurnConstraints(state) !== null;
  const orderSummary = currentOrderSummary(state);

  return (
    <main className="genie-page wrap">
      <header className="genie-hero">
        <div>
          <h1>Plan a meal with <span>Genie.</span></h1>
          <p className="genie-subtitle">
            Ask in your own words. Genie searches real dishes, respects your saved limits and explains every step
            before anything changes.
          </p>
        </div>
        <button type="button" className="button-secondary genie-new" onClick={newConversation}
          disabled={streaming || !signedIn} aria-label="New conversation">
          <Icon name="sparkles" size={16} /> <span className="genie-new-label">New conversation</span>
        </button>
      </header>

      <div className="genie-layout">
        <PreferencesPanel
          open={prefsOpen}
          onToggle={() => setPrefsOpen(value => !value)}
          profile={savedProfile}
          signedIn={signedIn}
          city={city}
          onCity={changeCity}
          onEdit={open}
          chips={activeChips}
          hasConstraints={hasActiveConstraints}
        />

        <section className="genie-chat panel" aria-labelledby="genie-chat-title">
          <div className="genie-chat-head">
            <div>
              <h2 id="genie-chat-title">Genie</h2>
              <p>{state.conversationId ? "Continuing this conversation" : "Ask about dishes, your cart or an order"}</p>
            </div>
            <span className="genie-chat-badge"><Icon name="shield" size={14} /> You approve every order</span>
          </div>

          <div className="genie-messages" ref={messagesRef} onScroll={onMessagesScroll}
            role="log" aria-label="Conversation with Genie" aria-live="polite">
            {state.turns.length === 0 ? (
              <Welcome
                signedIn={signedIn}
                streaming={streaming}
                city={city}
                onCity={changeCity}
                onEdit={open}
                onStarter={useStarter}
              />
            ) : state.turns.map(turn => (
              <TurnView
                key={turn.id}
                turn={turn}
                savedProfile={savedProfile}
                onApprove={(turnId, action) => void approve(turnId, action)}
                onFreshPreview={() => void sendText("Prepare a fresh order preview for my cart.")}
                onTrack={orderId => orders(orderId)}
                onOrders={() => orders()}
                onRequestCancel={orderId => void requestCancellation(orderId)}
                onReuse={() => reusePrompt(turn.userText)}
                cancellationPending={!!state.cancellation?.pending}
                canCancel={!!state.conversationId}
              />
            ))}
          </div>

          {state.cancellation && (
            <CancellationPanel
              cancellation={state.cancellation}
              onApprove={() => void approveCancellation()}
              onRetryRequest={() => void requestCancellation(state.cancellation!.orderId)}
              onDismiss={() => setState(prev => dismissCancellation(prev))}
            />
          )}

          {!ready ? (
            <p className="genie-composer-note" role="status">Checking your session…</p>
          ) : !signedIn ? (
            <div className="genie-signin" role="note">
              <p>{expired ? "Your session changed. Sign in again to chat with Genie." : "Sign in to chat with Genie and use your saved food preferences."}</p>
              <button type="button" className="genie-send" onClick={open}>Sign in</button>
            </div>
          ) : (
            <form className="genie-composer" onSubmit={submit}>
              <div className="genie-composer-box">
                <label htmlFor="genie-message" className="sr-only">Message Genie</label>
                <textarea
                  id="genie-message"
                  name="message"
                  ref={composerRef}
                  rows={2}
                  maxLength={MAX_CHAT_MESSAGE_CHARS}
                  value={input}
                  placeholder="Ask Genie for dishes, a cart update or an order preview…"
                  aria-describedby="genie-hint"
                  onChange={event => setInput(event.target.value)}
                  onKeyDown={onComposerKeyDown}
                />
                <div className="genie-composer-row">
                  <span id="genie-hint" className="genie-hint">
                    Enter to send · Shift+Enter for a new line
                  </span>
                  {streaming ? (
                    <button type="button" className="genie-stop" onClick={stopStream} aria-label="Stop response">
                      <span className="genie-stop-icon" aria-hidden="true" /> Stop
                    </button>
                  ) : (
                    <button type="submit" className="genie-send" disabled={!canSend}>
                      Send <Icon name="arrow" size={16} />
                    </button>
                  )}
                </div>
              </div>
              {lastTurn?.status === "stopped" && (
                <p className="genie-note" role="status">Stopped. Partial text stays above; nothing was retried automatically.</p>
              )}
            </form>
          )}
        </section>

        <aside className="genie-cart panel" aria-labelledby="genie-cart-title">
          <div className="genie-cart-head">
            <div>
              <h2 id="genie-cart-title">Shared cart</h2>
              <p>{cart.cart?.restaurant?.name ?? (signedIn ? "Same cart as the rest of Twiggy Genie" : "Sign in to see your cart")}</p>
            </div>
            <button type="button" className="genie-panel-toggle" aria-expanded={cartOpen}
              aria-controls="genie-live-cart" aria-label={cartOpen ? "Hide shared cart" : "Show shared cart"}
              onClick={() => setCartOpen(open => !open)}>
              {cartOpen ? "Hide" : "Show"}
            </button>
          </div>
          <div id="genie-live-cart" className="genie-cart-body" hidden={!cartOpen}>
            {!signedIn ? (
              <p className="genie-muted">Your shared cart appears here after you sign in.</p>
            ) : (
              <>
                {orderSummary && <OrderPreviewSummary summary={orderSummary} />}
                {cart.error && <p role="alert">{safeText(cart.error)}</p>}
                {cart.cart?.problem?.reason && <p role="alert">{safeText(cart.cart.problem.reason)}</p>}
                {!cart.cart && cart.busy && <p role="status">Checking your cart…</p>}
                {!cart.cart && !cart.busy && (
                  <button type="button" className="cart-link" onClick={() => cart.refresh()}>Refresh cart</button>
                )}
                {cart.cart && cart.cart.items.length === 0 && (
                  <div className="genie-cart-empty">
                    <Icon name="cart" size={28} />
                    <p>Your shared cart is empty. Ask Genie to add a dish, or use the menu.</p>
                  </div>
                )}
                {cart.cart && cart.cart.items.length > 0 && (
                  <>
                    <ul className="genie-cart-items" aria-label="Live cart items" aria-busy={cart.busy}>
                      {cart.cart.items.map(line => (
                        <li key={line.dishId}>
                          <div className="cart-row">
                            <strong><span className="genie-qty">{line.quantity}×</span> {safeText(line.name)}</strong>
                            <b>{money(line.linePaise)}</b>
                          </div>
                          <small>{money(line.unitPaise)} each</small>
                        </li>
                      ))}
                    </ul>
                    <div className="cart-totals" aria-live="polite">
                      <div className="cart-row"><strong>Subtotal</strong><b>{money(cart.cart.totalPaise)}</b></div>
                      <div className="cart-row"><span>Budget left</span><span>{money(cart.cart.remainingPaise)}</span></div>
                      <div className="cart-row">
                        <span>Estimated delivery</span>
                        <span>{cart.cart.etaMinutes === null ? "Unavailable" : cart.cart.etaMinutes + " min"}</span>
                      </div>
                    </div>
                    <ul className="cart-limits-chips genie-cart-limits" aria-label="Cart limits">
                      <li>{dietLabels[cart.cart.diet]}</li>
                      <li>Up to {money(cart.cart.budgetPaise)}</li>
                      {cart.cart.maxMinutes !== null && <li>{cart.cart.maxMinutes} min max</li>}
                      {cart.cart.allergens.length > 0 && (
                        <li>Excluding {cart.cart.allergens.map(tag => allergenLabels[tag] ?? tag).join(", ")}</li>
                      )}
                    </ul>
                  </>
                )}
                <div className="genie-cart-actions">
                  <button type="button" className="account-toggle cart-continue" onClick={cart.show} disabled={!signedIn}>
                    Open cart &amp; checkout
                  </button>
                  <button type="button" className="cart-link" onClick={() => cart.refresh()} disabled={cart.busy}>
                    Refresh cart
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

function Welcome({
  signedIn, streaming, city, onCity, onEdit, onStarter
}: {
  signedIn: boolean;
  streaming: boolean;
  city: City;
  onCity: (city: City) => void;
  onEdit: () => void;
  onStarter: (prompt: string) => void;
}) {
  return (
    <div className="genie-welcome">
      <div className="genie-welcome-art" aria-hidden="true">
        <span className="genie-welcome-halo" />
        <Image src="/images/genie/genie-hero.webp" alt="" width={1225} height={1284}
          sizes="(max-width: 640px) 150px, 190px" priority />
      </div>
      <p className="genie-welcome-eyebrow"><Icon name="sparkles" size={14} /> Meet Genie</p>
      <h2 className="genie-welcome-title">What are you craving today?</h2>
      <p className="genie-welcome-sub">
        Describe a dish, a diet, a budget or a delivery time. Genie checks the real catalogue and your
        saved limits before anything changes.
      </p>
      <ul className="genie-starters" aria-label="Starter prompts">
        {STARTERS.map((prompt, index) => (
          <li key={prompt}>
            <button type="button" disabled={!signedIn || streaming} onClick={() => onStarter(prompt)}>
              <span className="genie-starter-icon" aria-hidden="true">
                <Icon name={index === 1 ? "leaf" : index === 2 ? "clock" : "pepper"} size={17} />
              </span>
              <span>{prompt}</span>
              <Icon name="arrow" size={15} />
            </button>
          </li>
        ))}
      </ul>
      <p className="genie-starter-hint">Choose a prompt to edit it in the box, then press Send.</p>
      <div className="genie-welcome-actions" aria-label="City and preferences">
        {signedIn ? (
          <>
            <span className="genie-city-chip"><Icon name="pin" size={15} /> {city}</span>
            <button type="button" className="genie-quick-btn" onClick={onEdit}>
              <Icon name="sliders" size={15} /> Edit preferences
            </button>
          </>
        ) : (
          <>
            <label className="genie-city-select">
              <Icon name="pin" size={15} />
              <span className="sr-only">Delivery city</span>
              <select aria-label="Delivery city" value={city} onChange={event => onCity(event.target.value as City)}>
                {Object.keys(destinations).map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <button type="button" className="genie-quick-btn" onClick={onEdit}>
              <Icon name="user" size={15} /> Sign in to set preferences
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function PreferencesPanel({
  open, onToggle, profile, signedIn, city, onCity, onEdit, chips, hasConstraints
}: {
  open: boolean;
  onToggle: () => void;
  profile: {
    city: string;
    diet: string;
    allergens: string[];
    budgetPaise: number;
    maxDeliveryMinutes: number | null;
  } | null;
  signedIn: boolean;
  city: City;
  onCity: (city: City) => void;
  onEdit: () => void;
  chips: ReturnType<typeof constraintChips>;
  hasConstraints: boolean;
}) {
  return (
    <section className="genie-prefs panel" aria-labelledby="genie-prefs-title">
      <div className="genie-prefs-head">
        <div>
          <h2 id="genie-prefs-title">Preferences</h2>
          <p>{signedIn ? "Saved limits always apply" : "Sign in to save your limits"}</p>
        </div>
        <button type="button" className="genie-panel-toggle" aria-expanded={open}
          aria-controls="genie-prefs-body" aria-label={open ? "Hide preferences" : "Show preferences"}
          onClick={onToggle}>
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div id="genie-prefs-body" className="genie-prefs-body" hidden={!open}>
        <div className="genie-pref-group">
          <p className="genie-pref-label">Saved profile</p>
          {signedIn ? (
            <>
              <ul className="genie-pref-chips" aria-label="Saved food profile">
                <li className="genie-chip genie-chip-city"><Icon name="pin" size={12} /> {profile?.city ?? city}</li>
                {profile && (
                  <>
                    <li className="genie-chip">{dietLabels[profile.diet as keyof typeof dietLabels] ?? profile.diet}</li>
                    <li className="genie-chip">Up to {money(profile.budgetPaise)}</li>
                    <li className="genie-chip">
                      {(profile.maxDeliveryMinutes ?? defaultLabel) + (profile.maxDeliveryMinutes ? " min max" : " limit")}
                    </li>
                    <li className="genie-chip genie-chip-soft">
                      {profile.allergens.length
                        ? "Avoid " + profile.allergens.map(tag => allergenLabels[tag as keyof typeof allergenLabels] ?? tag).join(", ")
                        : "No allergen tags"}
                    </li>
                  </>
                )}
              </ul>
              <button type="button" className="genie-quick-btn genie-pref-edit" onClick={onEdit}>
                <Icon name="sliders" size={14} /> Edit saved preferences
              </button>
            </>
          ) : (
            <>
              <label className="genie-city-select genie-pref-city">
                <Icon name="pin" size={15} />
                <span className="sr-only">Delivery city</span>
                <select aria-label="Delivery city" value={city} onChange={event => onCity(event.target.value as City)}>
                  {Object.keys(destinations).map(name => <option key={name}>{name}</option>)}
                </select>
              </label>
              <p className="genie-muted">Diet, budget, delivery time and allergen limits are saved after you sign in.</p>
              <button type="button" className="genie-quick-btn genie-pref-edit" onClick={onEdit}>
                <Icon name="user" size={14} /> Sign in to set preferences
              </button>
            </>
          )}
        </div>
        <div className="genie-pref-group">
          <p className="genie-pref-label">This conversation</p>
          {hasConstraints && chips.length > 0 ? (
            <ul className="genie-pref-chips genie-pref-active" aria-label="Active conversation constraints">
              {chips.map(chip => (
                <li key={chip.key} className="genie-pref-chip-item">
                  <span className={"genie-chip" + (chip.source === "This chat" ? " genie-chip-chat" : "")}>
                    {safeText(chip.label)}
                  </span>
                  <small>{chip.source === "This chat" ? "From chat" : "Saved"}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="genie-muted">Limits Genie applies to this chat will appear here. Chat limits never change your saved profile.</p>
          )}
        </div>
      </div>
    </section>
  );
}

const defaultLabel = "Default";

function OrderPreviewSummary({ summary }: { summary: NonNullable<ReturnType<typeof currentOrderSummary>> }) {
  return (
    <section className={"genie-order-summary " + summary.kind} aria-label="Current order summary">
      <div className="genie-order-summary-head">
        <span>{summary.kind === "preview" ? "Current preview" : summary.kind === "placed" ? "Placed order" : "Order status"}</span>
        <span className="genie-order-status">{safeText(summary.status)}</span>
      </div>
      <div className="cart-row">
        <strong>{safeText(summary.restaurant || "Your order")}</strong>
        <b>{rupees(summary.totalRupees)}</b>
      </div>
      <div className="genie-order-summary-meta">
        <span><Icon name="clock" size={12} /> {summary.etaMinutes} min estimated</span>
        {summary.approvalsNeeded === 2 && <span>2 approvals needed</span>}
      </div>
      <p className="genie-order-summary-note">
        {summary.kind === "preview"
          ? "Review and approve in the conversation. This panel never places an order."
          : summary.kind === "placed"
            ? "Confirmed. Track the order from the receipt or Orders."
            : "Status is reported by the server."}
      </p>
    </section>
  );
}

function TurnView({
  turn, savedProfile, onApprove, onFreshPreview, onTrack, onOrders, onRequestCancel, onReuse, cancellationPending, canCancel
}: {
  turn: ChatTurn;
  savedProfile: Parameters<typeof constraintChips>[1] | null;
  onApprove: (turnId: string, action: ApprovalAction) => void;
  onFreshPreview: () => void;
  onTrack: (orderId: string) => void;
  onOrders: () => void;
  onRequestCancel: (orderId: string) => void;
  onReuse: () => void;
  cancellationPending: boolean;
  canCancel: boolean;
}) {
  const text = safeTurnReply(turn);
  const view = turn.preview ? approvalViewState(turn.preview, turn.approval) : null;
  const recommendationTools = turn.tools.filter(tool => tool.recommendations.length > 0);
  const streaming = turn.status === "streaming";
  return (
    <article className="genie-turn" aria-label="Conversation turn">
      <div className="genie-user-message">
        <span className="genie-speaker">You</span>
        <p>{turn.userText}</p>
      </div>

      <div className="genie-assistant-message">
        <div className="genie-assistant-head">
          <span className="genie-avatar" aria-hidden="true">
            <Image src="/images/genie/genie-hero.webp" alt="" width={30} height={30} />
          </span>
          <span className="genie-speaker">Genie</span>
          {streaming && <span className="genie-live" role="status">Replying…</span>}
        </div>

        <div className="genie-assistant-body">
          {turn.tools.length > 0 && <ToolActivityList tools={turn.tools} />}

          {recommendationTools.map(tool => (
            <RecommendationList key={tool.key} tool={tool} />
          ))}

          {text && <p className={"genie-reply" + (streaming ? " is-streaming" : "")}>{text}</p>}
          {!text && streaming && (
            <div className="genie-working" role="status">
              <span className="sr-only">Genie is working on your request…</span>
              <span className="genie-skeleton" aria-hidden="true"><span /><span /><span /></span>
              <span className="genie-working-label" aria-hidden="true">
                {turn.tools.some(tool => tool.status === "pending") ? "Running a step" : "Working on your request"}
              </span>
            </div>
          )}
          {turn.clarification && turn.clarification !== turn.finalReply && (
            <p className="genie-clarification">{safeText(turn.clarification)}</p>
          )}

          {turn.constraints && (
            <ConstraintList constraints={turn.constraints} savedProfile={savedProfile ?? null} />
          )}

          {turn.preview && view && (
            <PreviewCard
              turn={turn}
              view={view}
              onApprove={onApprove}
              onFreshPreview={onFreshPreview}
              onTrack={onTrack}
              onOrders={onOrders}
            />
          )}

          {turn.order && (
            <TrackedOrderCard
              order={turn.order}
              onTrack={onTrack}
              onOrders={onOrders}
              onRequestCancel={onRequestCancel}
              cancellationPending={cancellationPending}
              canRequestCancel={canCancel && turn.order.canCancel}
            />
          )}

          {turn.status === "failed" && turn.error && (
            <div className="genie-error" role="alert">
              <p>{safeText(turn.error.message)}</p>
              <button type="button" className="genie-retry-btn" onClick={onReuse}>
                Edit prompt and try again
              </button>
            </div>
          )}
          {turn.status === "stopped" && (
            <div className="genie-stopped" role="status">
              <p>Stopped before completion. Nothing was retried automatically.</p>
              <button type="button" className="genie-retry-btn" onClick={onReuse}>Edit prompt</button>
            </div>
          )}
          {turn.status === "complete" && !text && !turn.preview && turn.tools.length === 0 && (
            <p className="genie-muted">Genie finished without a text reply.</p>
          )}
        </div>
      </div>
    </article>
  );
}

const toolStatusWord = { pending: "Running", completed: "Completed", failed: "Failed" };

/** Compact, honest header badge: the filters Genie actually sent, else the tool's own summary. */
function stepBadge(tool: ToolActivity) {
  const value = (key: string) => tool.args.find(arg => arg.key === key)?.value;
  const parts: string[] = [];
  const city = value("city");
  const budget = value("budgetRupees");
  const minutes = value("maxMinutes");
  if (city) parts.push(city);
  if (budget) {
    const mode = value("budgetMode");
    parts.push((mode === "under" ? "under ₹" : mode === "upTo" ? "up to ₹" : "₹") + budget);
  }
  if (minutes) parts.push("≤" + minutes + " min");
  if (parts.length === 0 && tool.summary) parts.push(tool.summary);
  return parts.slice(0, 3).join(" • ");
}

function ToolActivityList({ tools }: { tools: ToolActivity[] }) {
  return (
    <section className="genie-tools" aria-label="Genie tool activity">
      <h3>Genie’s steps</h3>
      <ul>
        {tools.map(tool => (
          <li key={tool.key} className={"genie-tool " + tool.status} data-status={tool.status}>
            <details className="genie-step">
              <summary className="genie-step-head">
                <span className="genie-step-state" aria-hidden="true">
                  {tool.status === "pending"
                    ? <span className="genie-spinner" />
                    : tool.status === "completed" ? <Icon name="check" size={13} /> : "!"}
                </span>
                <span className="genie-step-title">{toolStepLabel(tool.tool, tool.status)}</span>
                <span className="genie-step-badge">{safeText(stepBadge(tool))}</span>
                <span className="genie-step-chevron" aria-hidden="true"><Icon name="down" size={14} /></span>
                <span className="sr-only">{toolStatusWord[tool.status]}</span>
              </summary>
              <div className="genie-step-body">
                {tool.summary && <p className="genie-tool-summary">{safeText(tool.summary)}</p>}
                {tool.args.length > 0 && (
                  <dl className="genie-tool-args">
                    {tool.args.map(arg => (
                      <div key={arg.key}><dt>{arg.key}</dt><dd>{safeText(arg.value)}</dd></div>
                    ))}
                  </dl>
                )}
                {tool.callId && <small className="genie-tool-code">Call ID: <code>{safeText(tool.callId)}</code></small>}
                {tool.code && <small className="genie-tool-code">Error code: {safeText(tool.code)}</small>}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecommendationList({ tool }: { tool: ToolActivity }) {
  return (
    <section className="genie-recommendations" aria-label={"Dishes from " + toolTitle(tool.tool)}>
      <h3>Dishes Genie found</h3>
      <ul>
        {tool.recommendations.map((dish, index) => {
          const art = illustration(dish.name, Number(dish.dishId.slice(-1)));
          return (
            <li key={dish.dishId + "-" + index} className="genie-dish">
              <span className={"genie-dish-art" + (art ? " has-photo " + art : " no-photo")} aria-hidden="true">
                {!art && <Icon name="bowl" size={22} />}
              </span>
              <div className="genie-dish-body">
                <div className="genie-dish-top">
                  <p className="genie-dish-name">{safeText(dish.name)}</p>
                  <strong className="genie-dish-price">{rupees(dish.priceRupees)}</strong>
                </div>
                <p className="genie-dish-line">
                  <Icon name="store" size={12} /> {safeText(dish.restaurantName)}
                </p>
                <ul className="genie-dish-tags">
                  <li className={"genie-diet-tag " + dish.kind}>
                    <span className={"diet " + dish.kind} aria-hidden="true" />{kindLabel(dish.kind)}
                  </li>
                  {dish.jainFriendly && <li className="is-jain">Jain-friendly</li>}
                  <li className={dish.declaredAllergens.length > 0 ? "is-declared" : undefined}>
                    {dish.declaredAllergens.length > 0
                      ? "Declared: " + allergenText(dish.declaredAllergens)
                      : "No declared allergens"}
                  </li>
                </ul>
                <div className="genie-dish-meta">
                  <span className="genie-dish-eta"><Icon name="clock" size={12} />{dish.etaMinutes} min</span>
                  <span className="spice-meter" role="img" aria-label={"Spice " + dish.spiceLevel + " of 5"}>
                    {[1, 2, 3, 4, 5].map(level => (
                      <span key={level} className={level <= dish.spiceLevel ? "on" : undefined} />
                    ))}
                  </span>
                  {dish.quantity > 1 && (
                    <span className="genie-dish-qty">× {dish.quantity}{dish.totalRupees ? " = " + rupees(dish.totalRupees) : ""}</span>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="genie-muted">Ask Genie directly to add a dish, so the shared cart checks still apply.</p>
    </section>
  );
}

function ConstraintList({ constraints, savedProfile }: {
  constraints: EffectiveConstraints;
  savedProfile: Parameters<typeof constraintChips>[1] | null;
}) {
  const chips = constraintChips(constraints, savedProfile);
  if (chips.length === 0) return null;
  return (
    <section className="genie-constraints" aria-label="Effective constraints for this reply">
      <h3>Limits applied to this reply</h3>
      <ul>
        {chips.map(chip => (
          <li key={chip.key}>
            <span className={"genie-chip" + (chip.source === "This chat" ? " genie-chip-chat" : "")}>
              {safeText(chip.label)}
            </span>
            <small>{chip.source === "This chat" ? "From chat" : "Saved"}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PreviewCard({
  turn, view, onApprove, onFreshPreview, onTrack, onOrders
}: {
  turn: ChatTurn;
  view: ReturnType<typeof approvalViewState>;
  onApprove: (turnId: string, action: ApprovalAction) => void;
  onFreshPreview: () => void;
  onTrack: (orderId: string) => void;
  onOrders: () => void;
}) {
  const preview = turn.preview!;
  const result = turn.approval.result;
  const highValue = preview.confirmationsNeeded === 2;
  const placed = view.kind === "placed";
  return (
    <section className="genie-preview" aria-labelledby={"preview-" + turn.id}>
      <div className="genie-preview-head">
        <h3 id={"preview-" + turn.id}>Order preview</h3>
        <span className={"genie-preview-badge" + (highValue ? " is-high" : "")}>
          {highValue ? "2 approvals" : "1 approval"}
        </span>
      </div>
      <p className="genie-preview-restaurant">{safeText(preview.restaurant.name)}</p>
      {preview.items.length > 0 && (
        <ul className="genie-preview-items" aria-label="Preview items">
          {preview.items.map(item => (
            <li key={item.dishId} className="cart-row">
              <span><span className="genie-qty">{item.quantity}×</span> {safeText(item.name)}</span>
              <b>{rupees(item.lineRupees)}</b>
            </li>
          ))}
        </ul>
      )}
      <div className="cart-totals">
        <div className="cart-row genie-preview-total"><strong>Total</strong><b>{rupees(preview.totalRupees)}</b></div>
        <div className="cart-row"><span>Estimated delivery</span><span>{preview.etaMinutes} min</span></div>
        <div className="cart-row"><span>Approvals needed</span><span>{highValue ? "2 (separate confirmations)" : "1"}</span></div>
        {previewFacts({
          etaMinutes: preview.etaMinutes,
          confirmationsNeeded: preview.confirmationsNeeded,
          expiresAt: preview.expiresAt,
          approvalStage: preview.approvalStage,
          readyForApproval: preview.readyForApproval,
          problem: preview.problem,
          approvalReference: preview.approvalReference
        }).slice(2).map(fact => (
          <div className="cart-row" key={fact.label}><span>{fact.label}</span><span>{fact.value}</span></div>
        ))}
      </div>

      {highValue && (
        <p className="genie-warning">
          This order is above ₹2,000. It needs two separate approvals; the first approval will not place the order.
        </p>
      )}

      {!preview.readyForApproval && (
        <p role="alert">{safeText(preview.problem?.reason ?? "This preview is not ready for approval. No order has been placed.")}</p>
      )}

      {!placed && (
        <p className="genie-no-order"><Icon name="shield" size={13} /> No order has been placed yet.</p>
      )}

      {view.kind === "ready" && (
        <button type="button" className="genie-approve-btn"
          onClick={() => onApprove(turn.id, "approve")}>
          {view.highValue ? "Approve total · 1 of 2" : "Approve order · " + rupees(preview.totalRupees)}
        </button>
      )}
      {view.kind === "pending" && (
        <button type="button" className="genie-approve-btn" disabled>
          {view.action === "second" ? "Checking second approval…" : "Checking approval…"}
        </button>
      )}
      {view.kind === "second" && (
        <div className="genie-second" aria-label="Second approval required">
          <strong>Second approval required</strong>
          <p>First approval received. The order is still not placed. Confirm again for {rupees(preview.totalRupees)}.</p>
          {view.message && <p role="alert">{safeText(view.message)}</p>}
          <button type="button" className="genie-approve-btn is-danger"
            onClick={() => onApprove(turn.id, "second")}>
            Confirm second approval · place order
          </button>
        </div>
      )}
      {view.kind === "uncertain" && (
        <div className="genie-uncertain" role="alert">
          <p>{safeText(view.message || "The result is uncertain. Retry this same approval to check the outcome safely.")}</p>
          <button type="button" className="genie-approve-btn"
            onClick={() => onApprove(turn.id, view.action)}>
            {view.action === "second" ? "Retry second approval" : "Retry same approval"}
          </button>
        </div>
      )}
      {(view.kind === "expired" || view.kind === "stale") && (
        <div className="genie-blocked" role="alert">
          <p>{safeText(view.message)}</p>
          <button type="button" className="genie-approve-btn" onClick={onFreshPreview}>
            Ask Genie for a fresh preview
          </button>
        </div>
      )}
      {view.kind === "error" && (
        <div className="genie-error" role="alert">
          <p>{safeText(view.message)}</p>
          {view.action && (
            <button type="button" className="genie-retry-btn" onClick={() => onApprove(turn.id, view.action!)}>
              Retry same approval
            </button>
          )}
        </div>
      )}
      {view.kind === "unavailable" && <p role="alert">{safeText(view.message)}</p>}

      {placed && result?.order && (
        <ReceiptCard
          preview={preview}
          order={result.order}
          trackedOrder={result.trackedOrder}
          onTrack={onTrack}
          onOrders={onOrders}
        />
      )}
    </section>
  );
}

function ReceiptCard({
  preview, order, trackedOrder, onTrack, onOrders
}: {
  preview: ChatTurn["preview"];
  order: NonNullable<ApprovalResult["order"]>;
  trackedOrder: ApprovalResult["trackedOrder"];
  onTrack: (orderId: string) => void;
  onOrders: () => void;
}) {
  const items = trackedOrder?.items ?? preview?.items ?? [];
  const restaurant = trackedOrder?.restaurant.name ?? preview?.restaurant.name ?? "";
  return (
    <section className="genie-receipt" role="status" aria-label="Order receipt">
      <div className="genie-receipt-head">
        <span className="genie-receipt-check" aria-hidden="true"><Icon name="check" size={16} /></span>
        <div>
          <h4>Order confirmed</h4>
          <p>{safeText(restaurant)}</p>
        </div>
      </div>
      <ul aria-label="Ordered items">
        {items.map(item => (
          <li key={item.dishId} className="cart-row">
            <span><span className="genie-qty">{item.quantity}×</span> {safeText(item.name)}</span>
            <b>{rupees(item.lineRupees)}</b>
          </li>
        ))}
      </ul>
      <div className="cart-row"><span>Total</span><b>{rupees(order.totalRupees)}</b></div>
      <div className="cart-row"><span>Status</span><strong>{statusLabel(order.status)}</strong></div>
      <div className="cart-row"><span>Estimated delivery</span><span>{order.etaMinutes} min</span></div>
      <p className="genie-receipt-id">Order ID: <code>{order.orderId}</code></p>
      <p className="genie-muted">Placed at {formatIstDateTime(order.placedAt)} · Simulated demo order</p>
      {trackedOrder && <Timeline timeline={trackedOrder.timeline} current={trackedOrder.status} />}
      <div className="genie-receipt-actions">
        <button type="button" className="genie-approve-btn is-compact" onClick={() => onTrack(order.orderId)}>Track order</button>
        <button type="button" className="cart-link" onClick={onOrders}>Order history</button>
      </div>
    </section>
  );
}

function TrackedOrderCard({
  order, onTrack, onOrders, onRequestCancel, cancellationPending, canRequestCancel
}: {
  order: NonNullable<ChatTurn["order"]>;
  onTrack: (orderId: string) => void;
  onOrders: () => void;
  onRequestCancel: (orderId: string) => void;
  cancellationPending: boolean;
  canRequestCancel: boolean;
}) {
  return (
    <section className="genie-tracked" aria-label="Order status">
      <div className="genie-preview-head">
        <h3>Order status</h3>
        <span className="genie-order-status">{statusLabel(order.status)}</span>
      </div>
      <p className="genie-preview-restaurant">{safeText(order.restaurant.name)}</p>
      <ul aria-label="Ordered items">
        {order.items.map(item => (
          <li key={item.dishId} className="cart-row">
            <span><span className="genie-qty">{item.quantity}×</span> {safeText(item.name)}</span>
            <b>{rupees(item.lineRupees)}</b>
          </li>
        ))}
      </ul>
      <div className="cart-row"><span>Total</span><b>{rupees(order.totalRupees)}</b></div>
      <div className="cart-row"><span>Estimated delivery</span><span>{order.etaMinutes} min</span></div>
      <p className="genie-receipt-id">Order ID: <code>{order.orderId}</code></p>
      <Timeline timeline={order.timeline} current={order.status} />
      <div className="genie-receipt-actions">
        <button type="button" className="genie-approve-btn is-compact" onClick={() => onTrack(order.orderId)}>Track order</button>
        <button type="button" className="cart-link" onClick={onOrders}>Order history</button>
        {canRequestCancel && (
          <button type="button" className="cart-link" disabled={cancellationPending}
            onClick={() => onRequestCancel(order.orderId)}>Request cancellation</button>
        )}
      </div>
    </section>
  );
}

function Timeline({ timeline, current }: {
  timeline: readonly { status: string; at: string | null }[];
  current: string;
}) {
  if (timeline.length === 0) return null;
  return (
    <ol className="order-steps genie-timeline" aria-label="Delivery progress">
      {timeline.map(step => (
        <li key={step.status} data-reached={!!step.at} data-status={step.status}
          aria-current={step.status === current ? "step" : undefined}>
          <span>{statusLabel(step.status)}</span>
          {step.at && <time dateTime={step.at}>{formatIstDateTime(step.at)}</time>}
        </li>
      ))}
    </ol>
  );
}

function CancellationPanel({
  cancellation, onApprove, onRetryRequest, onDismiss
}: {
  cancellation: CancellationUiState;
  onApprove: () => void;
  onRetryRequest: () => void;
  onDismiss: () => void;
}) {
  const view = cancellationViewState(cancellation);
  const panelRef = useRef<HTMLElement>(null);
  // When the confirmation appears, keep its approval button visible in the panel.
  useEffect(() => {
    const element = panelRef.current;
    if (!element) return;
    if (view.kind === "confirm" || view.kind === "blocked" || view.kind === "retry-request" || view.kind === "error") {
      element.scrollTop = element.scrollHeight;
    }
  }, [view.kind, cancellation.result, cancellation.networkError]);
  const result = cancellation.result;
  const details = result?.trackedOrder ?? null;
  const approval = result?.approval ?? null;
  const restaurant = details?.restaurant.name ?? approval?.restaurant.name ?? null;
  const items = details?.items ?? approval?.items ?? [];
  const total = details?.totalRupees ?? approval?.totalRupees ?? null;
  const eta = details?.etaMinutes ?? approval?.etaMinutes ?? null;
  const actualStatus = details ? statusLabel(details.status) : null;
  const stage = approval ? stageLabel(approval.currentStage) : null;
  const currentStatus = actualStatus ?? stage;
  return (
    <section ref={panelRef} className="genie-cancellation" aria-labelledby="genie-cancellation-title" aria-busy={cancellation.pending}>
      <div className="genie-preview-head">
        <h3 id="genie-cancellation-title">Order cancellation</h3>
        {currentStatus && <span className="genie-order-status">{safeText(currentStatus)}</span>}
      </div>
      {restaurant && <p className="genie-preview-restaurant">{safeText(restaurant)}</p>}
      {items.length > 0 && (
        <ul className="genie-preview-items" aria-label="Cancellation order items">
          {items.map(item => (
            <li key={item.dishId} className="cart-row">
              <span><span className="genie-qty">{item.quantity}×</span> {safeText(item.name)}</span>
              <b>{rupees(item.lineRupees)}</b>
            </li>
          ))}
        </ul>
      )}
      {total && <div className="cart-row"><span>Total</span><b>{rupees(total)}</b></div>}
      {eta !== null && <div className="cart-row"><span>Estimated delivery</span><span>{eta} min</span></div>}
      {details?.orderId && <p className="genie-receipt-id">Order ID: <code>{details.orderId}</code></p>}
      {details && <Timeline timeline={details.timeline} current={details.status} />}

      {view.kind === "requesting" && <p role="status">Requesting a cancellation approval… No cancellation has happened yet.</p>}
      {view.kind === "pending" && <p role="status">Checking your cancellation approval…</p>}
      {view.kind === "confirm" && (
        <div className="genie-second">
          <strong>No cancellation yet</strong>
          <p>Approve below to cancel this order. Nothing changes until the server confirms the cancellation.</p>
          {(view.message || view.uncertain) && (
            <p role="alert">
              {safeText(view.message || "The result is uncertain. Retry this same cancellation approval to check the outcome safely.")}
            </p>
          )}
          <div className="genie-receipt-actions">
            <button type="button" className="genie-approve-btn is-danger is-compact" disabled={cancellation.pending} onClick={onApprove}>
              {view.uncertain ? "Retry cancellation approval" : "Approve cancellation"}
            </button>
            <button type="button" className="cart-link" disabled={cancellation.pending} onClick={onDismiss}>
              Keep order
            </button>
          </div>
        </div>
      )}
      {view.kind === "cancelled" && (
        <div role="status" className="genie-cancelled">
          <strong>Cancelled</strong>
          <p>The server confirmed this cancellation.</p>
          <button type="button" className="cart-link" onClick={onDismiss}>Close</button>
        </div>
      )}
      {view.kind === "blocked" && (
        <div role="alert" className="genie-blocked">
          <p>{safeText(view.message)}</p>
          {result?.error?.code !== "TOO_LATE_TO_CANCEL" && (
            <button type="button" className="cart-link" disabled={cancellation.pending} onClick={onRetryRequest}>
              Start a new cancellation request
            </button>
          )}
          <button type="button" className="cart-link" onClick={onDismiss}>Close</button>
        </div>
      )}
      {view.kind === "retry-request" && (
        <div role="alert" className="genie-uncertain">
          <p>{safeText(view.message || "Could not check this order. Try the cancellation request again.")}</p>
          <div className="genie-receipt-actions">
            <button type="button" className="genie-approve-btn is-compact" disabled={cancellation.pending} onClick={onRetryRequest}>
              Retry cancellation request
            </button>
            <button type="button" className="cart-link" disabled={cancellation.pending} onClick={onDismiss}>Dismiss</button>
          </div>
        </div>
      )}
      {view.kind === "error" && (
        <div role="alert" className="genie-error">
          <p>{safeText(view.message)}</p>
          <button type="button" className="cart-link" onClick={onDismiss}>Dismiss</button>
        </div>
      )}
    </section>
  );
}
