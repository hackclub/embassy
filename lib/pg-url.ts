const SYSTEM_CA_VALUES = new Set(["sslcert", "sslkey", "sslrootcert"]);

export function nodePostgresConnectionString(raw: string): string {
  // node-postgres reads sslcert/sslkey/sslrootcert as file paths. some managed
  // postgres URLs carry value "system" (libpq: use the OS trust store), which
  // makes it open a file named "system". drop those params; node's tls already
  // trusts the platform roots, which is what "system" asks for.
  try {
    const url = new URL(raw);
    const entries = [...url.searchParams.entries()];
    const kept = entries.filter(
      ([key, value]) =>
        !(SYSTEM_CA_VALUES.has(key) && value.toLowerCase() === "system"),
    );
    if (kept.length === entries.length) return raw;
    url.search = new URLSearchParams(kept).toString();
    return url.toString();
  } catch {
    return raw;
  }
}