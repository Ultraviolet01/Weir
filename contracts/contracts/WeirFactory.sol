// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPayable} from "./reactive-lib/interfaces/IPayable.sol";
import {WeirVault} from "./WeirVault.sol";

/// @notice Creates one WeirVault per company. The Weir reactive contract
/// watches VaultCreated and starts serving each new vault on its own.
contract WeirFactory {
    uint256 public constant MAX_PER_CREATOR = 20;

    IERC20 public immutable token;
    IPayable public immutable callbackProxy;
    address public immutable reactive;

    address[] public vaults;
    mapping(address => address[]) internal _byCreator;
    mapping(address => bool) public isVault;
    mapping(address => string) public nameOf;

    event VaultCreated(address indexed creator, address indexed vault, string name);

    error TooManyVaults();

    constructor(IERC20 token_, IPayable callbackProxy_, address reactive_) {
        token = token_;
        callbackProxy = callbackProxy_;
        reactive = reactive_;
    }

    /// @notice Any ETH sent along pays for Reactive's callbacks to the new vault.
    function createVault(string calldata name, uint256 line, uint256 dailyCap) external payable returns (address vault) {
        if (_byCreator[msg.sender].length >= MAX_PER_CREATOR) revert TooManyVaults();
        vault = address(new WeirVault{value: msg.value}(msg.sender, token, callbackProxy, reactive, line, dailyCap));
        vaults.push(vault);
        _byCreator[msg.sender].push(vault);
        isVault[vault] = true;
        nameOf[vault] = name;
        emit VaultCreated(msg.sender, vault, name);
    }

    function vaultCount() external view returns (uint256) {
        return vaults.length;
    }

    function vaultsCreatedBy(address creator) external view returns (address[] memory) {
        return _byCreator[creator];
    }
}
