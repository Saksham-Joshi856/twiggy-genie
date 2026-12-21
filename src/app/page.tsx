import { Icon } from "./symbols";
import { DishSearch } from "./dish-search";

export default function Home() {
  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="wrap flex items-center justify-between gap-3 py-5">
          <div className="brand flex items-center">
            <span className="brand-mark" aria-hidden="true" />
            Twiggy<span className="text-accent">&nbsp;Genie</span>
          </div>
          <div className="location flex items-center gap-2">
            <span className="text-accent"><Icon name="pin" size={20} /></span>
            <strong>Bengaluru</strong>
            <span className="demo">Demo location</span>
          </div>
        </div>
      </header>
      <main className="wrap"><DishSearch /></main>
    </>
  );
}
