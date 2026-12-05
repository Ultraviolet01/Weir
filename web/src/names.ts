/** A company name without case, punctuation or a legal suffix, for comparing two spellings of the same name. */
export function baseName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !["ltd", "limited", "inc", "llc", "llp", "plc", "co", "corp", "corporation", "gmbh", "sa", "the"].includes(w)).join(" ");
}

/** True when the vendor on a document is the same name as an approved payee, apart from case and a legal suffix. */
export function sameName(vendor: string, payee: string): boolean {
  const a = baseName(vendor), b = baseName(payee);
  return a !== "" && a === b;
}
