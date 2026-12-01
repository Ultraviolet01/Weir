import { Addr, ThemeToggle } from "../components.tsx";
import { EXPLORER, FACTORY, REACTIVE, REACTSCAN, USDC } from "../config.ts";

const GITHUB = "https://github.com/Ultraviolet01/Weir";

/** What Weir does and how, written from how the contracts and the app actually behave. */
export default function Docs() {
  return (
    <div>
      <header className="land-nav">
        <a className="wordmark" href="#/">WEIR</a>
        <nav>
          <a href="#/">Home</a>
          <a href="#/docs">Docs</a>
          <a href={GITHUB}>GitHub</a>
          <ThemeToggle />
          <a className="btn ghost pill-btn" href="#/start">Get started</a>
        </nav>
      </header>
      <main className="wrap docs">
        <h1>How Weir works</h1>
        <p className="lead">Weir is a vault for a company's USDC and a set of rules for who it pays. A contract on Reactive Network watches the vault and pays bills that follow the rules, with nobody running a server. One person can set it up with no contract experience: connect a wallet, create a vault, approve a vendor, set a limit. After that, bills pay themselves.</p>

        <h2>The three contracts</h2>
        <ul className="plain">
          <li><b>WeirVault</b> (Unichain Sepolia). One per company. Holds the USDC. Only the owner can take money out or change a rule. It also files, checks and pays invoices.</li>
          <li><b>WeirFactory</b> (Unichain Sepolia). Creates vaults and lets everyone verify that a vault is a real Weir vault. <Addr a={FACTORY ?? ""} /></li>
          <li><b>WeirReactive</b> (Reactive Lasna). Subscribes to the vaults' events and calls them back. It is the "pays on time" part. <Addr a={REACTIVE ?? ""} /></li>
        </ul>
        <p>USDC is Circle's test token on Unichain Sepolia: <Addr a={USDC ?? ""} />. Reactive's callback proxy delivers the calls: <a href={`${EXPLORER}/address/0x775c9B990ADe401060B78D0e98684eEf8d2466C1`}>0x775c…66C1</a>. Follow the reactions on <a href={REACTSCAN}>Reactscan</a>.</p>

        <h2>One bill, start to finish</h2>
        <ol className="plain">
          <li>The owner approves a vendor's wallet. Only approved wallets can file an invoice, so a link posted anywhere cannot be spammed.</li>
          <li>The vendor opens the owner's invoice link and files an invoice for an amount and a reference. The vault checks it is under your line and emits <code>InvoiceQueued</code>.</li>
          <li>Reactive sees that event and calls <code>settle</code> on the vault. The vault checks everything again: payee approved, under the line, under the daily cap, payments not paused, and enough cash left after the reserve. If all pass, it sends the USDC.</li>
          <li>Anything that fails waits, with the reason attached: over the line, over the daily cap, not enough funds, not approved yet. The owner can pay it now, reject it, or schedule it.</li>
        </ol>

        <h2>The rules you set</h2>
        <ul className="plain">
          <li><b>Line</b>: the most one payment can be without you.</li>
          <li><b>Daily cap</b>: the most paid in one day (UTC). A bill blocked only by the cap is scheduled for after midnight.</li>
          <li><b>Reserve</b>: cash the vault always keeps. A bill is paid only if the balance stays above it afterwards.</li>
          <li><b>Pause</b>: stops all automatic payments at once.</li>
        </ul>

        <h2>Paying later, and every week</h2>
        <p>On a waiting bill the owner can say "pay it on this date" or "pay it as soon as we can cover it and keep the reserve". A deposit alone then triggers the payment, because Reactive watches USDC transfers into the vault. Recurring bills use Reactive's own clock, which is switched on only while something is due, so an idle vault costs nothing.</p>

        <h2>What Reactive can and cannot do</h2>
        <p>The vault accepts calls only from Reactive's callback proxy, and only for the reactive contract Weir deployed. The three calls it can make are <code>settle</code>, <code>retryShort</code> and <code>runDue</code>, and each one repeats every check. It cannot approve a payee, change a limit, release a bill early or withdraw. Those are owner-only.</p>

        <h2>Vendors who are not approved yet</h2>
        <p>A wallet that is not approved cannot file an invoice. It can send a request with a name and a note, which shows up under Payees for the owner to approve or dismiss. At most 10 wait at once, one per wallet, and the owner can turn requests off.</p>

        <h2>Invoices that arrive as files</h2>
        <p>Some vendors email a PDF or a photo instead of using the link. On the Invoices page the owner can scan them: drop in one or many files and Claude reads the vendor, amount and invoice number. Weir then checks the result itself, because the model is only a reader:</p>
        <ul className="plain">
          <li>The vendor must match an approved payee, apart from a suffix like "Ltd".</li>
          <li>A repeat of an invoice number from the same payee is held, and the vault refuses it anyway.</li>
          <li>Documents that say bank details changed, press for urgency, or talk to an AI are held and cannot be filed from the scan.</li>
        </ul>
        <p>The owner ticks what looks right and signs once. The vault files them for the vendors, each checked again against the approved list. "Ask Weir about this" on a waiting invoice or a request writes a short plain-English note. It is advice only: it never signs, pays or approves anything. Reading and notes use Claude Haiku 5.5 through a server function, so the key is never in your browser, and only the vault's owner can call it.</p>

        <h2>Try it</h2>
        <ol className="plain">
          <li>Get Unichain Sepolia ETH and USDC, then <a href="#/start">create your vault</a>.</li>
          <li>Approve a vendor, deposit some USDC, and open your invoice link from another wallet.</li>
          <li>File a small invoice and watch it paid within seconds. The Activity page links each step to the explorer.</li>
        </ol>
        <p className="muted">Testnet only. Weir is built for the Reactive Omni Buildathon. Source and run-it-yourself steps: <a href={GITHUB}>GitHub</a>.</p>
      </main>
    </div>
  );
}
