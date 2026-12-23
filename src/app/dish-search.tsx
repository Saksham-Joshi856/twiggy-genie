"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SearchLimits } from "./cart";
import { DishCards, type Match } from "./dish-cards";
import { batchSize, dishResults } from "./dish-results";
import { Icon } from "./symbols";

import { useAccount } from "./account";
import { allergenLabels as allergens, defaultDeliveryMinutes, destinations, toPaise, type City, type Preferences } from "../commerce/preferences";

async function search(form: HTMLFormElement, signal: AbortSignal, viewKey?: string, profile?: Preferences) {
  const fields = new FormData(form);
  const response = await fetch("/api/search", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", ...(viewKey && { "X-Twiggy-View": viewKey }) },
    body: JSON.stringify({
      city: fields.get("city"), cuisine: fields.get("cuisine"), minRating: Number(fields.get("minRating")),
      diet: fields.get("diet"), dishName: fields.get("dishName"),
      allergens: fields.getAll("allergens"), budgetRupees: fields.get("budgetRupees"),
      budgetMode: fields.get("budgetMode"), maxMinutes: Number(fields.get("maxMinutes")),
      minSpice: Number(fields.get("minSpice"))
    })
  });
  if (response.status === 401) return null;
  const data = await response.json();
  if (!response.ok) return { error: data.error.message as string };
  // Save the submitted filters with the results. Unsent form edits must not change an add.
  const budget = String(fields.get("budgetRupees"));
  const mode = String(fields.get("budgetMode"));
  const maxMinutes = Number(fields.get("maxMinutes"));
  const diet = String(fields.get("diet"));
  const cap = (toPaise(budget) ?? 0) - (mode === "under" ? 1 : 0);
  const filters: SearchLimits = {
    ...(cap < (profile?.budgetPaise ?? Infinity) && { budgetRupees: budget, budgetMode: mode }),
    ...(maxMinutes < (profile?.maxDeliveryMinutes ?? Infinity) && { maxMinutes }),
    ...(diet !== profile?.diet && { diet }),
    allergens: fields.getAll("allergens").map(String).filter(tag => !profile?.allergens.some(t => t === tag))
  };
  return { results: data.results as Match[], filters };
}

export function DishSearch() {
  const { city, user, ready, expired, open } = useAccount();
  if (!ready) return <p role="status">Loading preferences…</p>;
  if (expired) return <div className="notice panel" role="alert">
    Your session changed or could not be verified. Search paused to protect your saved preferences.{" "}
    <button type="button" className="account-toggle" onClick={open}>Sign in again</button>
  </div>;
  return <SearchForm key={JSON.stringify([city, user])} />;
}

function SearchForm() {
  const { city, changeCity, user, open, expire } = useAccount();
  const profile = user?.profile;
  const deliveryLimit = profile?.maxDeliveryMinutes ?? (city === "Bengaluru" ? 30 : defaultDeliveryMinutes);
  const form = useRef<HTMLFormElement>(null);
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ results?: Match[]; filters?: SearchLimits; error?: string }>({});
  const [sort, setSort] = useState("eta");
  const [limit, setLimit] = useState(batchSize);
  const results = state.results && dishResults(state.results, sort, limit);
  const loading = !state.results && !state.error;

  const runSearch = useCallback(() => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    search(form.current!, controller.signal, user?.viewKey, profile).then(result => {
      if (controller.signal.aborted) return;
      if (result === null) expire();
      else setState(result);
    }).catch(() => {
      if (!controller.signal.aborted) setState({ error: "Could not reach the catalogue. Please try again." });
    });
  }, [user?.viewKey, profile, expire]);

  useEffect(() => {
    runSearch();
    return () => active.current?.abort();
  }, [runSearch]);

  function submit() {
    setLimit(batchSize);
    setState({});
    runSearch();
  }

  function applyQuickFilter(kind: "vegetarian" | "peanut-free" | "quick" | "spicy") {
    const current = form.current;
    if (!current) return;
    if (kind === "vegetarian") {
      current.querySelector<HTMLSelectElement>('select[name="diet"]')!.value = "veg";
      current.querySelector<HTMLInputElement>('input[name="budgetRupees"]')!.value = "300";
      current.querySelector<HTMLInputElement>('input[name="budgetMode"][value="under"]')!.checked = true;
    }
    if (kind === "peanut-free") {
      current.querySelector<HTMLInputElement>('input[type="checkbox"][name="allergens"][value="peanut"]')!.checked = true;
    }
    if (kind === "quick") {
      current.querySelector<HTMLInputElement>('input[name="maxMinutes"]')!.value = String(Math.min(30, deliveryLimit));
    }
    if (kind === "spicy") current.querySelector<HTMLInputElement>('input[name="minSpice"][value="4"]')!.checked = true;
    submit();
  }

  return (
    <div className="workspace">
      <form className="filters panel" ref={form} onSubmit={event => { event.preventDefault(); submit(); }}>
        <div className="flex items-center justify-between">
          <div className="filter-title"><span className="filter-icon"><Icon name="sliders" size={19} /></span><h2>Fine-tune your search</h2></div>
          <button type="button" className="reset" onClick={() => {
            if (!profile) changeCity("Bengaluru");
            form.current?.reset();
            setSort("eta");
            submit();
          }}>Reset</button>
        </div>
        <div className="quick-filters" aria-label="Quick search presets">
          <p>QUICK START</p>
          <div className="quick-filter-list">
            <button type="button" onClick={() => applyQuickFilter("vegetarian")}>Vegetarian under ₹300</button>
            <button type="button" onClick={() => applyQuickFilter("peanut-free")}>Exclude peanut tags</button>
            <button type="button" onClick={() => applyQuickFilter("quick")}>Within 30 min</button>
            <button type="button" onClick={() => applyQuickFilter("spicy")}>Extra spicy</button>
          </div>
        </div>

        {profile ? <>
          <input name="city" type="hidden" value={city} />
          <button type="button" className="profile-summary" onClick={open}>
            {city} · Edit profile<br />Saved diet, allergens, budget and {deliveryLimit} min limit apply.
          </button>
        </> : <label>Delivery city
          <span className="control"><select name="city" value={city} onChange={event => changeCity(event.target.value as City)}>
            {Object.keys(destinations).map(c => <option key={c}>{c}</option>)}
          </select><Icon name="down" /></span>
        </label>}
        <label className="control search-box">
          <Icon name="search" size={20} />
          <input name="dishName" type="search" placeholder="Search for a dish" aria-label="Dish name" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>Cuisine<span className="control"><select name="cuisine">
            <option value="">Any</option>
            {["Biryani", "Chinese", "Desserts", "Healthy", "North Indian", "Seafood", "South Indian", "Street Food"]
              .map(c => <option key={c}>{c}</option>)}
          </select><Icon name="down" /></span></label>
          <label>Min. rating<span className="control"><select name="minRating">
            <option value="0">Any</option>
            {[3, 3.5, 4, 4.5].map(r => <option key={r} value={r}>{r}+</option>)}
          </select><Icon name="down" /></span></label>
        </div>
        <label>Dietary preference
          <span className="control">
            <select name="diet" defaultValue={profile?.diet ?? "veg"}>
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
            <Icon name="down" />
          </span>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label>Budget
            <span className="control">
              <span>₹</span>
              <input name="budgetRupees" type="number" min="0" step="0.01" required defaultValue={profile ? profile.budgetPaise / 100 : 300} />
            </span>
          </label>
          <label>Max delivery
            <span className="control">
              <input name="maxMinutes" type="number" min="0" required
                max={profile?.maxDeliveryMinutes ?? undefined} defaultValue={deliveryLimit} />
              <span>min</span>
            </span>
          </label>
        </div>
        <div className="budget-mode flex gap-4">
          <label><input type="radio" name="budgetMode" value="under" defaultChecked={!profile} /> Under</label>
          <label><input type="radio" name="budgetMode" value="upTo" defaultChecked={!!profile} /> Up to</label>
        </div>

        <fieldset>
          <legend>Minimum spice level</legend>
          <div className="spice grid grid-cols-6 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map(level => (
              <label key={level}>
                <input type="radio" className="sr-only" name="minSpice" value={level} defaultChecked={level === (profile || city !== "Bengaluru" ? 0 : 4)} />
                <span>{level}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-between text-xs font-normal text-muted mt-1.5"><span>Mild</span><span>Hot</span></div>
        </fieldset>

        <fieldset>
          <legend>Allergens to avoid</legend>
          <div className="allergens flex flex-wrap gap-2">
            {/* Disabled checkboxes are omitted from FormData. Send the saved tags too. */}
            {profile?.allergens.map(tag => <input key={tag} type="hidden" name="allergens" value={tag} />)}
            {Object.entries(allergens).map(([tag, name]) => (
              <label key={tag}>
                <input className="sr-only" type="checkbox" value={tag} name="allergens" disabled={profile?.allergens.some(t => t === tag)} defaultChecked={profile ? profile.allergens.some(t => t === tag) : tag === "peanut"} />
                <span><Icon name="check" size={15} />{name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button className="submit flex items-center justify-center gap-2" disabled={loading}>
          <Icon name="search" size={20} />{loading ? "Searching…" : "Search dishes"}
        </button>
      </form>

      <section aria-busy={loading} aria-label="Search results">
        <div className="results-header flex items-center justify-between gap-3">
          <div>
            <h2>Matching dishes</h2>
            <p className="match-count" role="status">{results?.summary}</p>
          </div>
          <label className="sort">
            <Icon name="sort" size={17} />
            <select aria-label="Sort dishes" value={sort} onChange={event => {
              setSort(event.target.value);
              setLimit(batchSize);
            }}>
              <option value="eta">Fastest first</option>
              <option value="price">Lowest price</option>
            </select>
            <Icon name="down" size={15} />
          </label>
        </div>
        {loading && <p className="notice panel" role="status">Searching the catalogue…</p>}
        {state.error && <p className="notice panel" role="alert">{state.error}</p>}
        {state.results?.length === 0 && (
          <p className="notice panel" role="status">No matching dishes. Try a higher budget or a longer delivery time.</p>
        )}
        {results && results.rows.length > 0 && (
          <>
            {state.filters && <DishCards matches={results.rows} filters={state.filters} />}
            {results.remaining > 0 && (
              <button type="button" className="show-more" onClick={() => setLimit(n => n + batchSize)}>
                Show more dishes <span>({results.remaining} left)</span>
              </button>
            )}
            <p className="note">Photos are illustrative. Allergen filters use the catalogue’s declared tags.</p>
          </>
        )}
      </section>
    </div>
  );
}
