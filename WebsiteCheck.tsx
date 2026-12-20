import { useState } from "react";

export async function checkSite(input: string, proof: string) {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      url.search || url.hash || !url.hostname.includes(".") || /\.\d+$/.test(url.hostname))
    throw Error("Enter a public HTTPS page without a port, login or query string.");
  const options: RequestInit = {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    cache: "no-store", mode: "cors", signal: AbortSignal.timeout(10000)
  };
  const verify = await fetch(new URL("/.well-known/chaospilot.txt", url), options);
  if (!verify.ok || (await verify.text()).trim() !== proof)
    throw Error("Couldn’t verify this site. Check the file and try again.");
  const start = performance.now();
  const response = await fetch(url, {...options, method: "HEAD"});
  return {status: response.status, ms: Math.round(performance.now() - start)};
}

export default function WebsiteCheck() {
  const [proof] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return <section>
    <h2>Check a website you own</h2>
    <p>See if one page responds. No Docker or simulated failures. Results stay in this tab.</p>
    <details>
      <summary>Verify ownership first</summary>
      <p>Save this code in <code>/.well-known/chaospilot.txt</code> on your site. Keep this tab open.</p>
      <pre>{proof}</pre>
      <p>Allow browser access on the file and the page with this response header</p>
      <pre>Access-Control-Allow-Origin: {location.origin}</pre>
      <small>Use the final HTTPS address. Redirects and sign-in pages aren’t supported.</small>
    </details>
    <form className="row" onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      const url = String(new FormData(e.currentTarget).get("url"));
      setBusy(true);
      setMessage("Checking ownership…");
      try {
        const {status, ms} = await checkSite(url, proof);
        setMessage(status === 405 ? "This page doesn’t support HEAD checks." :
          (status >= 200 && status < 300 ? "Page responded" : "Page returned an error") +
          " · HTTP " + status + " · " + ms + " ms to receive headers");
      } catch (err) {
        setMessage(err instanceof TypeError || err instanceof DOMException ?
          "Couldn’t complete the check. Review the address, file and browser access settings." : err.message);
      } finally {setBusy(false)}
    }}>
      <input name="url" type="url" required placeholder="https://example.com" aria-label="Website address"
        disabled={busy} onChange={() => setMessage("")}/>
      <button disabled={busy}>Verify and check</button>
    </form>
    <div role="status">{message}</div>
  </section>;
}
