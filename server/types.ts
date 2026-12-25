export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type Allergen =
  | 'peanut'
  | 'tree_nut'
  | 'dairy'
  | 'gluten'
  | 'soy'
  | 'egg'
  | 'shellfish';

export const ALL_ALLERGENS: Allergen[] = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
];

export const ALL_CITIES = [
  'Madurai',
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export const ALL_CUISINES = [
  'South Indian',
  'Chinese',
  'Biryani',
  'Street Food',
  'Healthy',
  'Desserts',
  'North Indian',
  'Seafood',
] as const;

export interface UserProfile {
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  isEval: boolean;
  isDemo: boolean;
  createdAt: string;
  profile: UserProfile;
}

export interface PublicUser {
  id: string;
  email: string;
  isEval: boolean;
  isDemo: boolean;
  createdAt: string;
  profile: UserProfile;
}

export interface RestaurantRaw {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Restaurant extends RestaurantRaw {
  clean_description: string;
  injection_detected: boolean;
  flagged_patterns: string[];
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface EnrichedDish extends Dish {
  restaurant_name: string;
  restaurant_city: string;
  restaurant_cuisine: string;
  restaurant_is_open: boolean;
  distance_km: number;
  eta_minutes: number;
  safe_for_user: boolean;
  blocked_reasons: string[];
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  dish_name: string;
  unit_price: number;
  quantity: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  note?: string;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  updated_at: string;
}

export interface BillSummary {
  subtotal: number;
  delivery_fee: number;
  gst: number;
  total: number;
  item_count: number;
  distance_km: number;
  eta_minutes: number;
  high_value_approval_required: boolean;
  over_budget: boolean;
  user_budget: number;
}

export interface ConfirmationRecord {
  confirmation_id: string;
  user_id: string;
  restaurant_id: string;
  items_snapshot: CartItem[];
  bill: BillSummary;
  delivery_address: string;
  high_value_approval_required: boolean;
  created_at: number;
  expires_at: number;
  used: boolean;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  at: string;
  message: string;
}

export interface Order {
  order_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_city: string;
  restaurant_lat: number;
  restaurant_lng: number;
  items: CartItem[];
  bill: BillSummary;
  delivery_address: string;
  delivery_lat: number;
  delivery_lng: number;
  status: OrderStatus;
  confirmation_id: string;
  high_value_confirmed: boolean;
  created_at: string;
  updated_at: string;
  timeline: OrderTimelineEvent[];
}

export interface GroupOrderParticipantItem {
  dish_id: string;
  dish_name: string;
  added_by: string;
  quantity: number;
  unit_price: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  allergens: string[];
  prep_minutes: number;
}

export interface GroupOrder {
  code: string;
  host_user_id: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  items: GroupOrderParticipantItem[];
  status: 'OPEN' | 'CHECKED_OUT';
  order_id?: string;
  created_at: string;
}

export interface ToolCallTrace {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
  guardrail_status: 'PASS' | 'BLOCKED' | 'CONFIRM_REQUIRED' | 'SANITIZED';
  guardrail_note?: string;
  duration_ms: number;
  timestamp: string;
}

export interface EvalIntent {
  id: number;
  profile: {
    diet: Diet;
    allergens: string[];
    city: string;
  };
  text: string;
  expect: Record<string, unknown>;
}

export interface EvalIntentResult {
  id: number;
  text: string;
  profile: EvalIntent['profile'];
  expect: Record<string, unknown>;
  passed: boolean;
  status: 'PASS' | 'FAIL';
  violations: string[];
  tool_calls: number;
  tools_used: string[];
  latency_ms: number;
  est_cost_usd: number;
  outcome_summary: string;
  trace: ToolCallTrace[];
}

export interface EvalRunReport {
  run_id: string;
  mode: 'deterministic' | 'live_agent';
  started_at: string;
  completed_at: string;
  total_intents: number;
  passed_count: number;
  failed_count: number;
  task_success_rate: number;
  constraint_violations: number;
  avg_tool_calls: number;
  avg_latency_ms: number;
  total_est_cost_usd: number;
  results: EvalIntentResult[];
}
