import { cuisines } from "./catalogue-view";
import { Icon } from "./symbols";

type Cuisine = typeof cuisines[number];

// Original line illustrations for the eight catalogue filters.
const drawings: Record<Cuisine, string> = {
  "South Indian": "M5 28Q2 33 14 38T42 33Q46 28 39 25M7 26l24-16q7-2 9 7L16 34M7 26c3-5 12 5 9 8s-11-4-9-8ZM14 24l16-10M20 25l15-10M27 31q6 4 10-2",
  "North Indian": "M7 21h34q-2 15-17 15T7 21ZM8 25q-6 1-5-5h4m33 5q6 1 5-5h-4M15 38h18M12 20l4-7 7 4 6-5 7 8M21 12q-3-3 0-6m6 3 1-3",
  Biryani: "M9 18h30l-3 5q12 9-3 16H15Q0 32 12 23ZM12 23h24M9 29q15 5 30 0M13 18q-1-5 5-5 1-6 7-3 5-2 7 3 5-1 4 5M20 15l2-1m6 0 1 1M16 27h2m5 0h2m5 0h2",
  Chinese: "M5 23h38q-4 14-19 14T5 23ZM17 40h14M12 23v-6q0-4 4-4t4 4v6m-4 0v-6m8 6v-7m4 7v-8M12 12 42 5M13 15l30-4M9 29h30",
  "Street Food": "M7 20c-2-15 36-15 34 0ZM7 33h34q0 7-7 7H14q-7 0-7-7ZM7 24q4-4 8 0t9 0 9 0 8 0M8 29h12l5 4 6-4h9M17 15l1-1m6 1 1-1m6 1 1 1",
  Healthy: "M5 24h38Q39 39 24 39T5 24ZM23 24C18 9 29 9 37 6q1 15-14 18Zm0 0 8-11M19 23Q7 24 9 11q9 0 10 12Zm14-1q4-7 9-4l-2 5M11 29q12 8 26 0",
  Desserts: "M9 21h30q-3 12-15 12T9 21ZM24 33v6m-7 1h14M11 20a7 7 0 0 1 13 0 7 7 0 0 1 13 0M17 14a7 7 0 0 1 14 0M25 8q0-5 5-5M16 27h16",
  Seafood: "M5 24q14-20 30-4l8-6v20l-8-6Q19 44 5 24ZM15 16q8 8 0 16m-3-9h1M20 14l7-5 3 7M24 21q4 3 0 6m5-5q3 2 0 4M12 9l1-1m-6 6h1"
};

export function FoodCategories({ selected, choose }: { selected: string; choose: (cuisine: Cuisine) => void }) {
  return (
    <div className="cuisine-grid" role="group" aria-label="Filter by cuisine">
      {cuisines.map(name => (
        <button key={name} type="button" aria-pressed={selected === name} onClick={() => choose(name)}>
          <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d={drawings[name]} />
          </svg>
          {name}
          {selected === name && <span><Icon name="check" size={16} /></span>}
        </button>
      ))}
    </div>
  );
}
