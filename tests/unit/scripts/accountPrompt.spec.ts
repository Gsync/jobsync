import { requireTty } from "../../../scripts/accounts/prompt";

it.each([false, undefined])("rejects password entry without a terminal (%s)", tty => {
  expect(() => requireTty(tty)).toThrow("This command needs an interactive terminal: run it with docker exec -it.");
});

it("allows password entry with a terminal", () => {
  expect(() => requireTty(true)).not.toThrow();
});
