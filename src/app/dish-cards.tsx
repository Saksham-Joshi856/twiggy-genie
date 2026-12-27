import { useCart, type SearchLimits } from "./cart";
import type { Food } from "../commerce/food";
import type { findDishes } from "../commerce/search";
import { Icon } from "./symbols";

export type Match = ReturnType<typeof findDishes>[number] & { kind: Food["kind"] };

// The catalogue has no photos. Use illustrations only for dishes they represent.
function illustration(dish: string, variant: number) {
  if (/masala dosa/i.test(dish)) return "dosa";
  if (/kadai paneer/i.test(dish)) return variant % 2 ? "paneer-copper" : "paneer";
  if (/chole bhature/i.test(dish)) return "chole";
  return "";
}

// Search results do not carry a cuisine, so the photo-less card names the dish's
// category from its name. Unknown dishes fall back to the monogram alone.
const cuisines: [RegExp, string][] = [
  [/dosa|idli|vada|pongal|upma|uttapam|sambar|rasam/i, "South Indian"],
  [/biryani|kebab|naan|paneer|chole|dal|curry|tikka|paratha|thali|rogan/i, "North Indian"],
  [/noodle|manchurian|chilli|schezwan|fried rice|momo|chowmein/i, "Chinese"],
  [/fish|prawn|crab|seafood/i, "Seafood"],
  [/cake|kulfi|rabri|gulab|halwa|payasam|ice cream/i, "Desserts"],
  [/pasta|pizza|sandwich|burger/i, "Continental"],
  [/chaat|pani puri|pav bhaji|vada pav|samosa/i, "Street Food"],
];

function cuisineOf(dish: string) {
  return cuisines.find(([test]) => test.test(dish))?.[1];
}

const labels = { veg: "Veg", egg: "Egg", meat: "Non-veg", unknown: "Unknown" };

export function DishCards({ matches, filters }: { matches: Match[]; filters: SearchLimits }) {
  const { busy, add } = useCart();
  const price = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
  return (
    <ul className="cards grid gap-5">
      {matches.map(row => {
        const photo = illustration(row.dish, Number(row.dishId.slice(-1)));
        const cuisine = cuisineOf(row.dish);
        return (
          <li key={row.dishId} className="dish-card panel">
            <div className={"card-media" + (photo ? " has-photo " + photo : " no-photo")}>
              {!photo && <span className="plate-monogram" aria-hidden="true">{row.dish.trim().slice(0, 1)}</span>}
              {!photo && cuisine && <span className="cuisine-tag">{cuisine}</span>}
              <span className={"diet " + row.kind} role="img" aria-label={labels[row.kind]} title={labels[row.kind]} />
              <span className="eta"><Icon name="clock" size={14} />{row.etaMinutes} min</span>
            </div>
            <div className="details">
              <div className="dish-heading">
                <h2>{row.dish}</h2>
              </div>
              <p className="restaurant"><Icon name="store" size={14} /><span>{row.restaurant}</span></p>
              <div className="dish-meta">
                <strong>{price.format(row.totalPaise / 100)}</strong>
                <span className="spice-meter" role="img" aria-label={"Spice level " + row.spiceLevel + " of 5"}>
                  <Icon name="pepper" size={13} />
                  {[1, 2, 3, 4, 5].map(level => (
                    <span key={level} className={level <= row.spiceLevel ? "on" : undefined} />
                  ))}
                </span>
              </div>
              <button type="button" className="cart-add" disabled={busy}
                aria-label={"Add " + row.dish + " from " + row.restaurant + " to cart"}
                onClick={() => add(row.dishId, filters)}><span aria-hidden="true">+</span> Add to cart</button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
