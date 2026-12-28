// Relative imports: the database schema and seed script load this file outside SvelteKit.
import { addFee, buildBill, type Bill, type BillingLineItem } from './billing.ts';
import { filamentCents, MILLIGRAMS_PER_GRAM } from './print-farm.ts';
import type { printPricingSettingsDto } from '../remotes/dtos/settings.dto.ts';
import type * as v from 'valibot';

const MATERIAL_LINE_ITEM = '3D Print Material';
const BUILD_PLATE_LINE_ITEM = 'Additional Build Plate';
export const ADDITIONAL_FEES_LINE_ITEM = 'Additional Fees';

/** Amounts are in cents. */
export type PrintPricing = v.InferOutput<typeof printPricingSettingsDto>;

export const DEFAULT_PRINT_PRICING: PrintPricing = {
  additionalBuildPlatePrice: 0,
  memberDiscountPercent: 0,
};

type BillContents = { buildPlates: number; additionalFee?: number };
type PrintBillTerms = BillContents & { isMember: boolean; billedToOrganization: boolean };

export type PrintBillInput = PrintBillTerms & {
  materialType: string | null;
  materialCost: number;
};

export type PlateBillContents = BillContents & { filaments: BilledFilament[] };
export type PlateBillInput = PlateBillContents & PrintBillTerms;

export type BilledFilament = {
  materialId: string;
  label: string;
  milligrams: number;
  centsPerKg: number;
};

/** The first build plate is included in the material cost. */
function billMaterials(materials: BillingLineItem[], terms: PrintBillTerms, pricing: PrintPricing) {
  const lineItems = [...materials];
  const extraPlates = terms.buildPlates - 1;
  if (extraPlates > 0) {
    lineItems.push({
      name: BUILD_PLATE_LINE_ITEM,
      quantity: extraPlates,
      unitAmount: pricing.additionalBuildPlatePrice,
    });
  }

  // Organizations negotiate their own rates, so member pricing does not stack on top.
  const memberDiscount = terms.isMember && !terms.billedToOrganization;
  const bill = buildBill(
    lineItems,
    memberDiscount
      ? [
          {
            name: `Member Discount (${pricing.memberDiscountPercent}%)`,
            percent: pricing.memberDiscountPercent,
          },
        ]
      : [],
  );
  return addFee(bill, ADDITIONAL_FEES_LINE_ITEM, terms.additionalFee ?? 0);
}

/** The bill of a request with no plates: staff type the material cost. */
export function printBill(input: PrintBillInput, pricing: PrintPricing): Bill {
  const material: BillingLineItem = {
    name: MATERIAL_LINE_ITEM,
    quantity: 1,
    unitAmount: input.materialCost,
    ...(input.materialType && { description: input.materialType }),
  };
  return billMaterials([material], input, pricing);
}

/** The bill of sliced plates, with one line for each material and price. */
export function plateBill(input: PlateBillInput, pricing: PrintPricing): Bill {
  const groups = Map.groupBy(input.filaments, (item) => `${item.materialId} ${item.centsPerKg}`);
  const materials = [...groups.values()].map((items) => {
    const milligrams = items.reduce((total, item) => total + item.milligrams, 0);
    const [{ label, centsPerKg }] = items;
    return {
      name: MATERIAL_LINE_ITEM,
      description: `${label}, ${Math.round(milligrams / MILLIGRAMS_PER_GRAM)} g`,
      quantity: 1,
      unitAmount: filamentCents(milligrams, centsPerKg),
    };
  });
  return billMaterials(materials, input, pricing);
}

/** The lines without labels and without the plate price, because a setting can change it. */
function lineContents(lineItems: BillingLineItem[]) {
  return lineItems
    .map(({ name, quantity, unitAmount }) =>
      [name, quantity, name === BUILD_PLATE_LINE_ITEM ? '' : unitAmount].join(),
    )
    .toSorted()
    .join('|');
}

/** False after a change of the plates or the fee, but not after a change of a setting. */
export function isBillOf(lineItems: BillingLineItem[], contents: PlateBillContents) {
  const terms = { ...contents, isMember: false, billedToOrganization: false };
  return (
    lineContents(lineItems) === lineContents(plateBill(terms, DEFAULT_PRINT_PRICING).lineItems)
  );
}
