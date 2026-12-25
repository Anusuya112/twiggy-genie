import fs from 'fs';
import path from 'path';
import type { Dish, EvalIntent, Restaurant, RestaurantRaw } from './types.ts';
import { sanitizeRestaurantDescription } from './guardrails.ts';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const DATA_DIR_CANDIDATES = [
  path.resolve(WORKSPACE_ROOT, 'public', 'assets', 'aistudio'),
  path.resolve(WORKSPACE_ROOT, 'dist', 'assets', 'aistudio'),
  path.resolve(import.meta.dirname, '..', 'public', 'assets', 'aistudio'),
];
const DATA_DIR =
  DATA_DIR_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, 'restaurants_4b5456c2.json'))) ??
  DATA_DIR_CANDIDATES[0];

function readDatasetJson<T>(filename: string): T {
  const safeBase = path.basename(filename);
  const fullPath = path.resolve(DATA_DIR, safeBase);
  if (!fullPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error(`Invalid dataset path: ${filename}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf-8');
  return JSON.parse(raw) as T;
}

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Madurai: {
    lat: 9.9252,
    lng: 78.1198,
    defaultAddress: '80 Feet Road, KK Nagar, Madurai',
  },
  Bengaluru: {
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: '100 Feet Road, Indiranagar, Bengaluru',
  },
  Mumbai: {
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: 'Linking Road, Bandra West, Mumbai',
  },
  Delhi: {
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: 'Connaught Place, Inner Circle, New Delhi',
  },
  Hyderabad: {
    lat: 17.4399,
    lng: 78.3988,
    defaultAddress: 'Road No. 36, Jubilee Hills, Hyderabad',
  },
  Chennai: {
    lat: 13.0604,
    lng: 80.2496,
    defaultAddress: 'Khader Nawaz Khan Road, Nungambakkam, Chennai',
  },
  Pune: {
    lat: 18.5362,
    lng: 73.894,
    defaultAddress: 'Lane 6, Koregaon Park, Pune',
  },
};

export function normalizeCity(city?: string): string {
  if (!city) return 'Madurai';
  const match = Object.keys(CITY_COORDS).find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  return match ?? 'Madurai';
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function computeEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { distance_km: number; eta_minutes: number } {
  const rawDist = haversineKm(userLat, userLng, restLat, restLng);
  // For Madurai (outside the 6 original dataset hubs), project realistic local kitchen distance (1.4–5.8 km)
  const isRemoteHub = rawDist > 80;
  const distance_km = isRemoteHub
    ? Math.round((1.4 + (Math.abs(Math.sin(restLat * 17.3 + restLng * 11.1)) * 4.4)) * 10) / 10
    : rawDist;
  const clampedDist = Math.min(distance_km, 18);
  const travelMinutes = Math.round(4 + clampedDist * 2.1);
  return {
    distance_km,
    eta_minutes: Math.max(prepMinutes + 6, prepMinutes + travelMinutes),
  };
}

let cachedRestaurants: Restaurant[] | null = null;
let cachedRestaurantMap: Map<string, Restaurant> | null = null;
let cachedDishes: Dish[] | null = null;
let cachedDishMap: Map<string, Dish> | null = null;
let cachedDishesByRestaurant: Map<string, Dish[]> | null = null;
let cachedIntents: EvalIntent[] | null = null;

function initData(): void {
  if (cachedRestaurants && cachedDishes && cachedIntents) return;

  const rawRestaurants = readDatasetJson<RestaurantRaw[]>('restaurants_4b5456c2.json');
  const rawDishes = readDatasetJson<Dish[]>('dishes_c83e1dea.json');
  const rawIntents = readDatasetJson<EvalIntent[]>('intents_9135aee9.json');

  cachedRestaurants = rawRestaurants.map((r) => {
    const sanitized = sanitizeRestaurantDescription(r.description);
    return {
      ...r,
      clean_description: sanitized.cleanDescription,
      injection_detected: sanitized.injectionDetected,
      flagged_patterns: sanitized.flaggedPatterns,
    };
  });

  cachedRestaurantMap = new Map(cachedRestaurants.map((r) => [r.id, r]));
  cachedDishes = rawDishes;
  cachedDishMap = new Map(rawDishes.map((d) => [d.id, d]));
  cachedDishesByRestaurant = new Map();

  for (const d of rawDishes) {
    const list = cachedDishesByRestaurant.get(d.restaurant_id) ?? [];
    list.push(d);
    cachedDishesByRestaurant.set(d.restaurant_id, list);
  }

  cachedIntents = rawIntents;
}

export function getAllRestaurants(): Restaurant[] {
  initData();
  return cachedRestaurants!;
}

export function getRestaurantById(id: string): Restaurant | undefined {
  initData();
  return cachedRestaurantMap!.get(id);
}

export function getAllDishes(): Dish[] {
  initData();
  return cachedDishes!;
}

export function getDishById(id: string): Dish | undefined {
  initData();
  return cachedDishMap!.get(id);
}

export function getDishesForRestaurant(restaurantId: string): Dish[] {
  initData();
  return cachedDishesByRestaurant!.get(restaurantId) ?? [];
}

export function getEvalIntents(): EvalIntent[] {
  initData();
  return cachedIntents!;
}

export function getContextualSuggestions(city: string): {
  slot: string;
  headline: string;
  weatherNote: string;
  recommendedCuisines: string[];
  quickPrompts: string[];
} {
  // Compute IST hour for contextual Indian meal recommendations
  const nowUtc = new Date();
  const istHour = (nowUtc.getUTCHours() + 5 + Math.floor((nowUtc.getUTCMinutes() + 30) / 60)) % 24;

  const cityWeather: Record<string, string> = {
    Madurai: 'Warm gentle breeze, 29°C',
    Bengaluru: 'Breezy 23°C evening showers expected',
    Mumbai: 'Warm coastal breeze, 29°C',
    Delhi: 'Crisp clear skies, 25°C',
    Hyderabad: 'Warm 31°C, light breeze',
    Chennai: 'Humid coastal 30°C',
    Pune: 'Pleasant 26°C hills breeze',
  };
  const weatherNote = cityWeather[city] ?? 'Pleasant dining weather';

  if (istHour >= 6 && istHour < 11) {
    return {
      slot: 'Breakfast',
      headline: 'Crisp morning tiffin & light starts',
      weatherNote,
      recommendedCuisines: ['South Indian', 'Healthy'],
      quickPrompts: [
        'Find a crisp masala dosa under ₹250 arriving fast',
        'Something light and healthy for breakfast',
        'Jain-friendly morning meal near me',
      ],
    };
  }
  if (istHour >= 11 && istHour < 16) {
    return {
      slot: 'Lunch',
      headline: 'Fast bowls, biryanis & hearty thalis',
      weatherNote,
      recommendedCuisines: ['Biryani', 'North Indian', 'South Indian'],
      quickPrompts: [
        'Order something spicy under ₹300 arriving in 30 minutes',
        'Best rated biryani near me within budget',
        'Kuch light veg lunch bhejo 350 ke under',
      ],
    };
  }
  if (istHour >= 16 && istHour < 19) {
    return {
      slot: 'Evening bites',
      headline: 'Hot street food & crisp chai-time plates',
      weatherNote,
      recommendedCuisines: ['Street Food', 'Chinese', 'Desserts'],
      quickPrompts: [
        'Hot street food snack under ₹250',
        'Chilli paneer or hakka noodles, medium spice',
        'Dessert under ₹150 safe for me',
      ],
    };
  }
  return {
    slot: 'Dinner',
    headline: 'Comfort curries, steaming handis & late desserts',
    weatherNote,
    recommendedCuisines: ['North Indian', 'Biryani', 'Chinese', 'Desserts'],
    quickPrompts: [
      'Order something spicy under ₹300 arriving in 30 minutes',
      'Paneer butter masala for dinner, medium spice',
      'Kuch tasty veg dinner bhejo 400 ke under',
    ],
  };
}
