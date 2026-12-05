const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const SYSTEM = "0x8888888888888888888888888888888888888888";
const CRON_SOURCE = "0x0000000000000000000000000000000000fffFfF";
const CRON_TOPIC = "0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70"; // Cron100
const CRON1000 = "0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4";
const CRON10000 = "0xd214e1d84db704ed42d37f538ea9bf71e44ba28bc1cc088b2f5deca654677a56";
const usd = (n) => ethers.parseUnits(String(n), 6);

// One hardhat chain plays both sides: the "destination" (vaults, token) and Reactive (WeirReactive).
// relay() does what Reactive Network does: turns a destination log into a react() call,
// and turns each callback request into a call through the proxy with the reactive address injected.
describe("Weir on Reactive", function () {
  let owner, vendor, stranger, proxy, usdc, reactive, factory, vault, system, chainId;

  async function asSystem(fn) {
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [SYSTEM] });
    await network.provider.send("hardhat_setBalance", [SYSTEM, "0x56BC75E2D63100000"]);
    const s = await ethers.getSigner(SYSTEM);
    const r = await fn(s);
    await network.provider.request({ method: "hardhat_stopImpersonatingAccount", params: [SYSTEM] });
    return r;
  }

  function logRecord(log) {
    const t = log.topics.map((x) => BigInt(x));
    while (t.length < 4) t.push(0n);
    return {
      chainId, contractAddress: log.address, topic0: t[0], topic1: t[1], topic2: t[2], topic3: t[3],
      data: log.data, blockNumber: log.blockNumber, opCode: log.topics.length, blockHash: BigInt(log.blockHash),
      txHash: BigInt(log.transactionHash), logIndex: log.index,
    };
  }

  // Feed every log of a destination tx to react(), then deliver the callbacks it asked for. Repeats
  // until quiet, since a callback can emit events Reactive reacts to in turn.
  async function relay(tx, rounds = 4) {
    let receipts = [await tx.wait()];
    const delivered = [];
    for (let r = 0; r < rounds && receipts.length; r++) {
      const next = [];
      for (const rc of receipts) {
        for (const log of rc.logs) {
          const rx = await asSystem((s) => reactive.connect(s).react(logRecord(log)));
          const rr = await rx.wait();
          for (const l of rr.logs) {
            if (l.address.toLowerCase() !== SYSTEM.toLowerCase()) continue;
            const ev = system.interface.parseLog(l);
            if (ev?.name !== "CallbackRequested") continue;
            // the proxy overwrites the first argument with the reactive contract's address
            const payload = ev.args.payload.slice(0, 10) + ethers.zeroPadValue(reactive.target, 32).slice(2) + ev.args.payload.slice(74);
            const cb = await proxy.sendTransaction({ to: ev.args.recipient, data: payload, gasLimit: ev.args.gasLimit });
            delivered.push(ev.args.payload.slice(0, 10));
            next.push(await cb.wait());
          }
        }
      }
      receipts = next;
    }
    return delivered;
  }

  // Reactive's clock: a Cron tick reaches react(), which calls runDue on every vault that is due.
  async function runDue(topic = CRON_TOPIC) {
    const tick = { chainId, contractAddress: CRON_SOURCE, topic0: BigInt(topic), topic1: 0, topic2: 0, topic3: 0, data: "0x", blockNumber: 1, opCode: 1, blockHash: 0, txHash: 0, logIndex: 0 };
    const rx = await asSystem((sg) => reactive.connect(sg).react(tick));
    const rr = await rx.wait();
    for (const l of rr.logs) {
      if (l.address.toLowerCase() !== SYSTEM.toLowerCase()) continue;
      const ev = system.interface.parseLog(l);
      if (ev?.name !== "CallbackRequested") continue;
      const payload = ev.args.payload.slice(0, 10) + ethers.zeroPadValue(reactive.target, 32).slice(2) + ev.args.payload.slice(74);
      await relay(await proxy.sendTransaction({ to: ev.args.recipient, data: payload, gasLimit: ev.args.gasLimit }));
    }
  }

  beforeEach(async function () {
    [owner, vendor, stranger, proxy] = await ethers.getSigners();
    chainId = (await ethers.provider.getNetwork()).chainId;
    const Sys = await ethers.getContractFactory("MockSystem");
    const sysImpl = await Sys.deploy();
    await network.provider.send("hardhat_setCode", [SYSTEM, await ethers.provider.getCode(sysImpl.target)]);
    system = Sys.attach(SYSTEM);

    usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    reactive = await (await ethers.getContractFactory("WeirReactive")).deploy(chainId, usdc.target);
    factory = await (await ethers.getContractFactory("WeirFactory")).deploy(usdc.target, proxy.address, reactive.target);
    await reactive.watchFactory(factory.target);

    const tx = await factory.createVault("Acme", usd(10), usd(25), { value: ethers.parseEther("0.01") });
    await relay(tx);
    vault = await ethers.getContractAt("WeirVault", await factory.vaults(0));
    await usdc.mint(vault.target, usd(100));
    await vault.setPayee(vendor.address, true, "Northwind Hosting");
  });

  it("starts watching a vault the moment it is created", async function () {
    expect(await reactive.watching(vault.target)).to.equal(true);
    expect(await reactive.vaultCount()).to.equal(1n);
    expect(await ethers.provider.getBalance(vault.target)).to.equal(ethers.parseEther("0.01"));
  });

  it("pays an approved payee under the line through a Reactive callback", async function () {
    const before = await usdc.balanceOf(vendor.address);
    const calls = await relay(await vault.connect(vendor).fileInvoice(usd(4), "INV-204 March hosting"));
    expect(calls).to.include(vault.interface.getFunction("settle").selector);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(4));
    expect((await vault.getInvoice(0)).status).to.equal(4n); // Paid
  });

  it("refuses an invoice from a wallet the owner has not approved: no spam", async function () {
    await expect(vault.connect(stranger).fileInvoice(usd(9), "INV-1")).to.be.revertedWithCustomError(vault, "NotApprovedPayee");
    expect(await vault.invoiceCount()).to.equal(0n);
  });

  it("an unapproved wallet can ask the owner for access, once, and the owner sees it", async function () {
    await expect(vault.connect(stranger).requestAccess("Brightside Cleaning", "Weekly clean, 2 USDC"))
      .to.emit(vault, "AccessRequested").withArgs(stranger.address, "Brightside Cleaning", "Weekly clean, 2 USDC");
    expect(await vault.requests()).to.deep.equal([stranger.address]);
    await expect(vault.connect(stranger).requestAccess("again", "")).to.be.revertedWithCustomError(vault, "RequestRefused");
    expect(await vault.invoiceCount()).to.equal(0n); // a request is not an invoice
  });

  it("approving the wallet closes its request; dismissing it blocks asking again", async function () {
    await vault.connect(stranger).requestAccess("Brightside Cleaning", "");
    await vault.setPayee(stranger.address, true, "Brightside Cleaning");
    expect(await vault.requests()).to.deep.equal([]);
    await vault.setPayee(stranger.address, false, "Brightside Cleaning");
    const [, , , spammer] = await ethers.getSigners();
    await vault.connect(spammer).requestAccess("Spam Inc", "buy now");
    await vault.dismissRequest(spammer.address);
    expect(await vault.requests()).to.deep.equal([]);
    await expect(vault.connect(spammer).requestAccess("Spam Inc", "buy now")).to.be.revertedWithCustomError(vault, "RequestRefused");
    await expect(vault.connect(stranger).dismissRequest(spammer.address)).to.be.revertedWithCustomError(vault, "NotOwner");
  });

  it("at most 10 requests wait at once, and the owner can close requests", async function () {
    const signers = await ethers.getSigners();
    for (let i = 5; i < 15; i++) {
      await network.provider.send("hardhat_setBalance", [signers[i].address, "0x56BC75E2D63100000"]);
      await vault.connect(signers[i]).requestAccess("W" + i, "");
    }
    expect((await vault.requests()).length).to.equal(10);
    await expect(vault.connect(signers[15]).requestAccess("W15", "")).to.be.revertedWithCustomError(vault, "RequestRefused");
    await vault.dismissRequest(signers[5].address);
    await vault.connect(signers[15]).requestAccess("W15", ""); // a slot freed up
    await vault.setRequestsOpen(false);
    await expect(vault.connect(signers[16]).requestAccess("W16", "")).to.be.revertedWithCustomError(vault, "RequestRefused");
  });

  it("the owner files scanned invoices for approved payees, in one transaction, and Reactive pays them", async function () {
    const tx = await vault.fileMany([vendor.address, vendor.address], [usd(1), usd(2)], ["PDF-1 March hosting", "PDF-2 April hosting"]);
    await expect(tx).to.emit(vault, "InvoiceFiledByOwner").withArgs(0n);
    const before = await usdc.balanceOf(vendor.address);
    const calls = await relay(tx);
    expect(calls.filter((c) => c === vault.interface.getFunction("settle").selector).length).to.equal(2);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(3));
    expect((await vault.getInvoice(1)).ref).to.equal("PDF-2 April hosting");
  });

  it("only the owner can file for a payee, and only for an approved one", async function () {
    await expect(vault.connect(vendor).fileMany([vendor.address], [usd(1)], ["x"])).to.be.revertedWithCustomError(vault, "NotOwner");
    await expect(vault.fileMany([stranger.address], [usd(1)], ["x"])).to.be.revertedWithCustomError(vault, "NotApprovedPayee");
    await expect(vault.fileMany([], [], [])).to.be.revertedWithCustomError(vault, "BadInvoice");
  });

  it("the same invoice number from the same payee is refused, whoever files it", async function () {
    await vault.connect(vendor).fileInvoice(usd(1), "INV-204");
    await expect(vault.connect(vendor).fileInvoice(usd(1), "INV-204")).to.be.revertedWithCustomError(vault, "DuplicateInvoice");
    await expect(vault.fileMany([vendor.address], [usd(1)], ["INV-204"])).to.be.revertedWithCustomError(vault, "DuplicateInvoice");
    await vault.connect(vendor).fileInvoice(usd(1), ""); // no number: nothing to compare
    await vault.connect(vendor).fileInvoice(usd(1), ""); 
  });

  it("an invoice already queued waits if the owner removes the payee before Reactive pays", async function () {
    const tx = await vault.connect(vendor).fileInvoice(usd(4), "INV-2");
    await vault.setPayee(vendor.address, false, "Northwind Hosting");
    await relay(tx);
    const inv = await vault.getInvoice(0);
    expect(inv.status).to.equal(2n); // Waiting
    expect(inv.reason).to.equal(1n); // NotApproved
  });

  it("keeps a bill over the line waiting, and the owner can release it", async function () {
    await relay(await vault.connect(vendor).fileInvoice(usd(12), "INV-big"));
    expect((await vault.getInvoice(0)).reason).to.equal(2n); // OverLine
    await vault.release(0);
    expect((await vault.getInvoice(0)).status).to.equal(4n);
  });

  it("a bill blocked only by the daily cap pays itself after midnight UTC", async function () {
    for (let i = 0; i < 3; i++) await relay(await vault.connect(vendor).fileInvoice(usd(9), "INV-" + i));
    const third = await vault.getInvoice(2);
    expect(third.status).to.equal(6n); // Scheduled
    expect(third.reason).to.equal(3n); // OverDailyCap
    expect(await vault.ownerOk(2)).to.equal(false);
    const before = await usdc.balanceOf(vendor.address);
    await network.provider.send("evm_setNextBlockTimestamp", [Number(await vault.payAfter(2))]);
    await network.provider.send("evm_mine");
    await runDue();
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(9));
    expect((await vault.getInvoice(2)).status).to.equal(4n); // Paid
  });

  it("a rolled-over bill goes back to the owner if the payee was removed meanwhile", async function () {
    for (let i = 0; i < 3; i++) await relay(await vault.connect(vendor).fileInvoice(usd(9), "INV-" + i));
    await vault.setPayee(vendor.address, false, "Northwind Hosting");
    await network.provider.send("evm_setNextBlockTimestamp", [Number(await vault.payAfter(2))]);
    await network.provider.send("evm_mine");
    await runDue();
    const inv = await vault.getInvoice(2);
    expect(inv.status).to.equal(2n); // Waiting
    expect(inv.reason).to.equal(1n); // NotApproved
  });

  it("keeps the reserve: an automatic payment that would dip into it waits for a top-up", async function () {
    await vault.setReserve(usd(98));
    await relay(await vault.connect(vendor).fileInvoice(usd(4), "INV-res"));
    expect((await vault.getInvoice(0)).status).to.equal(3n); // Short: 100 - 4 < 98
    const calls = await relay(await usdc.mint(vault.target, usd(2)));
    expect(calls).to.include(vault.interface.getFunction("retryShort").selector);
    expect((await vault.getInvoice(0)).status).to.equal(4n);
    expect(await usdc.balanceOf(vault.target)).to.equal(usd(98));
  });

  it("pay this approved bill as soon as we can cover it and still keep the reserve", async function () {
    await vault.setLimits(usd(1), usd(1000)); // a 9 bill is over the line
    await vault.setReserve(usd(100));
    await relay(await vault.connect(vendor).fileInvoice(usd(9), "INV-big"));
    expect((await vault.getInvoice(0)).status).to.equal(2n); // Waiting: over the line
    const tx = await vault.authorize(0, 0);
    await relay(tx);
    let inv = await vault.getInvoice(0);
    expect(inv.status).to.equal(6n); // Scheduled
    expect(inv.reason).to.equal(4n); // NoFunds: 100 held, 109 needed
    expect(await reactive.short(vault.target)).to.equal(true);
    // 5 more: 105 < 109, still waits, and Reactive keeps watching
    await relay(await usdc.mint(vault.target, usd(5)));
    expect((await vault.getInvoice(0)).status).to.equal(6n);
    expect(await reactive.short(vault.target)).to.equal(true);
    // 5 more: 110 >= 109, the deposit itself pays it
    const before = await usdc.balanceOf(vendor.address);
    await relay(await usdc.mint(vault.target, usd(5)));
    expect((await vault.getInvoice(0)).status).to.equal(4n);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(9));
    expect(await usdc.balanceOf(vault.target)).to.equal(usd(101));
  });

  it("a bill scheduled for a date waits for it, then Reactive's clock pays it", async function () {
    await vault.setLimits(usd(1), usd(1000));
    await relay(await vault.connect(vendor).fileInvoice(usd(9), "INV-later"));
    const at = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await relay(await vault.authorize(0, at));
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(at));
    expect((await vault.getInvoice(0)).reason).to.equal(6n); // NotYet
    await runDue(); // too early
    expect((await vault.getInvoice(0)).status).to.equal(6n);
    await network.provider.send("evm_setNextBlockTimestamp", [at]);
    await network.provider.send("evm_mine");
    const before = await usdc.balanceOf(vendor.address);
    await runDue();
    expect((await vault.getInvoice(0)).status).to.equal(4n);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(9));
    expect(await reactive.cronOn()).to.equal(false); // nothing left to wake for: the clock is dropped
    expect(await reactive.pending()).to.equal(0n);
  });

  it("a scheduled bill is held while paused and wakes after unpause", async function () {
    await vault.setLimits(usd(1), usd(1000));
    await relay(await vault.connect(vendor).fileInvoice(usd(9), "INV-p"));
    const at = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await relay(await vault.authorize(0, at));
    await vault.setPaused(true);
    await network.provider.send("evm_setNextBlockTimestamp", [at + 10]);
    await network.provider.send("evm_mine");
    await runDue();
    let inv = await vault.getInvoice(0);
    expect(inv.status).to.equal(6n);
    expect(inv.reason).to.equal(5n); // Paused
    await relay(await vault.setPaused(false)); // the vault announces its next wake time; Reactive hears it
    expect((await vault.getInvoice(0)).reason).to.equal(6n); // NotYet again: time-based
    await runDue();
    expect((await vault.getInvoice(0)).status).to.equal(4n);
  });

  it("only the owner schedules, and only a waiting bill", async function () {
    await relay(await vault.connect(vendor).fileInvoice(usd(4), "INV-ok"));
    await expect(vault.connect(stranger).authorize(0, 0)).to.be.revertedWithCustomError(vault, "NotOwner");
    await expect(vault.authorize(0, 0)).to.be.revertedWithCustomError(vault, "NotWaiting"); // already Paid
  });

  it("pays a short bill as soon as the vault is topped up", async function () {
    await vault.withdraw(owner.address, usd(98));
    await relay(await vault.connect(vendor).fileInvoice(usd(5), "INV-short"));
    expect((await vault.getInvoice(0)).status).to.equal(3n); // Short
    expect(await reactive.short(vault.target)).to.equal(true);
    const calls = await relay(await usdc.mint(vault.target, usd(20)));
    expect(calls).to.include(vault.interface.getFunction("retryShort").selector);
    expect((await vault.getInvoice(0)).status).to.equal(4n);
  });

  it("pays a recurring bill on Reactive's clock", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    expect(await reactive.cronOn()).to.equal(false); // nothing due yet: no clock, no tick bills
    await relay(await vault.addSchedule(vendor.address, usd(3), 3600, now + 60, "Monthly hosting"));
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(now + 60));
    expect(await reactive.cronOn()).to.equal(true); // a vault has something due: the clock is subscribed
    expect(await reactive.pending()).to.equal(1n);

    await network.provider.send("evm_increaseTime", [120]);
    await network.provider.send("evm_mine");
    const before = await usdc.balanceOf(vendor.address);
    const tick = { chainId, contractAddress: CRON_SOURCE, topic0: CRON_TOPIC, topic1: 0, topic2: 0, topic3: 0, data: "0x", blockNumber: 1, opCode: 1, blockHash: 0, txHash: 0, logIndex: 0 };
    const rx = await asSystem((s) => reactive.connect(s).react(tick));
    const rr = await rx.wait();
    const req = rr.logs.map((l) => { try { return system.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "CallbackRequested");
    expect(req.args.recipient).to.equal(vault.target);
    const payload = req.args.payload.slice(0, 10) + ethers.zeroPadValue(reactive.target, 32).slice(2);
    await relay(await proxy.sendTransaction({ to: vault.target, data: payload, gasLimit: 600000 }));
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(3));
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(now + 60 + 3600));
  });

  it("uses a slow clock while the next bill is far away and a faster one as it nears", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const week = now + 7 * 86400;
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, week, "Weekly hosting"));
    expect(await reactive.cronTopic()).to.equal(BigInt(CRON10000)); // a week away: tick every ~3 hours
    await network.provider.send("evm_setNextBlockTimestamp", [week - 4 * 3600]);
    await network.provider.send("evm_mine");
    await runDue(CRON10000);
    expect(await reactive.cronTopic()).to.equal(BigInt(CRON1000)); // 4 hours away: tick every ~17 minutes
    await network.provider.send("evm_setNextBlockTimestamp", [week - 600]);
    await network.provider.send("evm_mine");
    await runDue(CRON1000);
    expect(await reactive.cronTopic()).to.equal(BigInt(CRON_TOPIC)); // 10 minutes away: tick every ~2 minutes
    await network.provider.send("evm_setNextBlockTimestamp", [week + 1]);
    await network.provider.send("evm_mine");
    const before = await usdc.balanceOf(vendor.address);
    await runDue(CRON_TOPIC);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(1));
    await relay(await vault.stopSchedule(0));
    expect(await reactive.cronOn()).to.equal(false); // nothing due any more: no clock at all
  });

  it("refuses callbacks that are not from the proxy, or not from Weir's reactive contract", async function () {
    await relay(await vault.connect(vendor).fileInvoice(usd(4), "x"));
    await expect(vault.connect(stranger).settle(reactive.target, 0)).to.be.revertedWithCustomError(vault, "NotAuthorized");
    await expect(vault.connect(proxy).settle(stranger.address, 0)).to.be.revertedWithCustomError(vault, "CallbackNotAuthorized");
  });

  it("only the system contract may call react()", async function () {
    const fake = { chainId, contractAddress: vault.target, topic0: 0, topic1: 0, topic2: 0, topic3: 0, data: "0x", blockNumber: 0, opCode: 0, blockHash: 0, txHash: 0, logIndex: 0 };
    await expect(reactive.react(fake)).to.be.revertedWithCustomError(reactive, "NotAuthorized");
  });

  it("a recurring bill that cannot be paid waits for its trigger instead of firing on every tick", async function () {
    const waits = async () => (await vault.queryFilter(vault.filters.ScheduleWaiting())).length;
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(3), 3600, now + 60, "Monthly hosting"));
    await relay(await vault.setPaused(true));
    await network.provider.send("evm_increaseTime", [120]);
    await network.provider.send("evm_mine");
    await runDue(); // the first attempt fails: payments are paused
    expect(await waits()).to.equal(1);
    expect(await vault.scheduleWait(0)).to.equal(5n); // Paused
    expect(await reactive.cronOn()).to.equal(false); // it waits for an unpause, so no clock bills meanwhile
    for (let i = 0; i < 3; i++) {
      await network.provider.send("evm_increaseTime", [130]);
      await network.provider.send("evm_mine");
      await runDue();
    }
    expect(await waits()).to.equal(1); // no more callbacks for a bill that cannot pay

    const before = await usdc.balanceOf(vendor.address);
    await relay(await vault.setPaused(false)); // the trigger
    await runDue();
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(3));
    expect(await vault.scheduleWait(0)).to.equal(0n);
  });

  it("a recurring bill short of cash waits for a deposit, then pays", async function () {
    await vault.withdraw(owner.address, usd(98)); // 2 USDC left
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(3), 3600, now + 60, "Monthly hosting"));
    await network.provider.send("evm_increaseTime", [120]);
    await network.provider.send("evm_mine");
    await runDue();
    expect(await vault.scheduleWait(0)).to.equal(4n); // NoFunds
    expect(await reactive.short(vault.target)).to.equal(true);
    expect(await reactive.cronOn()).to.equal(false);

    const before = await usdc.balanceOf(vendor.address);
    const calls = await relay(await usdc.mint(vault.target, usd(20)));
    expect(calls).to.include(vault.interface.getFunction("retryShort").selector);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(3));
    expect(await reactive.short(vault.target)).to.equal(false); // nothing is short any more
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(now + 60 + 3600)); // and the next bill is on the clock
  });

  it("the retry flag survives a retry callback that never arrives", async function () {
    await vault.withdraw(owner.address, usd(98));
    await relay(await vault.connect(vendor).fileInvoice(usd(5), "INV-short"));
    expect(await reactive.short(vault.target)).to.equal(true);
    // A deposit whose callback is lost: Reactive reacts to it, but nothing delivers the call.
    const rc = await (await usdc.mint(vault.target, usd(20))).wait();
    for (const log of rc.logs) await asSystem((sg) => reactive.connect(sg).react(logRecord(log)));
    expect((await vault.getInvoice(0)).status).to.equal(3n); // still Short
    expect(await reactive.short(vault.target)).to.equal(true); // the flag is still set
    await relay(await usdc.mint(vault.target, usd(1))); // the next deposit asks again, and this one is delivered
    expect((await vault.getInvoice(0)).status).to.equal(4n);
    expect(await reactive.short(vault.target)).to.equal(false);
  });

  it("a recurring bill blocked by the daily cap waits for the next UTC day, not for every tick", async function () {
    const waits = async () => (await vault.queryFilter(vault.filters.ScheduleWaiting())).length;
    await relay(await vault.connect(vendor).fileInvoice(usd(10), "INV-a"));
    await relay(await vault.connect(vendor).fileInvoice(usd(10), "INV-b")); // 20 of the 25 cap is spent
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(10), 86400, now + 60, "Daily clean"));
    await network.provider.send("evm_increaseTime", [120]);
    await network.provider.send("evm_mine");
    await runDue();
    expect(await waits()).to.equal(1);
    expect(await vault.scheduleWait(0)).to.equal(3n); // OverDailyCap
    const midnight = BigInt((Math.floor((await ethers.provider.getBlock("latest")).timestamp / 86400) + 1) * 86400);
    expect(await reactive.nextDue(vault.target)).to.equal(midnight); // it wakes at the next UTC day, not before
    for (let i = 0; i < 2; i++) {
      await network.provider.send("evm_increaseTime", [130]);
      await network.provider.send("evm_mine");
      await runDue();
    }
    expect(await waits()).to.equal(1);

    const before = await usdc.balanceOf(vendor.address);
    await network.provider.send("evm_setNextBlockTimestamp", [Number(midnight) + 5]);
    await network.provider.send("evm_mine");
    await runDue();
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(10));
    expect(await vault.scheduleWait(0)).to.equal(0n);
  });

  // ------------------------------------------------------------ callbacks that fail, and callbacks that must fit their gas

  const later = async (sec) => { await network.provider.send("evm_increaseTime", [sec]); await network.provider.send("evm_mine"); };
  // A Cron tick reaches react(); returns the callbacks it asked for without delivering any.
  async function tickRaw(topic = CRON_TOPIC) {
    const tick = { chainId, contractAddress: CRON_SOURCE, topic0: BigInt(topic), topic1: 0, topic2: 0, topic3: 0, data: "0x", blockNumber: 1, opCode: 1, blockHash: 0, txHash: 0, logIndex: 0 };
    const rr = await (await asSystem((sg) => reactive.connect(sg).react(tick))).wait();
    const reqs = rr.logs.map((l) => { try { return system.interface.parseLog(l); } catch { return null; } }).filter((e) => e?.name === "CallbackRequested");
    const named = (n) => rr.logs.map((l) => { try { return reactive.interface.parseLog(l); } catch { return null; } }).filter((e) => e?.name === n);
    return { reqs, named };
  }
  // Delivers one requested callback through the proxy with the given gas, relays what it emitted, returns the gas it used.
  async function deliver(req, gasLimit = 770000) {
    const payload = req.args.payload.slice(0, 10) + ethers.zeroPadValue(reactive.target, 32).slice(2) + req.args.payload.slice(74);
    const tx = await proxy.sendTransaction({ to: req.args.recipient, data: payload, gasLimit });
    const used = (await tx.wait()).gasUsed;
    await relay(tx);
    return used;
  }

  it("a runDue callback that gets no answer is asked for again, then Reactive gives up until the vault speaks", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "bill"));
    await later(120);
    let t = await tickRaw();
    expect(t.reqs.length).to.equal(1);
    expect(await reactive.tries(vault.target)).to.equal(1n);
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(now + 60)); // kept: the vault has not answered
    expect(await reactive.pending()).to.equal(1n);
    expect(await reactive.cronOn()).to.equal(true);
    expect((await tickRaw()).reqs.length).to.equal(0); // not again straight away
    await later(301);
    expect((await tickRaw()).reqs.length).to.equal(1);
    expect(await reactive.tries(vault.target)).to.equal(2n);
    await later(301);
    expect((await tickRaw()).reqs.length).to.equal(1);
    expect(await reactive.tries(vault.target)).to.equal(3n);
    await later(301);
    t = await tickRaw(); // three requests, no answer: stop paying for ticks
    expect(t.reqs.length).to.equal(0);
    expect(t.named("GaveUp").length).to.equal(1);
    expect(await reactive.nextDue(vault.target)).to.equal(0n);
    expect(await reactive.pending()).to.equal(0n);
    expect(await reactive.cronOn()).to.equal(false);
    // The vault speaking again (any owner action that announces a due time) starts it over.
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, now + 90, "bill 2"));
    expect(await reactive.tries(vault.target)).to.equal(0n);
    expect((await tickRaw()).reqs.length).to.equal(1);
  });

  it("a runDue callback that lands answers Reactive: it is asked once, and the bill is paid", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(2), 3600, now + 60, "bill"));
    await later(120);
    const before = await usdc.balanceOf(vendor.address);
    const t = await tickRaw();
    expect(t.reqs.length).to.equal(1);
    await deliver(t.reqs[0]);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(2));
    expect(await reactive.tries(vault.target)).to.equal(0n);
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(now + 60 + 3600)); // the vault named the next one
    await later(301);
    expect((await tickRaw()).reqs.length).to.equal(0);
  });

  it("a vault has a fixed number of active recurring bills; stopping one frees its place", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const max = Number(await vault.MAX_ACTIVE_SCHEDULES());
    for (let i = 0; i < max; i++) await vault.addSchedule(vendor.address, usd(1), 3600, now + 1e6, "b" + i);
    await expect(vault.addSchedule(vendor.address, usd(1), 3600, now + 1e6, "one too many")).to.be.revertedWithCustomError(vault, "TooMany");
    await vault.stopSchedule(3);
    await vault.stopSchedule(3); // stopping twice changes nothing
    await vault.addSchedule(vendor.address, usd(1), 3600, now + 1e6, "replacement");
    await expect(vault.addSchedule(vendor.address, usd(1), 3600, now + 1e6, "full again")).to.be.revertedWithCustomError(vault, "TooMany");
  });

  it("bills the daily cap rolls over wait for the owner once the list of waiting bills is full", async function () {
    const max = Number(await vault.MAX_SCHEDULED());
    await vault.setLimits(usd(10), usd(1)); // every 2 USDC bill is over today's cap
    for (let i = 0; i < max + 2; i++) await relay(await vault.connect(vendor).fileInvoice(usd(2), "r" + i));
    for (let i = 0; i < max; i++) expect((await vault.getInvoice(i)).status, "invoice " + i).to.equal(6n); // Scheduled
    for (const i of [max, max + 1]) {
      const v = await vault.getInvoice(i);
      expect(v.status).to.equal(2n); // Waiting: the owner decides
      expect(v.reason).to.equal(3n); // OverDailyCap
    }
    await expect(vault.authorize(max, 0)).to.be.revertedWithCustomError(vault, "TooMany"); // no room yet
    await vault.release(0); // the owner pays one now, which frees its place
    await vault.authorize(max, (await ethers.provider.getBlock("latest")).timestamp + 1e6);
    expect((await vault.getInvoice(max)).status).to.equal(6n);
  });

  it("at most 20 bills wait for cash; the rest wait for the owner, and a top-up pays them over several callbacks", async function () {
    await vault.withdraw(owner.address, usd(100));
    await vault.setLimits(usd(10), usd(1000));
    for (let i = 0; i < 22; i++) await relay(await vault.connect(vendor).fileInvoice(usd(1), "s" + i));
    expect((await vault.shortIds()).length).to.equal(20);
    for (const i of [20, 21]) { const v = await vault.getInvoice(i); expect(v.status).to.equal(2n); expect(v.reason).to.equal(4n); } // Waiting, NoFunds
    expect(await reactive.short(vault.target)).to.equal(true);

    // A deposit: Reactive asks for retryShort. One callback cannot pay 20 bills in its gas, so it pays what fits,
    // says it has more to do (NextDue is "now"), and Reactive's clock sends the next callback.
    const before = await usdc.balanceOf(vendor.address);
    const rc = await (await usdc.mint(vault.target, usd(100))).wait();
    const used = [];
    for (const log of rc.logs) {
      const rr = await (await asSystem((sg) => reactive.connect(sg).react(logRecord(log)))).wait();
      for (const l of rr.logs) { const ev = (() => { try { return system.interface.parseLog(l); } catch { return null; } })(); if (ev?.name === "CallbackRequested") used.push(await deliver(ev)); }
    }
    const paidFirst = (await usdc.balanceOf(vendor.address)) - before;
    expect(paidFirst).to.be.greaterThan(0n);
    expect(paidFirst).to.be.lessThan(usd(20)); // not all of them fit in one callback
    expect(await reactive.cronOn()).to.equal(true); // the vault asked for the clock
    for (let round = 0; round < 12 && (await vault.shortIds()).length > 0; round++) {
      await later(1);
      const t = await tickRaw();
      for (const r of t.reqs) used.push(await deliver(r));
    }
    expect((await usdc.balanceOf(vendor.address)) - before).to.equal(usd(20));
    expect(await reactive.short(vault.target)).to.equal(false);
    for (const g of used) expect(g).to.be.lessThanOrEqual(770000n);
    console.log("      callbacks used", used.length, "gas each:", used.map((g) => g.toString()).join(", "));
  });

  it("20 recurring bills due at once are paid over several callbacks, each within its gas", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const max = Number(await vault.MAX_ACTIVE_SCHEDULES());
    await vault.setLimits(usd(10), usd(1000));
    for (let i = 0; i < max - 1; i++) await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "b" + i);
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "last")); // announces the due time to Reactive
    await later(120);
    const before = await usdc.balanceOf(vendor.address);
    const used = [];
    for (let round = 0; round < 15 && (await usdc.balanceOf(vendor.address)) - before < usd(max); round++) {
      const t = await tickRaw();
      for (const r of t.reqs) used.push(await deliver(r));
      await later(1);
    }
    expect((await usdc.balanceOf(vendor.address)) - before).to.equal(usd(max));
    for (const g of used) expect(g).to.be.lessThanOrEqual(770000n);
    console.log("      callbacks used", used.length, "gas each:", used.map((g) => g.toString()).join(", "));
  });

  it("recurring bills and scheduled invoices all due at once, every list full, are paid over several callbacks with no failure", async function () {
    const max = Number(await vault.MAX_ACTIVE_SCHEDULES());
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await vault.setLimits(usd(10), usd(1000));
    await usdc.mint(vault.target, usd(500));
    for (let i = 0; i < Number(await vault.MAX_SCHEDULED()); i++) {
      await vault.connect(vendor).fileInvoice(usd(11), "big" + i); // over the line: Waiting
      await vault.authorize(i, now + 60 + i); // paid by the clock once the date arrives
    }
    for (let i = 0; i < max - 1; i++) await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "b" + i);
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "last"));
    await later(200);
    const before = await usdc.balanceOf(vendor.address);
    const want = usd(max) + usd(11) * BigInt(await vault.MAX_SCHEDULED());
    const used = [];
    for (let round = 0; round < 30 && (await usdc.balanceOf(vendor.address)) - before < want; round++) {
      for (const r of (await tickRaw()).reqs) used.push(await deliver(r)); // a failing callback would throw here
      await later(1);
    }
    expect((await usdc.balanceOf(vendor.address)) - before).to.equal(want);
    expect(used.reduce((m, g) => (g > m ? g : m), 0n)).to.be.lessThanOrEqual(770000n);
    console.log("      callbacks used", used.length, "most gas in one:", used.reduce((m, g) => (g > m ? g : m), 0n).toString());
  });

  it("the most a callback has to read (every capped list full, none due) stays inside what a callback can spare", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    for (let i = 0; i < Number(await vault.MAX_ACTIVE_SCHEDULES()); i++) await vault.addSchedule(vendor.address, usd(1), 3600, now + 1e6 + i, "b" + i);
    for (let i = 0; i < Number(await vault.MAX_SCHEDULED()); i++) {
      await vault.connect(vendor).fileInvoice(usd(11), "big" + i); // over the line: Waiting
      await vault.authorize(i, now + 1e6 + i); // scheduled for later
    }
    const ru = (await (await vault.connect(proxy).runDue(reactive.target)).wait()).gasUsed;
    const rs = (await (await vault.connect(proxy).retryShort(reactive.target)).wait()).gasUsed;
    console.log("      runDue", ru.toString(), "retryShort", rs.toString(), "gas, with every list full");
    expect(ru).to.be.lessThan(350000n); // the bookkeeping GAS_FLOOR keeps room for
    expect(rs).to.be.lessThan(350000n);
  });

  it("a queued bill whose callback never landed can be sent again, by its owner or payee, after 10 minutes", async function () {
    // The callback for this bill is lost: nothing delivers settle().
    const rc = await (await vault.connect(vendor).fileInvoice(usd(4), "INV-lost")).wait();
    expect((await vault.getInvoice(0)).status).to.equal(1n); // Queued
    await expect(vault.connect(vendor).requeue(0)).to.be.revertedWithCustomError(vault, "TooSoon");
    await later(601);
    await expect(vault.connect(stranger).requeue(0)).to.be.revertedWithCustomError(vault, "NotOwner");
    const before = await usdc.balanceOf(vendor.address);
    const calls = await relay(await vault.connect(vendor).requeue(0)); // InvoiceQueued again: Reactive asks again
    expect(calls).to.include(vault.interface.getFunction("settle").selector);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(4));
    await expect(vault.requeue(0)).to.be.revertedWithCustomError(vault, "NotWaiting"); // paid: nothing to send
    await expect(vault.requeue(99)).to.be.revertedWithCustomError(vault, "NotWaiting");
  });
  // The factory allows 20 vaults per wallet, so a crowd of vaults comes from several wallets.
  const crowd = {};
  async function crowdVault(k, value = "0") {
    const w = (crowd[Math.floor(k / 19)] ??= ethers.Wallet.createRandom().connect(ethers.provider));
    await network.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]);
    const f = factory.connect(w);
    await relay(await f.createVault("C" + k, usd(10), usd(25), { value: ethers.parseEther(value) }), 1);
    return ethers.getContractAt("WeirVault", await factory.vaults((await factory.vaultCount()) - 1n), w);
  }

  it("after Reactive gives up, resync() starts the clock again even when limits and approvals say nothing", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "bill"));
    await later(120);
    for (let k = 0; k < 3; k++) { expect((await tickRaw()).reqs.length).to.equal(1); await later(301); }
    expect((await tickRaw()).named("GaveUp").length).to.equal(1);
    expect(await reactive.nextDue(vault.target)).to.equal(0n);
    // None of these announce a due time, because no schedule is parked on a reason.
    await relay(await vault.setLimits(usd(10), usd(25)));
    await relay(await vault.setReserve(0));
    expect(await reactive.nextDue(vault.target)).to.equal(0n);
    await expect(vault.connect(stranger).resync()).to.be.revertedWithCustomError(vault, "NotOwner");
    await relay(await vault.resync());
    expect(await reactive.nextDue(vault.target)).to.equal(BigInt(now + 60));
    expect(await reactive.tries(vault.target)).to.equal(0n);
    const t = await tickRaw();
    expect(t.reqs.length).to.equal(1);
    const before = await usdc.balanceOf(vendor.address);
    await deliver(t.reqs[0]);
    expect(await usdc.balanceOf(vendor.address)).to.equal(before + usd(1));
  });

  it("a tick reads only vaults with something due: its gas does not grow with the number of vaults watched", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await relay(await vault.addSchedule(vendor.address, usd(1), 3600, now + 60, "bill"));
    await later(120);
    const gasOf = async () => {
      const tick = { chainId, contractAddress: CRON_SOURCE, topic0: BigInt(CRON_TOPIC), topic1: 0, topic2: 0, topic3: 0, data: "0x", blockNumber: 1, opCode: 1, blockHash: 0, txHash: 0, logIndex: 0 };
      return (await (await asSystem((sg) => reactive.connect(sg).react(tick))).wait()).gasUsed;
    };
    const alone = await gasOf();
    // 200 more vaults, none with anything due (the factory's VaultCreated reaches Reactive through relay).
    for (let k = 0; k < 200; k++) await crowdVault(k);
    expect(await reactive.vaultCount()).to.equal(201n);
    await later(301);
    const crowded = await gasOf();
    console.log("      tick gas with 1 vault watched:", alone.toString(), "with 201 watched:", crowded.toString());
    expect(crowded).to.be.lessThan(alone + 20000n);
  });

  it("more vaults due than a tick reads: every one is served over successive ticks and the clock stays fast meanwhile", async function () {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const vs = [vault];
    for (let k = 0; k < 59; k++) vs.push(await crowdVault(k, "0.001"));
    for (const v of vs) {
      await relay(await v.addSchedule(owner.address, usd(1), 3600, now + 60, "b"), 1);
    }
    expect(await reactive.pending()).to.equal(60n);
    await later(120);
    const asked = new Set();
    for (let round = 0; round < 12 && asked.size < 60; round++) {
      const t = await tickRaw();
      for (const r of t.reqs) asked.add(r.args.recipient);
      expect(await reactive.cronTopic()).to.equal(BigInt(CRON_TOPIC)); // still due, so still fast
    }
    expect(asked.size).to.equal(60);
  });
});
