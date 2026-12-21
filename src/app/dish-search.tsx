"use client";

import { useEffect, useRef, useState } from "react";
import { DishCards, type Match } from "./dish-cards";
import { Icon } from "./symbols";

const allergens = {
  peanut: "Peanut", tree_nut: "Tree nut", dairy: "Dairy", egg: "Egg",
  soy: "Soy", gluten: "Gluten", shellfish: "Shellfish"
};

async function search(form: HTMLFormElement, signal: AbortSignal) {
  const fields = new FormData(form);
  const response = await fetch("/api/search", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      city: "Bengaluru", diet: fields.get("diet"), dishName: fields.get("dishName"),
      allergens: fields.getAll("allergens"), budgetRupees: fields.get("budgetRupees"),
      budgetMode: fields.get("budgetMode"), maxMinutes: Number(fields.get("maxMinutes")),
      minSpice: Number(fields.get("minSpice"))
    })
  });
  const data = await response.json();
  if (!response.ok) return { error: data.error.message as string };
  return { results: data.results as Match[] };
}

export function DishSearch() {
  const form = useRef<HTMLFormElement>(null);
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ results?: Match[]; error?: string }>({});
  const [sort, setSort] = useState("eta");
  const loading = !state.results && !state.error;

  function runSearch() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    search(form.current!, controller.signal).then(result => {
      if (!controller.signal.aborted) setState(result);
    }).catch(() => {
      if (!controller.signal.aborted) setState({ error: "Could not reach the catalogue. Please try again." });
    });
  }

  useEffect(() => {
    runSearch();
    return () => active.current?.abort();
  }, []);

  function submit() {
    setState({});
    runSearch();
  }

  return (
    <div className="workspace">
      <form className="filters panel" ref={form} onSubmit={event => { event.preventDefault(); submit(); }}>
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-bold">
            <span className="text-accent"><Icon name="sliders" size={21} /></span>Filters
          </h2>
          <button type="button" className="reset" onClick={() => {
            form.current?.reset();
            setSort("eta");
            submit();
          }}>Reset</button>
        </div>

        <label className="control search-box">
          <Icon name="search" size={20} />
          <input name="dishName" type="search" placeholder="Search for a dish" aria-label="Dish name" />
        </label>
        <label>Dietary preference
          <span className="control">
            <select name="diet" defaultValue="veg">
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
              <input name="budgetRupees" type="number" min="0" step="0.01" required defaultValue="300" />
            </span>
          </label>
          <label>Max delivery
            <span className="control">
              <input name="maxMinutes" type="number" min="0" required defaultValue="30" />
              <span>min</span>
            </span>
          </label>
        </div>
        <div className="budget-mode flex gap-4">
          <label><input type="radio" name="budgetMode" value="under" defaultChecked /> Under</label>
          <label><input type="radio" name="budgetMode" value="upTo" /> Up to</label>
        </div>

        <fieldset>
          <legend>Minimum spice level</legend>
          <div className="spice grid grid-cols-6 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map(level => (
              <label key={level}>
                <input type="radio" className="sr-only" name="minSpice" value={level} defaultChecked={level === 4} />
                <span>{level}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-between text-xs font-normal text-muted mt-1.5"><span>Mild</span><span>Hot</span></div>
        </fieldset>

        <fieldset>
          <legend>Allergens to avoid</legend>
          <div className="allergens flex flex-wrap gap-2">
            {Object.entries(allergens).map(([tag, name]) => (
              <label key={tag}>
                <input className="sr-only" type="checkbox" value={tag} name="allergens" defaultChecked={tag === "peanut"} />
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
          <h1 aria-live="polite">Matching dishes {state.results && <span>{state.results.length}</span>}</h1>
          <label className="sort">
            <Icon name="sort" size={17} />
            <select aria-label="Sort dishes" value={sort} onChange={event => setSort(event.target.value)}>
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
        {state.results && state.results.length > 0 && (
          <>
            <DishCards matches={state.results} sort={sort} />
            <p className="note">Photos are illustrative. Allergen filters use the catalogue’s declared tags.</p>
          </>
        )}
      </section>
    </div>
  );
}
