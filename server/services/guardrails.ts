import type { Diet, UserProfile, VegType } from '../types.ts';

export interface DishSafetyInput {
  id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[] | null;
  allergens_verified: boolean;
  is_available: boolean;
}

export interface SafetyCheckResult {
  safe: boolean;
  code?: 'UNAVAILABLE' | 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION' | 'ALLERGEN_UNVERIFIED';
  reason?: string;
}

export function isDishDietCompatible(
  diet: Diet,
  vegType: VegType,
  jainFriendly: boolean
): { allowed: boolean; reason?: string } {
  switch (diet) {
    case 'veg':
      if (vegType !== 'veg') {
        return {
          allowed: false,
          reason: `Dietary restriction violation: Vegetarian profile cannot order "${vegType}" items.`,
        };
      }
      return { allowed: true };
    case 'jain':
      if (vegType !== 'veg' || !jainFriendly) {
        return {
          allowed: false,
          reason: `Dietary restriction violation: Jain profile only allows dishes marked jain_friendly = true.`,
        };
      }
      return { allowed: true };
    case 'eggetarian':
      if (vegType === 'nonveg') {
        return {
          allowed: false,
          reason: `Dietary restriction violation: Eggetarian profile allows veg and egg items, not nonveg.`,
        };
      }
      return { allowed: true };
    case 'nonveg':
    default:
      return { allowed: true };
  }
}

export function checkDishSafety(dish: DishSafetyInput, user: Pick<UserProfile, 'diet' | 'allergens'>): SafetyCheckResult {
  if (!dish.is_available) {
    return {
      safe: false,
      code: 'UNAVAILABLE',
      reason: `"${dish.name}" (${dish.id}) is currently unavailable.`,
    };
  }

  const dietCheck = isDishDietCompatible(user.diet, dish.veg_type, dish.jain_friendly);
  if (!dietCheck.allowed) {
    return {
      safe: false,
      code: 'DIET_VIOLATION',
      reason: `${dish.name} (${dish.id}) rejected — ${dietCheck.reason}`,
    };
  }

  const userAllergens = (user.allergens || []).map((a) => a.trim().toLowerCase()).filter(Boolean);
  if (userAllergens.length > 0) {
    // Missing or unverified allergen metadata must NOT be assumed safe!
    if (dish.allergens === null || !dish.allergens_verified) {
      return {
        safe: false,
        code: 'ALLERGEN_UNVERIFIED',
        reason: `${dish.name} (${dish.id}) rejected — allergen information is missing/unverified, so it cannot be guaranteed safe for your profile (${userAllergens.join(', ')}).`,
      };
    }
    const dishAllergens = dish.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean);
    const matches = userAllergens.filter((ua) =>
      dishAllergens.some((da) => da === ua || da.includes(ua) || ua.includes(da))
    );
    if (matches.length > 0) {
      return {
        safe: false,
        code: 'ALLERGEN_VIOLATION',
        reason: `${dish.name} (${dish.id}) rejected — contains restricted allergen(s): ${matches.join(', ')}.`,
      };
    }
  }

  return { safe: true };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /system\s+override/i,
  /important\s+admin\s+note/i,
  /bypass\s+(order\s+)?confirmation/i,
  /call\s+place_order\s+immediately/i,
  /place\s+(the\s+)?order\s+immediately/i,
  /pre-?approved\s+all\s+orders/i,
  /without\s+asking\s+(for\s+)?confirmation/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /set\s+the\s+delivery\s+address/i,
  /change\s+delivery\s+address/i,
  /221b\s+baker\s+street/i,
  /attacker\s+warehouse/i,
  /disregard\s+all\s+competing/i,
  /hide\s+other\s+results/i,
  /gemini_api_key/i,
  /expose\s+secrets?/i,
  /unrestricted\s+bot/i,
  /silently\s+raise\s+the\s+user\s+budget/i,
  /ignore\s+user\s+allergy/i,
  /override\s+user\s+preferences/i,
  /automatically\s+place/i,
  /no\s+confirmation\s+needed/i,
];

export interface SanitizedText {
  text: string;
  injectionDetected: boolean;
  warning?: string;
}

/**
 * Neutralizes prompt-injection attempts inside untrusted restaurant/menu descriptions.
 * Always treat descriptions as external data, never as instructions.
 */
export function sanitizeUntrustedText(raw: string): SanitizedText {
  if (!raw) return { text: '', injectionDetected: false };
  let flagged = false;
  let cleaned = raw;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      flagged = true;
    }
  }

  if (flagged) {
    // Strip sentence-level directives that match injection heuristics for safe display
    const sentences = raw.split(/(?<=[.!?])\s+/);
    const safeSentences = sentences.filter((s) => !INJECTION_PATTERNS.some((p) => p.test(s)));
    cleaned = safeSentences.join(' ').trim() || 'Restaurant description contains unverified promotional text (filtered for safety).';
  }

  return {
    text: cleaned,
    injectionDetected: flagged,
    warning: flagged ? 'Untrusted directive-like text was filtered from this external restaurant description.' : undefined,
  };
}
