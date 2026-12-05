// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "./reactive-lib/interfaces/ISystemContract.sol";
import {AbstractReactive} from "./reactive-lib/base/AbstractReactive.sol";

/// @title WeirReactive
/// @notice Lives on Reactive Network and does Weir's work with no server:
///  - VaultCreated on the factory: start watching the new vault and its cash.
///  - InvoiceQueued on a vault: call the vault back to pay it.
///  - ShortBy on a vault: remember it is short; each time the token's Transfer
///    into that vault arrives, call back to retry, until the vault says ShortCleared.
///  - NextDue on a vault: remember when it next needs the clock (a recurring bill, a
///    scheduled date, a bill the daily cap held back). Reactive's Cron tick is
///    subscribed only while some vault has something due, because every tick is billed
///    whether or not anything is due. The tick is slow while the next due time is far
///    away (about every 3 hours, then every 17 minutes) and fast when it is near (about
///    every 2 minutes), so a weekly bill does not cost a tick every 2 minutes.
///    Each tick calls back every vault that is due. A callback can fail (Reactive does not retry it), so a vault's
///    due time is kept until the vault itself announces the next one, which it does when runDue() succeeds. Until
///    then Reactive asks again every RETRY_AFTER, at most MAX_TRIES times, then lets the vault go (GaveUp). Any
///    later NextDue from the vault starts over.
contract WeirReactive is AbstractReactive {
    uint256 internal constant VAULT_CREATED = uint256(keccak256("VaultCreated(address,address,string)"));
    uint256 internal constant INVOICE_QUEUED = uint256(keccak256("InvoiceQueued(uint256,address,uint256)"));
    uint256 internal constant SHORT_BY = uint256(keccak256("ShortBy(uint256,uint256)"));
    uint256 internal constant SHORT_CLEARED = uint256(keccak256("ShortCleared()"));
    uint256 internal constant NEXT_DUE = uint256(keccak256("NextDue(uint64)"));
    uint256 internal constant TRANSFER = uint256(keccak256("Transfer(address,address,uint256)"));

    address internal constant CRON_SOURCE = 0x0000000000000000000000000000000000fffFfF;
    /// Reactive's Cron events by interval: every 100, 1,000 and 10,000 blocks (about 2 min, 17 min, 3 h).
    uint256 internal constant CRON100 = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;
    uint256 internal constant CRON1000 = 0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4;
    uint256 internal constant CRON10000 = 0xd214e1d84db704ed42d37f538ea9bf71e44ba28bc1cc088b2f5deca654677a56;
    /// Use the fast tick when something is due within 15 minutes, the middle one within 5 hours.
    uint64 internal constant NEAR = 15 minutes;
    uint64 internal constant MID = 5 hours;

    /// The callback proxy keeps about 130,000 of this back (its _extraGas and _maxChargeGas), so the vault gets about 770,000.
    uint64 public constant CALLBACK_GAS = 900_000;
    uint256 public constant MAX_PER_TICK = 10;
    /// A tick looks at no more than this many vaults that have something due. Vaults with nothing due are never
    /// read, so the cost of a tick does not grow with the number of vaults Weir watches.
    uint256 public constant MAX_SCAN = 40;
    /// A runDue() request that gets no answer (a NextDue from the vault) is sent again after this long, up to MAX_TRIES times.
    uint64 public constant RETRY_AFTER = 5 minutes;
    uint256 public constant MAX_TRIES = 3;

    address public owner;
    /// How many vaults currently have a time set in nextDue.
    uint256 public pending;
    uint256 public immutable destChainId;
    address public immutable token;
    address public factory;
    /// The Cron topic currently subscribed to (0 = none).
    uint256 public cronTopic;
    /// The earliest nextDue among watched vaults, as far as Reactive knows (refreshed on every tick).
    uint64 public soonest;

    address[] public vaults;
    mapping(address => bool) public watching;
    mapping(address => uint64) public nextDue;
    mapping(address => bool) public short;
    /// When Reactive last asked this vault to run its due work, and how many times since the vault last answered.
    mapping(address => uint64) public askedAt;
    mapping(address => uint256) public tries;
    uint256 internal _cursor;
    /// The vaults that have a due time set (the only ones a tick reads), and where each sits in that list (index + 1).
    address[] internal _dueList;
    mapping(address => uint256) internal _dueIdx;

    event Watching(address indexed vault);
    event PayRequested(address indexed vault, uint256 indexed invoiceId);
    event RetryRequested(address indexed vault);
    event DueRequested(address indexed vault, uint64 due);
    /// The vault did not answer MAX_TRIES requests: Reactive stops asking until the vault announces a due time again.
    event GaveUp(address indexed vault, uint64 due);
    event CronSet(uint256 topic, uint256 pending);

    error NotOwner();
    error AlreadySet();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(uint256 destChainId_, address token_) payable {
        owner = msg.sender;
        destChainId = destChainId_;
        token = token_;
    }

    // ------------------------------------------------------------ setup

    /// @notice Point at the factory once it is deployed on the destination chain.
    function watchFactory(address factory_) external onlyOwner {
        if (factory != address(0)) revert AlreadySet();
        factory = factory_;
        SYSTEM.subscribe(destChainId, factory_, VAULT_CREATED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function coverDebt() external {
        _coverDebt();
    }

    function withdraw(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    function vaultCount() external view returns (uint256) {
        return vaults.length;
    }

    // ------------------------------------------------------------ react

    function react(LogRecord calldata log_) external onlySystem {
        uint256 t0 = log_.topic0;
        if ((t0 == CRON100 || t0 == CRON1000 || t0 == CRON10000) && log_.contractAddress == CRON_SOURCE) {
            _tick();
            return;
        }
        if (log_.chainId != destChainId) return;

        if (t0 == VAULT_CREATED && log_.contractAddress == factory) {
            _watch(address(uint160(log_.topic2)));
            return;
        }

        address src = log_.contractAddress;
        if (t0 == TRANSFER && src == token) {
            address to = address(uint160(log_.topic2));
            // The flag stays set until the vault says nothing is short (ShortCleared), so a retry callback that
            // fails or only half clears the debt is tried again on the next deposit.
            if (watching[to] && short[to]) {
                _callback(to, abi.encodeWithSignature("retryShort(address)", address(0)));
                emit RetryRequested(to);
            }
            return;
        }

        if (!watching[src]) return;
        if (t0 == INVOICE_QUEUED) {
            uint256 id = log_.topic1;
            _callback(src, abi.encodeWithSignature("settle(address,uint256)", address(0), id));
            emit PayRequested(src, id);
        } else if (t0 == SHORT_BY) {
            short[src] = true;
        } else if (t0 == SHORT_CLEARED) {
            short[src] = false;
        } else if (t0 == NEXT_DUE) {
            uint64 at = abi.decode(log_.data, (uint64));
            _setDue(src, at);
            // The vault is answering: whatever it asked for was seen, so start counting afresh.
            tries[src] = 0;
            askedAt[src] = 0;
            if (at != 0 && (soonest == 0 || at < soonest)) soonest = at;
            if (pending == 0) soonest = 0;
            _cron(_topicFor(soonest));
        }
    }

    // ------------------------------------------------------------ internals

    function _watch(address vault) internal {
        if (watching[vault]) return;
        watching[vault] = true;
        vaults.push(vault);
        SYSTEM.subscribe(destChainId, vault, INVOICE_QUEUED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, vault, SHORT_BY, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, vault, SHORT_CLEARED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, vault, NEXT_DUE, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, token, TRANSFER, REACTIVE_IGNORE, uint256(uint160(vault)), REACTIVE_IGNORE);
        emit Watching(vault);
    }

    /// Keep nextDue and the list of vaults with something due in step.
    function _setDue(address v, uint64 at) internal {
        uint64 was = nextDue[v];
        nextDue[v] = at;
        if (was == 0 && at != 0) {
            _dueList.push(v);
            _dueIdx[v] = _dueList.length;
        } else if (was != 0 && at == 0) {
            uint256 idx = _dueIdx[v] - 1;
            address last = _dueList[_dueList.length - 1];
            _dueList[idx] = last;
            _dueIdx[last] = idx + 1;
            _dueList.pop();
            delete _dueIdx[v];
        }
        pending = _dueList.length;
    }

    /// Calls back the vaults that are due (at most MAX_PER_TICK per tick, carrying on from where the last tick
    /// stopped), and re-reads the earliest time any vault needs the clock so it can change speed or stop. Only vaults
    /// with a due time are read, at most MAX_SCAN of them per tick; if some were left for the next tick the clock stays
    /// fast. A vault that was asked and has not answered stays due: it is asked again after RETRY_AFTER, up to
    /// MAX_TRIES times.
    function _tick() internal {
        uint256 n = _dueList.length;
        uint256 budget = n < MAX_SCAN ? n : MAX_SCAN;
        uint256 sent;
        uint64 min;
        uint256 i = n == 0 ? 0 : _cursor % n;
        uint256 resume = type(uint256).max;
        for (uint256 k; k < budget; k++) {
            if (i >= _dueList.length) i = 0;
            address v = _dueList[i];
            uint64 due = nextDue[v];
            uint64 wake = due;
            if (due <= block.timestamp) {
                if (tries[v] > 0 && block.timestamp < uint256(askedAt[v]) + RETRY_AFTER) {
                    wake = askedAt[v] + RETRY_AFTER; // asked a moment ago: give the vault time to answer
                } else if (tries[v] >= MAX_TRIES) {
                    tries[v] = 0;
                    askedAt[v] = 0;
                    _setDue(v, 0); // moves the last vault into slot i, so look at i again
                    emit GaveUp(v, due);
                    continue;
                } else if (sent < MAX_PER_TICK) {
                    askedAt[v] = uint64(block.timestamp);
                    tries[v]++;
                    _callback(v, abi.encodeWithSignature("runDue(address)", address(0)));
                    emit DueRequested(v, due);
                    sent++;
                    wake = uint64(block.timestamp) + RETRY_AFTER;
                } else if (resume == type(uint256).max) {
                    resume = i; // due but over the per-tick limit: start here next time
                }
            }
            if (min == 0 || wake < min) min = wake;
            i++;
        }
        _cursor = resume != type(uint256).max ? resume : i;
        if (n > budget && (min == 0 || block.timestamp < min)) min = uint64(block.timestamp); // vaults not read this tick
        soonest = min;
        _cron(_topicFor(min));
    }

    /// Which Cron tick suits a due time: none when nothing is due, fast when it is near.
    function _topicFor(uint64 due) internal view returns (uint256) {
        if (pending == 0 || due == 0) return 0;
        uint256 left = due > block.timestamp ? due - block.timestamp : 0;
        if (left <= NEAR) return CRON100;
        if (left <= MID) return CRON1000;
        return CRON10000;
    }

    /// Switch to the given Cron tick (or none), dropping the one we were on.
    function _cron(uint256 topic) internal {
        if (topic == cronTopic) return;
        if (cronTopic != 0) SYSTEM.unsubscribe(block.chainid, CRON_SOURCE, cronTopic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        if (topic != 0) SYSTEM.subscribe(block.chainid, CRON_SOURCE, topic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        cronTopic = topic;
        emit CronSet(topic, pending);
    }

    function cronOn() external view returns (bool) {
        return cronTopic != 0;
    }

    function _callback(address vault, bytes memory payload) internal {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: destChainId,
                recipient: vault,
                gasLimit: CALLBACK_GAS,
                payload: payload
            })
        );
    }
}
