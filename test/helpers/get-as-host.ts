import { get } from "node:http";

export type HostedReply = { status: number; headers: Record<string, string>; body: string };

/** GET a loopback server as if it were `host`. `fetch` won't send a chosen Host header. */
export function getAsHost(base: string, path: string, host: string): Promise<HostedReply> {
  return new Promise((resolve, reject) => {
    get(new URL(path, base), { headers: { host, accept: "text/html" } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(res.headers)) {
          if (value !== undefined) headers[name] = Array.isArray(value) ? value.join(", ") : value;
        }
        resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks).toString("utf8") });
      });
    }).on("error", reject);
  });
}
