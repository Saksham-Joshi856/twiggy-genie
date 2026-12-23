-- Keep tighter instructions with the draft, independently of the saved profile.
ALTER TABLE "Cart"
    ADD COLUMN "maxPaise" INTEGER,
    ADD COLUMN "maxMinutes" INTEGER,
    ADD COLUMN "requestedDiet" "Diet",
    ADD COLUMN "excludedAllergens" "Allergen"[] NOT NULL DEFAULT ARRAY[]::"Allergen"[],
    ADD CONSTRAINT "Cart_budget" CHECK ("maxPaise" >= 0),
    ADD CONSTRAINT "Cart_delivery" CHECK ("maxMinutes" >= 0),
    ADD CONSTRAINT "Cart_allergens" CHECK (array_position("excludedAllergens", NULL) IS NULL);
