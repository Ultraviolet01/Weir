import { scan } from "./_core";

// One document per request (Vercel limits a request body to 4.5 MB); the site sends several in parallel.
export default async function handler(req: { method?: string; body?: unknown }, res: { status: (n: number) => { json: (b: unknown) => void } }) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const r = await scan(req.body);
  res.status(r.status).json(r.json);
}
