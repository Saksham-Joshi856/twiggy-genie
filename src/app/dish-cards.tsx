import { useCart, type SearchLimits } from "./cart";
import type { Food } from "../commerce/food";
import type { findDishes } from "../commerce/search";
import { dishPrice, illustration } from "./catalogue-view";
import { Icon } from "./symbols";

export type Match = ReturnType<typeof findDishes>[number] & { kind: Food["kind"] };

const labels = { veg: "Veg", egg: "Egg", meat: "Non-veg", unknown: "Unknown" };

export function DishCards({ matches, filters }: { matches: Match[]; filters: SearchLimits }) {
  const { busy, add } = useCart();
  return (
    <ul className="cards grid gap-5">
      {matches.map(row => {
        const photo = illustration(row.dish, Number(row.dishId.slice(-1)));
        return (
          <li key={row.dishId} className="dish-card panel">
            <div className={"card-media" + (photo ? " has-photo " + photo : " no-photo")}>
              {!photo && <span className="dish-art"><Icon name="bowl" size={48} /></span>}
              <span className="kind-label"><span className={"diet " + row.kind} aria-hidden="true" />{labels[row.kind]}</span>
              <span className="eta"><Icon name="clock" size={14} />{row.etaMinutes} min</span>
            </div>
            <div className="details">
              <div className="dish-heading">
                <h4>{row.dish}</h4>
              </div>
              <p className="restaurant"><Icon name="store" size={14} /><span>{row.restaurant}</span></p>
              <div className="dish-meta">
                <strong>{dishPrice.format(row.totalPaise / 100)}</strong>
                <span className="spice-meter" role="img" aria-label={"Spice level " + row.spiceLevel + " of 5"}>
                  <Icon name="pepper" size={13} />
                  {[1, 2, 3, 4, 5].map(level => (
                    <span key={level} className={level <= row.spiceLevel ? "on" : undefined} />
                  ))}
                </span>
              </div>
              <button type="button" className="cart-add" disabled={busy} aria-busy={busy}
                aria-label={"Add " + row.dish + " from " + row.restaurant + " to cart"}
                onClick={() => add(row.dishId, filters)}><Icon name="cart" size={17} /> Add to cart</button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
