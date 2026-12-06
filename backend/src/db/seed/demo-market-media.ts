/**
 * Media for the sample Marketplace (`pnpm db:seed --demo`): the FitCraft
 * Sneakers collection and the Fitness Shop.
 *
 * Every value is licence-checked media (Pexels or Unsplash) as an absolute
 * `https://` URL, credited per key in docs/credits-crafts.json with
 * "group": "marketplace". Anything that is not an https URL is treated as
 * missing; the API and app work without media.
 *
 * Keys:
 * - `hero`: the collection card on the NFTs tab.
 * - `sneaker`: model photo key → a product-style photo on a dark background.
 * - `closeup`: `knit`, `sole`, `laces` → close-ups shown beside a model.
 * - `shop`: product slug → a product photo.
 */
export interface MarketMedia {
  hero: string | null;
  sneaker: Record<string, string | null>;
  closeup: Record<string, string | null>;
  shop: Record<string, string | null>;
}

export const MARKET_MEDIA: MarketMedia = {
  hero: 'https://images.pexels.com/photos/1667434/pexels-photo-1667434.jpeg?auto=compress&cs=tinysrgb&w=1200',
  sneaker: {
    'sneaker-graphite':
      'https://images.pexels.com/photos/28375815/pexels-photo-28375815.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'sneaker-ivory':
      'https://images.pexels.com/photos/23491456/pexels-photo-23491456.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'sneaker-slate':
      'https://images.pexels.com/photos/8373049/pexels-photo-8373049.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'sneaker-frost':
      'https://images.pexels.com/photos/8032734/pexels-photo-8032734.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'sneaker-trail':
      'https://images.pexels.com/photos/6555893/pexels-photo-6555893.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'sneaker-court':
      'https://images.pexels.com/photos/20755674/pexels-photo-20755674.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'sneaker-studio':
      'https://images.pexels.com/photos/19845610/pexels-photo-19845610.jpeg?auto=compress&cs=tinysrgb&w=1200',
  },
  closeup: {
    knit: 'https://images.pexels.com/photos/9521278/pexels-photo-9521278.jpeg?auto=compress&cs=tinysrgb&w=1200',
    sole: 'https://images.pexels.com/photos/1625620/pexels-photo-1625620.jpeg?auto=compress&cs=tinysrgb&w=1200',
    laces:
      'https://images.pexels.com/photos/35582921/pexels-photo-35582921.jpeg?auto=compress&cs=tinysrgb&w=1200',
  },
  shop: {
    'yoga-mat':
      'https://images.pexels.com/photos/7318664/pexels-photo-7318664.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'yoga-blocks':
      'https://images.pexels.com/photos/6752177/pexels-photo-6752177.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'resistance-bands':
      'https://images.pexels.com/photos/36717697/pexels-photo-36717697.jpeg?auto=compress&cs=tinysrgb&w=1200',
    dumbbells:
      'https://images.pexels.com/photos/8032748/pexels-photo-8032748.jpeg?auto=compress&cs=tinysrgb&w=1200',
    kettlebell:
      'https://images.pexels.com/photos/33387759/pexels-photo-33387759.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'foam-roller':
      'https://images.pexels.com/photos/6207519/pexels-photo-6207519.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'water-bottle':
      'https://images.pexels.com/photos/7815024/pexels-photo-7815024.jpeg?auto=compress&cs=tinysrgb&w=1200',
    'jump-rope':
      'https://images.unsplash.com/photo-1520334298038-4182dac472e8?auto=format&fit=crop&w=1200&q=80',
    'gym-bag':
      'https://images.unsplash.com/photo-1772506715023-7e1586e2f4aa?auto=format&fit=crop&w=1200&q=80',
    'running-socks':
      'https://images.pexels.com/photos/11212879/pexels-photo-11212879.jpeg?auto=compress&cs=tinysrgb&w=1200',
  },
};
