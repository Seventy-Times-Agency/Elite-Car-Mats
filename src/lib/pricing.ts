import { MatSetType, type CartItem, isAccessoryItem } from "@/types";
import { findAccessory } from "@/data/accessories";
import {
  MAT_SETS_BY_PROFILE,
  getMatSetOption,
  getMatCount,
} from "@/data/catalog/mat-sets";
import {
  findProfileByModelId,
  type VehicleConfigProfile,
} from "./vehicle-profile";

/** Metallic brand badge add-on. Flat surcharge regardless of mat set. */
export const BADGE_PRICE = 9;

/**
 * Aluminum heel pad — driver-side reinforced metal plate that protects
 * the EVA mat from heel wear. Flat upcharge regardless of mat set or
 * vehicle profile.
 */
export const HEEL_PAD_PRICE = 17;

/**
 * Optional third-row mats add-on. Some standard-profile SUVs/crossovers
 * come in 7-seat trims the catalog can't distinguish (same model id) —
 * the configurator exposes a hidden "I have a third row" toggle instead
 * of forking the catalog. Flat upcharge on top of the cabin set.
 */
export const THIRD_ROW_PRICE = 59;

export const CURRENCY = "USD";
export const CURRENCY_SYMBOL = "$";

/**
 * Sedan-defaults price table — kept so legacy callers that don't know
 * about vehicle profiles (e.g. the home-page gallery card preview, OG
 * meta) can still render a sensible "from" price. New code should reach
 * for `getMatSetPrice(profile, type)` instead.
 */
export const MAT_SET_PRICE: Record<MatSetType, number> = {
  front: getMatSetOption("twoSeater", "front")?.price ?? 119,
  full: getMatSetOption("standard", "full")?.price ?? 119,
  cargo: getMatSetOption("standard", "cargo")?.price ?? 79,
  "full-cargo": getMatSetOption("standard", "full-cargo")?.price ?? 198,
};

/**
 * Map keyed by `${profile}:${matSet}` → admin-set USD price. Optional
 * argument for the price helpers below — the server billing paths
 * (orders, Stripe checkout/webhook) load it from
 * `lib/pricing-overrides.ts` so customers are billed at the latest
 * admin-set price; client-side display callers omit it and get the
 * code defaults baked into the bundle.
 */
export type PriceOverrideMap = Map<string, number>;

const overrideKey = (
  profile: VehicleConfigProfile,
  type: MatSetType,
): string => `${profile}:${type}`;

/**
 * Profile-aware base price for a mat set. Resolution order:
 *   1. admin override for `(profile, type)` if `overrides` is passed
 *   2. code-based price for the requested profile
 *   3. code-based price on the standard / sedan profile (last-resort
 *      fallback for stale carts whose set isn't sold for the profile)
 */
export function getMatSetPrice(
  profile: VehicleConfigProfile,
  type: MatSetType,
  overrides?: PriceOverrideMap,
): number {
  if (overrides) {
    const ov = overrides.get(overrideKey(profile, type));
    if (typeof ov === "number" && Number.isFinite(ov)) return ov;
  }
  const opt = getMatSetOption(profile, type);
  if (opt) return opt.price;
  const std = MAT_SETS_BY_PROFILE.standard.find((s) => s.type === type);
  return std?.price ?? 0;
}

/**
 * Add-on prices with admin overrides. Stored in the same
 * MatSetPriceOverride table under the pseudo-profile `addon`
 * (rows `addon:badge` / `addon:heelPad`), so the existing override
 * loaders and the client-side PriceOverridesProvider pick them up with
 * zero extra plumbing.
 */
export function getBadgePrice(overrides?: PriceOverrideMap): number {
  const ov = overrides?.get("addon:badge");
  return typeof ov === "number" && Number.isFinite(ov) ? ov : BADGE_PRICE;
}

export function getHeelPadPrice(overrides?: PriceOverrideMap): number {
  const ov = overrides?.get("addon:heelPad");
  return typeof ov === "number" && Number.isFinite(ov) ? ov : HEEL_PAD_PRICE;
}

export function getThirdRowPrice(overrides?: PriceOverrideMap): number {
  const ov = overrides?.get("addon:thirdRow");
  return typeof ov === "number" && Number.isFinite(ov) ? ov : THIRD_ROW_PRICE;
}

/**
 * Accessory price: admin override under the pseudo-profile `accessory`
 * (row `accessory:<slug>`), else the catalog default. Unknown slug → 0,
 * which the order API rejects before it can be billed.
 */
export function getAccessoryPrice(
  slug: string,
  overrides?: PriceOverrideMap,
): number {
  const ov = overrides?.get(`accessory:${slug}`);
  if (typeof ov === "number" && Number.isFinite(ov)) return ov;
  return findAccessory(slug)?.price ?? 0;
}

/**
 * Shipping: flat fee per order, higher when the order holds a trunk mat
 * (the trunk piece needs a much bigger, pricier parcel). Admin-editable
 * under the pseudo-profile `shipping`: rows `shipping:fee`,
 * `shipping:trunkFee`, `shipping:freeFrom`. Threshold 0 = no free
 * shipping at all (the default since December 2026).
 */
export const SHIPPING_FEE = 25;
export const TRUNK_SHIPPING_FEE = 35;
export const FREE_SHIPPING_FROM = 0;

export interface ShippingSettings {
  fee: number;
  trunkFee: number;
  freeFrom: number;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function getShippingSettings(
  overrides?: PriceOverrideMap,
): ShippingSettings {
  return {
    fee: finiteOr(overrides?.get("shipping:fee"), SHIPPING_FEE),
    trunkFee: finiteOr(overrides?.get("shipping:trunkFee"), TRUNK_SHIPPING_FEE),
    freeFrom: finiteOr(overrides?.get("shipping:freeFrom"), FREE_SHIPPING_FROM),
  };
}

/** `{fee}` / `{trunkFee}` / `{freeFrom}` for the shipping copy in the dictionaries. */
export function shippingCopyVars(
  overrides?: PriceOverrideMap,
): { fee: string; trunkFee: string; freeFrom: string } {
  const { fee, trunkFee, freeFrom } = getShippingSettings(overrides);
  return {
    fee: formatPrice(fee),
    trunkFee: formatPrice(trunkFee),
    freeFrom: formatPrice(freeFrom),
  };
}

/**
 * Per-product shipping key: `<profile>.<matSet>` for mat sets,
 * `accessory.<slug>` for accessories. Admin row `shipping:<key>`
 * overrides the default fee for that product.
 */
export function shippingKeyFor(item: CartItem): string {
  if (isAccessoryItem(item)) return `accessory.${item.accessorySlug}`;
  return `${findProfileByModelId(item.modelId)}.${item.matSet}`;
}

/** Mat sets that include the trunk piece ship at the trunk fee. */
export function isTrunkShippingKey(key: string): boolean {
  return key.endsWith(".cargo") || key.endsWith(".full-cargo");
}

/** Shipping fee of one product bought on its own (threshold aside). */
export function productShippingFee(key: string, overrides?: PriceOverrideMap): number {
  const ov = overrides?.get(`shipping:${key}`);
  if (typeof ov === "number" && Number.isFinite(ov)) return ov;
  const { fee, trunkFee } = getShippingSettings(overrides);
  return isTrunkShippingKey(key) ? trunkFee : fee;
}

/**
 * Shipping for an order. Everything ships in one parcel, so the order
 * pays the highest fee among its products (not the sum) — any trunk mat
 * lifts the whole order to the trunk fee. Free only when an admin sets a
 * threshold and the merchandise subtotal (net of promo) reaches it.
 * Without `keys` the default fee applies.
 */
export function shippingFor(
  merchandiseUsd: number,
  overrides?: PriceOverrideMap,
  keys: string[] = [],
): number {
  const { fee, freeFrom } = getShippingSettings(overrides);
  if (freeFrom > 0 && merchandiseUsd >= freeFrom) return 0;
  const fees = keys.length ? keys.map((k) => productShippingFee(k, overrides)) : [fee];
  return Math.max(0, ...fees);
}

/**
 * How much the complete set (cabin + trunk) saves against buying the
 * cabin set and the trunk mat separately. 0 while the admin keeps the
 * combo at the sum of its parts — which is the code default, so no
 * discount shows until someone lowers the `full-cargo` price.
 */
export function bundleSavings(
  profile: VehicleConfigProfile,
  type: MatSetType,
  overrides?: PriceOverrideMap,
): number {
  if (type !== "full-cargo") return 0;
  const sets = MAT_SETS_BY_PROFILE[profile] ?? [];
  const has = (t: MatSetType) => sets.some((s) => s.type === t);
  const cabin: MatSetType | null = has("full") ? "full" : has("front") ? "front" : null;
  if (!cabin || !has("cargo") || !has("full-cargo")) return 0;
  const parts =
    getMatSetPrice(profile, cabin, overrides) +
    getMatSetPrice(profile, "cargo", overrides);
  const saving = parts - getMatSetPrice(profile, "full-cargo", overrides);
  return saving > 0 ? Math.round(saving * 100) / 100 : 0;
}

/** Unit price of any cart line — mat set or accessory. */
export function cartItemUnitPrice(
  item: CartItem,
  overrides?: PriceOverrideMap,
): number {
  if (isAccessoryItem(item)) return getAccessoryPrice(item.accessorySlug, overrides);
  return calculateItemUnitPrice(item, overrides);
}

export function cartTotal(items: CartItem[], overrides?: PriceOverrideMap): number {
  return items.reduce(
    (sum, item) => sum + cartItemUnitPrice(item, overrides) * item.quantity,
    0,
  );
}

export interface PriceableItem {
  matSet: MatSetType;
  /**
   * `${brandSlug}-${modelSlug}` form (matches the DB Product/Model id).
   * Used to resolve the vehicle profile for profile-aware pricing.
   * Optional for legacy callers — defaults to the `standard` profile.
   */
  modelId?: string;
  /**
   * Explicit vehicle profile. When set it wins over the modelId lookup —
   * required for admin custom-catalog models, which are absent from the
   * code catalog that `findProfileByModelId` searches (without this a
   * custom minivan/pickup/semi would silently bill at `standard` rates).
   */
  profile?: VehicleConfigProfile;
  edgeColor: { id: string };
  badge?: { id: string } | null;
  /** Brand-logo plates count (1..mats in set). Absent = 1 when badge set. */
  badgeCount?: number;
  /** Driver-side aluminum heel pad add-on. Adds HEEL_PAD_PRICE. */
  heelPad?: boolean;
  /** Third-row mats add-on (7-seat trims of standard-profile SUVs). */
  thirdRow?: boolean;
  quantity: number;
}

/**
 * Effective number of brand-logo plates billed for an item: 0 without a
 * badge, otherwise the requested count clamped to [1 .. mats in the set]
 * (one plate per mat, cargo mat included). The single place this rule
 * lives — UI, order creation and Stripe billing all call it.
 */
export function clampBadgeCount(
  item: {
    matSet: MatSetType;
    modelId?: string;
    profile?: VehicleConfigProfile;
    badge?: { id: string } | null | undefined;
    badgeCount?: number | null;
  },
): number {
  if (!item.badge) return 0;
  const profile = item.profile ?? findProfileByModelId(item.modelId);
  const max = getMatCount(profile, item.matSet);
  const requested = Math.floor(item.badgeCount ?? 1);
  if (!Number.isFinite(requested)) return 1;
  return Math.min(Math.max(requested, 1), max);
}

export function calculateItemUnitPrice(
  item: {
    matSet: MatSetType;
    modelId?: string;
    profile?: VehicleConfigProfile;
    edgeColor: { id: string };
    badge?: { id: string } | null | undefined;
    badgeCount?: number | null;
    heelPad?: boolean;
    thirdRow?: boolean;
  },
  overrides?: PriceOverrideMap,
): number {
  const profile = item.profile ?? findProfileByModelId(item.modelId);
  const base = getMatSetPrice(profile, item.matSet, overrides);
  const badge = getBadgePrice(overrides) * clampBadgeCount(item);
  const heelPad = item.heelPad ? getHeelPadPrice(overrides) : 0;
  const thirdRow = item.thirdRow ? getThirdRowPrice(overrides) : 0;
  return base + badge + heelPad + thirdRow;
}

export function calculateItemTotal(
  item: PriceableItem,
  overrides?: PriceOverrideMap,
): number {
  return calculateItemUnitPrice(item, overrides) * item.quantity;
}

export function calculateOrderTotal(
  items: PriceableItem[],
  overrides?: PriceOverrideMap,
): number {
  return items.reduce((sum, item) => sum + calculateItemTotal(item, overrides), 0);
}

export function formatPrice(amount: number): string {
  return `${CURRENCY_SYMBOL}${amount.toFixed(0)}`;
}
