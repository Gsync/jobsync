import { GET } from "@/app/api/ai/ollama/tags/route";

const { auth, resolveApiKey } = vi.hoisted(() => ({ auth: vi.fn(), resolveApiKey: vi.fn() }));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/api-key-resolver", () => ({ resolveApiKey }));

const fetchMock = vi.fn();
beforeEach(() => {
  auth.mockResolvedValue({ user: { id: "u" } });
  resolveApiKey.mockResolvedValue("http://ollama:11434");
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
  expect(resolveApiKey).toHaveBeenCalledWith("u", "ollama");
});

it("rejects anonymous requests before looking up the URL", async () => {
  auth.mockResolvedValue(null);
  expect((await GET()).status).toBe(401);
  expect(resolveApiKey).not.toHaveBeenCalled();
});

it("drops a trailing slash before adding the API path", async () => {
  resolveApiKey.mockResolvedValue("http://ollama:11434/");
  fetchMock.mockResolvedValue(Response.json({ models: [] }));
  await GET();
  expect(fetchMock.mock.calls[0][0]).toBe("http://ollama:11434/api/tags");
});

it("asks for the final address when the server redirects", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 301, headers: { Location: "https://ollama/" } }));
  const response = await GET();
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: "The server redirected to another address. Save the final address instead.",
  });
});

it.each(["http://10.0.0.5/admin#", "http://10.0.0.5/admin?x="])(
  "refuses the saved URL %s without sending a request", async url => {
    resolveApiKey.mockResolvedValue(url);
    const response = await GET();
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'The URL cannot contain "?" or "#".' });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
