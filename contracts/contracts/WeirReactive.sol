// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "./reactive-lib/interfaces/ISystemContract.sol";
import {AbstractReactive} from "./reactive-lib/base/AbstractReactive.sol";

/// @title WeirReactive
/// @notice Lives on Reactive Network and does Weir's work with no server:
///  - VaultCreated on the factory: start watching the new vault and its cash.
///  - InvoiceQueued on a vault: call the vault back to pay it.
///  - ShortBy on a vault: remember it is short; when the token's Transfer
///    into that vault arrives, call back to retry.
///  - NextDue on a vault: remember when it next needs the clock (a recurring bill, a
///    scheduled date, a bill the daily cap held back). Reactive's Cron tick is
///    subscribed only while some vault has something due, because every tick is billed
///    whether or not anything is due; each tick calls back every vault that is due.
contract WeirReactive is AbstractReactive {
    uint256 internal constant VAULT_CREATED = uint256(keccak256("VaultCreated(address,address,string)"));
    uint256 internal constant INVOICE_QUEUED = uint256(keccak256("InvoiceQueued(uint256,address,uint256)"));
    uint256 internal constant SHORT_BY = uint256(keccak256("ShortBy(uint256,uint256)"));
    uint256 internal constant NEXT_DUE = uint256(keccak256("NextDue(uint64)"));
    uint256 internal constant TRANSFER = uint256(keccak256("Transfer(address,address,uint256)"));

    address internal constant CRON_SOURCE = 0x0000000000000000000000000000000000fffFfF;
    /// Cron100: about every 2 minutes.
    uint256 internal constant CRON_TOPIC = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;

    uint64 public constant CALLBACK_GAS = 600_000;
    uint256 public constant MAX_PER_TICK = 10;

    address public owner;
    /// How many vaults currently have a time set in nextDue.
    uint256 public pending;
    uint256 public immutable destChainId;
    address public immutable token;
    address public factory;
    bool public cronOn;

    address[] public vaults;
    mapping(address => bool) public watching;
    mapping(address => uint64) public nextDue;
    mapping(address => bool) public short;
    uint256 internal _cursor;

    event Watching(address indexed vault);
    event PayRequested(address indexed vault, uint256 indexed invoiceId);
    event RetryRequested(address indexed vault);
    event DueRequested(address indexed vault, uint64 due);
    event CronSet(bool on, uint256 pending);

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
        if (t0 == CRON_TOPIC && log_.contractAddress == CRON_SOURCE) {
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
            if (watching[to] && short[to]) {
                short[to] = false;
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
        } else if (t0 == NEXT_DUE) {
            uint64 at = abi.decode(log_.data, (uint64));
            uint64 was = nextDue[src];
            nextDue[src] = at;
            if (was == 0 && at != 0) {
                pending++;
                _cron(true);
            } else if (was != 0 && at == 0) {
                pending--;
                if (pending == 0) _cron(false);
            }
        }
    }

    // ------------------------------------------------------------ internals

    function _watch(address vault) internal {
        if (watching[vault]) return;
        watching[vault] = true;
        vaults.push(vault);
        SYSTEM.subscribe(destChainId, vault, INVOICE_QUEUED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, vault, SHORT_BY, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, vault, NEXT_DUE, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId, token, TRANSFER, REACTIVE_IGNORE, uint256(uint160(vault)), REACTIVE_IGNORE);
        emit Watching(vault);
    }

    /// Pays at most MAX_PER_TICK vaults per tick, carrying on from where the last tick stopped.
    function _tick() internal {
        uint256 n = vaults.length;
        if (n == 0) return;
        uint256 sent;
        uint256 start = _cursor % n;
        for (uint256 k; k < n && sent < MAX_PER_TICK; k++) {
            uint256 i = (start + k) % n;
            address v = vaults[i];
            uint64 due = nextDue[v];
            if (due != 0 && due <= block.timestamp) {
                nextDue[v] = 0; // the vault announces the next one when it runs
                pending--;
                _callback(v, abi.encodeWithSignature("runDue(address)", address(0)));
                emit DueRequested(v, due);
                sent++;
                _cursor = i + 1;
            }
        }
        if (pending == 0) _cron(false);
    }

    /// Subscribe to, or drop, Reactive's Cron100 tick (about every 2 minutes).
    function _cron(bool on) internal {
        if (on == cronOn) return;
        cronOn = on;
        if (on) SYSTEM.subscribe(block.chainid, CRON_SOURCE, CRON_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        else SYSTEM.unsubscribe(block.chainid, CRON_SOURCE, CRON_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit CronSet(on, pending);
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
