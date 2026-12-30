const base64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const verifierKey = "b-testops:verifier";
export async function startLogin(api: string) {
  const verifier = base64(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  sessionStorage.setItem(verifierKey, verifier);
  location.assign(api + "/login?challenge=" + challenge);
}
export async function completeLogin(api: string) {
  const hash = new URLSearchParams(location.hash.slice(1));
  const grant = hash.get("grant");
  if (!grant && !hash.has("signin")) return;
  history.replaceState(null, "", location.pathname);
  const verifier = sessionStorage.getItem(verifierKey);
  sessionStorage.removeItem(verifierKey);
  if (!grant || !verifier) throw Error("Sign-in canceled or expired.");
  const res = await fetch(api + "/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant, verifier }),
  });
  if (!res.ok) throw Error("Sign-in expired.");
  return (await res.json()).token as string;
}
