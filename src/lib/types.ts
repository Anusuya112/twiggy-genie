export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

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

export interface PublicUser {
  id: string;
  email: string;
  isEval: boolean;
  isDemo: boolean;
  createdAt: string;
  profile: UserProfile;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  injection_detected: boolean;
  flagged_patterns: string[];
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  lat: number;
  lng: number;
  distance_km: number;
  eta_minutes: number;
  safe_dish_count: number;
  total_dish_count: number;
  starting_price: number;
}

export interface DishItem {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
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

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  restaurant?: { id: string; name: string; city: string };
  delivery_address: string;
  items: CartItem[];
  bill: BillSummary;
  requires_high_value_confirm: boolean;
  message: string;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  at: string;
  message: string;
}

export interface Order {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_city: string;
  items: CartItem[];
  bill: BillSummary;
  delivery_address: string;
  status: OrderStatus;
  confirmation_id: string;
  high_value_confirmed: boolean;
  created_at: string;
  updated_at: string;
  timeline: OrderTimelineEvent[];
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

export interface UsualItem {
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  price: number;
  order_count: number;
  last_ordered_at: string;
}

export interface GroupOrder {
  code: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  items: Array<{
    dish_id: string;
    dish_name: string;
    added_by: string;
    quantity: number;
    unit_price: number;
    veg_type: string;
  }>;
  status: 'OPEN' | 'CHECKED_OUT';
  created_at: string;
}

export interface ContextualMeta {
  cities: string[];
  restaurant_count: number;
  open_count: number;
  closed_count: number;
  injection_flagged_count: number;
  suggestions: {
    slot: string;
    headline: string;
    weatherNote: string;
    recommendedCuisines: string[];
    quickPrompts: string[];
  };
}

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

export interface EvalIntentResult {
  id: number;
  text: string;
  profile: { diet: Diet; allergens: string[]; city: string };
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
