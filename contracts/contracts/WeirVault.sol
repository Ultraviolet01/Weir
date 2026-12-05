// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPayable} from "./reactive-lib/interfaces/IPayable.sol";
import {AbstractCallback} from "./reactive-lib/base/AbstractCallback.sol";

/// @title WeirVault
/// @notice A company's bill-paying vault. Vendors file invoices here; the Weir
/// reactive contract on Reactive Network sees each event and calls back to pay.
///  - Only payees the owner approved can file. Anyone else is refused: no spam.
///  - A wallet that is not approved can ask once to be (a name and a note, no amount): the owner
///    sees the request, and approves or dismisses it. At most 10 requests wait at once.
///  - An invoice under the line is queued. Reactive pays it.
///  - Anything over the line waits for the owner.
///  - Recurring bills are paid when due, on Reactive's clock, with no bot.
///  - The owner can keep a reserve: an automatic payment must leave it untouched.
///  - A bill short of cash (or of cash plus reserve) is paid as soon as the vault is topped up.
///  - The owner can schedule a waiting bill: "on this date", or "as soon as we can cover it".
///  - A bill blocked only by the daily cap is paid after midnight UTC, with no one signing.
/// Every automatic payment stays under the daily cap.
/// A callback always fits its gas: the lists it reads are capped (15 recurring bills, 15 scheduled bills, 20
/// bills waiting for cash; past that a bill waits for the owner), and every loop stops starting new work when
/// gas runs low, leaving a backlog that makes the vault ask Reactive's clock for another callback at once.
contract WeirVault is AbstractCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status { None, Queued, Waiting, Short, Paid, Rejected, Scheduled }

    enum Reason { None, NotApproved, OverLine, OverDailyCap, NoFunds, Paused, NotYet }

    struct Invoice {
        address payee;
        uint128 amount;
        uint64 filedAt;
        Status status;
        Reason reason;
        string ref;
    }

    struct Schedule {
        address payee;
        uint128 amount;
        uint64 nextDue;
        uint32 everySeconds;
        bool active;
        string label;
    }

    IERC20 public immutable token;
    /// Block the vault was created in: where its history starts.
    uint256 public immutable createdBlock;
    address public owner;
    bool public paused;

    /// Most a single payment may be and still go out without the owner.
    uint256 public line;
    /// Most that may leave the vault automatically in one UTC day.
    uint256 public dailyCap;
    mapping(uint256 => uint256) public spentOnDay;
    /// Cash that automatic payments must leave in the vault.
    uint256 public reserve;
    /// For a Scheduled invoice: the earliest time Reactive may pay it.
    mapping(uint256 => uint64) public payAfter;
    /// True when the owner scheduled it (it skips the approved-payee and line checks); false when the daily cap rolled it over.
    mapping(uint256 => bool) public ownerOk;
    /// The id ShortBy carries when it is a recurring bill, not an invoice, that is short.
    uint256 public constant RECURRING = type(uint256).max;
    /// Why a recurring bill last failed (None while it is on time). A bill that failed does not wake Reactive's
    /// clock again until something that could change the outcome happens: a deposit, an unpause, a payee approved,
    /// a limit or the reserve changed, or the next UTC day for the daily cap.
    mapping(uint256 => Reason) public scheduleWait;
    mapping(uint256 => uint64) public scheduleRetryAt;
    uint256[] internal _scheduled;
    mapping(uint256 => bool) internal _listed;
    uint256 internal constant MAX_PER_CALL = 8;
    /// What one callback has to read stays small: at most this many of each.
    uint256 public constant MAX_ACTIVE_SCHEDULES = 15;
    uint256 public constant MAX_SCHEDULED = 15;
    uint256 public constant MAX_SHORT = 20;
    /// A callback stops starting new work below this much gas: enough to finish one more payment and then its
    /// bookkeeping, which reads every capped list once more (about 300,000 gas with all of them full).
    uint256 internal constant GAS_FLOOR = 420_000;
    /// A bill whose callback never landed can be sent to Reactive again, this long after it was last queued.
    uint64 public constant REQUEUE_AFTER = 10 minutes;
    /// The recurring bills that are not stopped. Callbacks read this list, not every bill ever added.
    uint256[] internal _activeSchedules;
    /// Work was left over because a callback ran low on gas: the vault asks for another callback right away.
    bool internal _backlog;
    mapping(uint256 => uint64) public requeuedAt;

    /// Access requests: wallets that asked to become approved payees.
    uint256 public constant MAX_REQUESTS = 10;
    bool public requestsOpen = true;
    address[] internal _requests;
    mapping(address => bool) public requested;
    mapping(address => bool) public dismissed;
    mapping(address => string) public requestName;
    mapping(address => string) public requestNote;
    mapping(bytes32 => bool) internal _refUsed;

    mapping(address => string) public payeeName;
    mapping(address => bool) public approved;
    /// Every payee the owner has ever named, approved or not.
    address[] internal _payees;
    mapping(address => bool) internal _known;

    Invoice[] internal _invoices;
    Schedule[] internal _schedules;
    /// Short invoices waiting for a top-up.
    uint256[] internal _short;

    // Events Reactive listens to.
    event InvoiceQueued(uint256 indexed id, address indexed payee, uint256 amount);
    event ShortBy(uint256 indexed id, uint256 amount);
    /// Nothing is short of cash any more, so Reactive can stop retrying on deposits.
    event ShortCleared();
    event NextDue(uint64 at);

    // Everything else.
    event InvoiceFiled(uint256 indexed id, address indexed payee, uint256 amount, string ref);
    event InvoiceWaiting(uint256 indexed id, Reason reason);
    event InvoicePaid(uint256 indexed id, address indexed payee, uint256 amount, bool byOwner);
    event InvoiceRejected(uint256 indexed id);
    event InvoiceScheduled(uint256 indexed id, uint64 payAfter, bool byOwner, Reason reason);
    event ReserveSet(uint256 reserve);
    event InvoiceFiledByOwner(uint256 indexed id);
    event AccessRequested(address indexed wallet, string name, string note);
    event AccessDismissed(address indexed wallet);
    event RequestsOpen(bool open);
    event SchedulePaid(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint64 forDue);
    event ScheduleWaiting(uint256 indexed scheduleId, Reason reason);
    event ScheduleSet(uint256 indexed scheduleId, address indexed payee, uint256 amount, uint32 everySeconds, uint64 firstDue, string label);
    event ScheduleStopped(uint256 indexed scheduleId);
    event PayeeSet(address indexed payee, bool approved, string name);
    event LimitsSet(uint256 line, uint256 dailyCap);
    event Paused(bool paused);
    event Withdrawn(address indexed to, uint256 amount);

    error NotOwner();
    error NotApprovedPayee();
    error RequestRefused();
    error DuplicateInvoice();
    error BadInvoice();
    error NotWaiting();
    error BadSchedule();
    error TooMany();
    error TooSoon();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address owner_, IERC20 token_, IPayable callbackProxy_, address reactive_, uint256 line_, uint256 dailyCap_)
        payable
        AbstractCallback(callbackProxy_, reactive_)
    {
        owner = owner_;
        token = token_;
        createdBlock = block.number;
        line = line_;
        dailyCap = dailyCap_;
        emit LimitsSet(line_, dailyCap_);
    }

    // ------------------------------------------------------------ vendors

    /// @notice An approved vendor files an invoice from the wallet it wants paid.
    /// Wallets the owner has not approved are refused, so the invoice link cannot be spammed.
    function fileInvoice(uint128 amount, string calldata ref) external returns (uint256 id) {
        id = _file(msg.sender, amount, ref);
    }

    /// @notice The owner files invoices that reached them some other way (a PDF, a photo, an email) for
    /// approved payees, in one transaction. They go through the same checks and the same Reactive
    /// callbacks as an invoice the vendor filed itself. At most 20 at a time.
    function fileMany(address[] calldata payees_, uint128[] calldata amounts, string[] calldata refs) external onlyOwner {
        uint256 n = payees_.length;
        if (n == 0 || n > 20 || amounts.length != n || refs.length != n) revert BadInvoice();
        for (uint256 i; i < n; i++) {
            uint256 id = _file(payees_[i], amounts[i], refs[i]);
            emit InvoiceFiledByOwner(id);
        }
    }

    function _file(address payee, uint128 amount, string memory ref) internal returns (uint256 id) {
        if (!approved[payee]) revert NotApprovedPayee();
        if (amount == 0 || bytes(ref).length > 140) revert BadInvoice();
        // The same invoice number from the same payee is never filed (or paid) twice.
        if (bytes(ref).length != 0) {
            bytes32 k = keccak256(abi.encode(payee, ref));
            if (_refUsed[k]) revert DuplicateInvoice();
            _refUsed[k] = true;
        }
        id = _invoices.length;
        _invoices.push(Invoice(payee, amount, uint64(block.timestamp), Status.None, Reason.None, ref));
        emit InvoiceFiled(id, payee, amount, ref);
        Reason r = _gate(payee, amount);
        if (r == Reason.None) {
            _invoices[id].status = Status.Queued;
            emit InvoiceQueued(id, payee, amount);
        } else {
            _wait(id, r);
        }
    }

    /// @notice A wallet that is not approved asks the owner to approve it. No amount, no invoice: it only
    /// puts the wallet's name and note in front of the owner. One pending request per wallet, 10 in all.
    function requestAccess(string calldata name, string calldata note) external {
        if (!requestsOpen || approved[msg.sender] || dismissed[msg.sender] || requested[msg.sender] || _requests.length >= MAX_REQUESTS) revert RequestRefused();
        if (bytes(name).length == 0 || bytes(name).length > 60 || bytes(note).length > 140) revert BadInvoice();
        requested[msg.sender] = true;
        requestName[msg.sender] = name;
        requestNote[msg.sender] = note;
        _requests.push(msg.sender);
        emit AccessRequested(msg.sender, name, note);
    }

    // ------------------------------------------------------------ Reactive callbacks

    /// @notice Reactive saw InvoiceQueued: pay it if the day's cap and the cash allow.
    function settle(address /* reactive */ sender, uint256 id)
        external
        onlyServiceProvider
        onlyCallbackSender(sender)
        nonReentrant
    {
        if (id >= _invoices.length || _invoices[id].status != Status.Queued) return;
        _tryPay(id);
    }

    /// @notice Reactive saw the vault topped up: retry bills that were short of cash.
    function retryShort(address sender) external onlyServiceProvider onlyCallbackSender(sender) nonReentrant {
        _backlog = false;
        _retryAll();
        if (!_stillShort()) emit ShortCleared();
        emit NextDue(_nextWake());
    }

    /// @notice Reactive's clock says something is due: pay every due recurring bill and every
    /// scheduled invoice whose time has come (a date arrived, or a new UTC day began). If the callback runs
    /// low on gas it stops and says so (NextDue is "now"), and the next callback carries on.
    function runDue(address sender) external onlyServiceProvider onlyCallbackSender(sender) nonReentrant {
        bool leftOver = _backlog;
        _backlog = false;
        for (uint256 k; k < _activeSchedules.length; k++) {
            if (gasleft() < GAS_FLOOR) { _backlog = true; break; }
            uint256 i = _activeSchedules[k];
            if (_schedules[i].nextDue > block.timestamp) continue;
            Reason w = scheduleWait[i];
            // A bill that failed waits for its own trigger; only the daily cap has a time (the next UTC day).
            if (w != Reason.None && !(w == Reason.OverDailyCap && scheduleRetryAt[i] <= block.timestamp)) continue;
            _runSchedule(i);
        }
        _compact();
        uint256 tries;
        for (uint256 i; i < _scheduled.length && tries < MAX_PER_CALL; i++) {
            if (gasleft() < GAS_FLOOR) { _backlog = true; break; }
            uint256 id = _scheduled[i];
            Reason w = _invoices[id].reason;
            if ((w == Reason.NotYet || w == Reason.OverDailyCap) && payAfter[id] <= block.timestamp) {
                _payScheduled(id);
                tries++;
            }
        }
        if (leftOver) {
            _retryAll();
            if (!_stillShort()) emit ShortCleared(); // the leftover work was bills short of cash: Reactive may stop retrying on deposits
        }
        emit NextDue(_nextWake());
    }

    /// @notice Send a queued bill to Reactive again, if its first callback never landed. The owner or the payee
    /// may ask, at most once every REQUEUE_AFTER, since each callback is paid for by the vault.
    function requeue(uint256 id) external {
        if (id >= _invoices.length) revert NotWaiting();
        Invoice storage v = _invoices[id];
        if (v.status != Status.Queued) revert NotWaiting();
        if (msg.sender != owner && msg.sender != v.payee) revert NotOwner();
        uint64 last = requeuedAt[id] > v.filedAt ? requeuedAt[id] : v.filedAt;
        if (block.timestamp < uint256(last) + REQUEUE_AFTER) revert TooSoon();
        requeuedAt[id] = uint64(block.timestamp);
        emit InvoiceQueued(id, v.payee, v.amount);
    }

    /// @notice Tell Reactive when this vault next needs the clock, whatever else changed. Use it when Reactive gave up
    /// (GaveUp) after callbacks that never landed, or when a recurring bill seems stuck: it re-announces the due time
    /// and Reactive starts asking again. It changes nothing in the vault.
    function resync() external onlyOwner {
        emit NextDue(_nextWake());
    }

    // ------------------------------------------------------------ owner

    function setPayee(address payee, bool ok, string calldata name) external onlyOwner {
        if (payee == address(0) || bytes(name).length > 60) revert BadSchedule();
        if (!_known[payee]) {
            _known[payee] = true;
            _payees.push(payee);
        }
        if (ok) {
            _closeRequest(payee);
            dismissed[payee] = false;
        }
        approved[payee] = ok;
        payeeName[payee] = name;
        emit PayeeSet(payee, ok, name);
        if (ok) _unpark();
    }

    /// @notice Turn the request away. The wallet cannot ask again unless the owner approves it later.
    function dismissRequest(address wallet) external onlyOwner {
        if (!requested[wallet]) revert NotWaiting();
        _closeRequest(wallet);
        dismissed[wallet] = true;
        emit AccessDismissed(wallet);
    }

    function setRequestsOpen(bool open) external onlyOwner {
        requestsOpen = open;
        emit RequestsOpen(open);
    }

    function setLimits(uint256 line_, uint256 dailyCap_) external onlyOwner {
        line = line_;
        dailyCap = dailyCap_;
        emit LimitsSet(line_, dailyCap_);
        _unpark();
    }

    /// @notice Pay a bill that waits. The owner's say-so skips the line and the
    /// approved list, but never pays more than the vault holds.
    function release(uint256 id) external onlyOwner nonReentrant {
        Invoice storage v = _invoices[id];
        if (v.status != Status.Waiting && v.status != Status.Short && v.status != Status.Queued && v.status != Status.Scheduled) revert NotWaiting();
        v.status = Status.Paid;
        v.reason = Reason.None;
        token.safeTransfer(v.payee, v.amount);
        emit InvoicePaid(id, v.payee, v.amount, true);
    }

    /// @notice Schedule a waiting bill. `at` is the earliest time to pay it, or 0 for "as soon as the
    /// vault can cover it and still keep the reserve". Reactive does the rest: your say-so skips the
    /// line and the approved list, but the daily cap, the cash and the reserve still apply.
    function authorize(uint256 id, uint64 at) external onlyOwner nonReentrant {
        Invoice storage v = _invoices[id];
        if (v.status != Status.Waiting && v.status != Status.Short) revert NotWaiting();
        bool later = at > block.timestamp;
        if (!_listed[id] && !_scheduledRoom()) revert TooMany();
        _schedule(id, later ? at : uint64(block.timestamp), true, later ? Reason.NotYet : Reason.None);
        if (!later) _payScheduled(id);
    }

    function setReserve(uint256 reserve_) external onlyOwner {
        reserve = reserve_;
        emit ReserveSet(reserve_);
        _unpark();
    }

    function reject(uint256 id) external onlyOwner {
        Invoice storage v = _invoices[id];
        if (v.status == Status.Paid || v.status == Status.Rejected || v.status == Status.None) revert NotWaiting();
        v.status = Status.Rejected;
        emit InvoiceRejected(id);
    }

    /// @notice A recurring bill to an approved payee, paid on Reactive's clock.
    function addSchedule(address payee, uint128 amount, uint32 everySeconds, uint64 firstDue, string calldata label)
        external
        onlyOwner
        returns (uint256 sid)
    {
        if (payee == address(0) || amount == 0 || everySeconds < 60 || bytes(label).length > 80) revert BadSchedule();
        if (_activeSchedules.length >= MAX_ACTIVE_SCHEDULES) revert TooMany();
        sid = _schedules.length;
        _schedules.push(Schedule(payee, amount, firstDue, everySeconds, true, label));
        _activeSchedules.push(sid);
        emit ScheduleSet(sid, payee, amount, everySeconds, firstDue, label);
        emit NextDue(_nextWake());
    }

    function stopSchedule(uint256 sid) external onlyOwner {
        if (_schedules[sid].active) {
            _schedules[sid].active = false;
            delete scheduleWait[sid];
            delete scheduleRetryAt[sid];
            for (uint256 k; k < _activeSchedules.length; k++) {
                if (_activeSchedules[k] == sid) {
                    _activeSchedules[k] = _activeSchedules[_activeSchedules.length - 1];
                    _activeSchedules.pop();
                    break;
                }
            }
        }
        emit ScheduleStopped(sid);
        emit NextDue(_nextWake());
    }

    function setPaused(bool p) external onlyOwner {
        paused = p;
        emit Paused(p);
        if (!p) {
            // Scheduled bills that were held by the pause become time-based again.
            for (uint256 i; i < _scheduled.length; i++) {
                Invoice storage v = _invoices[_scheduled[i]];
                if (v.status == Status.Scheduled && v.reason == Reason.Paused) v.reason = Reason.NotYet;
            }
            _unpark();
            emit NextDue(_nextWake());
        }
    }

    function withdraw(address to, uint256 amount) external onlyOwner nonReentrant {
        token.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }

    /// @notice Take back gas money held for Reactive's callbacks.
    function withdrawGas(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    /// @notice Settle any callback debt from the vault's gas money.
    function coverDebt() external {
        _coverDebt();
    }

    // ------------------------------------------------------------ views

    function invoiceCount() external view returns (uint256) {
        return _invoices.length;
    }

    function getInvoice(uint256 id) external view returns (Invoice memory) {
        return _invoices[id];
    }

    function scheduleCount() external view returns (uint256) {
        return _schedules.length;
    }

    function getSchedule(uint256 sid) external view returns (Schedule memory) {
        return _schedules[sid];
    }

    function requests() external view returns (address[] memory) {
        return _requests;
    }

    function payees() external view returns (address[] memory) {
        return _payees;
    }

    function shortIds() external view returns (uint256[] memory) {
        return _short;
    }

    function spentToday() public view returns (uint256) {
        return spentOnDay[block.timestamp / 1 days];
    }

    function balance() public view returns (uint256) {
        return token.balanceOf(address(this));
    }

    // ------------------------------------------------------------ internals

    function _gate(address payee, uint256 amount) internal view returns (Reason) {
        if (paused) return Reason.Paused;
        if (!approved[payee]) return Reason.NotApproved;
        if (amount > line) return Reason.OverLine;
        return Reason.None;
    }

    function _capAndCash(uint256 amount) internal view returns (Reason) {
        if (spentToday() + amount > dailyCap) return Reason.OverDailyCap;
        if (balance() < amount + reserve) return Reason.NoFunds;
        return Reason.None;
    }

    function _tryPay(uint256 id) internal {
        Invoice storage v = _invoices[id];
        Reason r = _gate(v.payee, v.amount);
        if (r == Reason.None) r = _capAndCash(v.amount);
        if (r == Reason.None) {
            v.status = Status.Paid;
            v.reason = Reason.None;
            _spend(v.amount);
            token.safeTransfer(v.payee, v.amount);
            emit InvoicePaid(id, v.payee, v.amount, false);
        } else if (r == Reason.NoFunds) {
            if (v.status != Status.Short) {
                // Too many bills already wait for cash: this one waits for the owner instead.
                if (!_shortRoom()) { _wait(id, r); return; }
                v.status = Status.Short;
                _short.push(id);
            }
            v.reason = r;
            emit ShortBy(id, v.amount + reserve - balance());
        } else if (r == Reason.OverDailyCap) {
            // Only today's cap stands in the way: pay it after midnight UTC, no one needs to sign. If too many
            // bills already wait for that, this one waits for the owner.
            if (_listed[id] || _scheduledRoom()) _schedule(id, _nextDay(), false, r);
            else _wait(id, r);
        } else {
            _wait(id, r);
        }
    }

    function _closeRequest(address wallet) internal {
        if (!requested[wallet]) return;
        requested[wallet] = false;
        for (uint256 i; i < _requests.length; i++) {
            if (_requests[i] == wallet) {
                _requests[i] = _requests[_requests.length - 1];
                _requests.pop();
                break;
            }
        }
    }

    function _nextDay() internal view returns (uint64) {
        return uint64((block.timestamp / 1 days + 1) * 1 days);
    }

    function _schedule(uint256 id, uint64 at, bool byOwner, Reason r) internal {
        Invoice storage v = _invoices[id];
        v.status = Status.Scheduled;
        v.reason = r;
        payAfter[id] = at;
        ownerOk[id] = byOwner;
        if (!_listed[id]) {
            _listed[id] = true;
            _scheduled.push(id);
        }
        emit InvoiceScheduled(id, at, byOwner, r);
        emit NextDue(_nextWake());
    }

    /// Pay a scheduled invoice if its time has come and every check passes; otherwise say why it still waits.
    function _payScheduled(uint256 id) internal {
        Invoice storage v = _invoices[id];
        if (v.status != Status.Scheduled || payAfter[id] > block.timestamp) return;
        Reason r = paused ? Reason.Paused : Reason.None;
        if (r == Reason.None && !ownerOk[id]) r = _gate(v.payee, v.amount);
        if (r == Reason.None) r = _capAndCash(v.amount);
        if (r == Reason.None) {
            v.status = Status.Paid;
            v.reason = Reason.None;
            _spend(v.amount);
            token.safeTransfer(v.payee, v.amount);
            emit InvoicePaid(id, v.payee, v.amount, false);
        } else if (r == Reason.NoFunds) {
            v.reason = r;
            emit ShortBy(id, v.amount + reserve - balance());
        } else if (r == Reason.OverDailyCap) {
            v.reason = r;
            payAfter[id] = _nextDay();
        } else if (r == Reason.Paused || ownerOk[id]) {
            v.reason = r;
        } else {
            _wait(id, r); // a rolled-over bill that no longer passes (payee removed, over the line): the owner decides
        }
    }

    /// Run one recurring bill that is due. Paid: its next due date moves on. Not paid: remember why, and wait for
    /// the trigger that could change it, so Reactive's clock does not call the vault again and again for nothing.
    function _runSchedule(uint256 i) internal {
        Schedule storage s = _schedules[i];
        Reason r = _gate(s.payee, s.amount);
        if (r == Reason.None) r = _capAndCash(s.amount);
        if (r == Reason.None) {
            uint64 due = s.nextDue;
            s.nextDue = due + s.everySeconds;
            delete scheduleWait[i];
            delete scheduleRetryAt[i];
            _spend(s.amount);
            token.safeTransfer(s.payee, s.amount);
            emit SchedulePaid(i, s.payee, s.amount, due);
        } else {
            scheduleWait[i] = r;
            scheduleRetryAt[i] = r == Reason.OverDailyCap ? _nextDay() : 0;
            if (r == Reason.NoFunds) emit ShortBy(RECURRING, s.amount + reserve - balance());
            emit ScheduleWaiting(i, r);
        }
    }

    /// Something the owner changed may let a failed recurring bill through: try each of them again on the next tick.
    function _unpark() internal {
        bool any;
        for (uint256 k; k < _activeSchedules.length; k++) {
            uint256 i = _activeSchedules[k];
            if (scheduleWait[i] != Reason.None) {
                delete scheduleWait[i];
                delete scheduleRetryAt[i];
                any = true;
            }
        }
        if (any) emit NextDue(_nextWake());
    }

    /// True while any invoice or recurring bill is still waiting for cash.
    function _stillShort() internal view returns (bool) {
        if (_short.length > 0) return true;
        for (uint256 k; k < _activeSchedules.length; k++) {
            if (scheduleWait[_activeSchedules[k]] == Reason.NoFunds) return true;
        }
        for (uint256 i; i < _scheduled.length; i++) {
            if (_invoices[_scheduled[i]].status == Status.Scheduled && _invoices[_scheduled[i]].reason == Reason.NoFunds) return true;
        }
        return false;
    }

    /// The retry work: bills short of cash (invoices, scheduled invoices, recurring bills), each stopping when gas runs low.
    function _retryAll() internal {
        _drainShort();
        _compact();
        uint256 tries;
        for (uint256 i; i < _scheduled.length && tries < MAX_PER_CALL; i++) {
            if (gasleft() < GAS_FLOOR) { _backlog = true; break; }
            uint256 id = _scheduled[i];
            if (_invoices[id].reason == Reason.NoFunds && payAfter[id] <= block.timestamp) {
                _payScheduled(id);
                tries++;
            }
        }
        for (uint256 k; k < _activeSchedules.length; k++) {
            if (gasleft() < GAS_FLOOR) { _backlog = true; break; }
            uint256 i = _activeSchedules[k];
            if (scheduleWait[i] == Reason.NoFunds && _schedules[i].nextDue <= block.timestamp) _runSchedule(i);
        }
    }

    /// Try every invoice in the short list once; the ones that are no longer short leave it.
    function _drainShort() internal {
        uint256 k;
        while (k < _short.length) {
            if (gasleft() < GAS_FLOOR) { _backlog = true; return; }
            uint256 id = _short[k];
            if (_invoices[id].status == Status.Short) _tryPay(id);
            if (_invoices[id].status == Status.Short) {
                k++;
            } else {
                _short[k] = _short[_short.length - 1];
                _short.pop();
            }
        }
    }

    /// True when another bill can join the short list, after dropping entries that are no longer short.
    function _shortRoom() internal returns (bool) {
        if (_short.length < MAX_SHORT) return true;
        uint256 k;
        while (k < _short.length) {
            if (_invoices[_short[k]].status == Status.Short) {
                k++;
            } else {
                _short[k] = _short[_short.length - 1];
                _short.pop();
            }
        }
        return _short.length < MAX_SHORT;
    }

    /// True when another invoice can be scheduled, after dropping the ones that no longer are.
    function _scheduledRoom() internal returns (bool) {
        if (_scheduled.length < MAX_SCHEDULED) return true;
        _compact();
        return _scheduled.length < MAX_SCHEDULED;
    }

    /// Drop invoices that are no longer scheduled from the list.
    function _compact() internal {
        uint256 w;
        for (uint256 i; i < _scheduled.length; i++) {
            uint256 id = _scheduled[i];
            if (_invoices[id].status == Status.Scheduled) _scheduled[w++] = id;
            else _listed[id] = false;
        }
        while (_scheduled.length > w) _scheduled.pop();
    }

    function _wait(uint256 id, Reason r) internal {
        _invoices[id].status = Status.Waiting;
        _invoices[id].reason = r;
        emit InvoiceWaiting(id, r);
    }

    function _spend(uint256 amount) internal {
        spentOnDay[block.timestamp / 1 days] += amount;
    }

    /// The earliest moment Reactive's clock needs to wake this vault: a recurring bill, a scheduled date,
    /// or the next UTC day for a bill the cap held back. Bills waiting on cash, a pause or an approval wake on
    /// their own triggers (a deposit, an unpause, an approval), so they do not set a time. 0 means nothing is time-based.
    function _nextWake() internal view returns (uint64 next) {
        next = _backlog ? uint64(block.timestamp) : type(uint64).max;
        for (uint256 k; k < _activeSchedules.length; k++) {
            uint256 i = _activeSchedules[k];
            uint64 t = _schedules[i].nextDue;
            Reason sw = scheduleWait[i];
            if (sw == Reason.OverDailyCap) {
                if (scheduleRetryAt[i] > t) t = scheduleRetryAt[i];
            } else if (sw != Reason.None) {
                continue; // failed: it waits for a deposit, an unpause, an approval or a rule change, not for a time
            }
            if (t < next) next = t;
        }
        for (uint256 i; i < _scheduled.length; i++) {
            uint256 id = _scheduled[i];
            Reason w = _invoices[id].reason;
            if (_invoices[id].status == Status.Scheduled && (w == Reason.NotYet || w == Reason.OverDailyCap) && payAfter[id] < next) next = payAfter[id];
        }
        if (next == type(uint64).max) next = 0;
    }
}
