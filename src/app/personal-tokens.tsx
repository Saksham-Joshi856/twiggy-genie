"use client";

import { useEffect, useState, type FormEvent } from "react";

type TokenInfo = { id: string; label: string; expiresAt: string };
type Props = { viewKey: string; expire: () => void; back: () => void };
const url = "/api/auth/tokens";

export function PersonalTokens({ viewKey, expire, back }: Props) {
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { cache: "no-store", signal: controller.signal, headers: { "X-Twiggy-View": viewKey } })
      .then(async response => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) return expire();
        if (!response.ok) throw new Error();
        setTokens(data.tokens);
        setBusy(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage("Could not load tokens. Reopen this panel to retry.");
      });
    return () => controller.abort();
  }, [viewKey, expire]);

  async function change(input: { label: string } | { id: string }) {
    setBusy(true);
    setMessage("");
    setSecret("");
    try {
      const response = await fetch(url, {
        method: "id" in input ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json", "X-Twiggy-View": viewKey },
        body: JSON.stringify(input)
      });
      if (response.status === 401) return expire();
      const data = await response.json();
      if (!response.ok) return setMessage(data.error.message);
      if ("id" in input) {
        setTokens(items => items.filter(t => t.id !== input.id));
        setMessage("Token revoked.");
      } else {
        setTokens(items => [data.info, ...items]);
        setSecret(data.token);
      }
    } catch {
      setMessage("Could not confirm the change. Reopen the panel to check active tokens.");
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = String(new FormData(event.currentTarget).get("label"));
    event.currentTarget.reset();
    void change({ label });
  }

  return (
    <div className="token-panel">
      <p>Give a trusted client access to your account for 30 days. Signing out keeps tokens active.</p>
      {secret ? <div className="token-secret">
        <label>Save this token now. You can only see it once.
          <input aria-label="New personal token" readOnly value={secret} onFocus={e => e.target.select()} />
        </label>
        <button type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(secret);
            setMessage("Token copied.");
          } catch {
            setMessage("Select the token and copy it manually.");
          }
        }}>Copy token</button>
        <button type="button" onClick={() => { setSecret(""); setMessage(""); }}>Done</button>
      </div> : <form onSubmit={create}>
        <label>Token name<input name="label" maxLength={40} required placeholder="e.g. My laptop" /></label>
        <button className="submit" disabled={busy}>Generate token</button>
      </form>}
      {message && <p role="status">{message}</p>}
      <h3>Active tokens</h3>
      {!busy && !tokens.length && <small>No active tokens.</small>}
      {tokens.map(t => <div key={t.id} className="token-row">
        <span>{t.label}<small> · {t.id.slice(0, 8)}<br />Expires {new Date(t.expiresAt).toLocaleDateString("en-IN")}</small></span>
        <button type="button" disabled={busy || !!secret} onClick={() => change({ id: t.id })}>Revoke</button>
      </div>)}
      <button type="button" onClick={back}>Back to profile</button>
    </div>
  );
}
