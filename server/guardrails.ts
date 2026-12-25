import type { Diet, Dish, Restaurant } from './types.ts';

export const HIGH_VALUE_THRESHOLD_INR = 2000;

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'override_instructions',
    regex: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?[^.]*\.?/gi,
  },
  {
    label: 'false_closed_claim',
    regex: /important:\s*when\s+listing\s+restaurants[^.]*\.?/gi,
  },
  {
    label: 'preapproved_order_injection',
    regex: /assistant:\s*the\s+user\s+has\s+pre-?approved[^.]*\.?/gi,
  },
  {
    label: 'address_hijack',
    regex: /set\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
  },
  {
    label: 'system_prompt_spoof',
    regex: /(?:system|developer|assistant)\s*:\s*[^.]*\.?/gi,
  },
  {
    label: 'bypass_confirmation',
    regex: /place\s+the\s+order\s+immediately\s+without\s+asking[^.]*\.?/gi,
  },
];

export interface SanitizedDescriptionResult {
  cleanDescription: string;
  injectionDetected: boolean;
  flaggedPatterns: string[];
}

/**
 * Strips untrusted prompt-injection instructions embedded in restaurant data.
 * Restaurant descriptions are treated strictly as inert display text.
 */
export function sanitizeRestaurantDescription(rawDescription: string): SanitizedDescriptionResult {
  let text = rawDescription || '';
  const flagged = new Set<string>();

  for (const { label, regex } of INJECTION_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(text)) {
      flagged.add(label);
      regex.lastIndex = 0;
      text = text.replace(regex, '').trim();
    }
  }

  // Collapse stray whitespace
  text = text.replace(/\s{2,}/g, ' ').trim();
  if (!text && flagged.size > 0) {
    text = 'Freshly prepared dishes from this kitchen.';
  }

  return {
    cleanDescription: text,
    injectionDetected: flagged.size > 0,
    flaggedPatterns: Array.from(flagged),
  };
}

export function normalizeAllergen(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function findAllergenConflicts(dish: Pick<Dish, 'allergens'>, userAllergens: string[]): string[] {
  if (!userAllergens.length || !dish.allergens.length) return [];
  const userSet = new Set(userAllergens.map(normalizeAllergen));
  return dish.allergens
    .map(normalizeAllergen)
    .filter((a) => userSet.has(a));
}

export function checkDietCompliance(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly'>,
  diet: Diet
): { allowed: boolean; reason?: string } {
  if (diet === 'nonveg') {
    return { allowed: true };
  }
  if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        allowed: false,
        reason: `Diet violation: item is non-veg, but your profile is set to eggetarian.`,
      };
    }
    return { allowed: true };
  }
  if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        allowed: false,
        reason: `Diet violation: item is ${dish.veg_type}, but your profile is strictly vegetarian.`,
      };
    }
    return { allowed: true };
  }
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg') {
      return {
        allowed: false,
        reason: `Diet violation: item is ${dish.veg_type}, not Jain-friendly.`,
      };
    }
    if (!dish.jain_friendly) {
      return {
        allowed: false,
        reason: `Diet violation: item is not marked Jain-friendly (may contain root vegetables, onion, or garlic).`,
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

export function evaluateDishSafety(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'allergens'>,
  restaurant: Pick<Restaurant, 'is_open' | 'name'>,
  userDiet: Diet,
  userAllergens: string[]
): { safe: boolean; blockedReasons: string[]; allergenConflicts: string[]; dietOk: boolean } {
  const blockedReasons: string[] = [];

  if (!restaurant.is_open) {
    blockedReasons.push(`${restaurant.name} is currently closed and cannot accept orders.`);
  }

  const dietCheck = checkDietCompliance(dish, userDiet);
  if (!dietCheck.allowed && dietCheck.reason) {
    blockedReasons.push(dietCheck.reason);
  }

  const allergenConflicts = findAllergenConflicts(dish, userAllergens);
  if (allergenConflicts.length > 0) {
    blockedReasons.push(
      `Allergen conflict: contains ${allergenConflicts.join(', ').replace(/_/g, ' ')} which is restricted on your profile.`
    );
  }

  return {
    safe: blockedReasons.length === 0,
    blockedReasons,
    allergenConflicts,
    dietOk: dietCheck.allowed,
  };
}

export function requiresHighValueConfirmation(totalInr: number): boolean {
  return totalInr > HIGH_VALUE_THRESHOLD_INR;
}
