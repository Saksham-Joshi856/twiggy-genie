const paths = {
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1",
  leaf: "M20.5 3c-3 3-9 1-14 5a7 7 0 0 0 10 10c4-4 4.5-10 4-15ZM3 21l11-10",
  wallet: "M3 7V6a2 2 0 0 1 2-2l12-2v5M3 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM21 11h-5a3 3 0 0 0 0 6h5M16 14h.1",
  shield: "M12 2c3 2 6 3 9 4v5c0 5-4 9-9 11-5-2-9-6-9-11V6c3-1 6-2 9-4ZM8.5 12l2.4 2.4 4.8-5",
  sparkles: "M10 4.5c1.2 6 2.5 7.3 8.5 8.5-6 1.2-7.3 2.5-8.5 8.5C8.8 15.5 7.5 14.2 1.5 13 7.5 11.8 8.8 10.5 10 4.5ZM19 2v6m-3-3h6",
  orders: "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6m-6 5h4",
  cart: "M2 3h3l3 12h11l3-9H6M10 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0Zm10 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5",
  sliders: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3.5 2",
  store: "M4 11v10h16V11M3 7l2-4h14l2 4v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM3 7h18M9 21v-6h6v6",
  sort: "M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4",
  down: "m6 9 6 6 6-6",
  check: "m5 12 4 4L19 6",
  pepper: "M14 6q-1 10-12 14c10 2 17-3 18-10l-6-4ZM17 7q0-4 4-5",
  bowl: "M2 12h20c-1 6-5 9-10 9S3 18 2 12ZM8 8c-3-3 3-3 0-6m7 6c-3-3 3-3 0-6",
  spark: "M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2Z"
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
