export function blockOutboundFetch(): void {
  globalThis.fetch = async () => {
    throw new Error("Outbound requests are off in the demo.");
  };
}
