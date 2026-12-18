import { aiBaseUrlProblem, checkedAiBaseUrl } from "@/lib/ai/baseUrl";

describe("aiBaseUrlProblem", () => {
  it.each([
    "http://127.0.0.1:11434",
    "http://host.docker.internal:1234/v1",
    "https://myserver/ollama",
    "http://192.168.1.50:11434/",
  ])("accepts %s", url => {
    expect(aiBaseUrlProblem(url)).toBeUndefined();
  });

  it.each([
    ["http://10.0.0.5/admin#", /"\?" or "#"/],
    ["http://10.0.0.5/admin?x=", /"\?" or "#"/],
    ["file:///etc/passwd", /http:\/\/ or https:\/\//],
    ["gopher://10.0.0.5:6379/", /http:\/\/ or https:\/\//],
    ["http://user:pass@10.0.0.5", /user name or password/],
    ["not a url", /Invalid URL/],
  ])("rejects %s", (url, message) => {
    expect(aiBaseUrlProblem(url)).toMatch(message);
  });
});

describe("checkedAiBaseUrl", () => {
  it("trims trailing slashes from an accepted URL", () => {
    expect(checkedAiBaseUrl("https://myserver/ollama//")).toBe("https://myserver/ollama");
  });

  it("throws the problem for a rejected URL", () => {
    expect(() => checkedAiBaseUrl("http://10.0.0.5/admin#")).toThrow('The URL cannot contain "?" or "#".');
  });
});
