"""
Builds FitCraft's food seed files from the downloaded public datasets.

  python -P -E build_foods.py <sr_dir> <fndds_dir> <foundation_json> <indb_xlsx> <out_dir>

Inputs (downloaded with curl, untouched):
  - USDA FoodData Central SR Legacy CSV (2018-04)            public domain / CC0
  - USDA FoodData Central FNDDS 2021-2023 CSV (2024-10-31)   public domain / CC0
  - USDA FoodData Central Foundation Foods JSON (2026-10-29) public domain / CC0
  - Indian Nutrient Databank (INDB.xlsx, Jaacks et al. 2024) CC BY 4.0
Outputs:
  - foods-usda.json  (SR Legacy + Foundation + FNDDS)
  - foods-indb.json  (INDB recipes that pass the plausibility checks)
  - foods-build-report.txt
Nutrient values are copied as published (rounded to 0.1, kcal to 1); nothing is estimated.
"""
import csv, json, re, sys, collections, os

SR, FNDDS, FOUNDATION, INDB, OUT = sys.argv[1:6]
csv.field_size_limit(10**9)
report = []

def rows(path):
    with open(path, encoding='utf-8', newline='') as f:
        yield from csv.DictReader(f)

def r1(v):
    return None if v is None else round(float(v) * 10) / 10

NUT = {'1008': 'kcal', '1003': 'protein', '1005': 'carbs', '1004': 'fat', '1079': 'fibre', '2000': 'sugar', '1093': 'sodium',
       '2047': 'kcal_atw_g', '2048': 'kcal_atw_s', '1050': 'carbs_sum', '1063': 'sugar_nlea'}
# FNDDS food_nutrient.csv uses the legacy nutrient numbers.
NUT_NBR = {'208': 'kcal', '203': 'protein', '205': 'carbs', '204': 'fat', '291': 'fibre', '269': 'sugar', '307': 'sodium'}

def nutrients_csv(d, ids, table=None):
    table = table or NUT
    out = collections.defaultdict(dict)
    for r in rows(os.path.join(d, 'food_nutrient.csv')):
        k = table.get(r['nutrient_id'])
        if k and r['fdc_id'] in ids and r['amount'] != '':
            out[r['fdc_id']][k] = float(r['amount'])
    return out

def complete(n):
    kcal = n.get('kcal', n.get('kcal_atw_s', n.get('kcal_atw_g')))
    carbs = n.get('carbs', n.get('carbs_sum'))
    if kcal is None or n.get('protein') is None or n.get('fat') is None or carbs is None:
        return None
    return [round(kcal), r1(n['protein']), r1(carbs), r1(n['fat']), r1(n.get('fibre')), r1(n.get('sugar', n.get('sugar_nlea'))), r1(n.get('sodium'))]

# ------------------------------------------------------------------ names and categories

class _Brands:
    """Brand names are written in capitals in USDA descriptions (KELLOGG'S, McDONALD'S)."""
    WORDS = re.compile(r"\b(Nabisco|Archway|Andrea's|Pillsbury|Kraft|Kellogg|Keebler|Campbell|Hormel|Heinz|Oscar Mayer|Tyson|Banquet|Stouffer|Swanson|Kashi|Quaker|Nestle|Gerber|Beech-Nut|Yoplait|Dannon|Hostess|Sunshine|Lance|Mission|Martha White|Pepperidge|Murray|Mother's|George Weston|Interstate|Protein powder|Whey protein|Energy Drink)\b", re.I)
    def search(self, d):
        if self.WORDS.search(d): return True
        return re.search(r'[A-Z]{3,}', re.sub(r'\b(NFS|USDA|NS|II|III|NFSMI)\b', '', d))
BRANDS = _Brands()
MUST_FNDDS = set(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'must_fndds_ids.txt')).read().split())
MUST = set(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'must_ids.txt')).read().split())
DROP_WORDS = [', regular', ', enriched', ', unenriched', ', without salt', ', NFS', ', ready-to-eat', ', ready-to-drink',
              ', all commercial varieties', ', commercial', ', prepared-from-recipe', ', home-prepared', ', home recipe']

DROP_SEGMENTS = {'regular', 'enriched', 'unenriched', 'without salt', 'nfs', 'ready-to-eat', 'ready-to-drink', 'all commercial varieties',
                 'commercial', 'commercially prepared', 'prepared-from-recipe', 'home-prepared', 'home recipe', 'year round average'}

def clean_name(s):
    s = re.sub(r'\s*\((?:[^)]*(?:Includes|USDA|formerly|NFSMI|includes)[^)]*)\)', '', s)
    segs = [x.strip() for x in s.split(',')]
    segs = [x for x in segs if x and x.lower() not in DROP_SEGMENTS]
    s = re.sub(r'\s+', ' ', ', '.join(segs)).strip()
    return s[0].upper() + s[1:] if s else s

SR_CAT = {
    'Dairy and Egg Products': 'dairy', 'Spices and Herbs': 'condiment', 'Fats and Oils': 'fat', 'Poultry Products': 'meat',
    'Soups, Sauces, and Gravies': 'soup', 'Sausages and Luncheon Meats': 'meat', 'Breakfast Cereals': 'grain',
    'Fruits and Fruit Juices': 'fruit', 'Pork Products': 'meat', 'Vegetables and Vegetable Products': 'vegetable',
    'Nut and Seed Products': 'nut', 'Beef Products': 'meat', 'Beverages': 'drink', 'Finfish and Shellfish Products': 'fish',
    'Legumes and Legume Products': 'legume', 'Lamb, Veal, and Game Products': 'meat', 'Baked Products': 'bread',
    'Sweets': 'sweet', 'Cereal Grains and Pasta': 'grain', 'Fast Foods': 'dish', 'Meals, Entrees, and Side Dishes': 'dish',
    'Snacks': 'snack', 'Restaurant Foods': 'dish',
}

def refine_cat(cat, name):
    n = name.lower()
    if n.startswith('egg') or n.startswith('eggs'): return 'egg'
    if cat == 'fruit' and 'juice' in n: return 'drink'
    if cat == 'soup' and ('sauce' in n or 'gravy' in n): return 'condiment'
    if cat == 'bread' and re.search(r'\b(cake|cookie|cookies|brownie|pie|doughnut|danish|pastry|sweet roll|cheesecake)\b', n): return 'sweet'
    if cat == 'dairy' and re.search(r'\b(milk|buttermilk|kefir)\b', n) and 'powder' not in n and 'dry' not in n and 'cheese' not in n: return 'drink' if 'shake' in n else 'dairy'
    return cat

def household_from_portions(portions):
    """portions: list of (label, grams). Returns density g/ml, piece g, serving g, measures."""
    density = piece = serving = None
    measures = []
    seen = set()
    for label, g in portions:
        if not g or g <= 0: continue
        l = label.strip()
        key = l.lower()
        if not l or key in seen or 'quantity not specified' in key or key.startswith('guideline amount') or 'racc' in key: continue
        seen.add(key)
        measures.append((l[:60], round(g, 1)))
        m = re.match(r'^(\d+(?:\.\d+)?|\d+/\d+)\s*(cup|cups|tbsp|tablespoon|tsp|teaspoon|fl oz)\b(?!.*\b(?:dry|uncooked|unprepared|crumbs|chopped|sliced|diced|shredded|cubed|pieces|halves|whole|mashed|pureed)\b)', key)
        if m and density is None:
            amt = m.group(1)
            amt = float(amt.split('/')[0]) / float(amt.split('/')[1]) if '/' in amt else float(amt)
            ml = {'cup': 236.6, 'cups': 236.6, 'tbsp': 14.79, 'tablespoon': 14.79, 'tsp': 4.93, 'teaspoon': 4.93, 'fl oz': 29.57}[m.group(2)]
            d = g / (amt * ml)
            if 0.2 <= d <= 1.6: density = round(d, 2)
        if piece is None and re.search(r'\b(medium|piece|slice|each|fruit|egg|roll|bun|patty|link|bar|cookie|muffin|bagel|tortilla|sandwich|burrito|taco|serving|item|small|large)\b', key) and not re.search(r'\b(cup|tbsp|tsp|oz|lb)\b', key):
            if re.search(r'\bmedium\b', key) or piece is None:
                piece = round(g, 1)
    for label, g in portions:
        if re.search(r'\bmedium\b', label.lower()) and g and g > 0:
            piece = round(g, 1)
            break
    serving = piece or (measures[0][1] if measures else None)
    return density, piece, serving, measures[:6]

# ------------------------------------------------------------------ SR Legacy

def build_sr():
    cats = {r['id']: r['description'] for r in rows(os.path.join(SR, 'food_category.csv'))}
    foods = {}
    for r in rows(os.path.join(SR, 'food.csv')):
        cat = cats.get(r['food_category_id'])
        if cat not in SR_CAT: continue
        d = r['description']
        if r['fdc_id'] in MUST:
            foods[r['fdc_id']] = {'name': d, 'cat': SR_CAT[cat], 'srcat': cat, 'must': True}
            continue
        if BRANDS.search(d): continue
        dl = d.lower()
        if any(w in dl for w in ['babyfood', 'infant', 'toddler', 'usda commodity', 'school lunch', 'child nutrition', 'dehydrated',
               'freeze-dried', 'unprepared', 'dry mix', 'concentrate', 'by-products', 'separable fat', 'imported', 'reduced sodium',
               'low sodium', 'formulated', 'with salt', 'mechanically', 'variety meats', 'for food service', 'industrial', 'nutritional supplement',
               'protein supplement', 'fortified', 'with added', 'puddings,', 'shortening', 'frozen,', 'canned, drained', 'game', 'select grade',
               'choice grade', 'heated', 'microwaved', 'trimmed to 1/4', 'trimmed to 1/8"', 'restaurant, family style', 'leavening', 'stabilized']):
            continue
        foods[r['fdc_id']] = {'name': d, 'cat': SR_CAT[cat], 'srcat': cat}
    ndb = {r['fdc_id']: r['NDB_number'] for r in rows(os.path.join(SR, 'sr_legacy_food.csv'))}
    nut = nutrients_csv(SR, set(foods))
    portions = collections.defaultdict(list)
    for r in rows(os.path.join(SR, 'food_portion.csv')):
        if r['fdc_id'] in foods:
            amt = r['amount'] or '1'
            amt = amt[:-2] if amt.endswith('.0') else amt
            portions[r['fdc_id']].append((f"{amt} {r['modifier']}".strip(), float(r['gram_weight'] or 0)))
    out = []
    for fid, f in foods.items():
        n = complete(nut.get(fid, {}))
        if not n: continue
        f.update(id=fid, n=n, ndb=ndb.get(fid), portions=portions.get(fid, []))
        out.append(f)
    return out

def cooking_state(name):
    n = name.lower()
    if re.search(r'\braw\b', n): return 'raw'
    if re.search(r'\b(cooked|boiled|roasted|grilled|baked|broiled|braised|fried|steamed|stewed|simmered|toasted|pan-broiled|pan-fried|scrambled|poached)\b', n): return 'cooked'
    return 'other'

STATE_WORDS = {'raw', 'cooked', 'boiled', 'drained', 'roasted', 'baked', 'grilled', 'broiled', 'braised', 'fried', 'steamed', 'stewed'}

def score_sr(f):
    n = f['name'].lower()
    s = -n.count(',') * 1.0 - len(n) / 60
    st = cooking_state(n)
    if f['cat'] in ('fruit', 'vegetable', 'nut') and st == 'raw': s += 2
    if f['cat'] in ('meat', 'fish', 'grain', 'legume', 'egg') and st == 'cooked': s += 2
    if f['cat'] in ('meat',) and st == 'raw': s -= 2
    if 'canned' in n: s -= 1.5
    if 'frozen' in n: s -= 1.5
    if 'lean only' in n: s += 0.5
    if 'lean and fat' in n: s -= 0.5
    return s

QUOTA = {'vegetable': 150, 'fruit': 110, 'dairy': 70, 'egg': 10, 'legume': 60, 'grain': 70, 'bread': 60, 'nut': 45, 'meat': 110,
         'fish': 70, 'drink': 45, 'sweet': 45, 'fat': 25, 'condiment': 40, 'snack': 30, 'dish': 45, 'soup': 15}

def pick_sr(foods):
    must = [f for f in foods if f.get('must')]
    foods = [f for f in foods if not f.get('must')]
    report.append(f'SR staples always included: {len(must)}')
    groups = collections.defaultdict(list)
    for f in foods:
        segs = [x.strip().lower() for x in f['name'].split(',')]
        segs = [x for x in segs if x not in STATE_WORDS]
        key = (f['cat'], ' '.join(segs[:2]), cooking_state(f['name']))
        groups[key].append(f)
    best = [max(g, key=score_sr) for g in groups.values()]
    by_cat = collections.defaultdict(list)
    for f in best: by_cat[f['cat']].append(f)
    chosen = []
    for cat, lst in by_cat.items():
        lst.sort(key=score_sr, reverse=True)
        chosen += lst[: QUOTA.get(cat, 20)]
        report.append(f'SR {cat}: {min(len(lst), QUOTA.get(cat, 20))} of {len(lst)} concepts')
    return must + chosen

# ------------------------------------------------------------------ Foundation

def build_foundation():
    data = json.load(open(FOUNDATION, encoding='utf-8'))['FoundationFoods']
    out = []
    for f in data:
        d = f['description']
        dl = d.lower()
        if BRANDS.search(d) or any(w in dl for w in ['dry mix', 'powder', 'unprepared', 'frozen', 'flour,']): continue
        n = {}
        for x in f.get('foodNutrients', []):
            k = NUT.get(str(x['nutrient']['id']))
            if k and x.get('amount') is not None and k not in n: n[k] = float(x['amount'])
        nn = complete(n)
        if not nn: continue
        cat = refine_cat(SR_CAT.get(f.get('foodCategory', {}).get('description'), 'other'), d)
        portions = []
        for p in f.get('foodPortions', []):
            unit = p.get('measureUnit', {}).get('name', '')
            if unit == 'RACC': continue
            amt = p.get('amount') or p.get('value') or 1
            amt = int(amt) if float(amt).is_integer() else amt
            label = f"{amt} {unit if unit != 'undetermined' else ''} {p.get('modifier') or ''}".replace('  ', ' ').strip()
            portions.append((label, p.get('gramWeight') or 0))
        out.append({'id': str(f['fdcId']), 'name': d, 'cat': cat, 'n': nn, 'ndb': str(f.get('ndbNumber') or ''), 'portions': portions})
    return out

# ------------------------------------------------------------------ FNDDS

FNDDS_SKIP_CATS = re.compile(r'^(Baby|Formula|Human milk|Protein and nutritional powders|Not included|Diet |Sugar substitutes|Nutrition bars|Enhanced water|Bottled water|Tap water)')
FNDDS_CAT = [
    (r'Milk|Yogurt|Cheese|Cottage', 'dairy'), (r'shakes|Smoothies|Coffee|Tea|Beer|Wine|Liquor|juice|drinks|Soft drinks|water', 'drink'),
    (r'Beef|Pork|Lamb|Chicken|Turkey|Liver|Cold cuts|Bacon|Frankfurters|Sausages', 'meat'), (r'Fish|Shellfish', 'fish'),
    (r'Eggs', 'egg'), (r'Beans, peas|legume dishes', 'legume'), (r'Nuts', 'nut'), (r'Soups|Ramen', 'soup'),
    (r'mixed dishes|Macaroni|Fried rice|Stir-fry|Egg rolls|Burritos|Nachos|Mexican|Pizza|Burgers|sandwiches|Turnovers|Vegetable dishes', 'dish'),
    (r'^Rice$|Pasta, noodles|cereal|Oatmeal|Grits', 'grain'), (r'breads|Rolls|Bagels|Tortillas$|Biscuits|Pancakes', 'bread'),
    (r'chips|Popcorn|Pretzels|Crackers|Cereal bars', 'snack'), (r'Cakes|Cookies|Doughnuts|Candy|Ice cream|Pudding|Gelatins|Jams|Sugars', 'sweet'),
    (r'Butter|Margarine|Mayonnaise|dressings|Cream', 'fat'), (r'condiments|Olives|sauces|gravies|Dips', 'condiment'),
    (r'potatoes|French fries|vegetables|Vegetables|Tomatoes|Carrots|Broccoli|Spinach|Lettuce|beans|Cabbage|Onions|Corn|Coleslaw', 'vegetable'),
    (r'Apples|Bananas|Grapes|Peaches|Strawberries|berries|Citrus|Melons|Dried fruits|fruits|Pears|Pineapple|Mango', 'fruit'),
]
FNDDS_DROP = ['NS as to', 'from frozen', 'reduced fat', 'lower sodium', 'low sodium', 'reduced sodium', 'fat free', 'nonfat', 'lowfat',
              'diet', 'sugar free', 'light', 'from school', 'baby', 'infant', 'canned, reduced', 'with sugar substitute', 'decaffeinated',
              'meatless', 'from fast food / restaurant, lower', 'whole grain white', 'made with oil', 'made with margarine', 'made with butter',
              'made with low fat', 'made with reduced fat', 'with low fat', 'with nonfat']
FNDDS_QUOTA = {'dish': 230, 'soup': 25, 'bread': 35, 'grain': 30, 'sweet': 45, 'drink': 35, 'meat': 30, 'fish': 20, 'egg': 12, 'legume': 15,
               'vegetable': 35, 'fruit': 15, 'snack': 15, 'dairy': 15, 'fat': 8, 'condiment': 12, 'nut': 6}

def build_fndds():
    wweia = {r['wweia_food_category']: r['wweia_food_category_description'] for r in rows(os.path.join(FNDDS, 'wweia_food_category.csv'))}
    cat_of = {r['fdc_id']: wweia.get(r['wweia_category_number'], '') for r in rows(os.path.join(FNDDS, 'survey_fndds_food.csv'))}
    foods = {}
    for r in rows(os.path.join(FNDDS, 'food.csv')):
        d = r['description']
        w = cat_of.get(r['fdc_id'], '')
        if r['fdc_id'] in MUST_FNDDS:
            cat = next((c for pat, c in FNDDS_CAT if re.search(pat, w)), 'other')
            foods[r['fdc_id']] = {'id': r['fdc_id'], 'name': d, 'cat': refine_cat(cat, d), 'wweia': w, 'must': True}
            continue
        if not w or FNDDS_SKIP_CATS.search(w) or re.search(r'\([^)]*[A-Z][a-z]+[^)]*\)', d) and re.search(r"\((?:[A-Z][a-zA-Z'&]+ ?)+", d):
            continue
        if any(x.lower() in d.lower() for x in FNDDS_DROP): continue
        cat = next((c for pat, c in FNDDS_CAT if re.search(pat, w)), 'other')
        foods[r['fdc_id']] = {'id': r['fdc_id'], 'name': d, 'cat': refine_cat(cat, d), 'wweia': w}
    nut = nutrients_csv(FNDDS, set(foods), NUT_NBR)
    portions = collections.defaultdict(list)
    for r in rows(os.path.join(FNDDS, 'food_portion.csv')):
        if r['fdc_id'] in foods and r['portion_description'] and float(r['gram_weight'] or 0) > 0:
            portions[r['fdc_id']].append((r['portion_description'], float(r['gram_weight'])))
    inputs = collections.defaultdict(list)
    for r in rows(os.path.join(FNDDS, 'input_food.csv')):
        if r['fdc_id'] in foods: inputs[r['fdc_id']].append(r)
    out = []
    for fid, f in foods.items():
        n = complete(nut.get(fid, {}))
        if not n: continue
        ins = inputs.get(fid, [])
        f.update(n=n, portions=portions.get(fid, []), single_sr=ins[0]['sr_code'] if len(ins) == 1 and ins[0]['sr_code'] else None)
        out.append(f)
    return out

POPULAR = re.compile(r'^(pizza|hamburger|cheeseburger|burrito|taco|quesadilla|enchilada|nachos|sushi|pad thai|lo mein|chow mein|fried rice|spaghetti|lasagna|macaroni|ramen|pho|pasta|ravioli|fettuccine|chicken nuggets|chicken tenders|chicken fillet|fish sticks|hot dog|frankfurter sandwich|submarine|gyro|falafel|hummus|pancake|waffle|french toast|omelet|egg, |eggs, |bagel|croissant|muffin|doughnut|egg roll|spring roll|dumpling|wonton|teriyaki|stir fry|general tso|orange chicken|sweet and sour|beef stew|pot roast|meatballs|fried chicken|chicken wing|couscous|quinoa|paella|risotto|gnocchi|empanada|tamale|pupusa|arepa|.*curry|biryani|dal\b|bread, naan|bread, chappatti|idli|dosa|samosa|pakora|palak|chana|channa|lentil curry|kimchi|bibimbap|poke|ceviche|shawarma|kebab|souvlaki|moussaka|tabbouleh|caesar salad|chicken salad|tuna salad|potato salad|soup|chili|grilled cheese|peanut butter and jelly|rice, white|rice, brown|oatmeal|yogurt|smoothie|coffee|tea|milk shake|ice cream|cake|cookie|brownie|pie, apple|cheesecake|french fries|potato, mashed|potato, baked|nachos|salad, |sandwich|wrap|chicken, |beef, |pork, |fish, |shrimp)', re.I)

def pick_fndds(foods):
    must = [f for f in foods if f.get('must')]
    foods = [f for f in foods if not f.get('must')]
    report.append(f'FNDDS dishes always included: {len(must)}')
    groups = collections.defaultdict(list)
    for f in foods:
        segs = [x.strip().lower() for x in f['name'].split(',')]
        groups[(f['cat'], ' '.join(segs[:2]) if f['cat'] == 'dish' else segs[0])].append(f)
    order = lambda f: (0 if POPULAR.search(f['name']) else 1, f['name'].count(','), len(f['name']))
    best = [min(g, key=order) for g in groups.values()]
    by_cat = collections.defaultdict(list)
    for f in best: by_cat[f['cat']].append(f)
    chosen = []
    for cat, lst in by_cat.items():
        lst.sort(key=order)
        q = FNDDS_QUOTA.get(cat, 0)
        chosen += lst[:q]
        report.append(f'FNDDS {cat}: {min(len(lst), q)} of {len(lst)} concepts')
    return must + chosen

# ------------------------------------------------------------------ INDB

INDB_FATTY_OK = re.compile(r'burfi|ladoo|chikki|chutney|dressing|mayonnaise|icing|biscuit|cookie|pastry|horn|drops|shells|halwa|pickle', re.I)
INDB_MANUAL_EXCLUDE = {
    # Boiling water counted as eaten (45 kcal/100 g for a boiled egg).
    'ASC056': 'boiling water counted in the weight',
    # Dry-basis weights for dishes eaten soaked or cooked (per 100 g far above the cooked dish).
    'BFP044': 'raw-weight basis (dry flakes)', 'BFP577': 'raw-weight basis', 'BFP578': 'raw-weight basis', 'BFP554': 'raw-weight basis',
    'BFP148': 'oil for the pan counted as eaten',
}
UNIT_RANGE = {  # plausible grams for one serving unit
    'bowl': (60, 400), 'small bowl': (40, 300), 'curry bowl': (80, 400), 'soup bowl': (150, 450), 'plate': (80, 500), 'small plate': (50, 300),
    'glass': (150, 400), 'tall glass': (200, 450), 'juice glass': (100, 250), 'cup': (100, 300), 'tea cup': (100, 250),
    'tablespoon': (8, 40), 'teaspoon': (3, 15),
}
PIECE_UNITS = re.compile(r'piece|chapati|roti|parantha|poori|naan|bhatura|dosa|idli|uttapam|appam|cheela|pancake|egg|omelette|samosa|vada|cutlet|kabab|kebab|kofta|ladoo|burfi|biscuit|cookie|slice|triangle|sandwich|toast|tikki|patty|pakora|dhokla|thepla|khakhra|pesarattu|puttu|roll|bun|tart|pie|pastry|puff|gulab jamun|kulfi|bonda|kachori|muthia|chop|fillet|cake|gunjia|malqura|tukra|square|finger|straw|shell|horn|potato|capsicum|brinjal|tomato|cookies|swan|nest|candy|ribbon|gingerman|meringue|aigrette|mulik/fritter', re.I)
PIECE_RANGE = (5, 350)

def indb_category(name):
    n = name.lower()
    if 'ice cream' not in n and 'with milk' not in n and re.search(r'^(hot |cold |iced |instant |espreso |steeped hot |kashmiri )?(tea|coffee|cocoa|chocolate)\b|milkshake|lassi|sharbat|juice|punch|lemonade|cooler|thandai|smoothie|canjee|jal jeera|egg nog|drink|mintade|gingo|kesariya doodh|saffron milk|kehwa|chai', n): return 'drink'
    for pat, cat in [
        (r'\bsoup|consomme|stock\b', 'soup'),
        (r'chapati|roti|parantha|paratha|poori|naan|bhatura|dosa|idli|uttapam|appam|cheela|chilla|thepla|khakhra|pesarattu|puttu|pancake|bread|toast|sandwich|handvo|dhokla|khaman', 'bread'),
        (r'kheer|halwa|burfi|ladoo|cake|cookie|biscuit|ice cream|pudding|custard|souffle|mousse|jamun|rasgulla|rasmalai|chum chum|payasam|phirni|kulfi|shrikhand|rabri|pastry|tart|pie\b|sweet|murabba|jam\b|jelly|squash|icing|gateau|pavlova|meringue|chikki|candy|malpua|mal pua|gunjia|ghujia|kesari|chhena|putharekulu|eclair|swiss roll|flan|horn|bun|fool|melba|sundae|whip|delight|crumb|frosting', 'sweet'),
        (r'chutney|pickle|achaar|achar|sauce|masala$|powder|dip\b|dressing|mayonnaise|puree|ketchup|baghar|tadka|preserves|panch phoran|filling', 'condiment'),
        (r'pulao|biryani|biriyani|rice|khichdi|khichri|khitchdi|tahar|bhat\b|bath\b', 'grain'),
        (r'upma|poha|daliya|porridge|flakes|murmura|puffed|cornflakes|noodles|chowmein|pasta|spaghetti|macaroni|lasagne|fettuccine|penne|couscous', 'grain'),
        (r'pakora|pakoda|samosa|vada|cutlet|kebab|kabab|tikki|chaat|chat\b|bhel|sev\b|papdi|murukku|mathri|namak paras|chips|bonda|fritter|spring roll|patties|balls|kachori|muthia', 'snack'),
        (r'\begg\b|omelette|omlet', 'egg'),
        (r'salad|slaw', 'dish'),
        (r'raita', 'dairy'),
    ]:
        if re.search(pat, n): return cat
    return 'dish'

DESCRIPTOR = re.compile(r'^(with|without|english|indian|dry|wet|toasted|curry|salted|steamed|baked|stirred|vegetarian|thin|medium|thick|grilled|plain|sweet)\b', re.I)

def slash_variants(text):
    m = re.search(r"([\w'-]+)/([\w'-]+)", text)
    if not m: return [text]
    return [text[:m.start()] + w + text[m.end():] for w in (m.group(1), m.group(2))]

def indb_names(name):
    name = re.sub(r'\s+', ' ', name.replace('�', ' ')).strip()
    groups = re.findall(r'\(([^()]*)\)', name)
    local_groups = [g for g in groups if g and not DESCRIPTOR.search(g.strip()) and g.strip()[0].isupper()]
    base = name
    for g in local_groups: base = base.replace(f'({g})', '')
    base = re.sub(r'\(\s*(\([^()]*\)\s*)*\)', '', base)  # empty or descriptor-only groups left behind
    base = re.sub(r'(\([^()]*\))(\s*\1)+', r'\1', base)  # a descriptor repeated
    base = re.sub(r'\s+', ' ', base).strip()
    locals_ = []
    for g in local_groups:
        for part in re.split(r'[;/,]| or ', g):
            part = part.strip(' .')
            if len(part) >= 3: locals_.append(part)
    syn = []
    for t in [base] + locals_:
        for v in slash_variants(t):
            v = re.sub(r'\s*\([^)]*\)', '', v).strip().lower()
            if len(v) >= 3 and v not in syn: syn.append(v)
    display = f"{base} ({locals_[0]})" if locals_ else base
    return display, syn

def build_indb():
    import openpyxl
    wb = openpyxl.load_workbook(INDB, read_only=True, data_only=True)
    rs = list(wb.worksheets[0].iter_rows(values_only=True))
    ix = {k: i for i, k in enumerate(rs[0])}
    out, excluded = [], []
    for r in rs[1:]:
        code, name = r[0], (r[1] or '').strip()
        g = lambda k: r[ix[k]]
        kcal, fat = g('energy_kcal'), g('fat_g')
        if code is None or kcal is None: continue
        if code in INDB_MANUAL_EXCLUDE:
            excluded.append((code, name, INDB_MANUAL_EXCLUDE[code])); continue
        if re.match(r'BFP5(4[6-9]|5\d|60)$', code):
            excluded.append((code, name, 'infant food')); continue
        if fat and fat > 30 and not INDB_FATTY_OK.search(name):
            excluded.append((code, name, f'frying oil counted as eaten ({round(fat)} g fat per 100 g)')); continue
        if indb_category(name) == 'grain' and kcal > 260 and (fat or 0) < 15:
            excluded.append((code, name, f'raw-weight basis (dry grain, {round(kcal)} kcal per 100 g)')); continue
        unit = (g('servings_unit') or '').strip()
        sk = g('unit_serving_energy_kcal')
        grams = round(sk / kcal * 100, 1) if kcal and sk else None
        measure = None
        if grams and unit:
            lo, hi = UNIT_RANGE.get(unit, PIECE_RANGE if PIECE_UNITS.search(unit) else (0, 0))
            if lo <= grams <= hi:
                measure = (f'1 {unit}', grams)
        n = [round(kcal), r1(g('protein_g')), r1(g('carb_g')), r1(fat), r1(g('fibre_g')), r1(g('freesugar_g')), r1(g('sodium_mg'))]
        is_piece = bool(measure and PIECE_UNITS.search(unit) and unit not in UNIT_RANGE)
        display, local = indb_names(name)
        out.append({'id': code, 'name': display, 'local': local, 'cat': indb_category(name), 'n': n, 'measure': measure, 'piece': measure[1] if is_piece else None})
    report.append(f'INDB: {len(out)} kept, {len(excluded)} excluded')
    for e in excluded: report.append(f'  INDB excluded {e[0]} {e[1]}: {e[2]}')
    return out

# ------------------------------------------------------------------ output

def ts_str(s):
    return json.dumps(s, ensure_ascii=False)

def write_json(rows, path):
    body = ',\n'.join('  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows)
    open(path, 'w', encoding='utf-8', newline='\n').write('[\n' + body + '\n]\n')

def emit_usda(items, path):
    rows = []
    for f in items:
        obj = {'ref': f['ref'], 'ds': f['dataset'], 'name': f['display'], 'usda': f['name'], 'cat': f['cat'], 'n': f['n']}
        if f.get('density'): obj['density'] = f['density']
        if f.get('piece'): obj['piece'] = f['piece']
        if f.get('serving'): obj['serving'] = f['serving']
        obj['m'] = [[l, g] for l, g in f['measures']]
        rows.append(obj)
    write_json(rows, path)

def emit_indb(items, path):
    rows = []
    for f in items:
        obj = {'code': f['id'], 'name': f['name'], 'local': f['local'], 'cat': f['cat'], 'n': f['n']}
        if f['measure']: obj['serving'] = [f['measure'][0], f['measure'][1]]
        if f['piece']: obj['piece'] = f['piece']
        rows.append(obj)
    write_json(rows, path)

def main():
    sr = pick_sr(build_sr())
    fnd = build_foundation()
    fn_all = build_fndds()
    fn = pick_fndds(fn_all)
    # FNDDS portions for SR/Foundation foods via single-ingredient FNDDS foods.
    by_sr = collections.defaultdict(list)
    for f in fn_all:
        if f['single_sr']: by_sr[f['single_sr']].append(f)
    items, names = [], set()
    def add(f, dataset):
        portions = list(f['portions'])
        extra = by_sr.get(f.get('ndb') or '', [])
        fndds_portions = [p for e in extra for p in e['portions']]
        density, piece, serving, measures = household_from_portions(fndds_portions + portions if fndds_portions else portions)
        display = clean_name(f['name'])
        key = display.lower()
        if key in names: return
        names.add(key)
        items.append({**f, 'ref': f'fdc:{f["id"]}', 'display': display, 'dataset': dataset, 'density': density, 'piece': piece, 'serving': serving,
                      'measures': measures, 'cat': refine_cat(f['cat'], f['name'])})
    for f in fnd: add(f, 'foundation')
    for f in sr: add(f, 'sr')
    for f in fn: add(f, 'fndds')
    emit_usda(items, os.path.join(OUT, 'foods-usda.json'))
    indb = build_indb()
    emit_indb(indb, os.path.join(OUT, 'foods-indb.json'))
    c = collections.Counter(i['dataset'] for i in items)
    report.insert(0, f'USDA foods: {len(items)} ({dict(c)}); INDB recipes: {len(indb)}')
    open(os.path.join(OUT, 'foods-build-report.txt'), 'w', encoding='utf-8').write('\n'.join(report) + '\n')
    print(report[0])

main()
