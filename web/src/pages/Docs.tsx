import { Addr, ThemeToggle } from "../components.tsx";
import { EXPLORER, FACTORY, REACTIVE, REACTSCAN, USDC } from "../config.ts";

const GITHUB = "https://github.com/Ultraviolet01/Weir";
const CALLBACK_PROXY = "0x775c9B990ADe401060B78D0e98684eEf8d2466C1";
const BRIDGE = "0xea58fcA6849d79EAd1f26608855c2D6407d54Ce2";

const SECTIONS = [
  ["overview", "Overview"],
  ["architecture", "Architecture"],
  ["start", "Getting started"],
  ["features", "Core features"],
  ["faq", "FAQs & troubleshooting"],
  ["roadmap", "Roadmap"],
];

/** The documentation: what Weir is, how it works, where it is going, and how to use it. */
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
      <div className="wrap docs-layout">
        <nav className="docs-toc" aria-label="Documentation">
          {SECTIONS.map(([id, label]) => (
            <a key={id} href="#/docs" onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>{label}</a>
          ))}
        </nav>
        <main className="docs">
          <section id="overview">
            <h1>Weir documentation</h1>
            <p className="lead">Weir pays a company's bills in USDC by itself, within rules the owner sets. Vendors the owner approved file invoices into a vault. A contract on Reactive Network sees each one and pays it if it passes the rules. Anything else waits for the owner, with the reason.</p>

            <h2>The problem</h2>
            <p>A company's treasury team spends its week on routine payments. Every vendor invoice is checked against the approved vendor list, compared with spending limits and the cash reserve, approved, and paid by hand, often by one person who holds the keys. Due dates get missed, and a payment that is short of cash waits until someone notices. On chain the options are worse: someone signs every payment by hand, which is slow and easy to forget, or the company hands a bot a key, which is a risk. And a public invoice link can be spammed by anyone who finds it.</p>
            <p>The scale is large. The FBI's Internet Crime Complaint Center recorded $20.877 billion in reported losses in 2025, up 26% from 2024, and business email compromise, where a fraudster takes over or imitates a business email account to redirect a payment, was $3.05 billion of that (<a href="https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf">2025 Internet Crime Report</a>).</p>

            <h2>What Weir does</h2>
            <ul className="plain">
              <li><b>Only approved vendors can file.</b> A wallet that is not approved is refused by the vault. It can only ask the owner to approve it.</li>
              <li><b>Rules decide the rest.</b> A per-payment line, a daily cap and a reserve. A bill under the line is paid at once. A bill over it waits for the owner.</li>
              <li><b>Reactive does the paying.</b> There is no server and no bot. Reactive calls the vault back, and the vault checks every rule again before it sends USDC.</li>
            </ul>

            <h2>Vision</h2>
            <p>A treasury that runs itself inside rules its owner chose, so the owner signs once to set a rule and only steps in when a rule says a person should. Set it, forget it, and see every payment on the record.</p>
          </section>

          <section id="architecture">
            <h2>Architecture</h2>
            <p>Three contracts, two chains. The vault and the factory live on Unichain Sepolia, where the money and the invoices are. The reactive contract lives on Reactive Lasna, where it watches the vault's events and decides when to call it back.</p>
            <pre className="flow-diagram">{`Unichain Sepolia (money and invoices)            Reactive Lasna (watches and decides)
--------------------------------------            ------------------------------------
WeirFactory.createVault   -- VaultCreated -->     WeirReactive.react
                                                    subscribes to that vault and to
                                                    USDC transfers into it
Vendor: vault.fileInvoice -- InvoiceQueued -->    WeirReactive.react
                                                    asks for a callback
vault.settle(id)  <-- callback proxy -------------- pays it if the rules pass
  checks: approved payee, under the line,
  inside the daily cap, cash above the reserve,
  not paused

Vault short of cash  -- ShortBy -->               remembers the vault is short
USDC deposit         -- Transfer -->              callback vault.retryShort()

Scheduled or recurring bill -- NextDue(at) -->    subscribes to a clock tick only while
                                                    something is due, then calls
vault.runDue() when it is due                     the vault and drops the tick when idle`}</pre>

            <h3>The three contracts</h3>
            <ul className="plain">
              <li><b>WeirVault</b> (Unichain Sepolia). One per company. Holds the USDC. Only the owner changes rules or takes money out. It also files, checks and pays invoices.</li>
              <li><b>WeirFactory</b> (Unichain Sepolia). Creates vaults and lets anyone check that a vault is a real Weir vault. <Addr a={FACTORY ?? ""} /></li>
              <li><b>WeirReactive</b> (Reactive Lasna). Watches the vaults and calls them back. <Addr a={REACTIVE ?? ""} /></li>
            </ul>
            <p>The callback proxy that delivers Reactive's calls is <Addr a={CALLBACK_PROXY} />. USDC is Circle's test token on Unichain Sepolia: <Addr a={USDC ?? ""} />. Follow the reactions on <a href={REACTSCAN}>Reactscan</a> and the vault's transactions on <a href={EXPLORER}>the explorer</a>.</p>

            <h3>What the vault can and cannot do</h3>
            <p>The vault accepts calls from Reactive's proxy only, and only for Weir's reactive contract. Those calls can pay a bill that already passed the rules. They cannot approve a vendor, change a limit, pause, or withdraw. Those are owner-only.</p>

            <h3>Scheduling and the clock</h3>
            <p>A bill can be paid on a date, or as soon as the vault can cover it and keep the reserve. Recurring bills run on Reactive's clock. The clock is switched on only while something is due, so an idle vault costs nothing. It speeds up as the next bill nears: about every 2 minutes within 15 minutes, every 17 minutes within 5 hours, and every 3 hours beyond that.</p>

            <h3>When Reactive misses</h3>
            <p>Reactive does not retry a failed callback. Weir covers that itself. A queued invoice whose callback never landed can be sent again, by its owner or its payee, after 10 minutes (<b>Send again</b> on Invoices). If Reactive gives up on a recurring bill after three tries, the owner's <b>Wake Reactive</b> on Recurring starts its clock again. Both were proven live: see <a href={GITHUB + "/blob/main/docs/FAILURE-TEST.md"}>the failure test</a>.</p>

            <h3>The AI parts are advice only</h3>
            <p>Claude reads invoice files and writes short notes. It never moves money. The vault's rules and the owner's signature decide every payment.</p>
          </section>

          <section id="start">
            <h2>Getting started</h2>
            <h3>1. Connect a wallet</h3>
            <p>Use MetaMask, or any wallet that supports Ethereum-style networks. Add Unichain Sepolia: chain ID <code>1301</code>, RPC <code>https://sepolia.unichain.org</code>, explorer <code>https://sepolia.uniscan.xyz</code>. Weir can also ask your wallet to switch networks; approve it.</p>
            <h3>2. Get test ETH on Unichain Sepolia</h3>
            <p>Use a Unichain Sepolia faucet. If it asks for a balance on mainnet first, send Ethereum Sepolia ETH to Unichain's bridge, <Addr a={BRIDGE} />, from the Sepolia network.</p>
            <h3>3. Get test USDC</h3>
            <p>Use Circle's faucet for Unichain Sepolia. The USDC contract is <Addr a={USDC ?? ""} />.</p>
            <h3>4. Create your company</h3>
            <p>Open <a href="#/start">Get started</a>, connect the wallet, and name the company. Creating the vault sends 0.002 ETH with it, which pays for Reactive's callbacks to that vault. You can top it up later on the Vault page.</p>
            <h3>5. Set the rules and fund it</h3>
            <p>On Rules, set the line (the most one payment can be without you), the daily cap, and the reserve. On Vault, deposit USDC and copy the invoice link.</p>
            <h3>6. Approve a vendor and share the link</h3>
            <p>On Payees, approve a vendor's wallet. Send the vendor your invoice link. When it files an invoice under the line, Reactive pays it within seconds.</p>
          </section>

          <section id="features">
            <h2>Core features</h2>
            <h3>Approve a vendor</h3>
            <p>Payees, then Approve a vendor: enter a name and the wallet the vendor files from. A new wallet for the same vendor is a new payee, and it waits until you approve it.</p>
            <h3>Invoices from the link</h3>
            <p>The vendor opens your link, connects its wallet, and files an amount and a reference. Under the line, the vault pays it through Reactive. Over the line, or past the daily cap, it waits for you on Invoices.</p>
            <h3>Pay, reject, or schedule a waiting bill</h3>
            <p>On Invoices, select a waiting bill. Pay it now, reject it, or use Pay it later: on a date, or as soon as the vault can cover it and keep the reserve. A deposit alone can trigger the payment.</p>
            <h3>Recurring bills</h3>
            <p>On Recurring, add a bill with an amount and an interval. Reactive's clock pays it on time. Stop it at any time.</p>
            <h3>Scan invoices that arrive as files</h3>
            <p>On Invoices, click Scan invoices, drop in PDFs or photos, and check the table. Claude reads the vendor, amount and invoice number. Anything suspicious is held and cannot be filed from the scan. Tick the rest and File N invoices. One signature files them all.</p>
            <h3>Ask Weir about this</h3>
            <p>On a waiting invoice or an access request, Ask Weir writes a short plain-English note. It is advice only.</p>
            <h3>Access requests</h3>
            <p>An unapproved wallet can send you a name and a note, but no invoice. The request appears under Payees, with Approve and Dismiss. At most 10 wait at once, one per wallet, and you can turn requests off.</p>
            <h3>Several companies</h3>
            <p>One wallet can own several companies, up to 20. Each is its own vault with its own USDC, vendors and rules, and Reactive watches every one. Fund each vault's callback ETH separately.</p>
            <h3>Pause and reserve</h3>
            <p>Pause stops all automatic payments at once. The reserve is cash the vault keeps back: a payment that would leave less than the reserve waits.</p>
            <h3>Activity and reports</h3>
            <p>Activity lists every payment with its transaction. The export menu downloads a treasury report in Excel.</p>
            <h3>Staking, swapping, minting, governance</h3>
            <p>Weir does none of these. It holds USDC for paying bills under rules. It has no tokens to stake or mint, no exchange, and no votes.</p>
          </section>

          <section id="faq">
            <h2>FAQs &amp; troubleshooting</h2>
            <h3>Why is my invoice waiting?</h3>
            <ul className="plain">
              <li><b>Not approved:</b> the vendor's wallet is not an approved payee. Approve it on Payees.</li>
              <li><b>Over the line:</b> the bill is bigger than one payment may be. Pay it yourself, or schedule it.</li>
              <li><b>Over the daily cap:</b> the day's total is used up. It is paid automatically after midnight UTC.</li>
              <li><b>Not enough funds:</b> the vault cannot cover it and keep the reserve. Deposit more.</li>
              <li><b>Paused:</b> payments are paused on Rules.</li>
              <li><b>Scheduled for later:</b> it is paid on its date.</li>
            </ul>
            <h3>What about gas fees?</h3>
            <p>Your own transactions (approving, filing, depositing) cost a little Unichain Sepolia ETH. Reactive's reactions and clock are paid by Weir's reactive contract, not by you. Callbacks that pay your bills are paid from the vault's own ETH, which is why a vault with no ETH stops receiving them. Top it up on the Vault page.</p>
            <h3>I sent a transaction and nothing happened</h3>
            <p>Wait about 10 seconds and refresh: the public RPC can lag behind. Then check the invoice's reason on Invoices or the transaction on Activity. If the invoice is not there, the transaction may have failed; the explorer shows why.</p>
            <h3>The vendor says it is not approved</h3>
            <p>Ask it to send a request from the link, with a name and a note. Approve it on Payees, then the vendor clicks "I've been approved: check again."</p>
            <h3>The scan held my invoice</h3>
            <p>Held means a flag was raised: changed bank details, a repeated invoice number, pressure to pay today, or text aimed at an AI. Confirm with the vendor through a channel you already trust before you file it. The file does not reach the vault from the scan.</p>
            <h3>An invoice has stayed Queued</h3>
            <p>Reactive's callback did not land. After 10 minutes, open the invoice on Invoices and click <b>Send again</b>; the owner or the payee can. For a recurring bill that has stopped paying, use <b>Wake Reactive</b> on Recurring.</p>
            <h3>Old or missing history</h3>
            <p>The public RPC serves about 3.5 days of event history in the dashboard. Older payments are still on chain in the explorer.</p>
            <h3>Where do I report a problem?</h3>
            <p>Open an issue on <a href={GITHUB}>GitHub</a>. Include the page, what you did, and the transaction hash if there is one.</p>
          </section>

          <section id="roadmap">
            <h2>Roadmap</h2>
            <h3>Done (testnet)</h3>
            <ul className="plain">
              <li>Vault, factory and reactive contracts on Unichain Sepolia and Reactive Lasna, with 39 contract tests.</li>
              <li>Approved-vendor filing, the line, the daily cap, the reserve, and access requests from unknown wallets.</li>
              <li>Scheduled and recurring bills on Reactive's clock.</li>
              <li>Invoice files and photos read by Claude, flagged, and filed for vendors in one signature.</li>
              <li>A live end-to-end run on the deployed contracts: 25 of 25 checks passed on chain, origin to callback in about 2 seconds, with every transaction linked in the evidence file.</li>
              <li>A failure and its recovery, live: Reactive starved of lREACT, an invoice left queued, then sent again and paid (12 of 12 checks).</li>
            </ul>
            <h3>Next (proposed, not committed)</h3>
            <ul className="plain">
              <li>An independent security review of the contracts, then a mainnet deployment.</li>
              <li>Scheduled cross-chain payments: swap or bridge USDC on a deposit or on a date, then pay a vendor on another chain.</li>
              <li>Other tokens and chains.</li>
              <li>More than one owner, so one person cannot change the rules alone.</li>
              <li>A line and a daily cap for each vendor.</li>
              <li>Approve a waiting bill from the alert email.</li>
              <li>Check an invoice against a purchase order or contract amount.</li>
            </ul>
            <p className="muted">Weir is testnet only. It is not audited, and it should not hold real money.</p>
          </section>
        </main>
      </div>
    </div>
  );
}
