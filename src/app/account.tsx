"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  allergenLabels, defaultDeliveryMinutes, destinations, dietLabels, maxDeliveryWindow, type City, type Viewer
} from "../commerce/preferences";

import { PersonalTokens } from "./personal-tokens";
import { usePromptDraft } from "./prompt-provider";

type SignInContinuation = (viewKey: string) => void;
type Account = {
  user: (Viewer & { viewKey: string; publicDemo?: boolean }) | null;
  expired: boolean;
  expire: () => void;
  city: City;
  changeCity: (city: City) => void;
  ready: boolean;
  open: () => void;
  signIn: (onSuccess: SignInContinuation) => void;
};

const AccountContext = createContext<Account | null>(null);
const GuestCityContext = createContext<[City, (city: City) => void] | null>(null);

// Only the guest's selection follows navigation. Each route still verifies its own session.
export function GuestCityProvider({ children }: { children: ReactNode }) {
  const selection = useState<City>("Bengaluru");
  return <GuestCityContext.Provider value={selection}>{children}</GuestCityContext.Provider>;
}

export function useAccount() {
  const state = useContext(AccountContext);
  if (!state) throw new Error("Missing account provider");
  return state;
}

type Mode = "login" | "signup" | "profile";
const titles = { login: "Sign in", signup: "Create account", profile: "Your profile" };

export function AccountProvider({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const afterSignIn = useRef<SignInContinuation | null>(null);
  const draft = usePromptDraft();
  const profileRead = useRef<AbortController | null>(null);
  const [readState, setReadState] = useState<"ready" | "loading" | "failed">("ready");
  const [user, setUser] = useState<Account["user"]>(null);
  const [expired, setExpired] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const selection = useContext(GuestCityContext);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>("login");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const expire = useCallback(() => {
    draft.clear();
    afterSignIn.current = null;
    profileRead.current?.abort();
    setReadState("ready");
    setExpired(true);
    setTokensOpen(false);
    setUser(null);
    setMode("login");
    setMessage("Your session changed. Please sign in again.");
  }, [draft]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/session", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setUser(data.user);
      })
      .catch(() => {
        if (!controller.signal.aborted) expire();
      })
      .finally(() => { if (!controller.signal.aborted) setReady(true); });
    return () => controller.abort();
  }, [expire]);

  if (!selection) throw new Error("Missing guest city provider");
  const [guestCity, setGuestCity] = selection;
  const profile = user?.profile;
  const city = profile?.city ?? guestCity;
  function signIn(onSuccess: SignInContinuation) {
    if (user || !ready || busy || dialog.current?.open) return;
    afterSignIn.current = onSuccess;
    void open();
  }

  async function open() {
    setMode(user ? "profile" : "login");
    setMessage("");
    dialog.current?.showModal();
    if (!user) return;

    // A different tab may have edited the profile or switched accounts.
    const controller = new AbortController();
    profileRead.current = controller;
    setReadState("loading");
    try {
      const response = await fetch("/api/profile", {
        cache: "no-store", signal: controller.signal, headers: { "X-Twiggy-View": user.viewKey }
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) return expire();
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      setUser({ ...user, profile: data.profile });
      setReadState("ready");
    } catch {
      if (!controller.signal.aborted) setReadState("failed");
    }
  }

  async function send(action: Mode | "logout", payload: object) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(action === "profile" ? "/api/profile" : "/api/auth/" + action, {
        method: action === "profile" ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          ...(user && { "X-Twiggy-View": user.viewKey })
        },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 401 && user) expire();
        setMessage(data.error.message);
        return;
      }
      setExpired(false);
      setUser(data.user);
      if (action !== "profile") draft.clear();
      const resume = afterSignIn.current;
      afterSignIn.current = null;
      if ((action === "login" || action === "signup") && dialog.current?.open && data.user?.viewKey) {
        resume?.(data.user.viewKey);
      }
      dialog.current?.close();
    } catch {
      setMessage("Could not reach Twiggy. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = Object.fromEntries(fields);
    void send(mode, mode === "login" ? body : {
      ...body, allergens: fields.getAll("allergens"), maxDeliveryMinutes: Number(fields.get("maxDeliveryMinutes"))
    });
  }

  return (
    <AccountContext.Provider value={{ user, city, changeCity: setGuestCity, ready, open, signIn, expired, expire }}>
      {children}
      <dialog ref={dialog} className="account-dialog" aria-labelledby="account-title"
        onClose={() => {
          afterSignIn.current = null;
          profileRead.current?.abort();
          setReadState("ready");
          setTokensOpen(false);
          dialog.current?.querySelector("form")?.reset();
        }}>
        <div className="account-heading">
          <h2 id="account-title">{tokensOpen ? "Personal API tokens" : titles[mode]}</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </div>
        {user?.publicDemo && <p role="note" className="mb-3 text-sm">
          Shared demo account. Use fictional details only. Other visitors can see changes and revoke tokens.
        </p>}
        {readState === "loading" && <p role="status">Loading your profile…</p>}
        {readState === "failed" && <div role="alert">
          Could not load your profile. <button type="button" className="account-toggle" onClick={open}>Retry</button>
        </div>}
        {readState === "ready" &&
        <form hidden={tokensOpen} key={mode} onSubmit={save}>
          {mode === "signup" && <label>Name<input name="name" required maxLength={80} autoComplete="name" /></label>}
          {mode !== "profile" && <>
            <label>Email<input type="email" name="email" required maxLength={254} autoComplete="email" /></label>
            <label>Password<input name="password" type="password" required minLength={12} maxLength={128}
              autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
            {mode === "signup" && <small>Use at least 12 characters.</small>}
          </>}
          {mode !== "login" && <>
            <section className="account-section">
              <h3>Delivery details</h3>
              <label>Delivery city<select name="city" defaultValue={city}>
                {Object.keys(destinations).map(c => <option key={c}>{c}</option>)}
              </select></label>
              <label>Delivery address<input name="deliveryAddress" required maxLength={300}
                autoComplete="street-address" defaultValue={profile?.deliveryAddress} /></label>
              <small>Demo delivery times use a central point in your city.</small>
            </section>
            <section className="account-section">
              <h3>Dining guardrails</h3>
              <div className="account-row">
                <label>Diet<select name="diet" required defaultValue={profile?.diet ?? ""}>
                  <option disabled value="">Select your diet</option>
                  {Object.entries(dietLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select></label>
                <label>Default budget (₹)<input name="budget" type="number" min="0" max="21474836.47" step="0.01"
                  required defaultValue={profile ? profile.budgetPaise / 100 : 500} /></label>
              </div>
              <label>Maximum delivery time (minutes)
                <input name="maxDeliveryMinutes" type="number" min="1" max={maxDeliveryWindow} step="1"
                  required defaultValue={profile?.maxDeliveryMinutes ?? defaultDeliveryMinutes} />
              </label>
              <small>Search can use a shorter delivery time. To allow more time, change it here.</small>
              <fieldset><legend>Allergens to avoid</legend>
                <div className="account-tags">
                  {Object.entries(allergenLabels).map(([tag, label]) =>
                    <label key={tag} className="account-pill">
                      <input className="sr-only" type="checkbox" name="allergens" value={tag}
                        defaultChecked={profile?.allergens.some(t => t === tag)} />
                      <span>{label}</span>
                    </label>)}
                </div>
              </fieldset>
            </section>
          </>}
          {message && <p role="alert">{message}</p>}
          <button className="submit" disabled={busy}>{busy ? "Please wait…" : mode === "profile" ? "Save profile" : titles[mode]}</button>
          {mode === "profile" ? <>
            <div className="account-utility">
              <button type="button" className="account-utility-link" disabled={busy}
                onClick={() => setTokensOpen(true)}>Manage API tokens</button>
              <small>Create a token for MCP clients and evaluation runs.</small>
              <button type="button" className="account-utility-link is-quiet" disabled={busy}
                onClick={() => send("logout", {})}>Sign out</button>
            </div>
          </> :
            <button type="button" disabled={busy} onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setMessage("");
            }}>{mode === "login" ? "New to Twiggy? Create account" : "Already registered? Sign in"}</button>}
        </form>}
        {tokensOpen && user && <PersonalTokens viewKey={user.viewKey} expire={expire}
          back={() => setTokensOpen(false)} />}
      </dialog>
    </AccountContext.Provider>
  );
}
