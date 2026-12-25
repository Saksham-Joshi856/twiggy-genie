import { AccountProvider } from "../account";
import { CartProvider } from "../cart";
import { SiteHeader } from "../site-header";
import { GenieChat } from "./genie-chat";

export default function GeniePage() {
  return (
    <AccountProvider>
      <CartProvider>
        <SiteHeader />
        <GenieChat />
      </CartProvider>
    </AccountProvider>
  );
}
