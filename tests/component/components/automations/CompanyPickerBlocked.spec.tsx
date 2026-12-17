import userEvent from "@testing-library/user-event";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resolveAtsBoard } from "@/actions/atsCompany.actions";
import { getBlockedBoardTokens } from "@/actions/company.actions";
import { CompanyPicker } from "@/components/automations/ats-search-step/CompanyPicker";
import { useWatchedBoards } from "@/components/automations/ats-search-step/useWatchedBoards";
import { toastError } from "@/lib/toast";
import type { JobBoard } from "@/models/automation.model";

const acme = { name: "Acme", token: "acme" };
const globex = { name: "Globex", token: "globex" };
const blockResult = { success: true, data: { acme: "Rejected 3 times" } } as const;

vi.mock("@/actions/company.actions", () => ({ getBlockedBoardTokens: vi.fn() }));
vi.mock("@/actions/atsCompany.actions", () => ({ resolveAtsBoard: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toastError: vi.fn(), toastInfo: vi.fn() }));
vi.mock("@/components/automations/ats-search-step/useWatchedBoards", () => ({
  useWatchedBoards: vi.fn(),
}));
vi.mock("@/components/automations/ats-search-step/useAtsCompanySearch", () => ({
  useAtsCompanySearch: () => ({
    query: "",
    results: [acme, globex],
    totalCount: 2,
    open: true,
    isSearching: false,
    handleQueryChange: vi.fn(),
    handleOpen: vi.fn(),
    handleListScroll: vi.fn(),
  }),
}));
window.HTMLElement.prototype.scrollIntoView = vi.fn();

function renderPicker(companies: typeof acme[] = []) {
  const onAdd = vi.fn();
  const onAddMany = vi.fn().mockReturnValue(0);
  const onRemove = vi.fn();
  const picker = (provider: JobBoard, add = onAdd) => (
    <CompanyPicker
      provider={provider}
      companies={companies}
      onAdd={add}
      onAddMany={onAddMany}
      onRemove={onRemove}
    />
  );
  const { rerender } = render(picker("greenhouse"));
  return {
    onAdd,
    onAddMany,
    onRemove,
    updatePicker: (provider: JobBoard, add = onAdd) => rerender(picker(provider, add)),
  };
}

beforeEach(() => {
  vi.mocked(resolveAtsBoard).mockResolvedValue({ success: true, ...acme });
  vi.mocked(getBlockedBoardTokens).mockReset().mockResolvedValue(blockResult);
  vi.mocked(useWatchedBoards).mockReturnValue({ watched: [], loading: false });
});

function submitAcmeUrl() {
  const input = screen.getByPlaceholderText("Or paste a boards.greenhouse.io link");
  fireEvent.change(input, { target: { value: "https://boards.greenhouse.io/acme" } });
  fireEvent.keyDown(input, { key: "Enter" });
  return input;
}

function deferUrlCheck() {
  let completeCheck!: () => void;
  const check = new Promise<Awaited<ReturnType<typeof getBlockedBoardTokens>>>((resolve) => {
    completeCheck = () => resolve({ success: true, data: {} });
  });
  vi.mocked(getBlockedBoardTokens).mockImplementation((_provider, boards) =>
    boards.length === 1 ? check : Promise.resolve(blockResult),
  );
  return completeCheck;
}

it("marks a blocked result and won't add it", async () => {
  const { onAdd } = renderPicker();

  const acmeRow = await screen.findByRole("option", { name: /Acme.*Blocked/i });
  expect(acmeRow).toHaveAttribute("aria-disabled", "true");
  expect(acmeRow).toHaveAttribute("title", "Rejected 3 times");
  fireEvent.click(acmeRow);
  expect(onAdd).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("option", { name: /Globex/i }));
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(globex);
});

it("refuses a blocked board added by URL", async () => {
  const { onAdd } = renderPicker();

  submitAcmeUrl();

  await waitFor(() =>
    expect(toastError).toHaveBeenCalledWith("Acme is on your block list: Rejected 3 times"),
  );
  expect(getBlockedBoardTokens).toHaveBeenCalledWith("greenhouse", [acme]);
  expect(onAdd).not.toHaveBeenCalled();
});

it("keeps the URL submission pending and uses the latest add callback", async () => {
  const completeCheck = deferUrlCheck();
  const { onAdd, updatePicker } = renderPicker();
  const input = submitAcmeUrl();
  await waitFor(() =>
    expect(getBlockedBoardTokens).toHaveBeenCalledWith("greenhouse", [acme]),
  );

  const currentOnAdd = vi.fn();
  updatePicker("greenhouse", currentOnAdd);
  expect(input).toHaveValue("https://boards.greenhouse.io/acme");
  await act(async () => completeCheck());

  expect(onAdd).not.toHaveBeenCalled();
  expect(currentOnAdd).toHaveBeenCalledExactlyOnceWith(acme);
  expect(input).toHaveValue("");
});

it("ignores URL checks that finish after changing provider", async () => {
  const completeCheck = deferUrlCheck();
  const { onAdd, updatePicker } = renderPicker();
  submitAcmeUrl();
  await waitFor(() =>
    expect(getBlockedBoardTokens).toHaveBeenCalledWith("greenhouse", [acme]),
  );

  const currentOnAdd = vi.fn();
  updatePicker("ashby", currentOnAdd);
  await act(async () => completeCheck());

  expect(onAdd).not.toHaveBeenCalled();
  expect(currentOnAdd).not.toHaveBeenCalled();
});

it("lets a saved blocked board be removed", async () => {
  const { onRemove } = renderPicker([acme]);

  const acmeRow = await screen.findByRole("option", { name: /Acme.*Blocked/i });
  expect(acmeRow).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(acmeRow);
  expect(onRemove).toHaveBeenCalledExactlyOnceWith("acme");
});

it("excludes blocked boards from Add all watched", async () => {
  vi.mocked(useWatchedBoards).mockReturnValue({ watched: [acme, globex], loading: false });
  const { onAddMany } = renderPicker();

  await screen.findByRole("option", { name: /Acme.*Blocked/i });
  fireEvent.click(screen.getByRole("button", { name: "Add all watched" }));

  expect(onAddMany).toHaveBeenCalledExactlyOnceWith([globex]);
});

it("waits for block status before allowing a board to be added", async () => {
  let completeCheck!: (result: typeof blockResult) => void;
  vi.mocked(getBlockedBoardTokens).mockImplementationOnce(
    () => new Promise((resolve) => { completeCheck = resolve; }),
  );
  const { onAdd } = renderPicker();

  fireEvent.click(screen.getByRole("option", { name: /Acme/i }));
  expect(onAdd).not.toHaveBeenCalled();
  completeCheck(blockResult);
  expect(await screen.findByRole("option", { name: /Acme.*Blocked/i })).toBeInTheDocument();
});

it("checks again before allowing selections when switching back to a previous provider", async () => {
  vi.mocked(getBlockedBoardTokens)
    .mockResolvedValueOnce({ success: true, data: {} })
    .mockImplementation(() => new Promise(() => {}));
  const { onAdd, updatePicker } = renderPicker();
  await waitFor(() =>
    expect(screen.getByRole("option", { name: /Acme/i })).toHaveAttribute("aria-disabled", "false"),
  );

  updatePicker("ashby");
  updatePicker("greenhouse");

  fireEvent.click(screen.getByRole("option", { name: /Acme/i }));
  expect(onAdd).not.toHaveBeenCalled();
});

it("lets Enter activate the watched button and board links independently", async () => {
  const user = userEvent.setup();
  vi.mocked(useWatchedBoards).mockReturnValue({ watched: [globex], loading: false });
  const { onAdd, onAddMany } = renderPicker();
  await screen.findByRole("option", { name: /Acme.*Blocked/i });
  fireEvent.pointerMove(screen.getByRole("option", { name: /Globex/i }));
  screen.getByRole("button", { name: "Add all watched" }).focus();
  await user.keyboard("{Enter}");
  expect(onAddMany).toHaveBeenCalledExactlyOnceWith([globex]);
  const link = screen.getByRole("link", { name: "Open Globex job board" });
  expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
  expect(onAdd).not.toHaveBeenCalled();
  expect(screen.getByRole("combobox", { name: "Search companies" })).toBeVisible();
});
