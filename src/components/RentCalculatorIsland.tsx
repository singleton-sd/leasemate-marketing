import { useEffect, useMemo, useState } from "react";
import { trackEvent } from "@singleton-sd/analytics-kit";
import {
  CAV_RENT_CALCULATOR_URL,
  CAV_WORKING_LINE,
  convertRent,
  formatAud,
  parseRentAmount,
  RENT_PERIODS,
  type RentPeriod,
} from "../lib/rent-calculator";

const RESULT_DASH = "\u2013";
const USED_SESSION_KEY = "ssd:rent_calc_used";

const PERIOD_LABELS: Record<RentPeriod, string> = {
  weekly: "Weekly",
  fortnightly: "Fortnightly",
  monthly: "Monthly",
  yearly: "Yearly",
};

let trackedThisLoad = false;

function trackRentCalcUsed(): void {
  if (trackedThisLoad) return;
  try {
    if (sessionStorage.getItem(USED_SESSION_KEY) === "1") {
      trackedThisLoad = true;
      return;
    }
    sessionStorage.setItem(USED_SESSION_KEY, "1");
  } catch {
    // Private mode can throw; still fire once for this page load.
  }
  trackedThisLoad = true;
  trackEvent("rent_calc_used");
}

function workingLines(
  amount: number,
  period: RentPeriod,
  conversion: ReturnType<typeof convertRent>,
): string[] {
  const typed = formatAud(amount);
  const dailyShown = formatAud(conversion.dailyRounded);
  const dailySource = (() => {
    switch (period) {
      case "weekly":
        return `Daily rent = ${typed} / 7 = ${dailyShown} (shown rounded)`;
      case "fortnightly":
        return `Daily rent = ${typed} / 14 = ${dailyShown} (shown rounded)`;
      case "monthly":
        return `Daily rent = ${typed} x 12 / 365 = ${dailyShown} (shown rounded)`;
      case "yearly":
        return `Daily rent = ${typed} / 365 = ${dailyShown} (shown rounded)`;
      default: {
        const exhaustive: never = period;
        return exhaustive;
      }
    }
  })();

  return [
    dailySource,
    `Fortnightly = daily rent x 14 = ${formatAud(conversion.fortnightly)}`,
    `Monthly = daily rent x 365 / 12 = ${formatAud(conversion.monthly)}`,
    `Yearly = daily rent x 365 = ${formatAud(conversion.yearly)}`,
  ];
}

export default function RentCalculatorIsland() {
  const [amountRaw, setAmountRaw] = useState("");
  const [period, setPeriod] = useState<RentPeriod>("weekly");

  const parsed = useMemo(() => parseRentAmount(amountRaw), [amountRaw]);
  const conversion =
    parsed.status === "ok" ? convertRent(parsed.amount, period) : null;

  useEffect(() => {
    if (parsed.status === "ok") {
      trackRentCalcUsed();
    }
  }, [parsed.status]);

  const overCap = parsed.status === "over-cap";
  const showResults = parsed.status === "ok" && conversion !== null;
  const amountErrorId = "rent-amount-error";
  const amountHelpId = "rent-amount-help";
  const overCapNoteId = "rent-over-cap-note";
  const describedBy = overCap
    ? `${amountHelpId} ${amountErrorId} ${overCapNoteId}`
    : amountHelpId;

  const resultValue = (key: RentPeriod) =>
    showResults && conversion ? formatAud(conversion[key]) : RESULT_DASH;

  return (
    <div className="rent-calc" data-rent-calculator="">
      <div className="rent-calc__panel">
        <div className="rent-calc__inputs">
          <div className="field">
            <label className="field__label" htmlFor="rent-amount">
              Rent amount (A$)
            </label>
            <input
              className="field-control"
              id="rent-amount"
              name="rent-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 450"
              value={amountRaw}
              onChange={(event) => setAmountRaw(event.target.value)}
              aria-invalid={overCap ? "true" : undefined}
              aria-describedby={describedBy}
              data-rent-amount=""
            />
            <p id={amountHelpId} className="rent-calc__help">
              Numbers only. Cap is on the amount you type.
            </p>
            {overCap ? (
              <p
                id={amountErrorId}
                className="contact-form__error"
                role="alert"
                data-rent-amount-error=""
              >
                Enter an amount of $100,000 or less.
              </p>
            ) : null}
          </div>

          <fieldset className="rent-calc__periods">
            <legend className="field__label">Rent period</legend>
            <div className="rent-calc__period-grid">
              {RENT_PERIODS.map((value) => (
                <label key={value} className="rent-calc__period">
                  <input
                    type="radio"
                    name="rent-period"
                    value={value}
                    checked={period === value}
                    onChange={() => setPeriod(value)}
                  />
                  <span>{PERIOD_LABELS[value]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <p className="rent-calc__privacy">
            Nothing you type is stored or sent anywhere.
          </p>
        </div>

        <div
          className="rent-calc__results"
          aria-live="polite"
          aria-atomic="true"
          data-rent-results=""
        >
          <h2 className="rent-calc__results-title">Results</h2>
          <dl className="rent-calc__result-list">
            {RENT_PERIODS.map((value) => (
              <div key={value} className="rent-calc__result-row">
                <dt>{PERIOD_LABELS[value]}</dt>
                <dd data-rent-result={value}>{resultValue(value)}</dd>
              </div>
            ))}
          </dl>
          {overCap ? (
            <p
              id={overCapNoteId}
              className="contact-form__error"
              data-rent-over-cap-note=""
            >
              Results are hidden until the amount is $100,000 or less.
            </p>
          ) : null}
          <p className="rent-calc__cap-note">
            The $100,000 cap applies to the amount you type, not to the
            converted results.
          </p>
          <p className="rent-calc__cap-note">
            Results are rounded to the nearest cent.
          </p>
          <div className="rent-calc__working">
            <h3>How we worked it out</h3>
            <p>{CAV_WORKING_LINE}</p>
            {showResults && conversion && parsed.status === "ok" ? (
              <ul>
                {workingLines(parsed.amount, period, conversion).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p>Enter an amount to see each step.</p>
            )}
          </div>
        </div>
      </div>
      <p className="rent-calc__cav">
        <a
          className="text-link"
          href={CAV_RENT_CALCULATOR_URL}
          rel="noreferrer"
        >
          Consumer Affairs Victoria rent calculator
        </a>
      </p>
      <p className="rent-calc__cav-url">{CAV_RENT_CALCULATOR_URL}</p>
    </div>
  );
}
