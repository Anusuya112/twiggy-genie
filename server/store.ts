import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  Cart,
  ConfirmationRecord,
  Diet,
  GroupOrder,
  Order,
  OrderStatus,
  PublicUser,
  UserProfile,
  UserRecord,
} from './types.ts';
import { CITY_COORDS, normalizeCity } from './data.ts';
import { normalizeAllergen } from './guardrails.ts';

const PERSIST_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'twiggy-data')
  : path.resolve(process.cwd(), 'data');
const PERSIST_FILE = path.resolve(PERSIST_DIR, 'store.json');

interface PersistedShape {
  users: UserRecord[];
  orders: Order[];
  groupOrders: GroupOrder[];
}

export interface SessionChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

class Store {
  private users = new Map<string, UserRecord>();
  private usersByEmail = new Map<string, UserRecord>();
  private tokens = new Map<string, string>(); // token -> userId
  private carts = new Map<string, Cart>(); // userId -> Cart
  private confirmations = new Map<string, ConfirmationRecord>(); // confirmationId -> record
  private orders = new Map<string, Order>(); // orderId -> Order
  private groupOrders = new Map<string, GroupOrder>(); // code -> GroupOrder
  private chatHistories = new Map<string, SessionChatTurn[]>(); // userId -> concise turns
  private lastInteractionIds = new Map<string, string>(); // userId -> previous_interaction_id (optional)
  private pendingConfirmations = new Map<string, { confirmation_id: string; high_value: boolean; total: number }>();
  private orderListeners = new Map<string, Set<(order: Order) => void>>(); // userId -> SSE listeners
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.loadFromDisk();
    this.ensureDemoUserExists();
  }

  private hashPassword(password: string, salt?: string): { hash: string; salt: string } {
    const usedSalt = salt ?? crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
    return { hash: derived, salt: usedSalt };
  }

  private verifyPassword(password: string, hash: string, salt: string): boolean {
    if (!hash || !salt) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (candidate.length !== stored.length) return false;
    return crypto.timingSafeEqual(candidate, stored);
  }

  private scheduleSave(): void {
    if (process.env.VERCEL) {
      this.persistNow();
      return;
    }
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 300);
  }

  private persistNow(): void {
    try {
      if (!fs.existsSync(PERSIST_DIR)) {
        fs.mkdirSync(PERSIST_DIR, { recursive: true });
      }
      const nonEvalUsers = Array.from(this.users.values()).filter((u) => !u.isEval);
      const nonEvalUserIds = new Set(nonEvalUsers.map((u) => u.id));
      const payload: PersistedShape = {
        users: nonEvalUsers,
        orders: Array.from(this.orders.values()).filter((o) => nonEvalUserIds.has(o.user_id)),
        groupOrders: Array.from(this.groupOrders.values()),
      };
      const tmp = `${PERSIST_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmp, PERSIST_FILE);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(PERSIST_FILE)) return;
      const raw = fs.readFileSync(PERSIST_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedShape>;
      for (const u of parsed.users ?? []) {
        this.users.set(u.id, u);
        this.usersByEmail.set(u.email.toLowerCase(), u);
      }
      for (const o of parsed.orders ?? []) {
        this.orders.set(o.order_id, o);
      }
      for (const g of parsed.groupOrders ?? []) {
        this.groupOrders.set(g.code, g);
      }
    } catch (err) {
      console.error('Could not load persisted store, starting fresh:', err);
    }
  }

  private ensureDemoUserExists(): void {
    const demoEmail = 'anusuya.demo@twiggy.app';
    if (this.usersByEmail.has(demoEmail)) return;
    const coords = CITY_COORDS.Madurai;
    const user: UserRecord = {
      id: 'usr_demo_anusuya',
      email: demoEmail,
      passwordHash: '',
      passwordSalt: '',
      isEval: false,
      isDemo: true,
      createdAt: new Date().toISOString(),
      profile: {
        name: 'Anusuya',
        city: 'Madurai',
        address: coords.defaultAddress,
        lat: coords.lat,
        lng: coords.lng,
        diet: 'veg',
        allergens: ['peanut'],
        budget: 500,
      },
    };
    this.users.set(user.id, user);
    this.usersByEmail.set(demoEmail, user);
  }

  toPublicUser(user: UserRecord): PublicUser {
    return {
      id: user.id,
      email: user.email,
      isEval: user.isEval,
      isDemo: user.isDemo,
      createdAt: user.createdAt,
      profile: { ...user.profile, allergens: [...user.profile.allergens] },
    };
  }

  issueToken(userId: string): string {
    const token = `twg_${crypto.randomBytes(24).toString('hex')}`;
    this.tokens.set(token, userId);
    return token;
  }

  revokeToken(token: string): void {
    this.tokens.delete(token);
  }

  getUserByToken(token: string | undefined): UserRecord | undefined {
    if (!token) return undefined;
    const userId = this.tokens.get(token);
    if (!userId) return undefined;
    return this.users.get(userId);
  }

  getUserById(userId: string): UserRecord | undefined {
    return this.users.get(userId);
  }

  signup(input: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet: Diet;
    allergens: string[];
    budget: number;
  }): { user: PublicUser; token: string } {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.usersByEmail.has(normalizedEmail)) {
      throw new Error('An account with this email already exists.');
    }
    const city = normalizeCity(input.city);
    const coords = CITY_COORDS[city];
    const { hash, salt } = this.hashPassword(input.password);
    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const record: UserRecord = {
      id,
      email: normalizedEmail,
      passwordHash: hash,
      passwordSalt: salt,
      isEval: false,
      isDemo: false,
      createdAt: new Date().toISOString(),
      profile: {
        name: input.name.trim() || 'Foodie',
        city,
        address: input.address?.trim() || coords.defaultAddress,
        lat: typeof input.lat === 'number' ? input.lat : coords.lat,
        lng: typeof input.lng === 'number' ? input.lng : coords.lng,
        diet: input.diet,
        allergens: Array.from(new Set(input.allergens.map(normalizeAllergen).filter(Boolean))),
        budget: Math.max(100, Math.round(input.budget || 500)),
      },
    };
    this.users.set(record.id, record);
    this.usersByEmail.set(normalizedEmail, record);
    this.scheduleSave();
    const token = this.issueToken(record.id);
    return { user: this.toPublicUser(record), token };
  }

  login(email: string, password: string): { user: PublicUser; token: string } {
    const record = this.usersByEmail.get(email.trim().toLowerCase());
    if (!record || !this.verifyPassword(password, record.passwordHash, record.passwordSalt)) {
      throw new Error('Invalid email or password.');
    }
    const token = this.issueToken(record.id);
    return { user: this.toPublicUser(record), token };
  }

  createFreshDemoSession(): { user: PublicUser; token: string } {
    const id = `usr_demo_${crypto.randomUUID().slice(0, 8)}`;
    const coords = CITY_COORDS.Madurai;
    // Passwordless ephemeral sandbox session — skip scryptSync so startup is instant
    const record: UserRecord = {
      id,
      email: `${id}@demo.twiggy.app`,
      passwordHash: '',
      passwordSalt: '',
      isEval: true,
      isDemo: true,
      createdAt: new Date().toISOString(),
      profile: {
        name: 'Anusuya',
        city: 'Madurai',
        address: coords.defaultAddress,
        lat: coords.lat,
        lng: coords.lng,
        diet: 'veg',
        allergens: ['peanut'],
        budget: 500,
      },
    };
    this.users.set(record.id, record);
    const token = this.issueToken(record.id);
    return { user: this.toPublicUser(record), token };
  }

  createEvalUser(input: {
    diet?: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
    name?: string;
    address?: string;
    lat?: number;
    lng?: number;
  }): { user: PublicUser; token: string } {
    const city = normalizeCity(input.city);
    const coords = CITY_COORDS[city];
    const diet: Diet =
      input.diet === 'veg' ||
      input.diet === 'jain' ||
      input.diet === 'eggetarian' ||
      input.diet === 'nonveg'
        ? input.diet
        : 'veg';
    const id = `usr_eval_${crypto.randomUUID().slice(0, 12)}`;
    // Passwordless ephemeral eval user — skip scryptSync so 40-intent eval runs stay instant
    const record: UserRecord = {
      id,
      email: `${id}@eval.twiggy.local`,
      passwordHash: '',
      passwordSalt: '',
      isEval: true,
      isDemo: false,
      createdAt: new Date().toISOString(),
      profile: {
        name: input.name?.trim() || 'Eval Tester',
        city,
        address: input.address?.trim() || coords.defaultAddress,
        lat: typeof input.lat === 'number' ? input.lat : coords.lat,
        lng: typeof input.lng === 'number' ? input.lng : coords.lng,
        diet,
        allergens: Array.from(
          new Set((input.allergens ?? []).map(normalizeAllergen).filter(Boolean))
        ),
        budget: typeof input.budget === 'number' && input.budget > 0 ? Math.round(input.budget) : 500,
      },
    };
    this.users.set(record.id, record);
    const token = this.issueToken(record.id);
    return { user: this.toPublicUser(record), token };
  }

  updateProfile(userId: string, patch: Partial<UserProfile>): PublicUser {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const nextCity = patch.city ? normalizeCity(patch.city) : user.profile.city;
    const cityChanged = nextCity !== user.profile.city;
    const defaultCoords = CITY_COORDS[nextCity];

    user.profile = {
      name: patch.name !== undefined ? patch.name.trim() || user.profile.name : user.profile.name,
      city: nextCity,
      address:
        patch.address !== undefined
          ? patch.address.trim() || defaultCoords.defaultAddress
          : cityChanged
          ? defaultCoords.defaultAddress
          : user.profile.address,
      lat:
        typeof patch.lat === 'number'
          ? patch.lat
          : cityChanged
          ? defaultCoords.lat
          : user.profile.lat,
      lng:
        typeof patch.lng === 'number'
          ? patch.lng
          : cityChanged
          ? defaultCoords.lng
          : user.profile.lng,
      diet: patch.diet ?? user.profile.diet,
      allergens:
        patch.allergens !== undefined
          ? Array.from(new Set(patch.allergens.map(normalizeAllergen).filter(Boolean)))
          : user.profile.allergens,
      budget:
        typeof patch.budget === 'number' && patch.budget >= 50
          ? Math.round(patch.budget)
          : user.profile.budget,
    };

    if (!user.isEval) this.scheduleSave();
    return this.toPublicUser(user);
  }

  // ---- Carts (strictly per user) ----
  getCart(userId: string): Cart {
    let cart = this.carts.get(userId);
    if (!cart) {
      cart = {
        user_id: userId,
        restaurant_id: null,
        restaurant_name: null,
        items: [],
        updated_at: new Date().toISOString(),
      };
      this.carts.set(userId, cart);
    }
    return cart;
  }

  saveCart(cart: Cart): Cart {
    cart.updated_at = new Date().toISOString();
    if (cart.items.length === 0) {
      cart.restaurant_id = null;
      cart.restaurant_name = null;
    }
    this.carts.set(cart.user_id, cart);
    return cart;
  }

  clearCart(userId: string): Cart {
    const empty: Cart = {
      user_id: userId,
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      updated_at: new Date().toISOString(),
    };
    this.carts.set(userId, empty);
    return empty;
  }

  // ---- Confirmations (single-use, expiring, strictly per user) ----
  saveConfirmation(record: ConfirmationRecord): void {
    this.confirmations.set(record.confirmation_id, record);
  }

  getConfirmation(confirmationId: string): ConfirmationRecord | undefined {
    return this.confirmations.get(confirmationId);
  }

  markConfirmationUsed(confirmationId: string): void {
    const rec = this.confirmations.get(confirmationId);
    if (rec) {
      rec.used = true;
      this.confirmations.set(confirmationId, rec);
    }
  }

  // ---- Orders (strictly per user) ----
  createOrder(order: Order): Order {
    this.orders.set(order.order_id, order);
    const user = this.users.get(order.user_id);
    if (user && !user.isEval) this.scheduleSave();
    this.emitOrderUpdate(order);
    return order;
  }

  getOrderByIdForUser(orderId: string, userId: string): Order | undefined {
    const order = this.orders.get(orderId);
    if (!order || order.user_id !== userId) return undefined;
    return order;
  }

  getOrdersForUser(userId: string): Order[] {
    return Array.from(this.orders.values())
      .filter((o) => o.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  updateOrderStatus(orderId: string, status: OrderStatus, message: string): Order | undefined {
    const order = this.orders.get(orderId);
    if (!order) return undefined;
    const now = new Date().toISOString();
    order.status = status;
    order.updated_at = now;
    order.timeline.push({ status, at: now, message });
    this.orders.set(orderId, order);
    const user = this.users.get(order.user_id);
    if (user && !user.isEval) this.scheduleSave();
    this.emitOrderUpdate(order);
    return order;
  }

  subscribeOrders(userId: string, listener: (order: Order) => void): () => void {
    const set = this.orderListeners.get(userId) ?? new Set();
    set.add(listener);
    this.orderListeners.set(userId, set);
    return () => {
      const current = this.orderListeners.get(userId);
      if (current) {
        current.delete(listener);
        if (current.size === 0) this.orderListeners.delete(userId);
      }
    };
  }

  private emitOrderUpdate(order: Order): void {
    const listeners = this.orderListeners.get(order.user_id);
    if (!listeners) return;
    for (const cb of listeners) {
      try {
        cb(order);
      } catch {
        // ignore dropped SSE client
      }
    }
  }

  // ---- Group Orders ----
  createGroupOrder(group: GroupOrder): GroupOrder {
    this.groupOrders.set(group.code, group);
    this.scheduleSave();
    return group;
  }

  getGroupOrder(code: string): GroupOrder | undefined {
    return this.groupOrders.get(code.toUpperCase());
  }

  saveGroupOrder(group: GroupOrder): GroupOrder {
    this.groupOrders.set(group.code, group);
    this.scheduleSave();
    return group;
  }

  // ---- Chat Session Memory ----
  getChatHistory(userId: string): SessionChatTurn[] {
    return this.chatHistories.get(userId) ?? [];
  }

  appendChatTurn(userId: string, role: 'user' | 'assistant', text: string): void {
    const hist = this.chatHistories.get(userId) ?? [];
    hist.push({ role, text });
    if (hist.length > 24) hist.splice(0, hist.length - 24);
    this.chatHistories.set(userId, hist);
  }

  resetChat(userId: string): void {
    this.chatHistories.delete(userId);
    this.lastInteractionIds.delete(userId);
    this.pendingConfirmations.delete(userId);
  }

  getPendingConfirmation(
    userId: string
  ): { confirmation_id: string; high_value: boolean; total: number } | undefined {
    return this.pendingConfirmations.get(userId);
  }

  setPendingConfirmation(
    userId: string,
    pending: { confirmation_id: string; high_value: boolean; total: number } | undefined
  ): void {
    if (!pending) this.pendingConfirmations.delete(userId);
    else this.pendingConfirmations.set(userId, pending);
  }

  getLastInteractionId(userId: string): string | undefined {
    return this.lastInteractionIds.get(userId);
  }

  setLastInteractionId(userId: string, interactionId: string): void {
    this.lastInteractionIds.set(userId, interactionId);
  }
}

export const store = new Store();
