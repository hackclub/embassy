import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL!,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

export async function addWaitlistEmail(
  email: string,
): Promise<"added" | "exists"> {
  const normalized = email.trim().toLowerCase();
  const id = `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const res = await pool.query(
    `INSERT INTO "WaitlistSignup"("id", "email") VALUES($1, $2) ON CONFLICT ("email") DO NOTHING`,
    [id, normalized],
  );
  return (res.rowCount ?? 0) > 0 ? "added" : "exists";
}
