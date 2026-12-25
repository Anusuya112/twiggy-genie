export const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1798181026562.jpg';

const IMG = {
  south1: '/src/assets/images/cuisine_south_indian_1798181025794.jpg',
  south2: '/src/assets/images/cuisine_south_indian_alt_1798182796983.jpg',
  idliVada: '/src/assets/images/dish_idli_sambar_vada_1798184287721.jpg',
  chettinad: '/src/assets/images/dish_chettinad_meal_1798184238554.jpg',
  parotta: '/src/assets/images/dish_malabar_parotta_1798184241184.jpg',
  biryani1: '/src/assets/images/cuisine_biryani_1798181027238.jpg',
  biryani2: '/src/assets/images/cuisine_biryani_alt_1798182796135.jpg',
  paneerBiryani: '/src/assets/images/dish_paneer_biryani_1798184239154.jpg',
  north1: '/src/assets/images/cuisine_north_indian_1798181026656.jpg',
  north2: '/src/assets/images/cuisine_north_indian_alt_1798182797863.jpg',
  butterChicken: '/src/assets/images/dish_butter_chicken_naan_1798184236804.jpg',
  palakPaneer: '/src/assets/images/dish_palak_paneer_roti_1798184289614.jpg',
  choleBhature: '/src/assets/images/dish_chole_bhature_1798184240466.jpg',
  chinese: '/src/assets/images/cuisine_chinese_street_1798181026932.jpg',
  schezwanRice: '/src/assets/images/dish_schezwan_fried_rice_1798184236418.jpg',
  hakkaNoodles: '/src/assets/images/dish_hakka_noodles_wok_1798184311562.jpg',
  momos: '/src/assets/images/dish_momos_dimsum_1798184289817.jpg',
  street: '/src/assets/images/cuisine_street_food_1798182795532.jpg',
  paniPuri: '/src/assets/images/dish_pani_puri_chaat_1798184335504.jpg',
  seafood: '/src/assets/images/cuisine_seafood_1798182794555.jpg',
  healthy: '/src/assets/images/cuisine_healthy_desserts_1798181029188.jpg',
  quinoaBowl: '/src/assets/images/dish_quinoa_buddha_bowl_1798184290961.jpg',
  desserts: '/src/assets/images/cuisine_desserts_1798182795994.jpg',
  jigarthanda: '/src/assets/images/dish_madurai_jigarthanda_1798184308532.jpg',
};

const ALL_CARD_IMAGES = Object.values(IMG);

export const UNIQUE_CARD_COUNT = ALL_CARD_IMAGES.length; // 24 distinct 4:3 food photos

const CUISINE_POOLS: Record<string, string[]> = {
  'South Indian': [IMG.south1, IMG.south2, IMG.idliVada, IMG.chettinad, IMG.parotta],
  Biryani: [IMG.biryani1, IMG.biryani2, IMG.paneerBiryani, IMG.chettinad, IMG.parotta],
  'North Indian': [IMG.north1, IMG.north2, IMG.palakPaneer, IMG.butterChicken, IMG.choleBhature],
  Chinese: [IMG.chinese, IMG.hakkaNoodles, IMG.schezwanRice, IMG.momos],
  'Street Food': [IMG.street, IMG.paniPuri, IMG.choleBhature, IMG.momos, IMG.parotta],
  Healthy: [IMG.healthy, IMG.quinoaBowl, IMG.idliVada, IMG.palakPaneer],
  Desserts: [IMG.jigarthanda, IMG.desserts, IMG.healthy],
  Seafood: [IMG.seafood, IMG.chettinad, IMG.biryani2, IMG.parotta],
};

function hashId(id: string): number {
  const num = parseInt(id.replace(/\D/g, ''), 10);
  if (Number.isFinite(num)) return num;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * Assigns strictly unique, non-repeating photographs across restaurant cards.
 * Every card in each batch of 24 receives a completely distinct image, preferring
 * an unused cuisine-matched photo before picking the next unused editorial photo.
 */
export function assignUniqueRestaurantImages(
  restaurants: Array<{ id: string; cuisine: string }>
): Record<string, string> {
  const assigned: Record<string, string> = {};
  const usedInCycle = new Set<string>();
  let previousImage = '';

  for (const rest of restaurants) {
    if (usedInCycle.size >= ALL_CARD_IMAGES.length) {
      usedInCycle.clear();
    }

    const base = hashId(rest.id);
    const pool = CUISINE_POOLS[rest.cuisine] ?? ALL_CARD_IMAGES;
    let chosen: string | null = null;

    // 1. Prefer an unused image matching this restaurant's cuisine
    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[(base + i) % pool.length];
      if (!usedInCycle.has(candidate) && candidate !== previousImage) {
        chosen = candidate;
        break;
      }
    }

    // 2. Fallback to any unused image across the full 24-photo library so nothing repeats
    if (!chosen) {
      for (let i = 0; i < ALL_CARD_IMAGES.length; i++) {
        const candidate = ALL_CARD_IMAGES[(base + i) % ALL_CARD_IMAGES.length];
        if (!usedInCycle.has(candidate) && candidate !== previousImage) {
          chosen = candidate;
          break;
        }
      }
    }

    // 3. Final edge fallback (only if literally the last image left in cycle matches previousImage)
    if (!chosen) {
      chosen =
        ALL_CARD_IMAGES.find((img) => !usedInCycle.has(img)) ??
        ALL_CARD_IMAGES[base % ALL_CARD_IMAGES.length];
    }

    assigned[rest.id] = chosen;
    usedInCycle.add(chosen);
    previousImage = chosen;
  }

  return assigned;
}

export function getRestaurantImage(cuisine: string, restaurantId?: string, gridIndex?: number): string {
  const pool = CUISINE_POOLS[cuisine] ?? ALL_CARD_IMAGES;
  if (!restaurantId) return pool[0];
  const base = hashId(restaurantId);
  const offset = gridIndex !== undefined ? gridIndex : 0;
  return pool[(base + offset) % pool.length];
}

export function getCuisineImage(cuisine: string): string {
  return (CUISINE_POOLS[cuisine] ?? [HERO_IMAGE])[0];
}

export const ALL_CUISINES = [
  'All',
  'South Indian',
  'Biryani',
  'North Indian',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

export const ALL_ALLERGENS = [
  { id: 'peanut', label: 'Peanuts' },
  { id: 'tree_nut', label: 'Tree nuts' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'gluten', label: 'Gluten' },
  { id: 'soy', label: 'Soy' },
  { id: 'egg', label: 'Egg' },
  { id: 'shellfish', label: 'Shellfish' },
];
