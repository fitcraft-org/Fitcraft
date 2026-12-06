# Food photo eval

Measures the precise meal pipeline (`POST /ai/food/photo`): the AI recognises foods and describes portions, FitCraft matches them to the food database, works out grams and nutrients. Run it after changing the prompt (`../meal-prompt.ts`), the matcher (`../../food/match.ts`), the portion maths (`../../food/portion.ts`) or the food data.

```bash
cd backend
pnpm eval:food                              # all cases in cases.json
pnpm eval:food -- --limit 5                 # the first five
pnpm eval:food -- --out eval-food.json      # also save per-case scores
pnpm eval:food -- --cases my/cases.json     # another case file
pnpm eval:food -- --replay eval-food.json   # no AI calls: the model replies saved by --out, through today's pipeline
pnpm eval:food -- --replay eval-food.json --no-stated   # same, ignoring weights the descriptions state
```

`--out` saves the summary, every case's items (the model's names, kind, preparation and fat, the matched food and its `ref`, grams and how they were worked out, kcal and ranges) and the model's raw replies under `recognitions`. `--replay` runs those replies through the current matcher, portion maths and food data, so changes there can be measured without spending AI quota; prompt changes need a live run.

It needs `AI_PROVIDER` and the provider's key in the environment (as for the API). The food database is an in-memory copy seeded from `src/db/seed`, so no real database is touched. Each case is one AI call.

## Metrics

- **Item recall**: share of true items the pipeline found, matched to the true food (`ref`) or one of its `accept` alternatives.
- **kcal MAPE**: mean absolute percentage error of the meal's total kcal.
- **Range coverage**: share of meals whose true kcal is inside the estimate's `kcalRange`.
- **Range width**: mean of (high − low) ÷ estimate. Coverage only means something next to the width.
- **Grams MAPE**: portion error in grams, for the items found.

## Ranges

A meal's kcal range combines three things (`food/meal-estimate.ts`): the portion range (summed over items, because one photo misjudges every portion the same way), each food's composition (±6% for single foods, ±12% for dishes, +10% for a match scoring under 0.8) and cooking fat not yet answered (±3 g of oil per cooked item); the last two are independent per item, so they add in quadrature. The text cases state their weights and their truth uses the same database value as the estimate, so they can't show composition error: calibrate portion ranges with `--replay … --no-stated` (portions judged from the model's description, as for a photo) and composition only with weighed photo cases or packet labels. The aim is 80–90% coverage.

True kcal is computed from the database value of the true food × the weighed grams, so the eval measures recognition and portions, not the database. Give `kcal` on a truth item only when it was measured independently (for example from a packet label).

## Case format

```json
{
  "id": "p01-thali-home",
  "kind": "photo",
  "meal": "lunch",
  "image": "photos/p01-top.jpg",
  "side": "photos/p01-side.jpg",
  "truth": [
    { "label": "roti", "ref": "indb:ASC096", "accept": ["fdc:2707713"], "grams": 74 },
    { "label": "dal", "ref": "recipe:dal_tadka", "accept": ["fdc:2707427"], "grams": 162 }
  ]
}
```

- `kind`: `text` (with `text`: a description that states the portions) or `photo` (with `image`, optional `side`; paths are relative to the case file).
- `ref`: the food's `foods.source_ref`: `fdc:<FDC id>` (USDA), `indb:<INDB code>`, or `recipe:<key>`. Find one with `GET /foods/search?q=` and look at `sourceId`, or search `src/db/seed/data/*.json`.
- `grams`: the edible weight you weighed (see below).

## Adding weighed photo cases

1. Put the empty plate, katori, glass and bowl on a kitchen scale and note each weight (tare).
2. Serve the meal. Weigh each food on its own as you add it (tare between foods) and write down the grams. For a curry in a katori, weigh the filled katori and subtract the empty one. For counted items (rotis, idlis), weigh them together.
3. Take the photos the app asks for: one from above with the whole plate in the frame, in good light; optionally one from the side at plate height. Use the phone's normal camera at about 1024 px on the long side (JPEG, PNG or WebP).
4. If anything is left after eating, weigh what is left and subtract it, or keep it as a separate leftovers case.
5. Save the photos under a folder next to your case file (for example `photos/`), add a case with the weights, and pick the `ref` (and `accept` alternatives) for each food.
6. Only use photos of your own meals, without people's faces, and don't commit photos you aren't allowed to share. Keep private photo sets outside the repo and pass `--cases` with their path.

Aim for a mix: thalis with katoris, single plates, bowls, drinks, packed snacks, street food, and some hard photos (dim light, angled, food hidden under other food), so range coverage means something.
