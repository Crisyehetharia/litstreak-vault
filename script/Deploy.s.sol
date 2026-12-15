// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LitStreakVault} from "../contracts/LitStreakVault.sol";

interface Vm {
    function envUint(string calldata) external returns (uint256);
    function startBroadcast(uint256) external;
    function stopBroadcast() external;
}

/// @notice Deploy LitStreakVault to LitVM LiteForge testnet (chain ID 4441).
/// @dev Usage (deployer key stays in your shell, never commit it):
///        export PRIVATE_KEY=0x...            # testnet-only wallet
///        forge script script/Deploy.s.sol:Deploy \
///          --rpc-url https://rpc.testnet.liteforge.zeeve.net/ \
///          --broadcast
///      Then paste the deployed address into config.js (CONTRACT_ADDRESS).
contract Deploy {
    Vm constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    function run() external returns (LitStreakVault vault) {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(deployerKey);
        vault = new LitStreakVault();
        vm.stopBroadcast();
    }
}
