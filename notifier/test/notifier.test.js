// Unit tests for the notifier's pure parts: the email text, and the owner-only check on sign-ups.
import { test } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { describe as emailFor, checkOwner, REASON } from "../src/index.js";

const VAULT = "0x43E043085702D4e0f726e1A5ce970D4B0BAA2342";
const owner = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const stranger = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");

test("each vault event becomes the right email", () => {
  const req = emailFor({ eventName: "AccessRequested", args: { wallet: owner.address, name: "Greenleaf", note: "lunches" } }, VAULT, "Acme");
  assert.match(req.subject, /asks to be approved/);
  assert.match(req.text, /Greenleaf/);
  assert.match(req.text, /payees\?vault=/);
  const waiting = emailFor({ eventName: "InvoiceWaiting", args: { id: 3n, reason: 2 } }, VAULT, "Acme");
  assert.match(waiting.text, new RegExp(REASON[2]));
  assert.match(waiting.text, /invoices\?vault=/);
  assert.equal(emailFor({ eventName: "InvoicePaid", args: { id: 1n, payee: owner.address, amount: 1000000n, byOwner: true } }, VAULT, "Acme"), null, "the owner's own payment is not emailed");
  const paid = emailFor({ eventName: "InvoicePaid", args: { id: 1n, payee: owner.address, amount: 1500000n, byOwner: false } }, VAULT, "Acme");
  assert.match(paid.text, /1.5 USDC/);
  assert.match(emailFor({ eventName: "ShortBy", args: { id: 2n, amount: 2000000n } }, VAULT, "Acme").subject, /short of cash/);
  assert.equal(emailFor({ eventName: "SomethingElse", args: {} }, VAULT, ""), null);
});

test("a sign-up is accepted only from the vault's owner, with a fresh signature", async () => {
  const email = "founder@example.com";
  const ts = Math.floor(Date.now() / 1000);
  const client = { readContract: async () => owner.address };
  const msg = `Weir notices on\nVault: ${VAULT}\nEmail: ${email}\nIssued: ${ts}`;
  const ownerSig = await owner.signMessage({ message: msg });
  await checkOwner({ vault: VAULT, email, ts, sig: ownerSig, action: "on" }, client);

  const strangerSig = await stranger.signMessage({ message: msg });
  await assert.rejects(checkOwner({ vault: VAULT, email, ts, sig: strangerSig, action: "on" }, client), /only the vault's owner/);
  await assert.rejects(checkOwner({ vault: VAULT, email, ts: ts - 3600, sig: ownerSig, action: "on" }, client), /too old/);
  await assert.rejects(checkOwner({ vault: VAULT, email: "not-an-email", ts, sig: ownerSig, action: "on" }, client), /bad email/);
  await assert.rejects(checkOwner({ vault: VAULT, email: "other@example.com", ts, sig: ownerSig, action: "on" }, client), /only the vault.s owner|not valid/);
});
