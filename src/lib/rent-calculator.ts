export const RENT_AMOUNT_CAP = 100_000;

export const RENT_PERIODS = [
  "weekly",
  "fortnightly",
  "monthly",
  "yearly",
] as const;

export type RentPeriod = (typeof RENT_PERIODS)[number];

export type RentParseResult =
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "over-cap"; amount: number }
  | { status: "ok"; amount: number };

export type RentConversion = {
  daily: number;
  dailyRounded: number;
  weekly: number;
  fortnightly: number;
  monthly: number;
  yearly: number;
};

const AMOUNT_PATTERN = /^\d+(\.\d{0,2})?$/;

export function parseRentAmount(raw: string): RentParseResult {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { status: "empty" };
  }
  if (!AMOUNT_PATTERN.test(trimmed)) {
    return { status: "invalid" };
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) {
    return { status: "invalid" };
  }
  if (amount > RENT_AMOUNT_CAP) {
    return { status: "over-cap", amount };
  }
  return { status: "ok", amount };
}

export function roundToCent(value: number): number {
  const sign = value < 0 ? -1 : 1;
  // toPrecision keeps a true half-cent from collapsing below the tie in binary float.
  const cents = Number((Math.abs(value) * 100).toPrecision(15));
  return (sign * Math.round(cents)) / 100;
}

export function dailyFromPeriod(amount: number, period: RentPeriod): number {
  switch (period) {
    case "weekly":
      return amount / 7;
    case "fortnightly":
      return amount / 14;
    case "monthly":
      return (amount * 12) / 365;
    case "yearly":
      return amount / 365;
    default: {
      const exhaustive: never = period;
      return exhaustive;
    }
  }
}

export function convertRent(
  amount: number,
  period: RentPeriod,
): RentConversion {
  const daily = dailyFromPeriod(amount, period);
  return {
    daily,
    dailyRounded: roundToCent(daily),
    weekly: roundToCent(daily * 7),
    fortnightly: roundToCent(daily * 14),
    monthly: roundToCent((daily * 365) / 12),
    yearly: roundToCent(daily * 365),
  };
}

export function formatAud(amount: number): string {
  const rounded = roundToCent(amount);
  const negative = rounded < 0;
  const [dollars, cents] = Math.abs(rounded).toFixed(2).split(".");
  const grouped = dollars.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${grouped}.${cents}`;
}

export const CAV_RENT_CALCULATOR_URL =
  "https://www.consumer.vic.gov.au/housing/renting/rent-bond-bills-and-condition-reports/rent/rent-calculator";

export const CAV_WORKING_LINE =
  "Monthly rent = weekly rent / 7 x 365 / 12 (Consumer Affairs Victoria method)";
