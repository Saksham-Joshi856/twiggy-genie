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

const labels = { veg: "Veg", egg: "Egg", meat: "Non-veg", unknown: "Unknown" };

export function DishCards({ matches, filters }: { matches: Match[]; filters: SearchLimits }) {
  const { busy, add } = useCart();
  const price = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
  return (
    <ul className="cards grid gap-5">
      {matches.map(row => {
        const photo = illustration(row.dish, Number(row.dishId.slice(-1)));
        return (
          <li key={row.dishId} className="dish-card panel">
            <div className={"photo " + photo}>
              {!photo && <Icon name="bowl" size={52} />}
              <span className="eta font-mono"><Icon name="clock" size={15} />{row.etaMinutes} min est.</span>
            </div>
            <div className="details">
              <div className="dish-heading">
                <span className={"diet " + row.kind} role="img" aria-label={labels[row.kind]} title={labels[row.kind]} />
                <span className="diet-label">{labels[row.kind]}</span>
                <h2>{row.dish}</h2>
              </div>
              <p className="restaurant"><Icon name="store" size={15} />{row.restaurant}</p>
              <div className="dish-meta">
                <strong>{price.format(row.totalPaise / 100)}</strong>
                <span className="heat"><Icon name="pepper" size={16} />{row.spiceLevel}/5 spice</span>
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
