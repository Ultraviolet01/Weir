// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ISystemContract} from "../reactive-lib/interfaces/ISystemContract.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("Mock USDC", "USDC") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

/// Stands in for Reactive's system contract in tests (placed at 0x8888… with hardhat_setCode).
contract MockSystem {
    event Subscribed(address indexed by, uint256 chainId, address contract_, uint256 topic0, uint256 topic1, uint256 topic2, uint256 topic3);
    event Unsubscribed(address indexed by, uint256 chainId, address contract_, uint256 topic0);
    event CallbackRequested(address indexed by, uint256 chainId, address recipient, uint64 gasLimit, bytes payload);

    receive() external payable {}
    function debt(address) external pure returns (uint256) { return 0; }
    function subscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        emit Subscribed(msg.sender, c, a, t0, t1, t2, t3);
    }
    function unsubscribe(uint256 c, address a, uint256 t0, uint256, uint256, uint256) external {
        emit Unsubscribed(msg.sender, c, a, t0);
    }
    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory c) external {
        emit CallbackRequested(msg.sender, c.chainId, c.recipient, c.gasLimit, c.payload);
    }
}
