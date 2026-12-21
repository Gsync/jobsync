export {
  DEMO_READ_ONLY_MESSAGE,
  DEMO_UNAVAILABLE_MESSAGE,
  DEMO_USER,
} from "../../../scripts/demo/constants";

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "1";
}

// A missing phase counts as serving, the strict one
export function isDemoServing(): boolean {
  return isDemoMode() && process.env.DEMO_PHASE !== "setup";
}
