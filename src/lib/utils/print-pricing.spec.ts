import { describe, expect, it } from 'vitest';
import { plateBill, printBill } from './print-pricing';

const PRICING = { additionalBuildPlatePrice: 250, memberDiscountPercent: 10 };
const INPUT = {
  materialType: 'PLA',
  materialCost: 700,
  buildPlates: 1,
  isMember: false,
  billedToOrganization: false,
};

describe('printBill', () => {
  it('includes the first build plate in the material cost', () => {
    expect(printBill(INPUT, PRICING).lineItems).toEqual([
      { name: '3D Print Material', description: 'PLA', quantity: 1, unitAmount: 700 },
    ]);
  });

  it('leaves out the subtitle for a material with no type', () => {
    expect(printBill({ ...INPUT, materialType: null }, PRICING).lineItems[0]).toEqual({
      name: '3D Print Material',
      quantity: 1,
      unitAmount: 700,
    });
  });

  it('charges for each build plate after the first', () => {
    const bill = printBill({ ...INPUT, buildPlates: 3 }, PRICING);

    expect(bill.lineItems[1]).toEqual({
      name: 'Additional Build Plate',
      quantity: 2,
      unitAmount: 250,
    });
    expect(bill.total).toBe(1200);
  });

  it('gives members the member discount', () => {
    const bill = printBill({ ...INPUT, isMember: true }, PRICING);

    expect(bill.discounts).toEqual([{ name: 'Member Discount (10%)', amount: 70 }]);
    expect(bill.total).toBe(630);
  });

  it('does not give the member discount on prints an organization pays for', () => {
    const bill = printBill({ ...INPUT, isMember: true, billedToOrganization: true }, PRICING);

    expect(bill.discounts).toEqual([]);
  });
});

describe('plateBill', () => {
  const TERMS = { buildPlates: 1, isMember: false, billedToOrganization: false };
  const red = (milligrams: number, centsPerKg = 4000) => ({
    materialId: 'red',
    label: 'PLA Basic · Red',
    milligrams,
    centsPerKg,
  });

  it('has one line for each material and price, rounded one time', () => {
    const { lineItems } = plateBill(
      { ...TERMS, filaments: [red(10_100), red(10_100), red(5000, 8000)] },
      PRICING,
    );

    expect(lineItems.map((item) => [item.description, item.unitAmount])).toEqual([
      ['PLA Basic · Red, 20 g', 81],
      ['PLA Basic · Red, 5 g', 40],
    ]);
  });

  it('gives no member discount on the additional fee', () => {
    const bill = plateBill(
      { ...TERMS, isMember: true, additionalFee: 500, filaments: [red(250_000)] },
      { additionalBuildPlatePrice: 0, memberDiscountPercent: 10 },
    );

    expect(bill.total).toBe(1000 - 100 + 500);
  });
});
