// Fixed identifiers distinguish seeded accounts from unrelated registrations.
export const demoIdentities = {
  aarav: { id: "76cfdf09-f7bd-484e-a5af-90c0e3fc8f5c", email: "aarav@twiggy.test" },
  meera: { id: "ca9fc72d-b52b-40a3-854b-d259b4799ee6", email: "meera@twiggy.test" }
};

export function isDemoAccount(id: string) {
  return Object.values(demoIdentities).some(account => account.id === id);
}

export function isDemoEmail(email: string) {
  return Object.values(demoIdentities).some(account => account.email === email);
}
