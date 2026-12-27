"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MAX_CHAT_MESSAGE_CHARS } from "../genie/conversation";
import { useAccount } from "./account";
import { usePromptDraft } from "./prompt-provider";
import { Icon } from "./symbols";
import styles from "./home.module.css";

const suggestions = [
  { label: "Vegetarian", icon: "leaf", text: "Find me a vegetarian lunch within 30 minutes." },
  { label: "Jain", icon: "bowl", text: "Show me Jain-friendly dishes for dinner." },
  { label: "Spicy", icon: "pepper", text: "Find something extra spicy near me." },
  { label: "Under ₹300", icon: "wallet", text: "What can I order for under ₹300?" }
] as const;

export function HeroPrompt() {
  const { ready, user, signIn } = useAccount();
  const router = useRouter();
  const draft = usePromptDraft();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [opening, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || opening) return;
    if (!text.trim()) {
      field.current?.focus();
      return;
    }
    function proceed(viewKey: string) {
      if (draft.prepare(text, viewKey)) startTransition(() => router.push("/genie"));
    }
    if (user) proceed(user.viewKey);
    else signIn(proceed);
  }

  return (
    <form className={styles.prompt} onSubmit={submit} aria-label="Ask Genie">
      <div className={styles.entry}>
        <label className={styles.field}>
          <Icon name="sparkles" size={24} />
          <span className="sr-only">What are you craving?</span>
          <input ref={field} placeholder="What are you craving?" maxLength={MAX_CHAT_MESSAGE_CHARS}
            autoComplete="off" value={text} disabled={!ready || opening}
            onChange={event => setText(event.target.value)} />
        </label>
        <button className={styles.ask} type="submit" disabled={!ready || opening}>
          {opening ? "Opening…" : "Ask Genie"} <Icon name="arrow" size={20} />
        </button>
      </div>
      <div className={styles.suggestions} role="group" aria-label="Suggested requests">
        {suggestions.map(({ label, icon, text }) => (
          <button key={label} type="button" disabled={!ready || opening} onClick={() => {
            setText(text);
            field.current?.focus();
          }}>
            <Icon name={icon} size={17} />{label}
          </button>
        ))}
      </div>
    </form>
  );
}
