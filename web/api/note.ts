import { note } from "./_core";

export default async function handler(req: { method?: string; body?: unknown }, res: { status: (n: number) => { json: (b: unknown) => void } }) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const r = await note(req.body);
  res.status(r.status).json(r.json);
}
