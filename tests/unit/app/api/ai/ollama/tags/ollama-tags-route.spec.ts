import { GET } from "@/app/api/ai/ollama/tags/route";

const { auth, getOllamaBaseUrl } = vi.hoisted(() => ({ auth: vi.fn(), getOllamaBaseUrl: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/actions/apiKey.actions", () => ({ getOllamaBaseUrl }));

const fetchMock = vi.fn();
beforeEach(() => {
  auth.mockResolvedValue({ user: { id: "u" } });
  getOllamaBaseUrl.mockResolvedValue("http://ollama:11434");
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it("lists models without following redirects", async () => {
  const models = { models: [{ name: "llama3.2" }] };
  fetchMock.mockResolvedValue(Response.json(models));
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(models);
  const [url, request] = fetchMock.mock.calls[0];
  expect(url).toBe("http://ollama:11434/api/tags");
  expect(request.redirect).toBe("manual");
});

it.each(["http://10.0.0.5/admin#", "http://10.0.0.5/admin?x="])(
  "refuses the saved URL %s without sending a request", async url => {
    getOllamaBaseUrl.mockResolvedValue(url);
    const response = await GET();
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'The URL cannot contain "?" or "#".' });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
