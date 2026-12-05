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
});
