"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { allergenLabels, dietLabels } from "../../commerce/preferences";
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
  const { user, expired, expire, open } = useAccount();
  const cart = useCart();
  const orders = useOrders();
  const [state, setState] = useState<GenieState>(() => initialGenieState());
  const [input, setInput] = useState("");
  const [cartOpen, setCartOpen] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const approvalLock = useRef<Set<string>>(new Set());
  const cancelLock = useRef(false);
  const cartRefreshRef = useRef(cart.refresh);
  useEffect(() => {
    cartRefreshRef.current = cart.refresh;
  }, [cart.refresh]);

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

  return (
    <main className="genie-page wrap">
      <header className="genie-hero">
        <div>
          <h1>Plan a meal with <span>Genie.</span></h1>
          <p className="genie-subtitle">
            Ask in your own words. Genie searches real dishes, respects your saved limits and explains every step
            before anything is added to your shared cart or approved.
          </p>
        </div>
        <button type="button" className="button-secondary genie-new" onClick={newConversation}
          disabled={streaming || !signedIn}>
          New conversation
        </button>
      </header>

      {savedProfile && <SavedProfileSummary profile={savedProfile} />}

      <div className="genie-layout">
        <section className="genie-chat panel" aria-labelledby="genie-chat-title">
          <div className="genie-chat-head">
            <div>
              <h2 id="genie-chat-title">Chat</h2>
              <p>{state.conversationId ? "Continuing this conversation" : "Start a new conversation"}</p>
            </div>
          </div>

          <div className="genie-messages" role="log" aria-label="Conversation with Genie" aria-live="polite">
            {state.turns.length === 0 ? (
              <div className="genie-empty">
                <Icon name="bowl" size={44} />
                <h3>What would you like to eat?</h3>
                <p>Try one of these prompts, or type your own request.</p>
                <ul className="genie-starters" aria-label="Starter prompts">
                  {STARTERS.map(prompt => (
                    <li key={prompt}>
                      <button type="button" disabled={!signedIn || streaming} onClick={() => void sendText(prompt)}>
                        {prompt}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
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
              <button type="button" className="account-toggle" onClick={open}>Sign in</button>
            </div>
          ) : (
            <form className="genie-composer" onSubmit={submit}>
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
                    Stop
                  </button>
                ) : (
                  <button type="submit" className="genie-send" disabled={!canSend}>
                    Send
                  </button>
                )}
              </div>
              {lastTurn?.status === "stopped" && (
                <p className="genie-note" role="status">Stopped. Partial text stays below; nothing was retried automatically.</p>
              )}
            </form>
          )}
        </section>

        <aside className="genie-cart panel" aria-labelledby="genie-cart-title">
          <div className="genie-cart-head">
            <div>
              <h2 id="genie-cart-title">Live shared cart</h2>
              <p>{cart.cart?.restaurant?.name ?? (signedIn ? "Same cart as the rest of Twiggy Genie" : "Sign in to see your cart")}</p>
            </div>
            <button type="button" className="cart-link genie-cart-toggle" aria-expanded={cartOpen}
              aria-controls="genie-live-cart" onClick={() => setCartOpen(open => !open)}>
              {cartOpen ? "Hide" : "Show"}
            </button>
          </div>
          <div id="genie-live-cart" className="genie-cart-body" hidden={!cartOpen}>
            {!signedIn ? (
              <p className="genie-muted">Your shared cart appears here after you sign in.</p>
            ) : (
              <>
                {cart.error && <p role="alert">{safeText(cart.error)}</p>}
                {cart.cart?.problem?.reason && <p role="alert">{safeText(cart.cart.problem.reason)}</p>}
                {!cart.cart && cart.busy && <p role="status">Checking your cart…</p>}
                {!cart.cart && !cart.busy && (
                  <button type="button" className="cart-link" onClick={() => cart.refresh()}>Refresh cart</button>
                )}
                {cart.cart && cart.cart.items.length === 0 && (
                  <div className="genie-cart-empty">
                    <Icon name="cart" size={30} />
                    <p>Your shared cart is empty. Ask Genie to add a dish, or use the menu.</p>
                  </div>
                )}
                {cart.cart && cart.cart.items.length > 0 && (
                  <>
                    <ul className="genie-cart-items" aria-label="Live cart items" aria-busy={cart.busy}>
                      {cart.cart.items.map(line => (
                        <li key={line.dishId}>
                          <div className="cart-row">
                            <strong>{line.quantity} × {safeText(line.name)}</strong>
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
                    <p className="cart-limits">
                      {dietLabels[cart.cart.diet]} · Up to {money(cart.cart.budgetPaise)}
                      {cart.cart.maxMinutes !== null && " · " + cart.cart.maxMinutes + " min max"}
                      {cart.cart.allergens.length > 0 && (
                        <><br />Excluding {cart.cart.allergens.map(tag => allergenLabels[tag] ?? tag).join(", ")} tags</>
                      )}
                    </p>
                  </>
                )}
                <div className="genie-cart-actions">
                  <button type="button" className="account-toggle cart-continue" onClick={cart.show} disabled={!signedIn}>
                    Open cart & checkout
                  </button>
                  <button type="button" className="cart-link" onClick={() => cart.refresh()} disabled={cart.busy}>
                    Refresh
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

function SavedProfileSummary({ profile }: {
  profile: {
    city: string;
    diet: string;
    allergens: string[];
    budgetPaise: number;
    maxDeliveryMinutes: number | null;
  };
}) {
  const limits = [
    { key: "diet", label: "Diet", value: dietLabels[profile.diet as keyof typeof dietLabels] ?? profile.diet },
    { key: "budget", label: "Budget", value: "Up to " + money(profile.budgetPaise) },
    { key: "eta", label: "Delivery", value: (profile.maxDeliveryMinutes ?? "Default") + (profile.maxDeliveryMinutes ? " min max" : " limit") },
    {
      key: "allergens",
      label: "Excluded",
      value: profile.allergens.length
        ? profile.allergens.map(tag => allergenLabels[tag as keyof typeof allergenLabels] ?? tag).join(", ")
        : "No allergen tags"
    }
  ];
  return (
    <section className="genie-saved" role="note" aria-label="Saved food profile">
      <p className="genie-saved-head">Applied to every search <span>{profile.city}</span></p>
      <ul className="genie-saved-chips">
        {limits.map(item => (
          <li key={item.key}>
            <span className="genie-saved-label">{item.label}</span>
            <span className="genie-saved-value">{item.value}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TurnView({
  turn, savedProfile, onApprove, onFreshPreview, onTrack, onOrders, onRequestCancel, cancellationPending, canCancel
}: {
  turn: ChatTurn;
  savedProfile: Parameters<typeof constraintChips>[1] | null;
  onApprove: (turnId: string, action: ApprovalAction) => void;
  onFreshPreview: () => void;
  onTrack: (orderId: string) => void;
  onOrders: () => void;
  onRequestCancel: (orderId: string) => void;
  cancellationPending: boolean;
  canCancel: boolean;
}) {
  const text = safeTurnReply(turn);
  const view = turn.preview ? approvalViewState(turn.preview, turn.approval) : null;
  const recommendationTools = turn.tools.filter(tool => tool.recommendations.length > 0);
  return (
    <article className="genie-turn" aria-label="Conversation turn">
      <div className="genie-user-message">
        <span className="genie-speaker">You</span>
        <p>{turn.userText}</p>
      </div>

      <div className="genie-assistant-message">
        <span className="genie-speaker"><Icon name="spark" size={15} /> Genie</span>

        {turn.tools.length > 0 && <ToolActivityList tools={turn.tools} />}

        {recommendationTools.map(tool => (
          <RecommendationList key={tool.key} tool={tool} />
        ))}

        {text && <p className="genie-reply">{text}</p>}
        {!text && turn.status === "streaming" && (
          <div className="genie-working" role="status">
            <span className="sr-only">Genie is working on your request…</span>
            <span className="genie-skeleton" aria-hidden="true"><span /><span /><span /></span>
            <span className="genie-working-label" aria-hidden="true">Working on your request</span>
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
          <p className="genie-error" role="alert">{safeText(turn.error.message)}</p>
        )}
        {turn.status === "stopped" && (
          <p className="genie-stopped" role="status">Stopped before completion. Nothing was retried automatically.</p>
        )}
        {turn.status === "complete" && !text && !turn.preview && turn.tools.length === 0 && (
          <p className="genie-muted">Genie finished without a text reply.</p>
        )}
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
      <h3>What Genie checked</h3>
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
                <span className="genie-step-title">{toolTitle(tool.tool)}</span>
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
      <h3>Dishes found</h3>
      <ul>
        {tool.recommendations.map((dish, index) => (
          <li key={dish.dishId + "-" + index} className="genie-dish">
            <span className={"diet " + dish.kind} role="img"
              aria-label={kindLabel(dish.kind)} title={kindLabel(dish.kind)} />
            <div className="genie-dish-body">
              <p className="genie-dish-name">{safeText(dish.name)}</p>
              <p className="genie-dish-line">
                {safeText(dish.restaurantName)} · {safeText(dish.city)} · {safeText(dish.cuisine)} · {dish.rating.toFixed(1)}★
              </p>
              <ul className="genie-dish-tags">
                <li>{kindLabel(dish.kind)}</li>
                {dish.jainFriendly && <li>Jain-friendly</li>}
                <li className={dish.declaredAllergens.length > 0 ? "is-declared" : undefined}>
                  {dish.declaredAllergens.length > 0
                    ? "Declared: " + allergenText(dish.declaredAllergens)
                    : "No declared allergens"}
                </li>
              </ul>
            </div>
            <div className="genie-dish-facts">
              <strong>{rupees(dish.priceRupees)}</strong>
              <span className="genie-dish-unit">{dish.quantity > 1 ? "each" : "per item"}</span>
              {dish.quantity > 1 && (
                <span className="genie-dish-qty">× {dish.quantity}{dish.totalRupees ? " = " + rupees(dish.totalRupees) : ""}</span>
              )}
              <span className="genie-dish-eta"><Icon name="clock" size={12} />{dish.etaMinutes} min</span>
              <span className="spice-meter" role="img" aria-label={"Spice " + dish.spiceLevel + " of 5"}>
                {[1, 2, 3, 4, 5].map(level => (
                  <span key={level} className={level <= dish.spiceLevel ? "on" : undefined} />
                ))}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <p className="genie-muted">Ask Genie directly if you want a dish added to your cart, so the shared cart checks still apply.</p>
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
            <span className="genie-chip">{safeText(chip.label)}</span>
            <small>{chip.source}</small>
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
      <h3 id={"preview-" + turn.id}>Order preview</h3>
      <p className="genie-preview-restaurant">{safeText(preview.restaurant.name)}</p>
      {preview.items.length > 0 && (
        <ul className="genie-preview-items" aria-label="Preview items">
          {preview.items.map(item => (
            <li key={item.dishId} className="cart-row">
              <span>{item.quantity} × {safeText(item.name)}</span>
              <b>{rupees(item.lineRupees)}</b>
            </li>
          ))}
        </ul>
      )}
      <div className="cart-totals">
        <div className="cart-row"><strong>Total</strong><b>{rupees(preview.totalRupees)}</b></div>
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
        <p className="genie-no-order">No order has been placed yet.</p>
      )}

      {view.kind === "ready" && (
        <button type="button" className="account-toggle cart-continue"
          onClick={() => onApprove(turn.id, "approve")}>
          {view.highValue ? "Approve total · 1 of 2" : "Approve order · " + rupees(preview.totalRupees)}
        </button>
      )}
      {view.kind === "pending" && (
        <button type="button" className="account-toggle cart-continue" disabled>
          {view.action === "second" ? "Checking second approval…" : "Checking approval…"}
        </button>
      )}
      {view.kind === "second" && (
        <div className="genie-second" aria-label="Second approval required">
          <strong>Second approval required</strong>
          <p>First approval received. The order is still not placed. Confirm again for {rupees(preview.totalRupees)}.</p>
          {view.message && <p role="alert">{safeText(view.message)}</p>}
          <button type="button" className="account-toggle cart-continue"
            onClick={() => onApprove(turn.id, "second")}>
            Confirm second approval · place order
          </button>
        </div>
      )}
      {view.kind === "uncertain" && (
        <div className="genie-uncertain" role="alert">
          <p>{safeText(view.message || "The result is uncertain. Retry this same approval to check the outcome safely.")}</p>
          <button type="button" className="account-toggle cart-continue"
            onClick={() => onApprove(turn.id, view.action)}>
            {view.action === "second" ? "Retry second approval" : "Retry same approval"}
          </button>
        </div>
      )}
      {(view.kind === "expired" || view.kind === "stale") && (
        <div className="genie-blocked" role="alert">
          <p>{safeText(view.message)}</p>
          <button type="button" className="account-toggle cart-continue" onClick={onFreshPreview}>
            Ask Genie for a fresh preview
          </button>
        </div>
      )}
      {view.kind === "error" && (
        <div className="genie-error" role="alert">
          <p>{safeText(view.message)}</p>
          {view.action && (
            <button type="button" className="cart-link" onClick={() => onApprove(turn.id, view.action!)}>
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
      <h4>Order confirmed</h4>
      <p>{safeText(restaurant)}</p>
      <ul aria-label="Ordered items">
        {items.map(item => (
          <li key={item.dishId} className="cart-row">
            <span>{item.quantity} × {safeText(item.name)}</span>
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
        <button type="button" className="account-toggle" onClick={() => onTrack(order.orderId)}>Track order</button>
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
      <h3>Order status</h3>
      <p className="genie-preview-restaurant">{safeText(order.restaurant.name)}</p>
      <ul aria-label="Ordered items">
        {order.items.map(item => (
          <li key={item.dishId} className="cart-row">
            <span>{item.quantity} × {safeText(item.name)}</span>
            <b>{rupees(item.lineRupees)}</b>
          </li>
        ))}
      </ul>
      <div className="cart-row"><span>Total</span><b>{rupees(order.totalRupees)}</b></div>
      <div className="cart-row"><span>Status</span><strong>{statusLabel(order.status)}</strong></div>
      <div className="cart-row"><span>Estimated delivery</span><span>{order.etaMinutes} min</span></div>
      <p className="genie-receipt-id">Order ID: <code>{order.orderId}</code></p>
      <Timeline timeline={order.timeline} current={order.status} />
      <div className="genie-receipt-actions">
        <button type="button" className="account-toggle" onClick={() => onTrack(order.orderId)}>Track order</button>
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
    <section className="genie-cancellation" aria-labelledby="genie-cancellation-title" aria-busy={cancellation.pending}>
      <h3 id="genie-cancellation-title">Order cancellation</h3>
      {restaurant && <p className="genie-preview-restaurant">{safeText(restaurant)}</p>}
      {items.length > 0 && (
        <ul className="genie-preview-items" aria-label="Cancellation order items">
          {items.map(item => (
            <li key={item.dishId} className="cart-row">
              <span>{item.quantity} × {safeText(item.name)}</span>
              <b>{rupees(item.lineRupees)}</b>
            </li>
          ))}
        </ul>
      )}
      {total && <div className="cart-row"><span>Total</span><b>{rupees(total)}</b></div>}
      {currentStatus && <div className="cart-row"><span>Order status</span><strong>{currentStatus}</strong></div>}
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
            <button type="button" className="account-toggle" disabled={cancellation.pending} onClick={onApprove}>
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
            <button type="button" className="account-toggle" disabled={cancellation.pending} onClick={onRetryRequest}>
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
